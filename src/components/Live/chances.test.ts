import { chanceBands, chanceRuns, moveTicks, scoreLine } from './chances'
import type { LivePly, Wdl } from './feed'
import { summarise } from './summary'

const x = (ply: number) => ply * 10

describe('chanceRuns', () => {
  it('finds the stretches of plies that have chances', () => {
    const w: Wdl = [0.3, 0.4, 0.3]
    expect(chanceRuns([w, w, null, w, null, null, w, w, w])).toEqual([
      [0, 1],
      [3, 3],
      [6, 8],
    ])
    expect(chanceRuns([null, null])).toEqual([])
  })
})

describe('chanceBands', () => {
  it("draws Black's win from the top, White's from the bottom", () => {
    const bands = chanceBands(
      [
        [0.5, 0.25, 0.25],
        [0.2, 0.2, 0.6],
      ],
      x,
      0,
      100,
    )
    // Black: down to 25 then 60 from the top edge.
    expect(bands.top).toBe('M0.0,0.0L0.0,25.0L10.0,60.0L10.0,0.0Z')
    // White: up to 50 then 80 (100 less 20) from the bottom edge.
    expect(bands.bottom).toBe('M0.0,100.0L0.0,50.0L10.0,80.0L10.0,100.0Z')
    // The draw lies between the two.
    expect(bands.draw).toBe('M0.0,25.0L10.0,60.0L10.0,80.0L0.0,50.0Z')
    expect(bands.topLine).toBe('M0.0,25.0L10.0,60.0')
    expect(bands.bottomLine).toBe('M0.0,50.0L10.0,80.0')
  })

  it('breaks at plies without chances and shows a lone one', () => {
    const w: Wdl = [0.5, 0, 0.5]
    const bands = chanceBands([w, null, w, w], x, 0, 100)
    expect(bands.top.match(/M/g)).toHaveLength(2)
    // The lone ply at 0 is a sliver a pixel either side.
    expect(bands.top.startsWith('M-1.0,0.0L-1.0,50.0L1.0,50.0L1.0,0.0Z')).toBe(
      true,
    )
    expect(chanceBands([null], x, 0, 100).top).toBe('')
  })
})

describe('scoreLine', () => {
  it('lifts the pen over plies without a value', () => {
    expect(scoreLine([0.5, 1, null, 0], x, 0, 100)).toBe(
      'M0.0,50.0L10.0,0.0M30.0,100.0',
    )
  })
})

describe('moveTicks', () => {
  it('spaces the move numbers to the room there is', () => {
    expect(moveTicks(80, 560)).toEqual([5, 10, 15, 20, 25, 30, 35, 40])
    expect(moveTicks(80, 280)).toEqual([10, 20, 30, 40])
    expect(moveTicks(10, 560)).toEqual([1, 2, 3, 4, 5])
    expect(moveTicks(0, 560)).toEqual([])
  })
})

describe('summarise', () => {
  const ply = (
    n: number,
    san: string,
    p: number,
    rank: number,
    grade: string | null = null,
    loss = 0,
  ) =>
    [
      n,
      {
        ply: n,
        fen: 'x',
        played: { san, uci: 'a1a2', p_elite: p, rank_elite: rank },
        grade,
        wp_loss: loss,
      } as unknown as LivePly,
    ] as [number, LivePly]

  it('counts what Maia called and picks the moves to look at', () => {
    const plies = new Map<number, LivePly>([
      [0, { ply: 0, fen: 'x' } as unknown as LivePly],
      ply(1, 'e4', 0.6, 1),
      ply(2, 'c5', 0.3, 2),
      ply(3, 'Nf3', 0.7, 1),
      ply(4, 'g5', 0.01, 9, '??', 0.31),
      ply(5, 'Ke2', 0.02, 6, '?', 0.12),
      ply(6, 'd6', 0.5, 1),
    ])
    const sum = summarise(plies, 6)
    expect(sum.white).toEqual({ moves: 3, first: 2, top3: 2 })
    expect(sum.black).toEqual({ moves: 3, first: 1, top3: 2 })
    expect(sum.surprises.map((m) => m.san)).toEqual(['g5', 'Ke2', 'c5'])
    expect(sum.errors.map((m) => [m.san, m.side])).toEqual([
      ['g5', 'black'],
      ['Ke2', 'white'],
    ])
  })

  it('copes with a game that has no moves yet', () => {
    const sum = summarise(new Map(), -1)
    expect(sum.white.moves).toBe(0)
    expect(sum.surprises).toEqual([])
    expect(sum.errors).toEqual([])
  })
})
