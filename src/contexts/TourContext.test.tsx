import { act, fireEvent, render, screen } from '@testing-library/react'
import { useEffect, useRef } from 'react'
import { trackTourEnded, trackTourStarted } from 'src/lib/analytics'
import { TourProvider, useTour } from './TourContext'
import type { TourContextType, TourStep } from './TourContext'

jest.mock('next/dynamic', () => () => () => null)
const route = { pathname: '/puzzles' }
jest.mock('next/router', () => ({ useRouter: () => route }))
jest.mock('src/lib/analytics', () => ({
  trackTourStarted: jest.fn(),
  trackTourEnded: jest.fn(),
}))

const steps: TourStep[] = [
  { id: 'a', title: 'A', description: 'a', targetId: 'a' },
  { id: 'b', title: 'B', description: 'b', targetId: 'b' },
  { id: 'c', title: 'C', description: 'c', targetId: 'c' },
]

// jsdom lays nothing out: an element counts as drawn unless marked hidden.
const drawn = [{}] as unknown as DOMRectList
const none = [] as unknown as DOMRectList
beforeAll(() => {
  HTMLElement.prototype.getClientRects = function () {
    return this.hasAttribute('hidden') ? none : drawn
  }
  window.scrollTo = jest.fn()
})

const setup = (targets = ['a', 'b', 'c']) => {
  const tour = { current: null as TourContextType | null }
  const Probe = () => {
    tour.current = useTour()
    return null
  }
  render(
    <TourProvider>
      <Probe />
      {targets.map((id) => (
        <div key={id} id={id} />
      ))}
    </TourProvider>,
  )
  return tour
}

// jsdom's pointer events carry no position, so a mouse event stands in.
const pointer = (
  type: 'pointerdown' | 'pointerup',
  on: Element,
  clientX: number,
  clientY: number,
) => fireEvent(on, new MouseEvent(type, { bubbles: true, clientX, clientY }))

const width = (px: number) => {
  Object.defineProperty(window, 'innerWidth', { value: px, writable: true })
}

describe('tour events', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    window.localStorage.clear()
    width(1280)
  })

  it('reports a tour started and skipped, at the step reached', () => {
    const tour = setup()
    act(() => tour.current!.startTour('play', steps, true))
    expect(trackTourStarted).toHaveBeenCalledWith('play', 3, true)
    act(() => tour.current!.nextStep())
    act(() => tour.current!.skipTour())
    act(() => tour.current!.endTour())
    expect((trackTourEnded as jest.Mock).mock.calls).toEqual([
      ['play', 'skipped', 2, 3],
    ])
  })

  it('reports a tour finished, and one left open when the page closes', () => {
    const tour = setup()
    act(() => tour.current!.startTour('play', steps, true))
    act(() => tour.current!.endTour())
    act(() => tour.current!.startTour('analysis', steps, true))
    act(() => {
      window.dispatchEvent(new Event('pagehide'))
    })
    expect((trackTourEnded as jest.Mock).mock.calls).toEqual([
      ['play', 'finished', 1, 3],
      ['analysis', 'left', 1, 3],
    ])
  })

  it('ends with the page it began on, to be offered again there', () => {
    route.pathname = '/puzzles'
    const tour = setup()
    act(() => tour.current!.startTour('train', steps, false))
    expect(tour.current!.tourState.isActive).toBe(true)
    route.pathname = '/play/maia'
    act(() => tour.current!.nextStep())
    expect(tour.current!.tourState.isActive).toBe(false)
    expect((trackTourEnded as jest.Mock).mock.calls).toEqual([
      ['train', 'left', 2, 3],
    ])
    expect(window.localStorage.getItem('maia-completed-tours')).toBeNull()
    route.pathname = '/puzzles'
  })

  it("doesn't start a tour none of whose steps is on the page", () => {
    const tour = setup([])
    act(() => tour.current!.startTour('play', steps, true))
    expect(tour.current!.tourState.isActive).toBe(false)
    expect(trackTourStarted).not.toHaveBeenCalled()
  })
})

describe("a page's own start", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    window.localStorage.clear()
    width(1280)
    route.pathname = '/puzzles'
  })
  afterEach(() => {
    jest.useRealTimers()
    document.getElementById('late')?.remove()
  })

  const late: TourStep[] = [
    { id: 'late', title: 'Late', description: 'late', targetId: 'late' },
  ]
  const draw = () => {
    const element = document.createElement('div')
    element.id = 'late'
    document.body.appendChild(element)
  }

  // A page asks once, in its first effect, which runs before the provider's
  // own.
  const Page = ({ tourSteps = steps }: { tourSteps?: TourStep[] }) => {
    const { startTour, tourState } = useTour()
    const asked = useRef(false)
    useEffect(() => {
      if (asked.current) return
      asked.current = true
      startTour('play', tourSteps, false)
    }, [startTour, tourSteps])
    return <div id="a" data-active={tourState.isActive} data-testid="page" />
  }
  const active = () => screen.getByTestId('page').dataset.active === 'true'

  it('is taken as the page mounts, before the provider is ready', () => {
    render(
      <TourProvider>
        <Page />
      </TourProvider>,
    )
    expect(active()).toBe(true)
    expect(trackTourStarted).toHaveBeenCalledTimes(1)
  })

  it('is taken once, asked for twice (as a strict-mode mount does)', () => {
    const tour = setup()
    act(() => {
      tour.current!.startTour('play', steps, false)
      tour.current!.startTour('play', steps, false)
    })
    expect(tour.current!.tourState.isActive).toBe(true)
    expect(trackTourStarted).toHaveBeenCalledTimes(1)
  })

  it('is not taken for a tour already seen', () => {
    window.localStorage.setItem('maia-completed-tours', '["play"]')
    render(
      <TourProvider>
        <Page />
      </TourProvider>,
    )
    expect(active()).toBe(false)
    expect(trackTourStarted).not.toHaveBeenCalled()
  })

  it('waits for the page to draw what the tour begins with', () => {
    jest.useFakeTimers()
    render(
      <TourProvider>
        <Page tourSteps={late} />
      </TourProvider>,
    )
    act(() => {
      jest.advanceTimersByTime(3000)
    })
    expect(active()).toBe(false)
    draw()
    act(() => {
      jest.advanceTimersByTime(600)
    })
    expect(active()).toBe(true)
    expect(trackTourStarted).toHaveBeenCalledTimes(1)
  })

  it('stops waiting when the page is left, or takes too long', () => {
    jest.useFakeTimers()
    const view = render(
      <TourProvider>
        <Page tourSteps={late} />
      </TourProvider>,
    )
    route.pathname = '/play/maia'
    view.rerender(
      <TourProvider>
        <Page tourSteps={late} />
      </TourProvider>,
    )
    draw()
    act(() => {
      jest.advanceTimersByTime(2000)
    })
    expect(active()).toBe(false)
    view.unmount()
    document.getElementById('late')?.remove()

    route.pathname = '/puzzles'
    render(
      <TourProvider>
        <Page tourSteps={late} />
      </TourProvider>,
    )
    act(() => {
      jest.advanceTimersByTime(21_000)
    })
    draw()
    act(() => {
      jest.advanceTimersByTime(2000)
    })
    expect(active()).toBe(false)
    expect(trackTourStarted).not.toHaveBeenCalled()
  })
})

describe("a phone's tour", () => {
  const phoneSteps: TourStep[] = [
    {
      id: 'a',
      title: 'Welcome to the page',
      description: 'A long paragraph for a wide screen.',
      targetId: 'a',
      placement: 'center',
      phone: { title: 'The page', description: 'A few words.' },
    },
    { id: 'b', title: 'B', description: 'b', targetId: 'b', phone: false },
    { id: 'c', title: 'C', description: 'about c', targetId: 'c' },
  ]

  beforeEach(() => {
    jest.clearAllMocks()
    window.localStorage.clear()
    width(375)
  })

  it('is a card with the short words, without the steps left out', () => {
    const tour = setup()
    act(() => tour.current!.startTour('train', phoneSteps, false))
    expect(trackTourStarted).toHaveBeenCalledWith('train', 2, false)
    const card = screen.getByTestId('phone-tour-card')
    expect(card.textContent).toContain('The page')
    expect(card.textContent).toContain('A few words.')
    expect(card.textContent).toContain('1 of 2')
    expect(screen.queryByText('Back')).toBeNull()

    fireEvent.click(screen.getByText('Next'))
    expect(screen.getByTestId('phone-tour-card').textContent).toContain(
      'about c',
    )
    fireEvent.click(screen.getByText('Back'))
    expect(screen.getByTestId('phone-tour-card').textContent).toContain(
      'A few words.',
    )
  })

  it('ends with its last button, and is not shown again', () => {
    const tour = setup()
    act(() => tour.current!.startTour('train', phoneSteps, false))
    fireEvent.click(screen.getByText('Next'))
    fireEvent.click(screen.getByText('Got it'))
    expect(screen.queryByTestId('phone-tour-card')).toBeNull()
    expect((trackTourEnded as jest.Mock).mock.calls).toEqual([
      ['train', 'finished', 2, 2],
    ])
    act(() => tour.current!.startTour('train', phoneSteps, false))
    expect(screen.queryByTestId('phone-tour-card')).toBeNull()
  })

  it('dims the page, and goes away on a tap there but not on a scroll', () => {
    const tour = setup()
    act(() => tour.current!.startTour('train', phoneSteps, false))
    const page = screen.getByTestId('phone-tour-dim')

    pointer('pointerdown', page, 100, 300)
    pointer('pointerup', page, 100, 180)
    expect(screen.getByTestId('phone-tour-card')).toBeTruthy()

    const card = screen.getByTestId('phone-tour-card')
    pointer('pointerdown', card, 100, 700)
    pointer('pointerup', card, 100, 700)
    expect(screen.getByTestId('phone-tour-card')).toBeTruthy()

    pointer('pointerdown', page, 100, 300)
    pointer('pointerup', page, 102, 301)
    expect(screen.queryByTestId('phone-tour-card')).toBeNull()
    expect(screen.queryByTestId('phone-tour-dim')).toBeNull()
    expect((trackTourEnded as jest.Mock).mock.calls).toEqual([
      ['train', 'skipped', 1, 2],
    ])
  })

  it('passes over a step whose subject is not on the page', () => {
    // The analysis tour stopped for good at a step whose panel had left the
    // page: no tooltip, and so no button to go on or to close it.
    const tour = setup(['a', 'c'])
    const all: TourStep[] = [
      phoneSteps[0],
      { id: 'b', title: 'B', description: 'about b', targetId: 'b' },
      phoneSteps[2],
      { id: 'd', title: 'D', description: 'about d', targetId: 'd' },
    ]
    act(() => tour.current!.startTour('analysis', all, false))
    fireEvent.click(screen.getByText('Next'))
    expect(screen.getByTestId('phone-tour-card').textContent).toContain(
      'about c',
    )
    fireEvent.click(screen.getByText('Next'))
    expect(screen.queryByTestId('phone-tour-card')).toBeNull()
    expect((trackTourEnded as jest.Mock).mock.calls).toEqual([
      ['analysis', 'finished', 3, 4],
    ])
  })

  it('points at the copy of a panel that is on screen', () => {
    const tour = { current: null as TourContextType | null }
    const Probe = () => {
      tour.current = useTour()
      return null
    }
    render(
      <TourProvider>
        <Probe />
        <div id="c" hidden data-testid="hidden-copy" />
        <div id="c" data-testid="shown-copy" />
      </TourProvider>,
    )
    const shown = screen.getByTestId('shown-copy')
    shown.getBoundingClientRect = () =>
      ({ top: 120, left: 8, width: 300, height: 90, bottom: 210 }) as DOMRect
    act(() => tour.current!.startTour('train', [phoneSteps[2]], false))
    const ring = screen.getByTestId('phone-tour-ring')
    expect(ring.style.top).toBe('120px')
    expect(ring.style.height).toBe('90px')
  })
})
