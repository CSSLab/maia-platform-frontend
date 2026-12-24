import { fireEvent, render, screen } from '@testing-library/react'
import { Chess } from 'chess.ts'
import { GameNode, GameTree } from 'src/types'
import { MoveStrip } from './MoveStrip'
import { TreeControllerContext } from 'src/contexts/TreeControllerContext'

// jsdom has no layout, so nothing to scroll.
beforeAll(() => {
  Element.prototype.scrollTo = jest.fn()
  Element.prototype.scrollBy = jest.fn()
})

const treeOf = (sans: string[]) => {
  const chess = new Chess()
  const tree = new GameTree(chess.fen())
  let node = tree.getRoot()
  for (const san of sans) {
    const move = chess.move(san)
    if (!move) throw new Error(`illegal move ${san}`)
    node = tree.addMainlineNode(
      node,
      chess.fen(),
      move.from + move.to,
      move.san,
    )
  }
  return tree
}

const renderStrip = (
  tree: GameTree,
  currentNode: GameNode,
  placeholder?: string,
  flip?: boolean,
) => {
  const goToNode = jest.fn()
  const goToPreviousNode = jest.fn()
  const setOrientation = jest.fn()
  render(
    <TreeControllerContext.Provider
      value={{
        gameTree: tree,
        currentNode,
        setCurrentNode: jest.fn(),
        orientation: 'white',
        setOrientation,
        goToNode,
        goToNextNode: jest.fn(),
        goToPreviousNode,
        goToRootNode: jest.fn(),
        plyCount: 0,
      }}
    >
      <MoveStrip placeholder={placeholder} flip={flip} />
    </TreeControllerContext.Provider>,
  )
  return { goToNode, goToPreviousNode, setOrientation }
}

describe("a phone's row of moves", () => {
  it('says the placeholder before the first move', () => {
    const tree = treeOf([])
    renderStrip(tree, tree.getRoot(), 'You play white. Your move.')
    expect(screen.getByText('You play white. Your move.')).toBeTruthy()
    expect(
      (screen.getByLabelText('Previous move') as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  it('numbers the moves and goes to the one tapped', () => {
    const tree = treeOf(['e4', 'e5', 'Nf3'])
    const line = tree.getMainLine()
    const { goToNode } = renderStrip(tree, line[3])
    expect(screen.getByText('1.')).toBeTruthy()
    expect(screen.getByText('2.')).toBeTruthy()
    fireEvent.click(screen.getByText('e5'))
    expect(goToNode).toHaveBeenCalledWith(line[2])
  })

  it('offers the way back to the latest move only from an earlier one', () => {
    const tree = treeOf(['e4', 'e5'])
    const line = tree.getMainLine()
    const { goToNode } = renderStrip(tree, line[1])
    fireEvent.click(screen.getByLabelText('Latest move'))
    expect(goToNode).toHaveBeenCalledWith(line[2])
  })

  it('has no such button on the latest move', () => {
    const tree = treeOf(['e4', 'e5'])
    renderStrip(tree, tree.getMainLine()[2])
    expect(screen.queryByLabelText('Latest move')).toBeNull()
  })

  it('turns the board around from the row when asked to carry the button', () => {
    const tree = treeOf(['e4'])
    const { setOrientation } = renderStrip(
      tree,
      tree.getRoot(),
      undefined,
      true,
    )
    fireEvent.click(screen.getByLabelText('Flip the board'))
    expect(setOrientation).toHaveBeenCalledWith('black')
  })

  it('has no flip button on the play screen, whose action bar has one', () => {
    const tree = treeOf(['e4'])
    renderStrip(tree, tree.getRoot())
    expect(screen.queryByLabelText('Flip the board')).toBeNull()
  })
})
