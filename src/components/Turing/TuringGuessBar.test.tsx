import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'

import { TuringControllerContext } from 'src/contexts'
import { TuringGame } from 'src/types/turing'
import { TuringGuessBar } from './TuringGuessBar'

type Controller = React.ContextType<typeof TuringControllerContext>

const Bar = ({
  game,
  submitGuess = jest.fn(),
  getNewGame = jest.fn(),
}: {
  game: Partial<TuringGame>
  submitGuess?: jest.Mock
  getNewGame?: jest.Mock
}) => {
  const commentController = useState('')
  return (
    <TuringControllerContext.Provider
      value={
        {
          game,
          submitGuess,
          getNewGame,
          commentController,
        } as unknown as Controller
      }
    >
      <TuringGuessBar rating={1500} />
    </TuringControllerContext.Provider>
  )
}

describe("Bot or Not's guess on a phone", () => {
  it('sends the side picked, with the reason given', () => {
    const submitGuess = jest.fn()
    render(<Bar game={{ id: 'g' }} submitGuess={submitGuess} />)
    const submit = screen.getByText('Submit') as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    fireEvent.click(screen.getByText('Black'))
    expect(screen.getByText('Black').getAttribute('aria-pressed')).toBe('true')
    fireEvent.change(screen.getByLabelText('Why? (optional)'), {
      target: { value: 'too accurate' },
    })
    fireEvent.click(submit)
    expect(submitGuess).toHaveBeenCalledWith('black', 'too accurate', 1500)
  })

  it('gives the answer, what it did to the rating, and the next game', () => {
    const getNewGame = jest.fn()
    render(
      <Bar
        getNewGame={getNewGame}
        game={{
          id: 'g',
          result: {
            bot: 'white',
            correct: false,
            whitePlayer: { name: 'maia5', rating: 1523 },
            blackPlayer: { name: 'someone', rating: 1555 },
            gameType: 'blitz',
            timeControl: '3+2',
            turingElo: 1383,
            ratingDiff: -117,
          },
        }}
      />,
    )
    expect(screen.getByRole('status').textContent).toBe('White was the bot')
    expect(screen.getByText('You guessed wrong')).toBeTruthy()
    expect(screen.getByText('\u2212117').className).toContain('text-red-400')
    expect(screen.getByText('Rating 1383')).toBeTruthy()
    expect(screen.getByText('Blitz game')).toBeTruthy()
    fireEvent.click(screen.getByText('Next game'))
    expect(getNewGame).toHaveBeenCalled()
  })
})
