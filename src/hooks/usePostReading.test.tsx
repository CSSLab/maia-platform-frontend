import { useRef } from 'react'
import { render } from '@testing-library/react'

import { trackBlogPostRead } from 'src/lib/analytics'

import { usePostReading } from './usePostReading'

jest.mock('src/lib/analytics', () => ({ trackBlogPostRead: jest.fn() }))
jest.mock('src/lib/posthogClient', () => ({ whenPageCloses: () => () => {} }))

const Post = ({ id, ready }: { id: string; ready?: boolean }) => {
  const ref = useRef<HTMLDivElement>(null)
  usePostReading(id, ref, ready)
  return <div ref={ref} />
}

const sent = () =>
  jest
    .mocked(trackBlogPostRead)
    .mock.calls.map(([{ post, percent }]) => [post, percent])

describe('leaving a post for another page of the site', () => {
  beforeEach(() => {
    jest.mocked(trackBlogPostRead).mockClear()
    window.innerHeight = 800
    // As in a browser, an element off the page has no size.
    jest
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return { top: 0, height: this.isConnected ? 8000 : 0 } as DOMRect
      })
  })
  afterEach(() => jest.restoreAllMocks())

  it('counts the first screen of a post that was never scrolled', () => {
    render(<Post id="one" />).unmount()
    expect(sent()).toEqual([['one', 10]])
  })

  it('sends each post once when going from one to another', () => {
    const { rerender, unmount } = render(<Post key="one" id="one" />)
    rerender(<Post key="two" id="two" />)
    expect(sent()).toEqual([['one', 10]])
    unmount()
    expect(sent()).toEqual([
      ['one', 10],
      ['two', 10],
    ])
  })

  it('sends nothing for a post that never loaded', () => {
    render(<Post id="one" ready={false} />).unmount()
    expect(sent()).toEqual([])
  })
})
