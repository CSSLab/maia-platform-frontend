import { render, screen } from '@testing-library/react'
import { Chess } from 'chess.ts'
import { ComponentProps, useContext } from 'react'
import { GameTree, Termination } from 'src/types'
import { GameOverBar } from './GameOverBar'
import { AuthContext } from 'src/contexts/AuthContext'
import { PlayControllerContext } from 'src/contexts/PlayControllerContext'
import { CompactPlayContext } from 'src/contexts/CompactPlayContext'

type Context = ComponentProps<typeof PlayControllerContext.Provider>['value']

const Bar = ({
  termination,
  overrides = {},
  guest = false,
}: {
  termination: Termination
  overrides?: Partial<Context>
  guest?: boolean
}) => {
  const base = useContext(PlayControllerContext)
  const auth = useContext(AuthContext)
  return (
    <AuthContext.Provider
      value={{
        ...auth,
        user: {
          clientId: 'client',
          displayName: guest ? 'Guest' : 'player',
          lichessId: guest ? undefined : 'player',
        },
      }}
    >
      <BarWith base={base} termination={termination} overrides={overrides} />
    </AuthContext.Provider>
  )
}

const BarWith = ({
  base,
  termination,
  overrides,
}: {
  base: Context
  termination: Termination
  overrides: Partial<Context>
}) => {
  return (
    <PlayControllerContext.Provider
      value={{
        ...base,
        player: 'white',
        game: {
          id: 'game',
          turn: 'white',
          tree: new GameTree(new Chess().fen()),
          termination,
        },
        ...overrides,
      }}
    >
      <GameOverBar onAnalyze={jest.fn()} onPlayAgain={jest.fn()} />
    </PlayControllerContext.Provider>
  )
}

const stats = (rating: number, lastRating: number) => ({
  rating,
  lastRating,
  session: { gamesWon: 0, gamesPlayed: 0 },
  lifetime: undefined,
})

describe("a phone's game-over bar", () => {
  it('says which side won and how, without the score', () => {
    render(
      <Bar termination={{ result: '0-1', winner: 'black', type: 'resign' }} />,
    )
    expect(screen.getByText('Black won')).toBeTruthy()
    expect(screen.getByText('You resigned')).toBeTruthy()
    expect(screen.queryByText(/0-1|·/)).toBeNull()
    expect(screen.getByText('Analyze game')).toBeTruthy()
    expect(screen.getByText('Play again')).toBeTruthy()
  })

  it("shows a rated game's change to the rating", () => {
    render(
      <Bar
        termination={{ result: '1-0', winner: 'white', type: 'rules' }}
        overrides={{ stats: stats(1512, 1500) }}
      />,
    )
    expect(screen.getByText('White won')).toBeTruthy()
    expect(screen.getByText('+12')).toBeTruthy()
    expect(screen.getByText('Rating 1512')).toBeTruthy()
  })

  it('shows a loss of rating, and none while the result is unknown', () => {
    const { unmount } = render(
      <Bar
        termination={{ result: '0-1', winner: 'black', type: 'time' }}
        overrides={{ stats: stats(1491, 1500) }}
      />,
    )
    expect(screen.getByText('\u22129')).toBeTruthy()
    unmount()
    render(
      <Bar termination={{ result: '0-1', winner: 'black', type: 'time' }} />,
    )
    expect(screen.queryByText(/^Rating/)).toBeNull()
  })

  it('says nothing of a rating that did not move', () => {
    render(
      <Bar
        termination={{ result: '0-1', winner: 'black', type: 'resign' }}
        overrides={{ stats: stats(1500, 1500) }}
      />,
    )
    expect(screen.queryByText(/^Rating/)).toBeNull()
    expect(screen.queryByText(/0$/)).toBeNull()
  })

  it('shows no change after a game from a set position', () => {
    const base = { result: '1-0', winner: 'white', type: 'rules' } as const
    const fen =
      'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'
    render(
      <Bar
        termination={base}
        overrides={{
          stats: stats(1512, 1500),
          game: {
            id: 'game',
            turn: 'white',
            tree: new GameTree(fen),
            termination: base,
          },
        }}
      />,
    )
    expect(screen.queryByText(/^Rating/)).toBeNull()
    expect(screen.getByText('Not rated')).toBeTruthy()
  })

  it('colours a gain green and a loss red', () => {
    const { unmount } = render(
      <Bar
        termination={{ result: '1-0', winner: 'white', type: 'rules' }}
        overrides={{ stats: stats(1512, 1500) }}
      />,
    )
    expect(screen.getByText('+12').className).toContain('text-green-400')
    unmount()
    render(
      <Bar
        termination={{ result: '0-1', winner: 'black', type: 'time' }}
        overrides={{ stats: stats(1491, 1500) }}
      />,
    )
    expect(screen.getByText('\u22129').className).toContain('text-red-400')
  })

  it("shows a guest their rating's change too", () => {
    render(
      <Bar
        guest
        termination={{ result: '0-1', winner: 'black', type: 'resign' }}
        overrides={{ stats: stats(1491, 1500) }}
      />,
    )
    expect(screen.getByText('Black won')).toBeTruthy()
    expect(screen.getByText('\u22129').className).toContain('text-red-400')
    expect(screen.getByText('Rating 1491')).toBeTruthy()
  })

  it('is one row on a short screen, with the change beside the result', () => {
    render(
      <CompactPlayContext.Provider value={true}>
        <Bar
          termination={{ result: '1-0', winner: 'white', type: 'rules' }}
          overrides={{ stats: stats(1512, 1500) }}
        />
      </CompactPlayContext.Provider>,
    )
    expect(screen.getByText('+12')).toBeTruthy()
    expect(screen.getByText('Analyze')).toBeTruthy()
    expect(screen.queryByText('Rating 1512')).toBeNull()
  })

  it("spells out a draw's reason, from the position it ended in", () => {
    const draw: Termination = {
      result: '1/2-1/2',
      winner: 'none',
      type: 'rules',
    }
    render(
      <Bar
        termination={draw}
        overrides={{
          game: {
            id: 'game',
            turn: 'black',
            tree: new GameTree('k7/8/1Q6/8/8/8/8/2K5 b - - 0 1'),
            termination: draw,
          },
        }}
      />,
    )
    expect(screen.getByText('Draw')).toBeTruthy()
    expect(screen.getByText('Stalemate')).toBeTruthy()
  })

  it('shows no change after a practice game', () => {
    render(
      <Bar
        termination={{ result: '1-0', winner: 'white', type: 'rules' }}
        overrides={{ stats: stats(1512, 1500), practice: true }}
      />,
    )
    expect(screen.queryByText('+12')).toBeNull()
    expect(screen.getByText('Checkmate')).toBeTruthy()
    expect(screen.getByText('Practice game')).toBeTruthy()
  })
})
