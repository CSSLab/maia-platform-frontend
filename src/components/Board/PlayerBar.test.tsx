import { useContext } from 'react'
import { render, screen } from '@testing-library/react'
import { GameTree } from 'src/types'
import { PlayerBar } from './PlayerBar'
import { AuthContext } from 'src/contexts/AuthContext'
import { PlayControllerContext } from 'src/contexts/PlayControllerContext'

// Black has no queen: white is nine points up.
const FEN = 'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

const Bars = ({ lichessId }: { lichessId?: string }) => {
  const auth = useContext(AuthContext)
  const base = useContext(PlayControllerContext)
  const tree = new GameTree(FEN)
  return (
    <AuthContext.Provider
      value={{
        ...auth,
        user: { clientId: 'client', displayName: 'Player', lichessId },
      }}
    >
      <PlayControllerContext.Provider
        value={{
          ...base,
          player: 'white',
          playType: 'againstMaia',
          practice: false,
          game: { id: 'game', turn: 'white', tree },
          currentNode: tree.getRoot(),
          stats: { ...base.stats, rating: 1512 },
        }}
      >
        <div data-testid="white">
          <PlayerBar color="white" timed={false} />
        </div>
        <div data-testid="black">
          <PlayerBar color="black" timed={false} />
        </div>
      </PlayControllerContext.Provider>
    </AuthContext.Provider>
  )
}

describe("a phone's player row", () => {
  it('shows a signed-in player their rating', () => {
    render(<Bars lichessId="player" />)
    expect(screen.getByText('1512')).toBeTruthy()
  })

  it('shows a guest theirs too', () => {
    render(<Bars />)
    expect(screen.getByText('Player')).toBeTruthy()
    expect(screen.getByText('1512')).toBeTruthy()
  })

  it('shows the pieces the side ahead has taken, without a points count', () => {
    render(<Bars />)
    const white = screen.getByTestId('white')
    expect(white.querySelector('piece')).toBeTruthy()
    expect(white.textContent).not.toContain('+')
    const black = screen.getByTestId('black')
    expect(black.querySelector('piece')).toBeNull()
  })
})
