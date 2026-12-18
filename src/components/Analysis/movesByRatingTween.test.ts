import { RATINGS, buildLayout } from './movesByRatingLayout'
import { heightsOf, startHeights } from './movesByRatingTween'

const line = (key: string, at: number) => ({
  key,
  san: key,
  color: '#888888',
  values: RATINGS.map(() => at),
})
const layoutOf = (lines: ReturnType<typeof line>[]) =>
  buildLayout(lines, 1500, 400, 300, RATINGS)
const drawnOf = (lines: ReturnType<typeof line>[]) => {
  const layout = layoutOf(lines)
  return {
    order: layout.kept.map((l) => l.key),
    heights: heightsOf(layout),
  }
}

describe('startHeights', () => {
  it('starts a move that was already drawn where it was', () => {
    const before = drawnOf([line('e2e4', 50), line('d2d4', 30)])
    const next = layoutOf([line('e2e4', 20), line('g1f3', 40)])
    expect(startHeights(before, next).e2e4).toEqual(before.heights.e2e4)
  })

  it('gives a new move a line that is going away, most played first', () => {
    const before = drawnOf([
      line('e2e4', 50),
      line('d2d4', 30),
      line('c2c4', 10),
    ])
    const next = layoutOf([line('e7e5', 40), line('c7c5', 45)])
    const from = startHeights(before, next)
    expect(from.c7c5).toEqual(before.heights.e2e4)
    expect(from.e7e5).toEqual(before.heights.d2d4)
  })

  it('raises a move with no line to take over from the axis', () => {
    const before = drawnOf([line('e2e4', 50)])
    const next = layoutOf([line('e7e5', 40), line('c7c5', 45)])
    const from = startHeights(before, next)
    expect(from.c7c5).toEqual(before.heights.e2e4)
    expect(new Set(from.e7e5)).toEqual(new Set([next.y(0)]))
  })
})
