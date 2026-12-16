jest.mock('src/lib/posthogClient', () => ({ capture: jest.fn() }))

import { capture } from 'src/lib/posthogClient'

import {
  directHumanBarUrl,
  fetchAnyPositionBars,
  fetchOpeningBook,
  HUMAN_BAR_DIRECT_RETRY_MS,
  HumanBarServerError,
  resetHumanBarRoute,
} from './humanBar'

const PROXY = '/api/v1/human-bars'
const DIRECT = 'https://dock2.csslab.ca/api/v1/human-bars'

const REQUEST = {
  engine: 'sf19-61e7af4bb97d',
  maia_model: '3.1',
  white_elo: 1500,
  black_elo: 1500,
  time_control: null,
  positions: [],
} as unknown as Parameters<typeof fetchAnyPositionBars>[0]

const answer = (status: number, body: unknown) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  }) as Response

const BARS = { model: 'any', positions: [{ W: 0.4, Dr: 0.2, L: 0.4 }] }

describe('directHumanBarUrl', () => {
  it("is the API's own host for the proxied bars, in production only", () => {
    expect(directHumanBarUrl(PROXY, 'production')).toBe(DIRECT)
    expect(directHumanBarUrl(PROXY, 'development')).toBeNull()
    expect(directHumanBarUrl(PROXY, 'test')).toBeNull()
  })

  it('leaves the mock and other hosts alone', () => {
    expect(directHumanBarUrl('/api/human-bar-mock', 'production')).toBeNull()
    expect(
      directHumanBarUrl('https://bars.example.com/v2', 'production'),
    ).toBeNull()
  })
})

describe('the human bars in production', () => {
  const env = process.env as Record<string, string | undefined>
  const original = {
    NODE_ENV: env.NODE_ENV,
    url: env.NEXT_PUBLIC_HUMAN_BAR_URL,
  }
  const fetchMock = jest.fn()
  const urls = () => fetchMock.mock.calls.map(([url]) => url)

  beforeEach(() => {
    env.NODE_ENV = 'production'
    env.NEXT_PUBLIC_HUMAN_BAR_URL = PROXY
    fetchMock.mockReset()
    ;(global as unknown as { fetch: unknown }).fetch = fetchMock
    resetHumanBarRoute()
    jest.useFakeTimers()
    jest.setSystemTime(new Date('2026-12-12T12:00:00Z'))
  })

  afterEach(() => {
    jest.useRealTimers()
    env.NODE_ENV = original.NODE_ENV
    if (original.url === undefined) delete env.NEXT_PUBLIC_HUMAN_BAR_URL
    else env.NEXT_PUBLIC_HUMAN_BAR_URL = original.url
  })

  it("asks the API's host, not the site's proxy", async () => {
    fetchMock.mockResolvedValue(answer(200, BARS))
    await expect(fetchAnyPositionBars(REQUEST)).resolves.toEqual(BARS)
    expect(urls()).toEqual([`${DIRECT}/v1/position`])
    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(init.method).toBe('POST')
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' })
    // No cookie goes to the other host: the API only lets any site ask
    // without one.
    expect(init.credentials).toBeUndefined()
  })

  it('asks for the opening book there too', async () => {
    const book = { moves: { e2e4: [1] } }
    fetchMock.mockResolvedValue(answer(200, book))
    await expect(
      fetchOpeningBook('8/8/8/8/8/8/8/K1k5 w - - 0 1', 1000),
    ).resolves.toEqual(book)
    expect(urls()).toEqual([
      `${DIRECT}/v1/book?fen=8%2F8%2F8%2F8%2F8%2F8%2F8%2FK1k5+w+-+-+0+1`,
    ])
  })

  it('uses the proxy for ten minutes when the host cannot be reached', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(answer(200, BARS))

    await expect(fetchAnyPositionBars(REQUEST)).resolves.toEqual(BARS)
    expect(urls()).toEqual([`${DIRECT}/v1/position`, `${PROXY}/v1/position`])

    await fetchAnyPositionBars(REQUEST)
    expect(urls().slice(2)).toEqual([`${PROXY}/v1/position`])

    jest.setSystemTime(Date.now() + HUMAN_BAR_DIRECT_RETRY_MS)
    await fetchAnyPositionBars(REQUEST)
    expect(urls().slice(3)).toEqual([`${DIRECT}/v1/position`])
  })

  it('tracks a direct request that failed where the proxy answered', async () => {
    ;(capture as jest.Mock).mockClear()
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(answer(200, BARS))

    await fetchAnyPositionBars(REQUEST)
    // On the proxy for ten minutes: nothing more to say.
    await fetchAnyPositionBars(REQUEST)

    expect(capture).toHaveBeenCalledTimes(1)
    expect(capture).toHaveBeenCalledWith('human_bars_direct_failed', {
      error: 'TypeError',
      message: 'Failed to fetch',
      ms: expect.any(Number),
      path: '/v1/position',
      proxy_status: 200,
    })
  })

  it('tracks nothing while the visitor is offline', async () => {
    ;(capture as jest.Mock).mockClear()
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(fetchAnyPositionBars(REQUEST)).rejects.toThrow()
    expect(capture).not.toHaveBeenCalled()
  })

  it('learns nothing while the visitor is offline', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(fetchAnyPositionBars(REQUEST)).rejects.toThrow(
      'Failed to fetch',
    )
    expect(urls()).toEqual([`${DIRECT}/v1/position`, `${PROXY}/v1/position`])

    fetchMock.mockReset()
    fetchMock.mockResolvedValue(answer(200, BARS))
    await fetchAnyPositionBars(REQUEST)
    expect(urls()).toEqual([`${DIRECT}/v1/position`])
  })

  it("takes the host's refusal as the answer", async () => {
    fetchMock.mockResolvedValue(answer(429, { detail: 'slow down' }))
    const failure = await fetchAnyPositionBars(REQUEST).catch((e) => e)
    expect(failure).toBeInstanceOf(HumanBarServerError)
    expect((failure as HumanBarServerError).status).toBe(429)
    expect(urls()).toEqual([`${DIRECT}/v1/position`])

    // And keeps asking the host.
    fetchMock.mockResolvedValue(answer(200, BARS))
    await fetchAnyPositionBars(REQUEST)
    expect(urls().slice(1)).toEqual([`${DIRECT}/v1/position`])
  })
})

describe('the human bars outside production', () => {
  it('go through the configured base', async () => {
    const env = process.env as Record<string, string | undefined>
    const before = env.NEXT_PUBLIC_HUMAN_BAR_URL
    env.NEXT_PUBLIC_HUMAN_BAR_URL = PROXY
    const fetchMock = jest.fn().mockResolvedValue(answer(200, BARS))
    ;(global as unknown as { fetch: unknown }).fetch = fetchMock
    resetHumanBarRoute()
    try {
      await fetchAnyPositionBars(REQUEST)
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
        `${PROXY}/v1/position`,
      ])
    } finally {
      if (before === undefined) delete env.NEXT_PUBLIC_HUMAN_BAR_URL
      else env.NEXT_PUBLIC_HUMAN_BAR_URL = before
    }
  })
})
