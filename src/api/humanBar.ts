import {
  AnyPositionRequest,
  AnyPositionResponse,
  HumanBarCachedResponse,
  HumanBarProfile,
  HumanBarRequest,
  HumanBarResponse,
  OpeningBook,
} from 'src/types'

import { capture } from 'src/lib/posthogClient'

import { API_HOST } from './utils'

/** The bars of a few positions take well under a second; allow for a busy server. */
export const HUMAN_BAR_REQUEST_TIMEOUT_MS = 60000
/** How long a player's Lichess profile may take before the bars go on without the players' form. */
export const LICHESS_PROFILE_TIMEOUT_MS = 5000

/**
 * Base URL of the human bars, without a trailing slash: the Maia backend's
 * /api/v1/human-bars (through the site's own /api; in production the
 * requests go to the API's host directly, see barsFetch), set in
 * NEXT_PUBLIC_HUMAN_BAR_URL; development builds fall back to the local mock
 * (src/pages/api/human-bar-mock). Null means the feature is off.
 */
export const getHumanBarBaseUrl = (): string | null => {
  const configured = process.env.NEXT_PUBLIC_HUMAN_BAR_URL
  if (configured) return configured.replace(/\/+$/, '')
  if (process.env.NODE_ENV !== 'production') return '/api/human-bar-mock'
  return null
}

/** How long the site's proxy is used after a direct request could not be made. */
export const HUMAN_BAR_DIRECT_RETRY_MS = 10 * 60 * 1000

/**
 * The same bars on the API's own host, for a base URL that goes through the
 * site's /api proxy, in production; null otherwise (next dev, the mock, a
 * base URL that is already another host).
 */
export const directHumanBarUrl = (
  baseUrl: string,
  env: string | undefined = process.env.NODE_ENV,
): string | null =>
  env === 'production' && baseUrl.startsWith('/api/v1/')
    ? `${API_HOST}${baseUrl}`
    : null

let proxyUntil = 0

/** For tests: forget that a direct request failed. */
export const resetHumanBarRoute = () => {
  proxyUntil = 0
}

/**
 * A request to the bars: straight to the API's host where there is one
 * (directHumanBarUrl), else through the site's proxy. Through the proxy,
 * Vercel billed each of these and its body (Maia's outputs for every
 * position of every game opened: most of the site's requests), and the API
 * lets any site ask. If the direct request can't be made (a network or CORS
 * failure, not an answer: a blocked host, a challenge page), the proxy is
 * asked, and if it answers, it is used for the next ten minutes. If it
 * doesn't either, the visitor is offline and nothing is learned.
 *
 * A direct request that failed where the proxy then answered is tracked
 * (human_bars_direct_failed, at most once per ten minutes a tab): two days
 * after the bars went direct, a tenth of them still came through the proxy,
 * and nothing said why.
 */
const barsFetch = async (
  baseUrl: string,
  path: string,
  init: RequestInit,
): Promise<Response> => {
  const direct = directHumanBarUrl(baseUrl)
  if (!direct || Date.now() < proxyUntil) {
    return fetch(`${baseUrl}${path}`, init)
  }
  const started = Date.now()
  try {
    return await fetch(`${direct}${path}`, init)
  } catch (error) {
    if (init.signal?.aborted) throw error
    const failedAfter = Date.now() - started
    const res = await fetch(`${baseUrl}${path}`, init)
    proxyUntil = Date.now() + HUMAN_BAR_DIRECT_RETRY_MS
    try {
      capture('human_bars_direct_failed', {
        // A browser says little about a request it couldn't make ("Failed to
        // fetch"); how long it took tells a refusal from a timeout.
        error: error instanceof Error ? error.name : typeof error,
        message: String(error instanceof Error ? error.message : error).slice(
          0,
          120,
        ),
        ms: failedAfter,
        path: path.split('?')[0],
        proxy_status: res.status,
      })
    } catch {
      // Tracking never costs the visitor their bars.
    }
    return res
  }
}

const LICHESS_USERNAME = /^[A-Za-z0-9_-]{1,30}$/

/**
 * A player's form as the bars need it, from their Lichess profile: their
 * rated games in each time class and when their account was created. The
 * browser asks Lichess itself (one request, from the visitor's own address)
 * and sends these few fields; the server never calls Lichess. An account
 * Lichess does not know (closed) is `{ unknown: true }`; null when the
 * profile could not be fetched (the bars then use heads without form).
 */
export const fetchLichessProfile = async (
  username: string,
): Promise<HumanBarProfile | null> => {
  if (!LICHESS_USERNAME.test(username)) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), LICHESS_PROFILE_TIMEOUT_MS)
  try {
    const res = await fetch(
      `https://lichess.org/api/user/${encodeURIComponent(username)}`,
      { headers: { Accept: 'application/json' }, signal: controller.signal },
    )
    if (res.status === 404) return { unknown: true }
    if (!res.ok) return null
    const user = (await res.json()) as {
      createdAt?: number
      disabled?: boolean
      perfs?: Record<string, { games?: number } | undefined>
    }
    if (user.disabled) return { unknown: true }
    if (typeof user.createdAt !== 'number') return null
    const games = (perf: string) => Number(user.perfs?.[perf]?.games ?? 0)
    return {
      games: {
        bullet: games('bullet'),
        blitz: games('blitz'),
        rapid: games('rapid'),
        classical: games('classical'),
      },
      created_ms: user.createdAt,
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * An error answer from /v1/bars. A 4xx other than 429 means the server
 * refuses these inputs (400: a game it cannot read; 409: a Maia file or
 * engine its bars are not trained on), so asking again will not help.
 */
export class HumanBarServerError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'HumanBarServerError'
  }

  get refused(): boolean {
    return this.status >= 400 && this.status < 500 && this.status !== 429
  }
}

const post = async <T>(path: string, body: unknown): Promise<T> => {
  const baseUrl = getHumanBarBaseUrl()
  if (!baseUrl) throw new Error('The human bars are not configured')

  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(),
    HUMAN_BAR_REQUEST_TIMEOUT_MS,
  )
  try {
    const res = await barsFetch(baseUrl, path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      let reason = detail.slice(0, 200)
      try {
        const parsed = JSON.parse(detail) as { detail?: string; error?: string }
        reason = parsed.detail ?? parsed.error ?? reason
      } catch {
        // not JSON: keep the text
      }
      throw new HumanBarServerError(
        `Human-bar server error ${res.status}${reason ? `: ${reason}` : ''}`,
        res.status,
      )
    }
    return (await res.json()) as T
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(
        `The human-bar server did not answer within ${HUMAN_BAR_REQUEST_TIMEOUT_MS / 1000} s`,
      )
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export const fetchHumanBars = async (
  body: HumanBarRequest,
): Promise<HumanBarResponse> => {
  const data = await post<HumanBarResponse>('/v1/bars', body)
  if (!data || !Array.isArray(data.plies)) {
    throw new Error('Unexpected response from the human-bar server')
  }
  return data
}

/**
 * What earlier visits computed for this game with these players' form (the
 * server keeps each game's bars for a week, per form): its plies can be shown
 * at once. Empty when there is nothing, or the cache cannot be reached.
 */
export const fetchCachedHumanBars = async (
  body: Pick<HumanBarRequest, 'game' | 'engine' | 'maia_model'>,
): Promise<HumanBarCachedResponse | null> => {
  try {
    const data = await post<HumanBarCachedResponse>('/v1/cached', body)
    return data && Array.isArray(data.plies) ? data : null
  } catch {
    return null
  }
}

/**
 * The any-position bar (POST /v1/position): White / draw / Black for players
 * of one rating, from the position alone (its eval, move number, material
 * and Maia's read at that rating), with the game's time control if it has
 * one. For positions the players' own bars don't cover.
 */
export const fetchAnyPositionBars = async (
  body: AnyPositionRequest,
): Promise<AnyPositionResponse> => {
  const data = await post<AnyPositionResponse>('/v1/position', body)
  if (!data || !Array.isArray(data.positions)) {
    throw new Error('Unexpected response from the human-bar server')
  }
  return data
}

/**
 * The opening book at every rating for a position (GET /v1/book), or null
 * when the book doesn't have it, the bars server is off or doesn't answer
 * within `timeoutMs`: Maia's own moves are then shown.
 */
export const fetchOpeningBook = async (
  fen: string,
  timeoutMs: number,
): Promise<OpeningBook | null> => {
  const baseUrl = getHumanBarBaseUrl()
  if (!baseUrl) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await barsFetch(
      baseUrl,
      `/v1/book?${new URLSearchParams({ fen })}`,
      { signal: controller.signal },
    )
    if (!res.ok) return null
    const book = (await res.json()) as OpeningBook
    return book && Object.keys(book.moves ?? {}).length ? book : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
