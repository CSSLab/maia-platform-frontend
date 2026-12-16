import { API_HOST } from 'src/api/utils'

/** The site's own route to PostHog: the rewrites in next.config.js. */
export const SITE_POSTHOG_HOST = '/ingest'

/** The backend's route to PostHog: nginx on the API's host passes it on. */
export const DIRECT_POSTHOG_HOST = `${API_HOST}/ingest`

export const POSTHOG_HOST_CHECK_MS = 4000

export type PostHogRoute = {
  host: string
  fallback?: string
  /** How long finding out took. */
  ms: number
}

/**
 * Where this visit sends its PostHog requests. Neither route is PostHog's own
 * address, which ad blockers drop.
 *
 * Through the site's route, the site's host bills every request: about
 * 125,000 a day in December 2026, an eighth of all it counted. The API's host
 * bills none, so the live site uses that one, after asking it for two files
 * PostHog loads as it starts: one from each of PostHog's hosts behind the
 * route (its API and its scripts), since one can work while the other is
 * refused. If either fails (the host is down or being deployed, a network or
 * a blocker refuses it, or it has no such route) the visit uses the site's
 * route, as before. Never rejects.
 *
 * NEXT_PUBLIC_POSTHOG_BROWSER_HOST, if set, is used without asking: "/ingest"
 * there puts every visit back on the site's route.
 *
 * `fallback` says why a visit to the live site is on the site's route: which
 * of the two files failed ("config" or "script") and how ("timeout",
 * "network" for a request that couldn't be made, "http_403" for an answer).
 * Two days in, about a fifth of page loads still were, and nothing said why.
 */
export const pickPostHogRoute = async (
  token: string | undefined = process.env.NEXT_PUBLIC_POSTHOG_KEY,
  env: string | undefined = process.env.NODE_ENV,
  forced: string | undefined = process.env.NEXT_PUBLIC_POSTHOG_BROWSER_HOST,
): Promise<PostHogRoute> => {
  if (forced) return { host: forced, ms: 0 }
  if (env !== 'production' || !token) return { host: SITE_POSTHOG_HOST, ms: 0 }

  const started = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), POSTHOG_HOST_CHECK_MS)
  const ask = async (name: string, url: string) => {
    let res: Response
    try {
      res = await fetch(url, { signal: controller.signal })
    } catch {
      throw new Error(
        `${name}:${controller.signal.aborted ? 'timeout' : 'network'}`,
      )
    }
    if (!res.ok) throw new Error(`${name}:http_${res.status}`)
  }
  try {
    await Promise.all([
      // PostHog's settings for this project, from its API host.
      ask('config', `${DIRECT_POSTHOG_HOST}/array/${token}/config.js`),
      // One of its scripts, from its scripts' host.
      ask('script', `${DIRECT_POSTHOG_HOST}/static/web-vitals.js`),
    ])
    return { host: DIRECT_POSTHOG_HOST, ms: Date.now() - started }
  } catch (error) {
    return {
      host: SITE_POSTHOG_HOST,
      fallback: error instanceof Error ? error.message : 'unknown',
      ms: Date.now() - started,
    }
  } finally {
    clearTimeout(timer)
  }
}

/** The address alone. */
export const pickPostHogHost = async (
  ...args: Parameters<typeof pickPostHogRoute>
): Promise<string> => (await pickPostHogRoute(...args)).host
