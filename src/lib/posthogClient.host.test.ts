jest.mock('src/lib/looksAutomated', () => ({ looksAutomated: () => false }))
jest.mock('posthog-js', () => ({
  __esModule: true,
  default: {
    init: jest.fn(),
    capture: jest.fn(),
    register: jest.fn(),
    register_for_session: jest.fn(),
    unregister: jest.fn(),
  },
  COPY_AUTOCAPTURE_EVENT: '$copy_autocapture',
}))
jest.mock('src/lib/posthogHost', () => ({
  DIRECT_POSTHOG_HOST: 'https://api.example/ingest',
  pickPostHogRoute: jest.fn(),
}))

import posthogJs from 'posthog-js'

import { browserPostHogConfig } from './posthog-browser-config'
import { capture, loadPostHog } from './posthogClient'
import { pickPostHogRoute } from './posthogHost'

const posthog = posthogJs as unknown as Record<
  'init' | 'capture' | 'register' | 'register_for_session' | 'unregister',
  jest.Mock
>

describe('loadPostHog', () => {
  it('starts PostHog on the route picked for this visit', async () => {
    ;(pickPostHogRoute as jest.Mock).mockResolvedValue({
      host: 'https://api.example/ingest',
      ms: 120,
    })
    capture('before_loading', { n: 1 })
    await loadPostHog()

    expect(posthog.init).toHaveBeenCalledTimes(1)
    const [, config] = posthog.init.mock.calls[0]
    expect(config.api_host).toBe('https://api.example/ingest')
    // Every other setting is the site's usual one.
    expect({ ...config, api_host: browserPostHogConfig.api_host }).toEqual(
      browserPostHogConfig,
    )
    // The visit's events say which route they took, from the first one on.
    expect(posthog.register_for_session).toHaveBeenCalledWith({
      ph_route: 'direct',
      ph_route_ms: 120,
      ph_route_fallback: null,
    })
    expect(
      posthog.register_for_session.mock.invocationCallOrder[0],
    ).toBeLessThan(posthog.capture.mock.invocationCallOrder[0])
    // What was tracked while it loaded is sent once it has.
    expect(posthog.capture).toHaveBeenCalledWith(
      'before_loading',
      { n: 1 },
      { timestamp: expect.any(Date) },
    )
  })
})
