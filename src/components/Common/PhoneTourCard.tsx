import { useEffect, useLayoutEffect, useRef, useState } from 'react'

interface Props {
  title: string
  description: string
  /** Which step this is, from 0, and how many there are. */
  index: number
  count: number
  /** What the step is about, or null for a step about the whole page. */
  target: HTMLElement | null
  onNext: () => void
  onBack: () => void
  /** The close button, or a tap anywhere else on the page. */
  onClose: () => void
}

interface Box {
  top: number
  left: number
  width: number
  height: number
}

const TAP_SLOP_PX = 10
const TOP_MARGIN_PX = 72

/**
 * A tour's step on a phone: a card along the bottom of the screen, with the
 * rest of the page dimmed behind it and what the step describes left lit
 * inside a ring. A tap on the dimmed page puts the tour away and does nothing
 * else; the page can still be scrolled. The card sits under the board, not
 * over it: over the board, as the desktop's tooltip is, phones closed the
 * first step unread about half the time (48% of play tours, 52% of analysis
 * tours, Dec 2026).
 */
export const PhoneTourCard: React.FC<Props> = ({
  title,
  description,
  index,
  count,
  target,
  onNext,
  onBack,
  onClose,
}: Props) => {
  const card = useRef<HTMLDivElement>(null)
  const [ring, setRing] = useState<Box | null>(null)

  // Brings the step's subject into the part of the screen over the card, by
  // the least scrolling that does it: a step about what is on screen moves
  // nothing, and one just under the card moves the page by a line or two.
  useLayoutEffect(() => {
    if (!target) return
    const box = target.getBoundingClientRect()
    const floor = (card.current?.getBoundingClientRect().top ?? innerHeight) - 8
    const by =
      box.bottom > floor
        ? Math.min(box.bottom - floor, box.top - TOP_MARGIN_PX)
        : box.top < TOP_MARGIN_PX
          ? box.top - TOP_MARGIN_PX
          : 0
    if (Math.abs(by) > 1) {
      window.scrollTo({ top: window.scrollY + by, behavior: 'smooth' })
    }
  }, [target])

  // The ring follows its subject as the page scrolls or is resized.
  useEffect(() => {
    if (!target) {
      setRing(null)
      return
    }
    let frame = 0
    const place = () => {
      const box = target.getBoundingClientRect()
      setRing({
        top: box.top,
        left: box.left,
        width: box.width,
        height: box.height,
      })
    }
    const later = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(place)
    }
    place()
    window.addEventListener('scroll', later, { passive: true })
    window.addEventListener('resize', later)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', later)
      window.removeEventListener('resize', later)
    }
  }, [target])

  // A tap on the dimmed page (not a scroll, and not on the card) puts the
  // tour away.
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    let start: { x: number; y: number } | null = null
    const down = (event: PointerEvent) => {
      start = card.current?.contains(event.target as Node)
        ? null
        : { x: event.clientX, y: event.clientY }
    }
    const up = (event: PointerEvent) => {
      const from = start
      start = null
      if (
        from &&
        Math.hypot(event.clientX - from.x, event.clientY - from.y) < TAP_SLOP_PX
      ) {
        close.current()
      }
    }
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointerup', up, true)
    return () => {
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointerup', up, true)
    }
  }, [])

  const last = index === count - 1

  return (
    <>
      {/* Dims the page and takes its taps. With a ring, the ring's own
          shadow does the dimming, so its subject stays lit. */}
      <div
        aria-hidden
        data-testid="phone-tour-dim"
        className={`fixed inset-0 z-[33] ${ring ? '' : 'bg-black/60'}`}
      />
      {ring ? (
        <div
          aria-hidden
          data-testid="phone-tour-ring"
          className="pointer-events-none fixed z-[34] rounded-md shadow-[0_0_0_200vmax_rgba(0,0,0,0.6)] ring-2 ring-human-3"
          style={ring}
        />
      ) : null}
      <div
        ref={card}
        role="region"
        aria-label="Tour"
        data-testid="phone-tour-card"
        className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[35] flex flex-col gap-1.5 rounded-lg border border-white/20 bg-backdrop p-3 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-[15px] font-semibold text-white">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close the tour"
            className="-mr-2 -mt-2 flex h-9 w-9 shrink-0 touch-manipulation items-center justify-center text-white/55"
          >
            <span className="material-symbols-outlined !text-xl">close</span>
          </button>
        </div>
        <p className="text-[13px] leading-snug text-white/75">{description}</p>
        <div className="mt-1 flex items-center gap-2">
          {count > 1 ? (
            <span className="mr-auto text-xs tabular-nums text-white/45">
              {index + 1} of {count}
            </span>
          ) : (
            <span className="mr-auto" />
          )}
          {index > 0 ? (
            <button
              type="button"
              onClick={onBack}
              className="h-9 touch-manipulation rounded-md border border-glass-border px-3 text-sm font-medium text-white/75"
            >
              Back
            </button>
          ) : null}
          <button
            type="button"
            onClick={onNext}
            className="h-9 touch-manipulation rounded-md bg-human-4 px-4 text-sm font-semibold text-white active:bg-human-4/80"
          >
            {last ? 'Got it' : 'Next'}
          </button>
        </div>
      </div>
    </>
  )
}
