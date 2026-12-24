import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useMemo,
  useEffect,
  useRef,
} from 'react'
import { trackTourEnded, trackTourStarted } from 'src/lib/analytics'
import { whenPageCloses } from 'src/lib/posthogClient'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/router'
import type { Step } from 'react-joyride'
import { PhoneTourCard } from 'src/components/Common/PhoneTourCard'

// react-joyride and its popper (~30 kB gzip) load only when a tour starts.
const Joyride = dynamic(() => import('react-joyride'), { ssr: false })

export interface TourStep {
  id: string
  title: string
  description: string
  targetId: string
  /**
   * 'center': in the middle of the screen, over the whole page, without
   * scrolling (for a step about the page as a whole).
   */
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'center'
  offset?: { x: number; y: number }
  /**
   * The step on a phone, in the few words its card has room for. `false`
   * leaves the step out there.
   */
  phone?: { title?: string; description: string } | false
}

/** Narrower than this, a tour is shown as a phone's card (PhoneTourCard). */
const PHONE_TOUR_MAX_PX = 768

/**
 * What a step points at: the element with its id that is on screen. A page
 * can hold the id twice, once in a layout that is hidden.
 */
export const tourTarget = (id: string): HTMLElement | null => {
  for (const element of document.querySelectorAll<HTMLElement>(
    `[id="${id}"]`,
  )) {
    if (element.getClientRects().length > 0) return element
  }
  return null
}

/** A step about the whole page, or one whose subject is on the page. */
const canShow = (step: TourStep) =>
  step.placement === 'center' || tourTarget(step.targetId) !== null

/** The tours this browser has been through, as kept between visits. */
const storedTours = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem('maia-completed-tours') || '[]')
  } catch {
    return []
  }
}

/** How long a page has to draw what its tour begins with. */
const START_WAIT_MS = 20_000
const START_POLL_MS = 500

/** A tour's steps as a phone shows them. */
const forPhone = (steps: TourStep[]): TourStep[] =>
  steps.flatMap((step) =>
    step.phone === false
      ? []
      : step.phone
        ? [
            {
              ...step,
              title: step.phone.title ?? step.title,
              description: step.phone.description,
            },
          ]
        : [step],
  )

export interface TourState {
  isActive: boolean
  currentStep: number
  steps: TourStep[]
  completedTours: string[]
  currentTourId?: string
  ready: boolean
  /** Shown as a phone's card, not as tooltips over the page. */
  phone?: boolean
}

export interface TourContextType {
  tourState: TourState
  startTour: (tourId: string, steps: TourStep[], forceRestart?: boolean) => void
  nextStep: () => void
  prevStep: () => void
  endTour: () => void
  skipTour: () => void
  isStepActive: (stepId: string) => boolean
  getCurrentStep: () => TourStep | null
  hasCompletedTour: (tourId: string) => boolean
}

const TourContext = createContext<TourContextType | undefined>(undefined)

export const useTour = () => {
  const context = useContext(TourContext)
  if (!context) {
    throw new Error('useTour must be used within a TourProvider')
  }
  return context
}

interface TourProviderProps {
  children: React.ReactNode
}

export const TourProvider: React.FC<TourProviderProps> = ({ children }) => {
  const [isClient, setIsClient] = useState(false)
  const [isDownloadModalVisible, setIsDownloadModalVisible] = useState(false)
  const [modalJustHidden, setModalJustHidden] = useState(false)
  const [tourState, setTourState] = useState<TourState>({
    isActive: false,
    currentStep: 0,
    steps: [],
    completedTours: [],
    currentTourId: undefined,
    ready: false,
  })

  // The running tour as last drawn, for reporting how it ends.
  const tourNow = useRef(tourState)
  tourNow.current = tourState
  const reportEnd = useCallback((outcome: 'finished' | 'skipped' | 'left') => {
    const { isActive, currentTourId, currentStep, steps } = tourNow.current
    if (!isActive || !currentTourId) return
    trackTourEnded(currentTourId, outcome, currentStep + 1, steps.length)
    // Reported once, though the state ending it is drawn later.
    tourNow.current = { ...tourNow.current, isActive: false }
  }, [])
  useEffect(() => whenPageCloses(() => reportEnd('left')), [reportEnd])

  // On a phone the tour scrolls the page to each step's subject. When it
  // ends, the page goes back to where it was when the tour began: left at
  // the last step, a game's board was off the top of the screen.
  const scrollBeforeTour = useRef<number | null>(null)
  const restoreScroll = useCallback(() => {
    const top = scrollBeforeTour.current
    scrollBeforeTour.current = null
    if (top === null || window.innerWidth >= PHONE_TOUR_MAX_PX) return
    if (Math.abs(window.scrollY - top) < 2) return
    // After the tour's own last scroll, and the tooltip being taken away.
    setTimeout(() => window.scrollTo({ top, behavior: 'smooth' }), 100)
  }, [])

  // A tour belongs to the page it began on. Left for another page (the
  // browser's back button, say), it ends there, and is offered again on the
  // next visit: its last step was not reached. The page arrived at may have
  // begun a tour of its own by then, which stays.
  const route = useRouter()?.pathname
  const routeNow = useRef(route)
  routeNow.current = route
  const tourPage = useRef<{ id?: string; route?: string } | null>(null)
  useEffect(() => {
    const id = tourState.currentTourId
    if (!tourState.isActive) {
      tourPage.current = null
    } else if (!tourPage.current || tourPage.current.id !== id) {
      tourPage.current = { id, route }
    } else if (tourPage.current.route !== route) {
      reportEnd('left')
      scrollBeforeTour.current = null
      setTourState((prev) =>
        prev.currentTourId === id
          ? {
              ...prev,
              isActive: false,
              currentStep: 0,
              steps: [],
              currentTourId: undefined,
            }
          : prev,
      )
    }
  }, [route, tourState.isActive, tourState.currentTourId, reportEnd])

  // Mark as client-side after hydration
  useEffect(() => {
    setIsClient(true)
  }, [])

  // Load completed tours from localStorage after hydration
  useEffect(() => {
    if (isClient) {
      const completedTours = storedTours()

      setTourState((prev) => ({
        ...prev,
        completedTours,
        ready: true,
      }))
    }
  }, [isClient])

  const modalSeen = useRef(false)
  // Monitor download modal visibility while a tour runs (it only decides
  // whether the tour shows). The observer scans the page on every DOM change,
  // which on the analysis page means every engine update.
  useEffect(() => {
    if (!isClient || !tourState.isActive) return

    const checkModal = () => {
      const modalVisible = !!document.querySelector(
        '[data-testid="download-modal"]',
      )
      // Nothing to redraw for the page's other changes.
      if (modalVisible === modalSeen.current) return
      if (!modalVisible) {
        // Modal just became hidden, add a short delay
        setModalJustHidden(true)
        setTimeout(() => {
          setModalJustHidden(false)
        }, 500)
      }
      modalSeen.current = modalVisible
      setIsDownloadModalVisible(modalVisible)
    }

    // Check immediately
    checkModal()

    // Set up an observer to watch for DOM changes
    const observer = new MutationObserver(checkModal)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
    })

    return () => observer.disconnect()
  }, [isClient, tourState.isActive])

  const [joyrideSteps, setJoyrideSteps] = useState<Step[]>([])

  // Custom Tooltip Component with handlers passed via props
  const CustomTooltip = ({
    step,
    tooltipProps,
    isLastStep,
    index,
    size,
  }: {
    step: { content: unknown }
    tooltipProps: React.HTMLAttributes<HTMLDivElement>
    isLastStep: boolean
    index: number
    size: number
  }) => {
    // step.content contains our TourStep object with title and description
    const tourStep = step.content as TourStep
    // The last step that will be shown: later ones may have no subject on
    // this page, and are passed over.
    const last =
      isLastStep ||
      !tourState.steps.some(
        (later, at) => at > tourState.currentStep && canShow(later),
      )

    return (
      <div
        {...tooltipProps}
        className="w-[320px] max-w-[calc(100vw-32px)] overflow-hidden rounded-xl border-2 border-glass-border bg-backdrop/95 shadow-xl backdrop-blur-xl"
        style={{
          fontFamily: 'inherit',
        }}
      >
        {/* Header */}
        <div className="bg-white/5/60 flex items-center justify-between border-b border-glass-border p-3 backdrop-blur sm:p-4">
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="flex h-6 w-6 items-center justify-center rounded-full border border-white/20 bg-human-4 sm:h-8 sm:w-8">
              <span className="text-xs font-bold text-white sm:text-sm">
                {index + 1}
              </span>
            </div>
            <h3 className="text-base font-semibold text-white sm:text-lg">
              {tourStep.title}
            </h3>
          </div>
          <button
            onClick={() => skipTour()}
            className="bg-white/5/70 flex h-8 w-8 items-center justify-center rounded-full border border-glass-border p-1 text-white/70 transition-colors hover:border-white/20 hover:bg-white/10 hover:text-white"
            title="Skip tour"
          >
            <span className="material-symbols-outlined text-lg sm:text-xl">
              close
            </span>
          </button>
        </div>

        {/* Content */}
        <div className="bg-white/5/40 p-3 sm:p-4">
          <p className="text-xs leading-relaxed text-white/80 sm:text-sm">
            {tourStep.description}
          </p>
        </div>

        {/* Footer */}
        <div className="bg-white/5/60 flex items-center justify-between border-t border-glass-border p-3 backdrop-blur sm:p-4">
          <div className="flex items-center gap-1">
            {Array.from({ length: size }).map((_, idx) => (
              <div
                key={idx}
                className={`h-1.5 w-1.5 rounded-full sm:h-2 sm:w-2 ${
                  idx === index
                    ? 'bg-human-4'
                    : idx < index
                      ? 'bg-human-4/60'
                      : 'bg-white/20'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-1 sm:gap-2">
            <button
              onClick={handlePrevious}
              disabled={tourState.currentStep === 0}
              className="bg-white/5/60 flex items-center gap-1 rounded border border-glass-border px-2 py-1 text-xs text-white/75 backdrop-blur transition-colors hover:border-white/20 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:border-white/5 disabled:bg-white/5 disabled:text-white/40 sm:px-3 sm:text-sm"
            >
              <span className="material-symbols-outlined text-xs sm:text-sm">
                arrow_back
              </span>
              <span className="hidden sm:inline">Previous</span>
            </button>

            <button
              onClick={handleNext}
              className="flex items-center gap-1 rounded bg-human-4 px-2 py-1 text-xs text-white transition-colors hover:bg-human-4/80 sm:px-3 sm:text-sm"
            >
              {last ? 'Finish' : 'Next'}
              {!last && (
                <span className="material-symbols-outlined text-xs sm:text-sm">
                  arrow_forward
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Convert TourStep[] to Joyride Step[]
  const convertToJoyrideSteps = useCallback((steps: TourStep[]): Step[] => {
    return steps.map((step) => ({
      // The element itself, as the id's first holder may be a hidden one.
      target:
        step.placement === 'center'
          ? 'body'
          : (tourTarget(step.targetId) ?? `#${step.targetId}`),
      content: step as unknown as React.ReactNode, // Custom tooltip component handles this
      placement: step.placement || 'bottom',
      disableBeacon: true,
      hideCloseButton: true,
      showSkipButton: false,
      offset: step.offset?.x || step.offset?.y ? step.offset.x || 0 : 10,
    }))
  }, [])

  // Helper function to actually start the tour
  const doStartTour = useCallback(
    (tourId: string, allSteps: TourStep[], manual: boolean) => {
      const phone = window.innerWidth < PHONE_TOUR_MAX_PX
      const steps = phone ? forPhone(allSteps) : allSteps
      // From the first step whose subject is on the page.
      const first = steps.findIndex(canShow)
      if (first < 0) return
      trackTourStarted(tourId, steps.length, manual)
      scrollBeforeTour.current = window.scrollY
      // Running from now, for a second ask before the state is drawn.
      tourNow.current = {
        ...tourNow.current,
        isActive: true,
        currentTourId: tourId,
        currentStep: first,
        steps,
      }
      setTourState((prevState) => ({
        isActive: true,
        currentStep: first,
        steps,
        completedTours: [
          ...new Set([...prevState.completedTours, ...storedTours()]),
        ],
        currentTourId: tourId,
        ready: prevState.ready,
        phone,
      }))
    },
    [],
  )

  // A page's own start, asked for as the page mounts, waits here for the
  // page to draw what the tour begins with.
  const waiting = useRef<ReturnType<typeof setInterval> | null>(null)
  const stopWaiting = useCallback(() => {
    if (waiting.current) clearInterval(waiting.current)
    waiting.current = null
  }, [])
  useEffect(() => stopWaiting, [stopWaiting])

  /**
   * Starts a tour. A page's own start (not forced) is for a tour not yet
   * seen, and may be asked for at any time from the page's first effect on:
   * before this provider's own effects have run, and before the page has
   * drawn its content, which is waited for while the page stays open. Asked
   * for only once this provider was `ready`, as the play page and the drill
   * setup did not, a start was dropped on every direct load of the page.
   */
  const startTour = useCallback(
    (tourId: string, steps: TourStep[], forceRestart = false) => {
      if (typeof window === 'undefined') return
      stopWaiting()
      if (forceRestart) {
        doStartTour(tourId, steps, true)
        return
      }

      // True once there is nothing left to wait for.
      const begin = () => {
        const { completedTours, isActive, currentTourId } = tourNow.current
        if (completedTours.includes(tourId) || storedTours().includes(tourId)) {
          return true
        }
        if (isActive && currentTourId === tourId) return true
        if (steps.length > 0 && !document.getElementById(steps[0].targetId)) {
          return false
        }
        doStartTour(tourId, steps, false)
        return true
      }
      if (begin()) return

      const from = routeNow.current
      const until = Date.now() + START_WAIT_MS
      waiting.current = setInterval(() => {
        if (routeNow.current !== from || Date.now() > until || begin()) {
          stopWaiting()
        }
      }, START_POLL_MS)
    },
    [doStartTour, stopWaiting],
  )

  const nextStep = useCallback(() => {
    setTourState((prev) => {
      if (prev.currentStep < prev.steps.length - 1) {
        return {
          ...prev,
          currentStep: prev.currentStep + 1,
        }
      }
      return prev
    })
  }, [])

  const prevStep = useCallback(() => {
    setTourState((prev) => {
      if (prev.currentStep > 0) {
        return {
          ...prev,
          currentStep: prev.currentStep - 1,
        }
      }
      return prev
    })
  }, [])

  const endTour = useCallback(() => {
    reportEnd('finished')
    restoreScroll()
    setTourState((prev) => {
      const currentTourId = prev.currentTourId || 'analysis'

      const completedTours = prev.completedTours.includes(currentTourId)
        ? prev.completedTours
        : [...prev.completedTours, currentTourId]

      if (isClient) {
        localStorage.setItem(
          'maia-completed-tours',
          JSON.stringify(completedTours),
        )
      }

      return {
        ...prev,
        isActive: false,
        currentStep: 0,
        steps: [],
        completedTours,
        currentTourId: undefined,
      }
    })
  }, [isClient, reportEnd, restoreScroll])

  const skipTour = useCallback(() => {
    reportEnd('skipped')
    restoreScroll()
    setTourState((prev) => {
      const currentTourId = prev.currentTourId || 'analysis'

      const completedTours = prev.completedTours.includes(currentTourId)
        ? prev.completedTours
        : [...prev.completedTours, currentTourId]

      if (isClient) {
        localStorage.setItem(
          'maia-completed-tours',
          JSON.stringify(completedTours),
        )
      }

      return {
        ...prev,
        isActive: false,
        currentStep: 0,
        steps: [],
        completedTours,
        currentTourId: undefined,
      }
    })
  }, [isClient, reportEnd, restoreScroll])

  const isStepActive = useCallback(
    (stepId: string) => {
      return (
        tourState.isActive &&
        tourState.steps[tourState.currentStep]?.id === stepId
      )
    },
    [tourState.isActive, tourState.currentStep, tourState.steps],
  )

  const getCurrentStep = useCallback(() => {
    if (
      !tourState.isActive ||
      tourState.currentStep >= tourState.steps.length
    ) {
      return null
    }
    return tourState.steps[tourState.currentStep]
  }, [tourState.isActive, tourState.currentStep, tourState.steps])

  const hasCompletedTour = useCallback(
    (tourId: string) => {
      return tourState.completedTours.includes(tourId)
    },
    [tourState.completedTours],
  )

  // The Next and Previous buttons pass over a step whose subject is not on
  // the page: shown anyway it had no tooltip, and so no way on or out (the
  // analysis tour stopped at its Move Map step for everyone who reached it,
  // after the Move Map left that page).
  const handleNext = useCallback(() => {
    const { steps, currentStep } = tourNow.current
    const next = steps.findIndex(
      (step, index) => index > currentStep && canShow(step),
    )
    if (next < 0) {
      endTour()
    } else {
      setTourState((prev) => ({ ...prev, currentStep: next }))
    }
  }, [endTour])

  const handlePrevious = useCallback(() => {
    const { steps, currentStep } = tourNow.current
    for (let index = currentStep - 1; index >= 0; index--) {
      if (canShow(steps[index])) {
        setTourState((prev) => ({ ...prev, currentStep: index }))
        return
      }
    }
  }, [])

  // Update Joyride steps when tour state changes. Each step's subject is
  // looked up again as its turn comes: it may not have been drawn before.
  useEffect(() => {
    if (tourState.isActive && !tourState.phone && tourState.steps.length > 0) {
      const steps = convertToJoyrideSteps(tourState.steps)
      setJoyrideSteps(steps)
    } else {
      setJoyrideSteps([])
    }
  }, [
    tourState.isActive,
    tourState.phone,
    tourState.steps,
    tourState.currentStep,
    convertToJoyrideSteps,
  ])

  // Disable keyboard navigation for tours
  useEffect(() => {
    if (!tourState.isActive) return

    const handleKeyDown = (event: KeyboardEvent) => {
      // Prevent arrow keys and escape from affecting tour
      if (
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight' ||
        event.key === 'Escape'
      ) {
        event.preventDefault()
        event.stopPropagation()
      }
    }

    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [tourState.isActive])

  // Handle Joyride callback
  const handleJoyrideCallback = useCallback(
    (data: {
      status: string
      type: string
      action?: string
      index?: number
    }) => {
      const { status, type } = data

      // The step's subject left the page while its tooltip was up.
      if (type === 'error:target_not_found') {
        handleNext()
        return
      }

      // react-joyride's STATUS.FINISHED and STATUS.SKIPPED
      if (status === 'skipped') {
        skipTour()
      } else if (status === 'finished') {
        endTour()
      }
    },
    [endTour, skipTour, handleNext],
  )

  const contextValue: TourContextType = useMemo(
    () => ({
      tourState,
      startTour,
      nextStep,
      prevStep,
      endTour,
      skipTour,
      isStepActive,
      getCurrentStep,
      hasCompletedTour,
    }),
    [
      tourState,
      startTour,
      nextStep,
      prevStep,
      endTour,
      skipTour,
      isStepActive,
      getCurrentStep,
      hasCompletedTour,
    ],
  )

  // Not over the prompt that asks for the model, nor right as it goes.
  const shouldShowTour = useMemo(() => {
    if (!isClient || !tourState.isActive) return false
    return !isDownloadModalVisible && !modalJustHidden
  }, [isClient, tourState.isActive, isDownloadModalVisible, modalJustHidden])
  const shouldShowJoyride = shouldShowTour && !tourState.phone
  const phoneStep =
    shouldShowTour && tourState.phone
      ? tourState.steps[tourState.currentStep]
      : undefined

  return (
    <TourContext.Provider value={contextValue}>
      {children}
      {phoneStep ? (
        <PhoneTourCard
          key={phoneStep.id}
          title={phoneStep.title}
          description={phoneStep.description}
          index={tourState.currentStep}
          count={tourState.steps.length}
          target={
            phoneStep.placement === 'center'
              ? null
              : tourTarget(phoneStep.targetId)
          }
          onNext={handleNext}
          onBack={handlePrevious}
          onClose={skipTour}
        />
      ) : null}
      {shouldShowJoyride && (
        <Joyride
          run={tourState.isActive}
          steps={joyrideSteps}
          stepIndex={tourState.currentStep}
          callback={handleJoyrideCallback}
          continuous={false}
          showProgress={false}
          showSkipButton={false}
          disableCloseOnEsc={true}
          disableScrollParentFix={true}
          scrollToFirstStep
          scrollOffset={100}
          disableScrolling={false}
          disableOverlayClose={true}
          hideBackButton={true}
          hideCloseButton={true}
          tooltipComponent={CustomTooltip}
          styles={{
            options: {
              arrowColor: 'rgb(38, 36, 45)', // background-1 to match tooltip
              backgroundColor: 'rgb(38, 36, 45)', // background-1 to match tooltip
              overlayColor: 'rgba(0, 0, 0, 0.5)',
              spotlightShadow: '0 0 15px rgba(159, 79, 68, 0.3)',
              zIndex: 30,
            },
            spotlight: {
              borderRadius: '4px',
            },
            tooltip: {
              backgroundColor: 'rgb(38, 36, 45)', // background-1 to match our custom component
              color: 'rgb(235, 235, 235)', // primary text
            },
          }}
          locale={{
            back: 'Previous',
            close: 'Close',
            last: 'Finish',
            next: 'Next',
            skip: 'Skip',
          }}
          floaterProps={{
            disableAnimation: false,
            styles: {
              floater: {
                filter: 'none',
              },
              arrow: {
                spread: 8,
                length: 8,
                color: 'rgb(38, 36, 45)', // background-1 to match tooltip
              },
            },
          }}
        />
      )}
    </TourContext.Provider>
  )
}
