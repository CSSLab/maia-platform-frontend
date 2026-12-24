import { fireEvent, render, screen } from '@testing-library/react'
import { Chess, PieceSymbol } from 'chess.ts'
import { GameTree } from 'src/types'
import { HandBrainPlayControls } from './HandBrainPlayControls'
import { WindowSizeContext } from 'src/contexts/WindowSizeContext'

// The components index pulls in modules Jest can't parse (react-markdown);
// only the resign dialog is used here.
jest.mock('src/components', () => ({ ResignationConfirmModal: () => null }))

const game = {
  id: 'game',
  turn: 'white' as const,
  tree: new GameTree(new Chess().fen()),
}

const renderPhone = (
  props: {
    isBrain: boolean
    selectedPiece?: PieceSymbol
    playerActive?: boolean
  },
  selectPiece = jest.fn(),
) => {
  render(
    <WindowSizeContext.Provider
      value={{ width: 390, height: 664, isMobile: true }}
    >
      <HandBrainPlayControls
        game={game}
        color="white"
        movablePieceTypes={['n', 'p']}
        playerActive={props.playerActive ?? true}
        gameOver={false}
        isBrain={props.isBrain}
        selectedPiece={props.selectedPiece}
        selectPiece={selectPiece}
        resign={jest.fn()}
        simulateMaiaTime={false}
        setSimulateMaiaTime={jest.fn()}
      />
    </WindowSizeContext.Provider>,
  )
  return selectPiece
}

describe("Hand and Brain's controls on a phone", () => {
  it('tells the hand which piece to move, over the bar of actions', () => {
    renderPhone({ isBrain: false, selectedPiece: 'n' })
    expect(screen.getByText('Move a knight')).toBeTruthy()
    expect(screen.getByText('You are the hand')).toBeTruthy()
    expect(screen.getByText('Flip')).toBeTruthy()
    expect(screen.getByText('Resign')).toBeTruthy()
    // The desktop panel's own buttons are not there.
    expect(screen.queryByText('Offer Draw')).toBeNull()
  })

  it('has the hand wait for its brain, then for the opponent', () => {
    renderPhone({ isBrain: false })
    expect(screen.getByText('Your brain is choosing')).toBeTruthy()
  })

  it('gives the brain the six pieces, and only the movable to pick', () => {
    const selectPiece = renderPhone({ isBrain: true })
    expect(screen.getByText('Pick a piece for your hand')).toBeTruthy()
    const pieces = screen.getAllByRole('img')
    expect(pieces).toHaveLength(6)
    const button = (alt: string) =>
      screen.getByAltText(alt).closest('button') as HTMLButtonElement
    expect(button('white knight').disabled).toBe(false)
    expect(button('white queen').disabled).toBe(true)
    fireEvent.click(button('white knight'))
    expect(selectPiece).toHaveBeenCalledWith('n')
  })

  it('dims everything while the opponent is to move', () => {
    renderPhone({ isBrain: true, playerActive: false })
    expect(screen.getByText('Waiting for opponent')).toBeTruthy()
    expect(
      (
        screen
          .getByAltText('white knight')
          .closest('button') as HTMLButtonElement
      ).disabled,
    ).toBe(true)
    expect(
      (screen.getByTitle('Resign the game') as HTMLButtonElement).disabled,
    ).toBe(true)
  })
})
