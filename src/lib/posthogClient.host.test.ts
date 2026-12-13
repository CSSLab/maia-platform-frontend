jest.mock('src/lib/looksAutomated', () => ({ looksAutomated: () => false }))
jest.mock('posthog-js', () => ({
  __esModule: true,
  default: {
    init: jest.fn(),
    capture: jest.fn(),
    register: jest.fn(),
    unregister: jest.fn(),
  },
  COPY_AUTOCAPTURE_EVENT: '$copy_autocapture',
}))
jest.mock('src/lib/posthogHost', () => ({
  pickPostHogHost: jest.fn().mockResolvedValue('https://api.example/ingest'),
}))

import posthogJs from 'posthog-js'

import { browserPostHogConfig } from './posthog-browser-config'
import { capture, loadPostHog } from './posthogClient'

const posthog = posthogJs as unknown as Record<
  'init' | 'capture' | 'register' | 'unregister',
  jest.Mock
>

describe('loadPostHog', () => {
  it('starts PostHog on the route picked for this visit', async () => {
    capture('before_loading', { n: 1 })
    await loadPostHog()

    expect(posthog.init).toHaveBeenCalledTimes(1)
    const [, config] = posthog.init.mock.calls[0]
    expect(config.api_host).toBe('https://api.example/ingest')
    // Every other setting is the site's usual one.
    expect({ ...config, api_host: browserPostHogConfig.api_host }).toEqual(
      browserPostHogConfig,
    )
    // What was tracked while it loaded is sent once it has.
    expect(posthog.capture).toHaveBeenCalledWith(
      'before_loading',
      { n: 1 },
      { timestamp: expect.any(Date) },
    )
  })
})
