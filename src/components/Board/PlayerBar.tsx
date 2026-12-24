import { useContext } from 'react'

import { Color } from 'src/types'
import { AuthContext } from 'src/contexts'
import { PlayControllerContext } from 'src/contexts/PlayControllerContext'
import { MaterialBalance } from 'src/components/Common/MaterialBalance'
import { useGameClock } from './GameClock'

// A black piece among those taken gets a thin, crisp light outline in place
// of the usual soft glow: the counterpart of a white piece's dark outline, so
// neither colour stands out more than the other on the dark row.
export const TAKEN_BLACK_PIECE =
  '[--edge:rgba(255,255,255,0.55)] [&>piece]:![filter:drop-shadow(0.5px_0_0_var(--edge))_drop-shadow(-0.5px_0_0_var(--edge))_drop-shadow(0_0.5px_0_var(--edge))_drop-shadow(0_-0.5px_0_var(--edge))]'

// Under this much time the running clock turns red.
const LOW_TIME_MS = 20000

interface Props {
  color: Color
  /** Whether the game has clocks (an untimed game shows who is to move). */
  timed: boolean
  /** A slimmer row, for a screen too short for the full one. */
  compact?: boolean
}

/**
 * One side of a game on a phone, on a slim row over or under the board: who
 * it is, what they are up in material, and their clock. The clock of the side
 * to move is lit, which is how the row says whose turn it is.
 */
export const PlayerBar: React.FC<Props> = ({
  color,
  timed,
  compact = false,
}: Props) => {
  const { user } = useContext(AuthContext)
  const { player, playType, maiaVersion, currentNode, practice, stats, game } =
    useContext(PlayControllerContext)
  const { active, clock, text } = useGameClock(color)

  const isPlayer = player === color
  const name = isPlayer
    ? user?.displayName || 'Guest'
    : maiaVersion.replace('maia_kdd_', 'Maia-3 ')
  // The player's rating, in a game that counts towards it. (Maia's is in its
  // name; Hand and Brain is rated as a pair.) A guest has one too, which a
  // first sign-in keeps.
  const rating =
    isPlayer && !practice && playType === 'againstMaia' && stats.rating
      ? stats.rating
      : undefined

  const lowTime = active && clock < LOW_TIME_MS

  return (
    <div
      className={`flex w-full items-center gap-2 px-3 ${compact ? 'h-9' : 'h-[52px]'}`}
    >
      <span
        className={`shrink-0 rounded-full ${compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} ${
          color === 'white'
            ? 'bg-white'
            : 'bg-neutral-900 ring-1 ring-inset ring-white/40'
        }`}
      />
      <span
        className={`min-w-0 truncate transition-colors ${compact ? 'text-sm font-medium' : 'text-[17px] font-semibold'} ${
          active || game.termination ? 'text-white' : 'text-white/60'
        }`}
      >
        {name}
      </span>
      {rating ? (
        <span
          className={`ml-0.5 shrink-0 tabular-nums text-white/45 ${compact ? 'text-xs' : 'text-sm'}`}
        >
          {rating}
        </span>
      ) : null}
      <span className="ml-auto" />
      {/* The pieces this side has taken beyond those it has lost. A black
          piece gets a light outline, or it sinks into the dark row. */}
      <MaterialBalance
        fen={currentNode?.fen}
        color={color}
        className="shrink-0"
        iconClassName={`${compact ? '!text-lg' : '!text-[22px]'} ${
          color === 'white' ? TAKEN_BLACK_PIECE : ''
        }`}
      />
      {timed ? (
        <span
          className={`shrink-0 rounded-md text-center font-semibold tabular-nums leading-tight transition-colors duration-200 ${
            compact
              ? 'min-w-[4.25rem] px-2 py-1 text-[15px]'
              : 'min-w-[6rem] px-3 py-1.5 text-2xl'
          } ${
            lowTime
              ? 'bg-rose-500 text-white'
              : active
                ? 'bg-white text-neutral-900'
                : 'bg-white/[0.07] text-white/50'
          }`}
        >
          {text}
        </span>
      ) : active ? (
        <span
          className={`flex shrink-0 items-center gap-1.5 font-medium text-white/80 ${compact ? 'text-xs' : 'text-sm'}`}
        >
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-human-3" />
          {isPlayer ? 'Your move' : 'Thinking'}
        </span>
      ) : null}
    </div>
  )
}
