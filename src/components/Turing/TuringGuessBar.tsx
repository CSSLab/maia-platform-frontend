import { useCallback, useContext, useEffect, useState } from 'react'

import { Color } from 'src/types'
import { TuringControllerContext } from 'src/contexts'
import { ResultBand, bandButton } from 'src/components/Common/ResultBand'

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

/**
 * Bot or Not's guess on a phone, under the moves: the question with the two
 * sides to pick from, then a line for the reason beside the button that
 * sends it. Once sent, it is the answer, what it did to the player's rating,
 * and the way to the next game.
 */
export const TuringGuessBar = ({ rating }: { rating: number }) => {
  const { game, submitGuess, getNewGame, commentController } = useContext(
    TuringControllerContext,
  )
  const [comment, setComment] = commentController
  const [selected, setSelected] = useState<Color | null>(null)

  const handleSubmit = useCallback(() => {
    if (selected) {
      submitGuess(selected, comment, rating)
    }
  }, [selected, submitGuess, comment, rating])

  useEffect(() => {
    setSelected(null)
  }, [game])

  if (game?.result) {
    const { result } = game
    return (
      <div className="flex w-full flex-col">
        <ResultBand
          headline={`${capital(result.bot)} was the bot`}
          detail={result.correct ? 'You guessed right' : 'You guessed wrong'}
          change={result.ratingDiff}
          rating={result.turingElo}
        />
        <div className="flex gap-2 px-3 py-3">
          <button onClick={getNewGame} className={bandButton.main}>
            Next game
          </button>
        </div>
        <p className="flex justify-between gap-3 border-t border-glass-border px-3 py-2 text-xs text-white/45">
          <span>{capital(result.gameType)} game</span>
          <span className="tabular-nums">{result.timeControl}</span>
        </p>
      </div>
    )
  }

  return (
    <div className="flex w-full flex-col gap-2 px-3 py-2.5">
      <div className="flex items-center gap-2">
        <h2 className="mr-auto text-[17px] font-bold text-white">
          Who is the bot?
        </h2>
        {(['white', 'black'] as const).map((color) => (
          <button
            key={color}
            onClick={() => setSelected(color)}
            aria-pressed={selected === color}
            className={`flex h-9 touch-manipulation items-center gap-1.5 rounded-md border px-3 text-sm font-semibold transition-colors duration-150 ${
              selected === color
                ? 'border-white/60 bg-white/15 text-white'
                : 'border-glass-border bg-glass text-white/70'
            }`}
          >
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                color === 'white'
                  ? 'bg-white'
                  : 'bg-neutral-900 ring-1 ring-inset ring-white/40'
              }`}
            />
            {capital(color)}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        {/* 16px text: a smaller field makes iOS zoom the page on focus. */}
        <input
          aria-label="Why? (optional)"
          placeholder="Why? (optional)"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          className="h-11 min-w-0 flex-1 rounded-md border border-glass-border bg-transparent px-3 text-base text-white outline-none placeholder:text-white/40 focus:border-white/40"
        />
        <button
          onClick={handleSubmit}
          disabled={!selected}
          className="h-11 shrink-0 touch-manipulation rounded-md bg-human-4 px-5 text-sm font-semibold text-white transition-colors duration-200 active:bg-human-4/80 disabled:bg-glass disabled:text-white/40"
        >
          Submit
        </button>
      </div>
    </div>
  )
}
