import type { CaptureResult } from 'posthog-js'
import { dropUnwantedEvents } from './posthog-browser-config'

const exception = (...filenames: (string | undefined)[]) =>
  ({
    uuid: 'u',
    event: '$exception',
    properties: {
      $exception_list: [
        {
          type: 'TypeError',
          value: "Cannot read properties of undefined (reading 'M_ID')",
          stacktrace: { frames: filenames.map((filename) => ({ filename })) },
        },
      ],
    },
  }) as unknown as CaptureResult

describe('dropUnwantedEvents', () => {
  it('drops errors thrown only by browser extensions', () => {
    expect(
      dropUnwantedEvents(
        exception(
          'chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/executors/200.js',
          'moz-extension://abc/content.js',
        ),
      ),
    ).toBeNull()
  })

  it("keeps an error with a frame from the site's own code", () => {
    const event = exception(
      'chrome-extension://abc/content.js',
      'https://www.maiachess.com/_next/static/chunks/pages/play/maia.js',
    )
    expect(dropUnwantedEvents(event)).toBe(event)
  })

  it('keeps errors with no stack, or frames with no file', () => {
    const noStack = exception()
    expect(dropUnwantedEvents(noStack)).toBe(noStack)
    const noFile = exception(undefined)
    expect(dropUnwantedEvents(noFile)).toBe(noFile)
  })

  it('drops a player staying in their game, which calls off leaving it', () => {
    const stayed = exception()
    ;(stayed.properties.$exception_list as { value: string }[])[0] = {
      value:
        'Non-Error promise rejection captured with value: Stayed in the game: route change called off',
    }
    expect(dropUnwantedEvents(stayed)).toBeNull()
  })

  it('drops a request the site cancelled itself', () => {
    const siteFrame =
      'https://www.maiachess.com/_next/static/chunks/pages/index.js'
    for (const value of [
      'AbortError: signal is aborted without reason',
      'AbortError: The operation was aborted. ',
    ]) {
      const cancelled = exception(siteFrame)
      ;(cancelled.properties.$exception_list as object[])[0] = {
        type: 'DOMException',
        value,
        stacktrace: { frames: [{ filename: siteFrame }] },
      }
      expect(dropUnwantedEvents(cancelled)).toBeNull()
    }
  })

  it('keeps an error that a cancelled request only caused', () => {
    const failed = exception()
    ;(failed.properties.$exception_list as object[]).push({
      type: 'DOMException',
      value: 'AbortError: signal is aborted without reason',
    })
    expect(dropUnwantedEvents(failed)).toBe(failed)
  })

  it('still drops autocapture and keeps other events', () => {
    expect(
      dropUnwantedEvents({ event: '$autocapture' } as CaptureResult),
    ).toBeNull()
    const pageview = { event: '$pageview' } as CaptureResult
    expect(dropUnwantedEvents(pageview)).toBe(pageview)
  })
})
