/*
 * The geometry of the win-chances chart: one 100% stack through the game.
 * The side at the top of the board wins from the top edge down, the side at
 * the bottom from the bottom edge up, and what is left between them is the
 * draw.
 */
import type { Wdl } from './feed'

/** The stretches of plies that have chances: [first, last], both included. */
export const chanceRuns = (points: (Wdl | null)[]) => {
  const runs: [number, number][] = []
  points.forEach((p, i) => {
    if (!p) return
    const open = runs[runs.length - 1]
    if (open && open[1] === i - 1) open[1] = i
    else runs.push([i, i])
  })
  return runs
}

export interface Bands {
  /** Black's win, from the top edge. */
  top: string
  /** White's win, from the bottom edge. */
  bottom: string
  /** The draw, between them. */
  draw: string
  /** The two edges of the draw, as lines. */
  topLine: string
  bottomLine: string
}

const n = (v: number) => v.toFixed(1)

/**
 * The chart's areas as SVG paths. `x` places a ply; the plot runs from
 * `start` (top) to `end` (bottom) in pixels. A lone ply with chances gets a
 * sliver, so it shows.
 */
export const chanceBands = (
  points: (Wdl | null)[],
  x: (ply: number) => number,
  start: number,
  end: number,
): Bands => {
  const h = end - start
  const yTop = (p: Wdl) => start + h * p[2]
  const yBottom = (p: Wdl) => end - h * p[0]
  const out: Bands = {
    top: '',
    bottom: '',
    draw: '',
    topLine: '',
    bottomLine: '',
  }
  chanceRuns(points).forEach(([a, b]) => {
    const at: { x: number; top: number; bottom: number }[] = []
    for (let i = a; i <= b; i++) {
      const p = points[i] as Wdl
      at.push({ x: x(i), top: yTop(p), bottom: yBottom(p) })
    }
    if (a === b) {
      const only = at[0]
      at.splice(0, 1, { ...only, x: only.x - 1 }, { ...only, x: only.x + 1 })
    }
    const first = at[0]
    const last = at[at.length - 1]
    const along = (key: 'top' | 'bottom', back = false) =>
      (back ? [...at].reverse() : at)
        .map((q) => `L${n(q.x)},${n(q[key])}`)
        .join('')
    out.top += `M${n(first.x)},${n(start)}${along('top')}L${n(last.x)},${n(start)}Z`
    out.bottom += `M${n(first.x)},${n(end)}${along('bottom')}L${n(last.x)},${n(end)}Z`
    out.draw += `M${along('top').slice(1)}${along('bottom', true)}Z`
    out.topLine += `M${along('top').slice(1)}`
    out.bottomLine += `M${along('bottom').slice(1)}`
  })
  return out
}

/** A line through the plies that have a value (0-1 from the bottom edge). */
export const scoreLine = (
  values: (number | null)[],
  x: (ply: number) => number,
  start: number,
  end: number,
) => {
  let d = ''
  let pen = false
  values.forEach((v, i) => {
    if (v == null) {
      pen = false
      return
    }
    d += `${pen ? 'L' : 'M'}${n(x(i))},${n(end - (end - start) * v)}`
    pen = true
  })
  return d
}

/** The move numbers to mark under a chart `width` pixels wide over `span` plies. */
export const moveTicks = (span: number, width: number, room = 46) => {
  const step =
    [1, 2, 5, 10, 15, 20, 25, 50, 100, 200].find(
      (m) => (width * 2 * m) / Math.max(1, span) >= room,
    ) ?? 500
  const ticks: number[] = []
  for (let move = step; move * 2 <= span; move += step) ticks.push(move)
  return ticks
}
