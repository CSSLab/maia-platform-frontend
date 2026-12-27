import React from 'react'

import Link from 'src/components/Common/Link'

import {
  LiveBoard,
  LivePlayer,
  feedElapsed,
  formatClock,
  formatEval,
  resultText,
  runningClocks,
  surname,
} from './feed'
import { MiniBoard } from './MiniBoard'
import { Flag } from './players'
import { useNow } from './useLiveFeed'

/** Maia's chances as a thin bar: White, draw, Black. */
export const SlimBar: React.FC<{
  bar: LiveBoard['bar']
  className?: string
}> = ({ bar, className = '' }) => {
  if (!bar)
    return <div className={`h-1.5 rounded-full bg-white/[0.06] ${className}`} />
  // The draw's share is what is left between the two (so the three always fill the bar).
  const [w, d, b] = bar
  const pct = (v: number) => `${Math.round(v * 100)}%`
  return (
    <div
      className={`flex h-1.5 overflow-hidden rounded-full ${className}`}
      title={`Maia: White ${pct(w)}, draw ${pct(d)}, Black ${pct(b)}`}
    >
      <div
        className="bg-[#ececec] transition-[width] duration-500 ease-out"
        style={{ width: `${w * 100}%` }}
      />
      <div className="flex-1 bg-[#8f8f8f]" />
      <div
        className="bg-[#3f3a3b] transition-[width] duration-500 ease-out"
        style={{ width: `${b * 100}%` }}
      />
    </div>
  )
}

export const LiveDot: React.FC<{ className?: string }> = ({
  className = '',
}) => (
  <span className={`relative flex h-2 w-2 shrink-0 ${className}`}>
    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-60" />
    <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
  </span>
)

/** White's or Black's piece colour as a dot. */
export const ColourDot: React.FC<{ white: boolean; className?: string }> = ({
  white,
  className = '',
}) => (
  <span
    title={white ? 'White' : 'Black'}
    className={`h-2 w-2 shrink-0 rounded-full border ${
      white ? 'border-white/40 bg-[#ececec]' : 'border-white/30 bg-[#2b2728]'
    } ${className}`}
  />
)

/** The points a player has from the game, once it's over. */
export const gamePoints = (result: string, white: boolean) =>
  result === '1/2-1/2'
    ? '½'
    : result === '1-0'
      ? white
        ? '1'
        : '0'
      : result === '0-1'
        ? white
          ? '0'
          : '1'
        : ''

/**
 * A game as one line: White, how it stands, Black. While it is played the
 * middle is Maia's bar (White's share on White's side) with Stockfish's eval
 * at the end of the line; once it is over, the result.
 */
export const GameRow: React.FC<{
  board: LiveBoard
  href: string
  /** The game the page is on (a game's own list of the others). */
  current?: boolean
  onClick?: () => void
  /** A number shown at the end of the line in place of the eval (what the list is sorted by). */
  note?: { text: string; title: string }
}> = ({ board, href, current = false, onClick, note }) => {
  const done = board.status === 'done'
  const name = (white: boolean) => {
    const won = done && board.result === (white ? '1-0' : '0-1')
    const player = white ? board.white : board.black
    return (
      <span
        className={`flex min-w-0 items-center gap-1 sm:gap-1.5 ${
          white ? 'justify-end' : ''
        } ${done && !won ? 'text-secondary' : 'text-primary'} ${
          won ? 'font-semibold' : ''
        }`}
      >
        <Flag
          player={player}
          className="!h-2.5 !w-[15px] sm:!h-3 sm:!w-[18px]"
        />
        <span className="min-w-0 truncate">{surname(player.name)}</span>
      </span>
    )
  }
  return (
    <Link
      href={href}
      onClick={onClick}
      aria-current={current ? 'page' : undefined}
      className={`grid h-9 grid-cols-[1.5rem_minmax(0,1fr)_3rem_minmax(0,1fr)_2.5rem] items-center gap-2 rounded-md px-2 text-sm transition-colors sm:grid-cols-[1.75rem_minmax(0,1fr)_6rem_minmax(0,1fr)_2.75rem] sm:gap-3 ${
        current ? 'bg-white/10' : 'hover:bg-white/[0.07]'
      }`}
      style={{ contentVisibility: 'auto', containIntrinsicSize: '0 2.25rem' }}
    >
      <span className="text-right text-xs tabular-nums text-secondary/70">
        {board.board ?? ''}
      </span>
      {name(true)}
      {done ? (
        <span className="text-center text-xs font-semibold tabular-nums text-primary">
          {resultText(board.result)}
        </span>
      ) : board.status === 'live' ? (
        <SlimBar bar={board.bar} />
      ) : (
        <span className="text-center text-xs text-secondary/60">v</span>
      )}
      {name(false)}
      {note ? (
        <span
          className="text-right text-xs tabular-nums text-human-2"
          title={note.title}
        >
          {note.text}
        </span>
      ) : (
        <span
          className="text-right text-xs tabular-nums text-engine-2"
          title="Stockfish, from White's side"
        >
          {board.status === 'live'
            ? formatEval(board.sf_cp, board.sf_mate)
            : ''}
        </span>
      )}
    </Link>
  )
}

const PlayerLine: React.FC<{
  player: LivePlayer
  white: boolean
  board: LiveBoard
  clock: number | null
}> = ({ player, white, board, clock }) => {
  const toMove =
    board.status === 'live' && (board.fen.split(' ')[1] !== 'b') === white
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-1.5">
      <span className="flex min-w-0 items-center gap-1.5 text-sm text-primary">
        <Flag player={player} className="self-center" />
        <span className="min-w-0 truncate">{surname(player.name)}</span>
      </span>
      <span
        className={`shrink-0 text-xs tabular-nums ${
          board.status === 'done'
            ? 'font-semibold text-primary'
            : toMove
              ? 'text-primary'
              : 'text-secondary/70'
        }`}
      >
        {board.status === 'done'
          ? gamePoints(board.result, white)
          : formatClock(clock)}
      </span>
    </div>
  )
}

/** When the round's file was fetched: by the feed's clock and by ours. */
export interface Fetched {
  asOf: number
  at: number
}

/** The name at the left end of a small board's bar. */
const barName = 'w-7 shrink-0 text-[10px] font-semibold leading-none'

/**
 * Maia's chances across a small board, as the bar beside a large one reads:
 * White's share, the draw's, Black's, each with its number where it fits.
 */
const MaiaStrip: React.FC<{ bar: LiveBoard['bar'] }> = ({ bar }) => {
  const pct = (v: number) => `${Math.round(v * 100)}%`
  const seg = (v: number, cls: string, grow = false) => (
    <div
      className={`flex items-center justify-center overflow-hidden text-[9px] font-bold tabular-nums leading-none transition-[width] duration-500 ease-out ${
        grow ? 'min-w-0 flex-1' : 'shrink-0'
      } ${cls}`}
      style={grow ? undefined : { width: `${v * 100}%` }}
    >
      {v >= 0.14 ? Math.round(v * 100) : ''}
    </div>
  )
  return (
    <div className="flex h-3.5 items-center">
      <span className={`${barName} text-human-2`}>Maia</span>
      {bar ? (
        <div
          className="flex h-full min-w-0 flex-1 overflow-hidden rounded-sm border border-white/25"
          title={`Maia: White wins ${pct(bar[0])}, draw ${pct(bar[1])}, Black wins ${pct(bar[2])}`}
        >
          {seg(bar[0], 'bg-[#f1eee9] text-black')}
          {/* The draw's share is what is left between the two. */}
          {seg(bar[1], 'bg-[#8f8a88] text-black', true)}
          {seg(bar[2], 'bg-[#2a2526] text-white')}
        </div>
      ) : (
        <div
          className="h-full min-w-0 flex-1 rounded-sm border border-white/15 bg-white/[0.04]"
          title="Maia is reading the position"
        />
      )}
    </div>
  )
}

/** Stockfish's eval across a small board: White's share from the left. */
const EvalStrip: React.FC<{
  cp: number | null | undefined
  mate: number | null | undefined
}> = ({ cp, mate }) => {
  const white = cp == null ? 0.5 : 0.5 + 0.5 * Math.tanh(cp / 300)
  const text = formatEval(cp, mate)
  return (
    <div className="flex h-3.5 items-center">
      <span className={`${barName} text-engine-2`}>SF</span>
      <div
        className="relative h-full min-w-0 flex-1 rounded-sm border border-white/10 bg-[#1f2a36]"
        title={`Stockfish ${text}, from White's side`}
      >
        <div
          className="h-full rounded-l-sm bg-engine-2/80 transition-[width] duration-500 ease-out"
          style={{ width: `${white * 100}%` }}
        />
        <div className="absolute inset-y-0 left-1/2 w-px bg-white/25" />
        {text ? (
          <span
            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-sm border border-engine-2/60 bg-[#141a21] px-0.5 font-mono text-[9px] font-semibold tabular-nums leading-[10px] text-white transition-[left] duration-500 ease-out"
            style={{ left: `${Math.min(86, Math.max(14, white * 100))}%` }}
          >
            {text}
          </span>
        ) : null}
      </div>
    </div>
  )
}

/**
 * A board drawn small: the two players and their clocks, the position,
 * Maia's bar and the eval. A link to the game, or with `onPick` a button.
 * With `bars`, under a game in play are Maia's bar and Stockfish's, each
 * by name (and the room for them is kept under any other).
 */
export const BoardCard: React.FC<{
  board: LiveBoard
  fetched: Fetched
  href?: string
  onPick?: () => void
  title?: string
  note?: { text: string; title: string }
  bars?: boolean
}> = ({ board, fetched, href, onPick, title, note, bars = false }) => {
  const now = useNow(1000)
  const clocks = runningClocks(
    board,
    feedElapsed(board.moved_utc, fetched.asOf, fetched.at, now),
  )
  const frame =
    'flex min-w-0 flex-col gap-1 rounded-lg p-1.5 transition-colors hover:bg-white/[0.06] sm:gap-1.5 sm:p-2'
  const body = (
    <>
      <PlayerLine
        player={board.black}
        white={false}
        board={board}
        clock={clocks.black}
      />
      <MiniBoard fen={board.fen} lastMove={board.last?.uci} />
      <PlayerLine
        player={board.white}
        white
        board={board}
        clock={clocks.white}
      />
      {bars ? (
        <div className="flex h-8 flex-col justify-between">
          {board.status === 'live' ? (
            <>
              <MaiaStrip bar={board.bar} />
              <EvalStrip cp={board.sf_cp} mate={board.sf_mate} />
            </>
          ) : null}
        </div>
      ) : (
        <div className="flex h-4 items-center gap-2">
          <SlimBar
            bar={board.status === 'live' ? board.bar : null}
            className={`flex-1 ${board.status === 'live' ? '' : 'invisible'}`}
          />
          {note ? (
            <span
              className="w-8 shrink-0 text-right text-xs tabular-nums text-human-2"
              title={note.title}
            >
              {note.text}
            </span>
          ) : board.status === 'live' ? (
            <span
              className="w-8 shrink-0 text-right text-xs tabular-nums text-engine-2"
              title="Stockfish, from White's side"
            >
              {formatEval(board.sf_cp, board.sf_mate)}
            </span>
          ) : null}
        </div>
      )}
    </>
  )
  return onPick ? (
    <button
      type="button"
      onClick={onPick}
      title={title}
      className={`w-full text-left ${frame}`}
    >
      {body}
    </button>
  ) : (
    <Link href={href ?? '#'} title={title} className={frame}>
      {body}
    </Link>
  )
}
