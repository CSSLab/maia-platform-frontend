import { act, fireEvent, render, screen } from '@testing-library/react'
import { Chess } from 'chess.ts'
import { GameTree } from 'src/types'
import { PlayControls } from './PlayControls'
import { AuthContext } from 'src/contexts/AuthContext'
import { WindowSizeContext } from 'src/contexts/WindowSizeContext'
import { TreeControllerContext } from 'src/contexts/TreeControllerContext'

// The components index pulls in modules Jest can't parse (react-markdown);
// only the resign dialog is used here.
jest.mock('src/components', () => ({ ResignationConfirmModal: () => null }))

const game = {
  id: 'game',
  turn: 'white' as const,
  tree: new GameTree(new Chess().fen()),
}

const renderControls = (takeBack = jest.fn(), addTime = jest.fn()) => {
  render(
    <PlayControls
      game={game}
      playerActive={true}
      gameOver={false}
      practice={true}
      takeBack={takeBack}
      addTime={addTime}
    />,
  )
  return { takeBack, addTime }
}

describe('PlayControls practice buttons', () => {
  afterEach(() => jest.useRealTimers())

  it('takes a move back only on the confirming second tap', () => {
    const { takeBack } = renderControls()

    fireEvent.click(screen.getByText('Takeback'))
    expect(takeBack).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('Confirm takeback'))
    expect(takeBack).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Takeback')).toBeTruthy()
  })

  it('adds time only on the confirming second tap', () => {
    const { addTime } = renderControls()

    fireEvent.click(screen.getByText('+15s'))
    expect(addTime).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('Confirm +15s'))
    expect(addTime).toHaveBeenCalledTimes(1)
  })

  it('goes back to the plain button if the second tap does not come', () => {
    jest.useFakeTimers()
    const { takeBack } = renderControls()

    fireEvent.click(screen.getByText('Takeback'))
    act(() => {
      jest.advanceTimersByTime(5000)
    })

    fireEvent.click(screen.getByText('Takeback'))
    expect(takeBack).not.toHaveBeenCalled()
  })
})

describe('PlayControls sign-in prompt after a game', () => {
  const connectLichess = jest.fn()
  const renderOver = (
    user: { clientId: string; displayName: string; lichessId?: string } | null,
    gameOver = true,
  ) =>
    render(
      <AuthContext.Provider value={{ user, connectLichess, logout: jest.fn() }}>
        <PlayControls
          game={game}
          playerActive={false}
          gameOver={gameOver}
          playAgain={jest.fn()}
        />
      </AuthContext.Provider>,
    )

  beforeEach(() => connectLichess.mockClear())

  it('asks a guest to sign in, coming back to /play', () => {
    renderOver({ clientId: 'c', displayName: '' })
    fireEvent.click(screen.getByText('Sign in with Lichess'))
    expect(connectLichess).toHaveBeenCalledWith('game_over', '/play')
  })

  it('does not ask a signed-in player', () => {
    renderOver({ clientId: 'c', displayName: 'alice', lichessId: 'alice' })
    expect(screen.queryByText('Sign in with Lichess')).toBeNull()
  })

  it('does not ask before the account has loaded, or during a game', () => {
    renderOver(null)
    expect(screen.queryByText('Sign in with Lichess')).toBeNull()
    renderOver({ clientId: 'c', displayName: '' }, false)
    expect(screen.queryByText('Sign in with Lichess')).toBeNull()
  })
})

describe("PlayControls on a phone: the game's bar of actions", () => {
  const tree = new GameTree(new Chess().fen())
  const renderBar = (props: Partial<Parameters<typeof PlayControls>[0]>) => {
    const setOrientation = jest.fn()
    render(
      <WindowSizeContext.Provider
        value={{ width: 375, height: 812, isMobile: true }}
      >
        <TreeControllerContext.Provider
          value={{
            gameTree: tree,
            currentNode: tree.getRoot(),
            setCurrentNode: jest.fn(),
            orientation: 'white',
            setOrientation,
            goToNode: jest.fn(),
            goToNextNode: jest.fn(),
            goToPreviousNode: jest.fn(),
            goToRootNode: jest.fn(),
            plyCount: 0,
          }}
        >
          <PlayControls
            game={game}
            playerActive={true}
            gameOver={false}
            {...props}
          />
        </TreeControllerContext.Provider>
      </WindowSizeContext.Provider>,
    )
    return { setOrientation }
  }

  it('takes a move back only on the confirming second tap', () => {
    const takeBack = jest.fn()
    renderBar({ practice: true, takeBack, addTime: jest.fn() })

    fireEvent.click(screen.getByText('Takeback'))
    expect(takeBack).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('Confirm'))
    expect(takeBack).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Takeback')).toBeTruthy()
  })

  it('has no practice actions in a rated game', () => {
    renderBar({ resign: jest.fn() })
    expect(screen.queryByText('Takeback')).toBeNull()
    expect(screen.queryByText('+15s')).toBeNull()
    expect(screen.getByText('Resign')).toBeTruthy()
  })

  it('flips the board', () => {
    const { setOrientation } = renderBar({})
    fireEvent.click(screen.getByText('Flip'))
    expect(setOrientation).toHaveBeenCalledWith('black')
  })

  it("switches Maia's thinking time, and says which it is now", () => {
    const setSimulateMaiaTime = jest.fn()
    renderBar({ simulateMaiaTime: true, setSimulateMaiaTime })
    fireEvent.click(screen.getByText('Human pace'))
    expect(setSimulateMaiaTime).toHaveBeenCalledWith(false)
  })

  it('swaps the actions for the game-over buttons, then the questions', () => {
    const playAgain = jest.fn()
    renderBar({
      gameOver: true,
      playAgain,
      feedback: <p>How was this game?</p>,
    })
    expect(screen.queryByText('Resign')).toBeNull()
    expect(screen.getByText('Analyze game')).toBeTruthy()
    fireEvent.click(screen.getByText('Play again'))
    expect(playAgain).toHaveBeenCalledTimes(1)
    expect(screen.getByText('How was this game?')).toBeTruthy()
  })

  it('lets the player resign only on their turn', () => {
    renderBar({ resign: jest.fn(), playerActive: false })
    expect(
      (screen.getByText('Resign').closest('button') as HTMLButtonElement)
        .disabled,
    ).toBe(true)
  })
})
