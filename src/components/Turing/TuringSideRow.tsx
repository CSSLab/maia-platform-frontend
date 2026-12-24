import { useContext } from 'react'

import { Color } from 'src/types'
import { TuringControllerContext } from 'src/contexts'
import { MaterialBalance } from 'src/components/Common/MaterialBalance'
import { TAKEN_BLACK_PIECE } from 'src/components/Board/PlayerBar'

/**
 * One side of a Bot or Not game on a phone, on a slim row over or under the
 * board: its colour until the guess is in and who it was after, the pieces
 * it has taken, and whether it won.
 */
export const TuringSideRow: React.FC<{ color: Color }> = ({ color }) => {
  const { game, currentNode } = useContext(TuringControllerContext)
  const player = game?.result
    ? color === 'white'
      ? game.result.whitePlayer
      : game.result.blackPlayer
    : undefined
  const winner = game?.termination?.winner
  const outcome =
    winner === color ? 'Won' : winner === 'none' ? 'Draw' : undefined

  return (
    <div className="flex h-8 w-full items-center gap-2 px-3">
      <span
        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
          color === 'white'
            ? 'bg-white'
            : 'bg-neutral-900 ring-1 ring-inset ring-white/40'
        }`}
      />
      <span className="min-w-0 truncate text-sm font-medium text-white/85">
        {player ? (
          <>
            {player.title ? (
              <span className="font-bold">{player.title} </span>
            ) : null}
            {player.name}
          </>
        ) : color === 'white' ? (
          'White'
        ) : (
          'Black'
        )}
      </span>
      {player?.rating ? (
        <span className="shrink-0 text-xs tabular-nums text-white/45">
          {player.rating}
        </span>
      ) : null}
      {game?.result?.bot === color ? (
        <span className="flex shrink-0 items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white/85">
          <span className="material-symbols-outlined !text-[13px] !leading-none">
            smart_toy
          </span>
          Bot
        </span>
      ) : null}
      <span className="ml-auto" />
      <MaterialBalance
        fen={currentNode?.fen}
        color={color}
        className="shrink-0"
        iconClassName={`!text-lg ${color === 'white' ? TAKEN_BLACK_PIECE : ''}`}
      />
      {outcome ? (
        <span className="shrink-0 text-xs font-medium text-white/55">
          {outcome}
        </span>
      ) : null}
    </div>
  )
}
