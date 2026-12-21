/*
 * How far down a full-page blog post (the ones with an `article`) people get,
 * and for how long. PostHog's own page-leave events are off for the whole
 * site (posthog-browser-config), so nothing else records it.
 *
 * Sent when the page is hidden, closed or left, not only at the end: phones
 * often drop a page in the background without closing it. Each one has the
 * visit's totals so far, so a visit's reading is its last, the highest
 * `seconds_visible`.
 */
import { trackBlogPostRead } from 'src/lib/analytics'
import { whenPageCloses } from 'src/lib/posthogClient'

/** Starts timing `article` as it is read; returns what ends it. */
export const watchPostReading = (post: string, article: HTMLElement) => {
  let visibleMs = 0
  let visibleSince: number | null =
    document.visibilityState === 'visible' ? performance.now() : null
  let percent = 0
  let section: string | null = null
  let sent = ''
  let frame = 0

  const measure = () => {
    frame = 0
    const { top, height } = article.getBoundingClientRect()
    if (!height) return
    // How much of the article has been above the bottom of the screen.
    const seen = Math.round((100 * (window.innerHeight - top)) / height)
    if (seen <= percent) return
    percent = Math.min(100, seen)
    // The last section whose heading has been in the top half of the screen.
    article.querySelectorAll('h2[id]').forEach((heading) => {
      if (heading.getBoundingClientRect().top < window.innerHeight / 2) {
        section = heading.id
      }
    })
  }

  const onScroll = () => {
    if (!frame) frame = requestAnimationFrame(measure)
  }

  const send = () => {
    // The first screen, if nothing was scrolled. (Not measured at the start: the
    // page's loading text is still above the article then.)
    measure()
    const ms =
      visibleMs + (visibleSince === null ? 0 : performance.now() - visibleSince)
    const reading = {
      post,
      percent,
      section,
      seconds_visible: Math.round(ms / 1000),
    }
    // Closing a page also hides it: one event, not two.
    const key = JSON.stringify(reading)
    if (key === sent) return
    sent = key
    trackBlogPostRead(reading)
  }

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      if (visibleSince !== null) visibleMs += performance.now() - visibleSince
      visibleSince = null
      send()
    } else if (visibleSince === null) {
      visibleSince = performance.now()
    }
  }

  window.addEventListener('scroll', onScroll, { passive: true })
  document.addEventListener('visibilitychange', onVisibility)
  const stopWatchingClose = whenPageCloses(send)

  return () => {
    if (frame) cancelAnimationFrame(frame)
    window.removeEventListener('scroll', onScroll)
    document.removeEventListener('visibilitychange', onVisibility)
    stopWatchingClose()
    send()
  }
}
