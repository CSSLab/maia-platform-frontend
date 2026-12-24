import { fireEvent, render, screen } from '@testing-library/react'
import { PuzzleBar } from './PuzzleBar'

const bar = (props: Partial<React.ComponentProps<typeof PuzzleBar>> = {}) => {
  const handlers = {
    onToggleAnalysis: jest.fn(),
    onTryAgain: jest.fn(),
    onGiveUp: jest.fn(),
    onNextPuzzle: jest.fn(),
  }
  render(
    <PuzzleBar
      status="default"
      turn="black"
      lastAttemptedMove={null}
      solutionMoveSan={null}
      analysisEnabled={false}
      {...handlers}
      {...props}
    />,
  )
  return handlers
}

describe("a phone's puzzle bar", () => {
  it('asks for the best move and offers only to give up', () => {
    const { onGiveUp } = bar()
    expect(screen.getByRole('status').textContent).toBe('Find the best move')
    expect(screen.getByText('Black to move')).toBeTruthy()
    expect(screen.queryByText('Try again')).toBeNull()
    expect(screen.queryByText('Next puzzle')).toBeNull()
    fireEvent.click(screen.getByText('Give up'))
    expect(onGiveUp).toHaveBeenCalled()
  })

  it('offers another try after a wrong move, with what it cost', () => {
    const { onTryAgain } = bar({
      status: 'incorrect',
      lastAttemptedMove: 'g6',
      ratingChange: -12,
      rating: 1488,
    })
    expect(screen.getByRole('status').textContent).toBe(
      'g6 is not the best move',
    )
    const change = screen.getByText('\u221212')
    expect(change.className).toContain('text-red-400')
    expect(screen.getByText('Rating 1488')).toBeTruthy()
    fireEvent.click(screen.getByText('Try again'))
    expect(onTryAgain).toHaveBeenCalled()
    expect(screen.getByText('Give up')).toBeTruthy()
  })

  it('shows a solved puzzle the same way, with the gain in green', () => {
    const { onNextPuzzle, onToggleAnalysis } = bar({
      status: 'correct',
      lastAttemptedMove: 'Rxh3+',
      ratingChange: 9,
      rating: 1509,
      analysisEnabled: true,
    })
    expect(screen.getByRole('status').textContent).toBe('Correct')
    expect(screen.getByText('Rxh3+ is the best move')).toBeTruthy()
    expect(screen.getByText('+9').className).toContain('text-green-400')
    fireEvent.click(screen.getByText('Next puzzle'))
    expect(onNextPuzzle).toHaveBeenCalled()
    fireEvent.click(screen.getByText('Hide analysis'))
    expect(onToggleAnalysis).toHaveBeenCalled()
    expect(screen.queryByText('Give up')).toBeNull()
  })

  it('names the answer after giving up', () => {
    bar({ status: 'forfeit', solutionMoveSan: 'Rxh3+' })
    expect(screen.getByRole('status').textContent).toBe(
      'Rxh3+ is the best move',
    )
    expect(screen.getByText('You gave up')).toBeTruthy()
    expect(screen.getByText('Show analysis')).toBeTruthy()
  })

  it('says nothing of the rating before a move is made', () => {
    bar({ ratingChange: 9, rating: 1509 })
    expect(screen.queryByText('+9')).toBeNull()
  })
})
