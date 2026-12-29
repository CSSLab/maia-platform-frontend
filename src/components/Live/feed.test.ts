import {
  LiveBoard,
  LiveEvent,
  boardMatches,
  currentRound,
  currentSection,
  expectedScore,
  feedElapsed,
  feedTime,
  formatClock,
  formatEval,
  formatNodes,
  formatShare,
  fullName,
  runningClocks,
  sortBoards,
  upsetChance,
  surname,
} from './feed'
import { fenPieces } from './MiniBoard'

const board = (over: Partial<LiveBoard>): LiveBoard => ({
  game_id: 'g',
  board: 1,
  white: { name: 'Nepomniachtchi, Ian', title: 'GM', rating: 2795 },
  black: { name: 'Carlsen, Magnus', title: 'GM', rating: 2887 },
  result: '*',
  status: 'live',
  ply: 20,
  fen: 'r2qr1k1/pp3ppp/n1pb1p2/8/3P2b1/P2BB3/1PP1NPPP/R2Q1RK1 w - - 5 11',
  clock_white_s: 186,
  clock_black_s: 147,
  tier: 'fast',
  heat: 0,
  flags: [],
  ...over,
})

const round = (id: string, status: 'upcoming' | 'live' | 'done') => ({
  id,
  name: id,
  number: null,
  status,
  boards: 0,
  live: 0,
  done: 0,
})

describe('the live feed, as the pages read it', () => {
  it('opens the round being played, else the last one played', () => {
    const section = (rounds: ReturnType<typeof round>[]) => ({
      id: 's',
      name: 'S',
      time_control: { base: 180, increment: 2 },
      rounds,
    })
    expect(
      currentRound(
        section([
          round('1', 'done'),
          round('2', 'live'),
          round('3', 'upcoming'),
        ]),
      )?.id,
    ).toBe('2')
    expect(
      currentRound(
        section([
          round('1', 'done'),
          round('2', 'done'),
          round('3', 'upcoming'),
        ]),
      )?.id,
    ).toBe('2')
    expect(currentRound(section([round('1', 'upcoming')]))?.id).toBe('1')
    // Between rounds: the next one as soon as it has its pairings.
    expect(
      currentRound(
        section([
          round('1', 'done'),
          { ...round('2', 'upcoming'), boards: 100 },
          round('3', 'upcoming'),
        ]),
      )?.id,
    ).toBe('2')
    expect(currentRound(section([]))).toBeUndefined()

    const event: LiveEvent = {
      event: 'e',
      name: 'E',
      sections: [
        { ...section([]), id: 'rapid' },
        { ...section([round('1', 'done')]), id: 'women' },
        { ...section([round('1', 'live')]), id: 'blitz' },
      ],
    }
    expect(currentSection(event)?.id).toBe('blitz')
    // With every round played: the last section.
    event.sections[2].rounds[0].status = 'done'
    expect(currentSection(event)?.id).toBe('blitz')
    expect(currentSection(null)).toBeUndefined()

    // Between days: the section that is over gives way to the one to come,
    // and a round being played anywhere comes before both.
    const days: LiveEvent = {
      event: 'e',
      name: 'E',
      sections: [
        { ...section([round('1', 'done')]), id: 'rapid' },
        { ...section([round('1', 'done')]), id: 'rapid-women' },
        { ...section([round('1', 'upcoming')]), id: 'blitz' },
        { ...section([round('1', 'upcoming')]), id: 'blitz-women' },
      ],
    }
    expect(currentSection(days)?.id).toBe('blitz')
    days.sections[2].rounds[0].status = 'done'
    expect(currentSection(days)?.id).toBe('blitz-women')
    days.sections[2].rounds[0].status = 'upcoming'
    days.sections[3].rounds[0].status = 'live'
    expect(currentSection(days)?.id).toBe('blitz-women')
  })

  it('sorts the boards as paired, or by how much is going on', () => {
    const boards = [
      board({ game_id: 'a', board: 3, heat: 10 }),
      board({ game_id: 'b', board: 1, heat: 5 }),
      board({ game_id: 'c', board: 2, heat: 90, status: 'done' }),
      board({ game_id: 'd', board: 4, heat: 60 }),
      board({ game_id: 'e', board: null, heat: 0, status: 'upcoming' }),
    ]
    expect(sortBoards(boards, 'board').map((b) => b.game_id)).toEqual([
      'b',
      'c',
      'a',
      'd',
      'e',
    ])
    // The games being played first, however lively a finished one was.
    expect(sortBoards(boards, 'heat').map((b) => b.game_id)).toEqual([
      'd',
      'a',
      'b',
      'c',
      'e',
    ])
    expect(boards[0].game_id).toBe('a')
  })

  it('sorts the boards by rating and by the chance of an upset', () => {
    const p = (rating: number | null) => ({ name: 'X', rating })
    const boards = [
      // White is the favourite; Maia gives Black 10%.
      board({
        game_id: 'a',
        board: 1,
        white: p(2800),
        black: p(2600),
        bar: [0.6, 0.3, 0.1],
      }),
      // Black is the favourite; Maia gives White 30%.
      board({
        game_id: 'b',
        board: 2,
        white: p(2500),
        black: p(2700),
        bar: [0.3, 0.3, 0.4],
      }),
      // Too close for a favourite.
      board({
        game_id: 'c',
        board: 3,
        white: p(2750),
        black: p(2740),
        bar: [0.4, 0.3, 0.3],
      }),
      // Over, and the lower-rated player won.
      board({
        game_id: 'd',
        board: 4,
        white: p(2400),
        black: p(2650),
        status: 'done',
        result: '1-0',
      }),
      board({ game_id: 'e', board: 5, white: p(null), black: p(2650) }),
    ]
    expect(boards.map(upsetChance)).toEqual([0.1, 0.3, null, 1, null])
    expect(sortBoards(boards, 'upset').map((b) => b.game_id)).toEqual([
      'd',
      'b',
      'a',
      'c',
      'e',
    ])
    expect(sortBoards(boards, 'rating').map((b) => b.game_id)).toEqual([
      'c',
      'a',
      'b',
      'd',
      'e',
    ])
  })

  it('finds a board by a name, a title or its number', () => {
    const b = board({ board: 12 })
    expect(boardMatches(b, '')).toBe(true)
    expect(boardMatches(b, ' carls ')).toBe(true)
    expect(boardMatches(b, 'GM nepo')).toBe(true)
    expect(boardMatches(b, 'caruana')).toBe(false)
    expect(boardMatches(b, '12')).toBe(true)
    expect(boardMatches(b, '1')).toBe(false)
  })

  it('writes names, clocks, evals, nodes and shares', () => {
    expect(fullName('Nepomniachtchi, Ian')).toBe('Ian Nepomniachtchi')
    expect(fullName('Praggnanandhaa R')).toBe('Praggnanandhaa R')
    expect(surname('Vachier-Lagrave, Maxime')).toBe('Vachier-Lagrave')
    expect(formatClock(186)).toBe('3:06')
    expect(formatClock(9.4)).toBe('0:09')
    expect(formatClock(3725)).toBe('1:02:05')
    expect(formatClock(-3)).toBe('0:00')
    expect(formatClock(null)).toBe('')
    expect(formatEval(34)).toBe('+0.3')
    expect(formatEval(-120)).toBe('-1.2')
    expect(formatEval(-3)).toBe('0.0')
    expect(formatEval(1540)).toBe('+15')
    expect(formatEval(30000, 3)).toBe('#3')
    expect(formatEval(-30000, -2)).toBe('#-2')
    expect(formatEval(null)).toBe('')
    expect(formatNodes(60000)).toBe('60k')
    expect(formatNodes(2000000)).toBe('2M')
    expect(formatNodes(1500000)).toBe('1.5M')
    expect(formatShare(0.584)).toBe('58%')
    expect(formatShare(0.003)).toBe('<1%')
    expect(formatShare(0)).toBe('0%')
    expect(formatShare(null)).toBe('')
    expect(expectedScore([0.3, 0.4, 0.3])).toBeCloseTo(0.5)
    expect(expectedScore(null)).toBeNull()
  })

  it("runs the mover's clock on from the feed's own time", () => {
    const moved = '2026-12-29T11:00:10Z'
    const asOf = Date.parse('2026-12-29T11:00:14Z')
    // Fetched 4 s after the move by the feed's clock; 3 s ago by ours.
    const elapsed = feedElapsed(moved, asOf, 1_000_000, 1_003_000)
    expect(elapsed).toBe(7)
    expect(runningClocks(board({}), elapsed)).toEqual({
      white: 179,
      black: 147,
    })
    // Black to move.
    const black = board({ fen: '8/8/8/8/8/8/8/8 b - - 0 1' })
    expect(runningClocks(black, 200)).toEqual({ white: 186, black: 0 })
    // A finished game's clocks stand, and so do they before the first move.
    expect(runningClocks(board({ status: 'done' }), 50).white).toBe(186)
    expect(runningClocks(board({ ply: 0 }), 50).white).toBe(186)
    // A reader's clock that is off doesn't run a clock backwards.
    expect(feedElapsed(moved, asOf - 60_000, 1_000_000, 999_000)).toBe(0)
    expect(feedElapsed(null, asOf, 1_000_000, 1_002_000)).toBe(2)
  })

  it("takes the feed's time from the API, else the file, else ours", () => {
    expect(feedTime(5, '2026-12-29T11:00:14Z', 9)).toBe(5)
    expect(feedTime(null, '2026-12-29T11:00:14Z', 9)).toBe(
      Date.parse('2026-12-29T11:00:14Z'),
    )
    expect(feedTime(null, undefined, 9)).toBe(9)
  })

  it('reads the pieces of a position for the small boards', () => {
    const start = fenPieces(
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    )
    expect(start).toHaveLength(32)
    expect(start[0]).toEqual({ file: 0, rank: 0, asset: 'black rook' })
    expect(start[31]).toEqual({ file: 7, rank: 7, asset: 'white rook' })
    expect(fenPieces('8/8/4k3/8/2P5/8/8/6K1 b - - 0 1')).toEqual([
      { file: 4, rank: 2, asset: 'black king' },
      { file: 2, rank: 4, asset: 'white pawn' },
      { file: 6, rank: 7, asset: 'white king' },
    ])
    expect(fenPieces('')).toEqual([])
  })
})
