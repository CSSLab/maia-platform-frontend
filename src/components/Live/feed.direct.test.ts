/*
 * Where the live pages read the feed: in production the API's own host for
 * everything, the stream included, and never the site's /api proxy.
 */
const DIRECT = 'https://dock2.csslab.ca/api/v1/live'

describe('where the live pages read the feed', () => {
  const env = process.env as Record<string, string | undefined>
  const original = {
    NODE_ENV: env.NODE_ENV,
    url: env.NEXT_PUBLIC_LIVE_FEED_URL,
  }
  const fetchMock = jest.fn()
  const urls = () => fetchMock.mock.calls.map(([url]) => String(url))

  const load = (nodeEnv: string, url?: string) => {
    env.NODE_ENV = nodeEnv
    if (url) env.NEXT_PUBLIC_LIVE_FEED_URL = url
    else delete env.NEXT_PUBLIC_LIVE_FEED_URL
    let feed!: typeof import('./feed')
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      feed = require('./feed')
    })
    return feed
  }

  beforeEach(() => {
    fetchMock.mockReset()
    global.fetch = fetchMock as unknown as typeof fetch
  })
  afterEach(() => {
    env.NODE_ENV = original.NODE_ENV
    if (original.url) env.NEXT_PUBLIC_LIVE_FEED_URL = original.url
    else delete env.NEXT_PUBLIC_LIVE_FEED_URL
  })

  it("is the API's own host in production, for the stream and the reads", async () => {
    const feed = load('production')
    expect(feed.liveStreamUrl('wrb-2026')).toBe(
      `${DIRECT}/v1/events/wrb-2026/stream`,
    )
    expect(
      feed.liveStreamUrl('wrb-2026', { round: 'r 1', game: 'g1', since: '42' }),
    ).toBe(`${DIRECT}/v1/events/wrb-2026/stream?round=r+1&game=g1&since=42`)
    // A cursor is only a game's.
    expect(feed.liveStreamUrl('wrb-2026', { round: 'r1', since: '42' })).toBe(
      `${DIRECT}/v1/events/wrb-2026/stream?round=r1`,
    )
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({}),
    })
    await feed.fetchLiveEvent('wrb-2026')
    await feed.fetchLiveGame('wrb-2026', 'g1', '7')
    expect(urls()).toEqual([
      `${DIRECT}/v1/events/wrb-2026`,
      `${DIRECT}/v1/events/wrb-2026/games/g1?since=7`,
    ])
  })

  it('never goes through the site when the API cannot be reached', async () => {
    const feed = load('production')
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(feed.fetchLiveEvent('wrb-2026')).rejects.toThrow()
    await expect(feed.fetchLiveRound('wrb-2026', 'r1')).rejects.toThrow()
    expect(urls()).toHaveLength(2)
    expect(urls().every((url) => url.startsWith(DIRECT))).toBe(true)
  })

  it("is the development server's proxy elsewhere, or the API it is told", () => {
    expect(load('development').liveStreamUrl('e', { game: 'g' })).toBe(
      '/api/v1/live/v1/events/e/stream?game=g',
    )
    expect(
      load('development', 'http://127.0.0.1:18993/live/').liveStreamUrl('e'),
    ).toBe('http://127.0.0.1:18993/live/v1/events/e/stream')
  })
})
