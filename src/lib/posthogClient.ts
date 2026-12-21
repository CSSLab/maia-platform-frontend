import type { CaptureOptions, PostHog } from 'posthog-js'
import { looksAutomated } from 'src/lib/looksAutomated'
import { DIRECT_POSTHOG_HOST, pickPostHogRoute } from 'src/lib/posthogHost'

type Properties = Record<string, unknown>

// PostHog's browser code (~170 KB) loads once the page has drawn
// (loadPostHog, from _app) rather than with Next's start-up code. Events
// tracked before then wait here and are sent once it has loaded.
const MAX_PENDING = 100
const pending: [string, Properties | undefined, Date][] = []
let client: PostHog | null = null
let loading: Promise<void> | null = null

const registered: Properties = {}

/** Sent with every event from now on, and on later visits. */
export const registerProperties = (properties: Properties) => {
  Object.assign(registered, properties)
  client?.register(properties)
}

export const capture = (
  event: string,
  properties?: Properties,
  ...options: CaptureOptions[]
) => {
  if (client) {
    client.capture(event, properties, ...options)
  } else if (pending.length < MAX_PENDING) {
    pending.push([event, properties, new Date()])
  }
}

// PostHog sends what is waiting when the page closes (pagehide), from its own
// listener; an event tracked by a listener added after it would be left
// behind. This one is added first, before PostHog loads, and runs these.
const closingHandlers = new Set<() => void>()
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    for (const handler of Array.from(closingHandlers)) handler()
  })
}

/**
 * Runs `handler` as the page closes, in time for what it tracks to be sent.
 * Returns its removal.
 */
export const whenPageCloses = (handler: () => void) => {
  closingHandlers.add(handler)
  return () => {
    closingHandlers.delete(handler)
  }
}

export const loadPostHog = () => {
  // Crawlers, link scanners and test scripts aren't visitors: without
  // PostHog their events stay in `pending` and are never sent.
  if (looksAutomated()) return Promise.resolve()
  loading ??= Promise.all([
    import('posthog-js'),
    import('src/lib/posthog-browser-config'),
    // Which route this visit's requests take, found out while the code loads.
    pickPostHogRoute(),
  ])
    .then(([{ default: posthog }, { browserPostHogConfig }, route]) => {
      // The settings instrumentation-client.ts used, which initialised
      // PostHog before the app ran.
      posthog.init(process.env.NEXT_PUBLIC_POSTHOG_KEY as string, {
        ...browserPostHogConfig,
        api_host: route.host,
      })
      client = posthog
      // On this visit's events (the page view among them, which PostHog
      // sends a moment after it starts): the route they took, and why if it
      // is the one the site's host bills.
      posthog.register_for_session({
        ph_route: route.host === DIRECT_POSTHOG_HOST ? 'direct' : 'site',
        ph_route_ms: route.ms,
        ph_route_fallback: route.fallback ?? null,
      })
      // Left over from the Maia download prompt experiment (Nov 2026), which
      // registered it for good.
      posthog.unregister('maia_prompt_variant')
      posthog.register(registered)
      // Sent with the time they happened.
      for (const [event, properties, timestamp] of pending.splice(0)) {
        posthog.capture(event, properties, { timestamp })
      }
    })
    .catch((error) => {
      loading = null
      console.error('Failed to load PostHog:', error)
    })
  return loading
}
