import { act, renderHook } from '@testing-library/react'
import { PlayGameConfig } from 'src/types'
import { usePlayController } from './usePlayController'

jest.mock('src/lib/analytics', () => ({
  trackPlayGameStarted: jest.fn(),
  trackPlayGameFirstMoves: jest.fn(),
  trackPlayGameEnded: jest.fn(),
}))

const config = (overrides: Partial<PlayGameConfig> = {}): PlayGameConfig => ({
  player: 'white',
  timeControl: '5+0',
  maiaVersion: 'maia_kdd_1500',
  playType: 'againstMaia',
  isBrain: false,
  sampleMoves: true,
  ...overrides,
})

const play = (
  result: { current: ReturnType<typeof usePlayController> },
  moves: string[],
) => {
  for (const move of moves) {
    act(() => result.current.addMoveWithTime(move, 0))
  }
}

// Takebacks and extra time are asked of the server (useVsMaiaController);
// this controller says whether each can be asked for.
describe('usePlayController practice games', () => {
  it('offers a takeback once the player has moved', () => {
    const { result } = renderHook(() =>
      usePlayController('game', config({ practice: true })),
    )
    expect(result.current.canTakeBack).toBe(false)
    play(result, ['e2e4', 'e7e5', 'g1f3'])
    expect(result.current.canTakeBack).toBe(true)
  })

  it('has nothing to take back before the player has moved', () => {
    const { result } = renderHook(() =>
      usePlayController('game', config({ practice: true, player: 'black' })),
    )
    play(result, ['e2e4'])
    expect(result.current.canTakeBack).toBe(false)
  })

  it('offers no takebacks or extra time outside practice', () => {
    const { result } = renderHook(() => usePlayController('game', config()))
    play(result, ['e2e4', 'e7e5'])
    expect(result.current.canTakeBack).toBe(false)
    expect(result.current.canAddTime).toBe(false)
  })

  it('offers extra time in a game with a clock, not in unlimited games', () => {
    const timed = renderHook(() =>
      usePlayController('game', config({ practice: true })),
    )
    expect(timed.result.current.canAddTime).toBe(true)
    const unlimited = renderHook(() =>
      usePlayController(
        'game',
        config({ practice: true, timeControl: 'unlimited' }),
      ),
    )
    expect(unlimited.result.current.canAddTime).toBe(false)
  })
})

describe('usePlayController endings', () => {
  it('ends the game only when the server says so, checkmate included', () => {
    const { result } = renderHook(() => usePlayController('game', config()))
    play(result, ['f2f3', 'e7e5', 'g2g4', 'd8h4'])
    expect(result.current.game.termination).toBeUndefined()

    act(() =>
      result.current.setServerTermination({
        result: '0-1',
        winner: 'black',
        type: 'rules',
      }),
    )
    expect(result.current.game.termination?.winner).toBe('black')
    expect(result.current.toPlay).toBeNull()
  })
})

describe('usePlayController continuing a game', () => {
  it('starts from the saved moves and clocks', () => {
    const { result } = renderHook(() =>
      usePlayController('game', config({ practice: true }), {
        id: 'game',
        config: config({ practice: true }),
        moves: ['e2e4', 'e7e5', 'g1f3'],
        moveTimes: [0, 0, 1200],
        whiteClock: 200_000,
        blackClock: 250_000,
        savedAt: Date.now(),
      }),
    )
    expect(result.current.moveList).toEqual(['e2e4', 'e7e5', 'g1f3'])
    expect(result.current.currentNode.move).toBe('g1f3')
    expect(result.current.whiteClock).toBe(200_000)
    expect(result.current.blackClock).toBe(250_000)
    expect(result.current.playerActive).toBe(false)
  })
})

describe('usePlayController clock state', () => {
  it('publishes the clocks as the game goes, and clears them on leaving', () => {
    const { result, unmount } = renderHook(() =>
      usePlayController('game', config({ timeControl: '3+2' })),
    )
    expect(window.__MaiaClockState).toMatchObject({
      lifecycle: 'not_started',
      whiteInitialMs: 180000,
      incrementMs: 2000,
      activeColor: null,
    })

    act(() => result.current.addMoveWithTime('e2e4', 0))
    act(() => result.current.addMoveWithTime('e7e5', 0))
    act(() => {
      result.current.updateClock()
    })
    expect(window.__MaiaClockState).toMatchObject({
      lifecycle: 'ongoing',
      turnColor: 'white',
      activeColor: 'white',
    })

    act(() =>
      result.current.setServerTermination({
        result: '0-1',
        winner: 'black',
        type: 'resign',
      }),
    )
    expect(window.__MaiaClockState).toMatchObject({
      lifecycle: 'finished',
      result: 'black_wins',
      activeColor: null,
    })

    unmount()
    expect(window.__MaiaClockState).toBeUndefined()
  })
})
