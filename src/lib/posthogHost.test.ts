import {
  DIRECT_POSTHOG_HOST,
  POSTHOG_HOST_CHECK_MS,
  SITE_POSTHOG_HOST,
  pickPostHogHost,
  pickPostHogRoute,
} from './posthogHost'

const TOKEN = 'phc_test'

describe('pickPostHogHost', () => {
  const realFetch = global.fetch
  let fetchMock: jest.Mock

  beforeEach(() => {
    fetchMock = jest.fn()
    global.fetch = fetchMock as unknown as typeof fetch
  })

  afterEach(() => {
    global.fetch = realFetch
    jest.useRealTimers()
  })

  it("goes through the API's host on the live site", async () => {
    fetchMock.mockResolvedValue({ ok: true })

    await expect(pickPostHogHost(TOKEN, 'production', '')).resolves.toBe(
      DIRECT_POSTHOG_HOST,
    )
    expect(DIRECT_POSTHOG_HOST).toBe('https://dock2.csslab.ca/ingest')
    // Two files PostHog loads as it starts, one from each host behind the
    // route.
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'https://dock2.csslab.ca/ingest/array/phc_test/config.js',
      'https://dock2.csslab.ca/ingest/static/web-vitals.js',
    ])
  })

  it("uses the site's route when PostHog's scripts are refused there", async () => {
    // Its scripts come from another host than its API, behind the same
    // route: that one answered 403 while the API's answered.
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.includes('/static/') ? { ok: false, status: 403 } : { ok: true },
      ),
    )

    await expect(pickPostHogHost(TOKEN, 'production', '')).resolves.toBe(
      SITE_POSTHOG_HOST,
    )
  })

  it("keeps the site's own route anywhere else, without asking", async () => {
    for (const env of ['development', 'test', undefined]) {
      await expect(pickPostHogHost(TOKEN, env, '')).resolves.toBe(
        SITE_POSTHOG_HOST,
      )
    }
    await expect(pickPostHogHost(undefined, 'production', '')).resolves.toBe(
      SITE_POSTHOG_HOST,
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("uses the site's route when the API's host has no such route", async () => {
    // Before the backend serves /ingest, it answers 404.
    fetchMock.mockResolvedValue({ ok: false, status: 404 })

    await expect(pickPostHogHost(TOKEN, 'production', '')).resolves.toBe(
      SITE_POSTHOG_HOST,
    )
  })

  it("uses the site's route when the API's host can't be reached", async () => {
    // Down, blocked, or an answer the page isn't allowed to read.
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))

    await expect(pickPostHogHost(TOKEN, 'production', '')).resolves.toBe(
      SITE_POSTHOG_HOST,
    )
  })

  it("gives up on the API's host after a few seconds", async () => {
    jest.useFakeTimers()
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          )
        }),
    )

    const picked = pickPostHogHost(TOKEN, 'production', '')
    jest.advanceTimersByTime(POSTHOG_HOST_CHECK_MS)

    await expect(picked).resolves.toBe(SITE_POSTHOG_HOST)
  })

  describe('says why a visit is on the route the host bills', () => {
    const route = () => pickPostHogRoute(TOKEN, 'production', '')

    it("nothing, when the API's host answered", async () => {
      fetchMock.mockResolvedValue({ ok: true })
      const picked = await route()
      expect(picked.host).toBe(DIRECT_POSTHOG_HOST)
      expect(picked.fallback).toBeUndefined()
      expect(picked.ms).toBeGreaterThanOrEqual(0)
    })

    it('the file and the status, for an answer', async () => {
      fetchMock.mockImplementation((url: string) =>
        Promise.resolve(
          url.includes('/static/') ? { ok: false, status: 403 } : { ok: true },
        ),
      )
      await expect(route()).resolves.toMatchObject({
        host: SITE_POSTHOG_HOST,
        fallback: 'script:http_403',
      })
    })

    it('"network", for a request that could not be made', async () => {
      fetchMock.mockImplementation((url: string) =>
        url.includes('/array/')
          ? Promise.reject(new TypeError('Failed to fetch'))
          : new Promise(() => undefined),
      )
      await expect(route()).resolves.toMatchObject({
        host: SITE_POSTHOG_HOST,
        fallback: 'config:network',
      })
    })

    it('"timeout", for no answer in time', async () => {
      jest.useFakeTimers()
      fetchMock.mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            )
          }),
      )
      const picked = route()
      jest.advanceTimersByTime(POSTHOG_HOST_CHECK_MS)
      await expect(picked).resolves.toMatchObject({
        host: SITE_POSTHOG_HOST,
        fallback: 'config:timeout',
        ms: POSTHOG_HOST_CHECK_MS,
      })
    })

    it("nothing, where the site's route is the only one", async () => {
      await expect(pickPostHogRoute(TOKEN, 'development', '')).resolves.toEqual(
        { host: SITE_POSTHOG_HOST, ms: 0 },
      )
    })
  })

  it('takes a host set in the environment as it is', async () => {
    await expect(pickPostHogHost(TOKEN, 'production', '/ingest')).resolves.toBe(
      '/ingest',
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
