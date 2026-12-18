import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Layout } from './movesByRatingLayout'

/** Each drawn move's line as pixel heights, one for every rating. */
export type Heights = Record<string, number[]>

/** As long as the chart's lines took to change before it was redrawn. */
export const TWEEN_MS = 300

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3)

export const heightsOf = (layout: Layout): Heights =>
  Object.fromEntries(layout.kept.map((l) => [l.key, l.values.map(layout.y)]))

/**
 * Where each line of a new layout starts from. A move that was already drawn
 * starts where it was; any other takes over a line that is going away, in the
 * chart's order (most played first), so the old position's lines bend into the
 * new one's; and one with no line to take over rises from the axis.
 */
export const startHeights = (
  before: { order: string[]; heights: Heights },
  layout: Layout,
): Heights => {
  const to = heightsOf(layout)
  const leaving = before.order.filter((key) => !to[key])
  const floor = layout.y(0)
  return Object.fromEntries(
    layout.kept.map((l) => {
      const from =
        before.heights[l.key] ?? before.heights[leaving.shift() ?? '']
      return [
        l.key,
        from?.length === to[l.key].length ? from : to[l.key].map(() => floor),
      ]
    }),
  )
}

const moved = (from: Heights, to: Heights) =>
  Object.keys(to).some((key) =>
    to[key].some((v, i) => Math.abs(v - from[key][i]) > 0.5),
  )

/** The lines as drawn: the same again for a layout that only recolours them. */
const drawingOf = (layout: Layout, to: Heights) =>
  `${layout.width}x${layout.height}|` +
  layout.kept
    .map((l) => `${l.key}:${to[l.key].map((v) => v.toFixed(1)).join(',')}`)
    .join('|')

interface Tween {
  drawing: string
  from: Heights
  /** 0 to 1 over TWEEN_MS. */
  t: number
  /** The moves changed, not only their lines: their names fade in. */
  renamed: boolean
}

/**
 * The heights to draw the layout's lines at: for TWEEN_MS after the lines
 * change (a new position, another rating, another set of moves) they move from
 * where they were drawn to where they belong, so stepping through a game the
 * chart flows from one position's moves to the next. `settled` goes 0 to 1
 * with it, for what is only right once the lines have arrived (the names of
 * new moves). A resized chart, a hidden page and a visitor who asked for
 * reduced motion get the new lines at once.
 *
 * A new position's numbers come in passes (every fourth rating, every second,
 * then all, within a third of a second) and Stockfish recolours its moves
 * several times a second: neither starts the lines over. A pass for the same
 * moves moves where they are heading, and a recolouring is the same drawing.
 */
export const useTweenedHeights = (layout: Layout | null) => {
  const drawn = useRef<{
    width: number
    height: number
    last: number
    order: string[]
    heights: Heights
  } | null>(null)
  const under = useRef<{
    moves: string
    from: Heights
    began: number
    renamed: boolean
  } | null>(null)
  const [tween, setTween] = useState<Tween | null>(null)

  const to = useMemo(() => (layout ? heightsOf(layout) : null), [layout])
  const drawing = layout && to ? drawingOf(layout, to) : ''

  useLayoutEffect(() => {
    const before = drawn.current
    if (
      !layout ||
      !to ||
      !before ||
      before.width !== layout.width ||
      before.height !== layout.height ||
      before.last !== layout.last ||
      document.hidden ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      under.current = null
      return
    }
    const moves = layout.kept.map((l) => l.key).join(' ')
    if (under.current?.moves !== moves) {
      const from = startHeights(before, layout)
      under.current = moved(from, to)
        ? {
            moves,
            from,
            began: performance.now(),
            renamed: before.order.join(' ') !== moves,
          }
        : null
    }
    const { from, began, renamed } = under.current ?? {}
    if (!from || began === undefined) return

    let frame = 0
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - began) / TWEEN_MS))
      setTween({ drawing, from, t, renamed: !!renamed })
      if (t < 1) frame = requestAnimationFrame(step)
      else under.current = null
    }
    // Drawn before the browser paints: the new lines are never shown in place
    // and then pulled back to where the old ones were.
    step(performance.now())
    return () => cancelAnimationFrame(frame)
  }, [drawing])

  const active = tween && tween.drawing === drawing ? tween : null
  const heights = useMemo(() => {
    if (!to) return {}
    if (!active || active.t >= 1) return to
    const e = easeOut(active.t)
    return Object.fromEntries(
      Object.entries(to).map(([key, ys]) => [
        key,
        ys.map((v, i) => active.from[key][i] + (v - active.from[key][i]) * e),
      ]),
    )
  }, [drawing, active])

  // After the effect above, which reads what was drawn before this render.
  useLayoutEffect(() => {
    if (layout) {
      drawn.current = {
        width: layout.width,
        height: layout.height,
        last: layout.last,
        order: layout.kept.map((l) => l.key),
        heights,
      }
    }
  })

  return {
    heights,
    settled: active?.renamed
      ? Math.min(1, Math.max(0, (active.t - 0.4) / 0.6))
      : 1,
  }
}
