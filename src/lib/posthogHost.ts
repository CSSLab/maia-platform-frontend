import { API_HOST } from 'src/api/utils'

/** The site's own route to PostHog: the rewrites in next.config.js. */
export const SITE_POSTHOG_HOST = '/ingest'

/** The backend's route to PostHog: nginx on the API's host passes it on. */
export const DIRECT_POSTHOG_HOST = `${API_HOST}/ingest`

export const POSTHOG_HOST_CHECK_MS = 4000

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
 */
export const pickPostHogHost = async (
  token: string | undefined = process.env.NEXT_PUBLIC_POSTHOG_KEY,
  env: string | undefined = process.env.NODE_ENV,
  forced: string | undefined = process.env.NEXT_PUBLIC_POSTHOG_BROWSER_HOST,
): Promise<string> => {
  if (forced) return forced
  if (env !== 'production' || !token) return SITE_POSTHOG_HOST

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), POSTHOG_HOST_CHECK_MS)
  try {
    const answers = await Promise.all(
      [
        // PostHog's settings for this project, from its API host.
        `${DIRECT_POSTHOG_HOST}/array/${token}/config.js`,
        // One of its scripts, from its scripts' host.
        `${DIRECT_POSTHOG_HOST}/static/web-vitals.js`,
      ].map((url) => fetch(url, { signal: controller.signal })),
    )
    return answers.every((res) => res.ok)
      ? DIRECT_POSTHOG_HOST
      : SITE_POSTHOG_HOST
  } catch {
    return SITE_POSTHOG_HOST
  } finally {
    clearTimeout(timer)
  }
}
