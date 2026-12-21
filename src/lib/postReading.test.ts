import { trackBlogPostRead } from 'src/lib/analytics'

import { watchPostReading } from './postReading'

let close: (() => void) | null = null
jest.mock('src/lib/analytics', () => ({ trackBlogPostRead: jest.fn() }))
jest.mock('src/lib/posthogClient', () => ({
  whenPageCloses: (handler: () => void) => {
    close = handler
    return () => {
      close = null
    }
  },
}))

const readings = () =>
  jest.mocked(trackBlogPostRead).mock.calls.map(([reading]) => reading)

describe('reading a full-page post', () => {
  // The article is 8,000 px tall on an 800 px screen, with sections at 1,000
  // and 5,000.
  let scrolled = 0
  let visibility: DocumentVisibilityState = 'visible'
  let article: HTMLElement
  let stop: () => void

  const place = (el: Element, top: number, height: number) => {
    el.getBoundingClientRect = () =>
      ({ top: top - scrolled, height }) as DOMRect
  }
  const scrollTo = (y: number) => {
    scrolled = y
    window.dispatchEvent(new Event('scroll'))
    jest.advanceTimersByTime(20)
  }
  const show = (state: DocumentVisibilityState) => {
    visibility = state
    document.dispatchEvent(new Event('visibilitychange'))
  }

  beforeEach(() => {
    jest.useFakeTimers()
    jest.mocked(trackBlogPostRead).mockClear()
    scrolled = 0
    visibility = 'visible'
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    })
    window.innerHeight = 800
    article = document.createElement('div')
    article.innerHTML = '<h2 id="one"></h2><h2 id="two"></h2>'
    place(article, 0, 8000)
    place(article.children[0], 1000, 40)
    place(article.children[1], 5000, 40)
    stop = watchPostReading('a-post', article)
  })

  afterEach(() => {
    stop()
    jest.useRealTimers()
  })

  it('sends the first screen when nothing is scrolled', () => {
    jest.advanceTimersByTime(4000)
    stop()
    expect(readings()).toEqual([
      { post: 'a-post', percent: 10, section: null, seconds_visible: 4 },
    ])
  })

  it('keeps the furthest point after scrolling back up', () => {
    scrollTo(4800)
    scrollTo(0)
    stop()
    expect(readings()[0]).toMatchObject({ percent: 70, section: 'two' })
  })

  it('sends totals when hidden, and leaves out the time hidden', () => {
    jest.advanceTimersByTime(10_000)
    show('hidden')
    jest.advanceTimersByTime(60_000)
    show('visible')
    scrollTo(1200)
    jest.advanceTimersByTime(5000)
    show('hidden')
    expect(readings()).toEqual([
      { post: 'a-post', percent: 10, section: null, seconds_visible: 10 },
      { post: 'a-post', percent: 25, section: 'one', seconds_visible: 15 },
    ])
  })

  it('sends one event when closing also hides the page', () => {
    jest.advanceTimersByTime(3000)
    close?.()
    show('hidden')
    expect(readings()).toHaveLength(1)
  })
})
