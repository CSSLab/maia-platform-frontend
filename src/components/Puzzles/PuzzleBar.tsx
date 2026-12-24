import { ResultBand, bandButton } from 'src/components/Common/ResultBand'

interface Props {
  status: string
  /** The side whose best move is asked for. */
  turn: 'white' | 'black'
  lastAttemptedMove: string | null
  solutionMoveSan: string | null
  /** What this puzzle did to the player's rating, once it has. */
  ratingChange?: number
  /** The player's rating now, for the puzzle they are on. */
  rating?: number
  analysisEnabled: boolean
  onToggleAnalysis: () => void
  onTryAgain: () => void
  onGiveUp: () => void
  onNextPuzzle: () => void
}

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

/**
 * A puzzle on a phone, under the board: what is asked or how it went, then
 * what to do next. One band and one row of buttons at every step, so nothing
 * under them moves as the puzzle is solved.
 */
export const PuzzleBar: React.FC<Props> = ({
  status,
  turn,
  lastAttemptedMove,
  solutionMoveSan,
  ratingChange,
  rating,
  analysisEnabled,
  onToggleAnalysis,
  onTryAgain,
  onGiveUp,
  onNextPuzzle,
}: Props) => {
  const solved = status === 'correct' || status === 'forfeit'
  const attempted = solved || status === 'incorrect'

  const words =
    status === 'archived'
      ? {
          headline: 'Already solved',
          detail: 'Pick another puzzle from your history',
        }
      : status === 'correct'
        ? {
            headline: 'Correct',
            detail: `${lastAttemptedMove || 'That'} is the best move`,
          }
        : status === 'forfeit'
          ? {
              headline: `${solutionMoveSan || 'That'} is the best move`,
              detail: 'You gave up',
            }
          : status === 'incorrect'
            ? {
                headline: `${lastAttemptedMove || 'That'} is not the best move`,
                detail: 'Try again, or give up to see the answer',
              }
            : {
                headline: 'Find the best move',
                detail: `${capital(turn)} to move`,
              }

  const analysisToggle = (
    <button onClick={onToggleAnalysis} className={bandButton.quiet}>
      {analysisEnabled ? 'Hide analysis' : 'Show analysis'}
    </button>
  )

  return (
    <div className="flex w-full flex-col">
      <ResultBand
        headline={words.headline}
        detail={words.detail}
        change={attempted ? ratingChange : undefined}
        rating={rating}
      />
      <div className="flex gap-2 px-3 py-3">
        {status === 'archived' ? (
          analysisToggle
        ) : solved ? (
          <>
            {analysisToggle}
            <button onClick={onNextPuzzle} className={bandButton.main}>
              Next puzzle
            </button>
          </>
        ) : (
          <>
            <button onClick={onGiveUp} className={bandButton.quiet}>
              Give up
            </button>
            {status === 'incorrect' ? (
              <button onClick={onTryAgain} className={bandButton.main}>
                Try again
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}
