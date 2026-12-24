import { useContext, useMemo } from 'react'

import { CompactPlayContext } from 'src/contexts/CompactPlayContext'
import { PlayControllerContext } from 'src/contexts/PlayControllerContext'
import { describeResult } from 'src/lib/resignation'
import { isSetPosition } from 'src/lib/serverGames'

interface Props {
  onAnalyze?: () => void
  onPlayAgain?: () => void
}

const signed = (change: number) =>
  `${change > 0 ? '+' : '\u2212'}${Math.abs(change)}`

/**
 * A finished game on a phone: how it ended, what it did to the player's
 * rating, and what to do next. It starts where the game's actions were, so
 * nothing above it moves when a game ends. On a screen too short for that
 * and the two buttons under it (most phones, while the browser's bars are
 * showing), it is one row with the buttons.
 */
export const GameOverBar: React.FC<Props> = ({
  onAnalyze,
  onPlayAgain,
}: Props) => {
  const compact = useContext(CompactPlayContext)
  const { game, player, practice, stats } = useContext(PlayControllerContext)
  const termination = game.termination
  const result = useMemo(
    () =>
      termination
        ? describeResult(
            termination,
            player,
            // A draw's reason is read from the positions the game went through.
            game.tree?.getMainLine().map((node) => node.fen),
          )
        : undefined,
    [termination, player, game.tree],
  )
  // What a rated game did to the player's rating, once the result is in.
  // (A practice game, or one from a set position, does nothing to it.)
  const rated = !practice && !isSetPosition(game.tree?.getRoot().fen)
  // No change is left unsaid: it is what a game too short to count leaves,
  // and what a finished game shows when its page is opened again.
  const change =
    rated && stats.rating != undefined && stats.lastRating != undefined
      ? stats.rating - stats.lastRating || undefined
      : undefined

  // A win, a loss and a draw look the same: the words say which it was. (A
  // red band for a loss read as a telling-off.)
  const band = 'bg-white/[0.08]'
  const tone = 'text-white'
  // Only the rating's change takes a colour: green for a gain, red for a loss.
  const changeTone =
    change != undefined && change > 0 ? 'text-green-400' : 'text-red-400'
  // Where the rating's change would be, for a game that can't have one.
  const unrated = practice ? 'Practice game' : rated ? undefined : 'Not rated'

  const buttons = (
    <>
      {onAnalyze ? (
        <button
          onClick={onAnalyze}
          className={`touch-manipulation whitespace-nowrap rounded-md border border-glass-border bg-glass font-semibold text-white/90 transition-colors duration-200 active:bg-glass-stronger ${
            compact
              ? 'h-10 shrink-0 px-3 text-[13px]'
              : 'h-11 flex-1 basis-0 text-sm'
          }`}
        >
          {compact ? 'Analyze' : 'Analyze game'}
        </button>
      ) : null}
      {onPlayAgain ? (
        <button
          onClick={onPlayAgain}
          className={`touch-manipulation whitespace-nowrap rounded-md bg-human-4 font-semibold text-white transition-colors duration-200 active:bg-human-4/80 ${
            compact
              ? 'h-10 shrink-0 px-3.5 text-[13px]'
              : 'h-11 flex-1 basis-0 text-sm'
          }`}
        >
          Play again
        </button>
      ) : null}
    </>
  )

  if (compact) {
    return (
      <div className={`flex h-14 w-full items-center gap-2 px-3 ${band}`}>
        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-[17px] font-bold leading-tight ${tone}`}
            role="status"
          >
            {result?.headline}
            {change != undefined ? (
              <span
                className={`ml-2 text-sm font-semibold tabular-nums ${changeTone}`}
              >
                {signed(change)}
              </span>
            ) : unrated ? (
              <span className="ml-2 text-[11px] font-normal text-white/50">
                {unrated}
              </span>
            ) : null}
          </p>
          <p className="truncate text-xs leading-tight text-white/60">
            {result?.detail}
          </p>
        </div>
        {buttons}
      </div>
    )
  }

  return (
    <div className="flex w-full flex-col">
      <div
        className={`flex items-center justify-between gap-4 px-3 py-3 ${band}`}
      >
        <div className="min-w-0">
          <p
            className={`truncate text-2xl font-bold leading-tight ${tone}`}
            role="status"
          >
            {result?.headline}
          </p>
          <p className="truncate text-[13px] leading-snug text-white/65">
            {result?.detail}
          </p>
        </div>
        {change != undefined ? (
          <div className="shrink-0 text-right">
            <p
              className={`text-2xl font-bold tabular-nums leading-tight ${changeTone}`}
            >
              {signed(change)}
            </p>
            <p className="text-[13px] tabular-nums leading-snug text-white/65">
              Rating {stats.rating}
            </p>
          </div>
        ) : unrated ? (
          <p className="shrink-0 text-[13px] text-white/50">{unrated}</p>
        ) : null}
      </div>
      <div className="flex gap-2 px-3 py-3">{buttons}</div>
    </div>
  )
}
