/*
 * The pieces of a live game's page, laid out as the World Championship
 * broadcast was: the players and the moves on the left, the board between
 * Maia's bar and Stockfish's in the middle, Maia's moves on the right.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react'

import { FlipIcon } from 'src/components/Common/Icons'
import { feedMark } from 'src/components/WCh/feed'
import { MarkChip, fitsLabel, useElementSize } from 'src/components/WCh/ui'

import {
  LivePlayer,
  LivePly,
  Wdl,
  formatClock,
  formatEval,
  formatNodes,
  formatShare,
  fullName,
  surname,
} from './feed'
import { GlanceChart, KeyMoments, Story } from './GameStory'
import { Flag, Photo } from './players'
import { SideSummary, summarise } from './summary'

export const MAIA = 'rgb(254 127 109)'
export const ENGINE = 'rgb(90 157 215)'
export const BAR_W = 26

type Side = 'white' | 'black'

const pct = (v: number) => `${Math.round(v * 100)}%`

export const SideMark: React.FC<{ side: Side }> = ({ side }) => (
  <span
    title={side === 'white' ? 'White' : 'Black'}
    className={`inline-block h-3.5 w-3.5 shrink-0 rounded-full ${
      side === 'white'
        ? 'bg-[#f1eee9]'
        : 'bg-[#141112] ring-1 ring-inset ring-white/50'
    }`}
  />
)

/** The points a side has from the game, once it's over. */
export const pointsOf = (result: string | undefined, side: Side) =>
  result === '1/2-1/2'
    ? '½'
    : result === '1-0'
      ? side === 'white'
        ? '1'
        : '0'
      : result === '0-1'
        ? side === 'white'
          ? '0'
          : '1'
        : ''

export const PlayerRow: React.FC<{
  player: LivePlayer | undefined
  side: Side
  clock: number | null
  active: boolean
  /** How long the side to move has been thinking (s). */
  thinking: number
  points: string
  /** The player's place and points in the tournament ("#3 · 8½ pts"). */
  standing?: string
}> = ({ player, side, clock, active, thinking, points, standing }) => (
  <div className="flex items-center gap-2.5 px-3 py-2.5">
    <Photo player={player} size={64} />
    <div className="min-w-0 flex-1">
      <p className="flex items-center gap-2 text-[15px] font-semibold leading-5 text-white">
        <SideMark side={side} />
        <span className="min-w-0 flex-1 truncate">
          {fullName(player?.name)}
        </span>
        {points ? <span className="tabular-nums">{points}</span> : null}
      </p>
      <p className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap text-xs text-white/55">
        <Flag player={player} />
        {player?.title ? <span>{player.title}</span> : null}
        {player?.rating ? (
          <span className="tabular-nums">{player.rating}</span>
        ) : null}
        {standing ? (
          <span
            title="Place and points in the tournament"
            className="rounded bg-white/[0.08] px-1.5 tabular-nums text-white/75"
          >
            {standing}
          </span>
        ) : null}
      </p>
      <div className="mt-1 flex items-center justify-end gap-2">
        {active ? (
          <span className="text-[11px] tabular-nums text-emerald-300">
            thinking {formatClock(thinking)}
          </span>
        ) : null}
        <span
          className={`rounded-md px-2 py-0.5 font-mono text-[19px] font-semibold tabular-nums leading-6 ${
            active ? 'bg-emerald-400 text-black' : 'text-white/45'
          }`}
        >
          {formatClock(clock) || '-:--'}
        </span>
      </div>
    </div>
  </div>
)

/** A player and a clock in half a row (phones). */
export const PlayerHalf: React.FC<{
  player: LivePlayer | undefined
  side: Side
  clock: number | null
  active: boolean
  points: string
  standing?: string
  alignRight?: boolean
}> = ({ player, side, clock, active, points, standing, alignRight }) => (
  <div
    className={`flex min-w-0 flex-1 items-center gap-2 ${alignRight ? 'flex-row-reverse text-right' : ''}`}
  >
    <SideMark side={side} />
    <div className="min-w-0">
      <p className="truncate text-sm font-semibold leading-4 text-white">
        {surname(player?.name)}
        {points ? <span className="ml-1.5 tabular-nums">{points}</span> : null}
      </p>
      <p
        className={`flex items-center gap-1 text-[10px] leading-3 text-white/50 ${
          alignRight ? 'flex-row-reverse' : ''
        }`}
      >
        <Flag player={player} className="!h-2.5 !w-[15px]" />
        <span className="truncate">
          {[player?.title, player?.rating, standing?.replace(' pts', '')]
            .filter(Boolean)
            .join(' ')}
        </span>
      </p>
    </div>
    <span
      className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-sm font-semibold tabular-nums ${
        active ? 'bg-emerald-400 text-black' : 'text-white/55'
      }`}
    >
      {formatClock(clock) || '-:--'}
    </span>
  </div>
)

const MaiaCheck = () => (
  <span
    title="Maia's first choice"
    className="material-symbols-outlined !text-[15px] text-human-1"
  >
    check
  </span>
)

/** A move Maia put first: a check and the probability it gave it. */
const MaiaHit: React.FC<{ p: number }> = ({ p }) => (
  <span className="flex items-center gap-0.5 text-[11px] tabular-nums text-human-1">
    <MaiaCheck />
    {pct(p)}
  </span>
)

/** Maia's probability for a move it didn't put first: its rank and a bar. */
const MissBar: React.FC<{ rank: number; p: number }> = ({ rank, p }) => (
  <span
    className="flex items-center gap-1"
    title={`Maia's #${rank} choice, ${formatShare(p)}`}
  >
    <span className="text-[10px] tabular-nums text-white/55">#{rank}</span>
    <span className="relative h-1 w-6 overflow-hidden rounded-full bg-white/10">
      <span
        className="absolute inset-y-0 left-0 rounded-full"
        style={{
          width: `${Math.max(p, 0.04) * 100}%`,
          background: 'rgb(254 127 109 / 0.7)',
        }}
      />
    </span>
  </span>
)

const Cell: React.FC<{
  p: LivePly
  active: boolean
  onClick: () => void
}> = ({ p, active, onClick }) => {
  const mark = feedMark(p.grade)
  return (
    <button
      type="button"
      data-sel={active}
      onClick={onClick}
      className={`flex h-7 min-w-0 items-center justify-between gap-1 px-2 text-sm hover:bg-glass-stronger ${
        active ? 'bg-glass-strong' : ''
      }`}
    >
      <span className="flex min-w-0 items-center gap-1 truncate">
        {p.played?.san}
        {mark ? <MarkChip mark={mark} /> : null}
      </span>
      {p.played ? (
        p.played.rank_elite === 1 ? (
          <MaiaHit p={p.played.p_elite} />
        ) : (
          <MissBar rank={p.played.rank_elite} p={p.played.p_elite} />
        )
      ) : null}
    </button>
  )
}

/**
 * The moves, each with what Maia made of it. While the game is on, the cell
 * after the last move follows it.
 */
export const MoveList: React.FC<{
  plies: Map<number, LivePly>
  last: number
  /** The ply on the board. */
  at: number
  /** Following the game: the board moves on with it. */
  following: boolean
  over: boolean
  onPick: (ply: number) => void
  onFollow: () => void
  className?: string
}> = ({
  plies,
  last,
  at,
  following,
  over,
  onPick,
  onFollow,
  className = '',
}) => {
  const ref = useRef<HTMLDivElement>(null)
  const live = following && !over
  // Following: the end of the list; otherwise the move on the board, in view.
  useEffect(() => {
    const list = ref.current
    if (!list) return
    if (live) {
      list.scrollTop = list.scrollHeight
      return
    }
    const el = list.querySelector<HTMLElement>('[data-sel="true"]')
    if (!el) return
    const top = el.offsetTop
    if (top < list.scrollTop) list.scrollTop = top
    else if (top + el.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = top + el.offsetHeight - list.clientHeight
  }, [at, live, last])

  const rows: number[] = []
  for (let n = 1; n <= last; n += 2) rows.push(n)
  const cell = (n: number) => {
    const p = plies.get(n)
    return p?.played ? (
      <Cell p={p} active={!live && at === n} onClick={() => onPick(n)} />
    ) : (
      <span />
    )
  }
  const liveCell = (
    <button
      type="button"
      data-sel={live}
      onClick={onFollow}
      className={`flex h-7 items-center px-2 text-xs ${
        live
          ? 'bg-rose-500/20 font-semibold text-rose-100 ring-1 ring-inset ring-rose-400/60'
          : 'text-rose-200/90 hover:bg-glass-stronger'
      }`}
    >
      <span className="mr-1.5 h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />
      live
    </button>
  )
  const number = (no: number) => (
    <span className="flex h-7 items-center justify-center bg-glass-strong text-xs text-white/60">
      {no}
    </span>
  )
  return (
    <div
      ref={ref}
      className={`red-scrollbar relative grid min-h-0 auto-rows-min grid-cols-[2.25rem_1fr_1fr] overflow-y-auto text-white/90 ${className}`}
    >
      {rows.map((n) => (
        <React.Fragment key={n}>
          {number((n + 1) / 2)}
          {cell(n)}
          {n + 1 <= last ? cell(n + 1) : over ? <span /> : liveCell}
        </React.Fragment>
      ))}
      {/* White to move: the live cell opens the next row. */}
      {!over && last % 2 === 0 ? (
        <>
          {number(last / 2 + 1)}
          {liveCell}
          <span />
        </>
      ) : null}
    </div>
  )
}

export const MoveListLegend = () => (
  <p className="flex items-center justify-center gap-3 border-y border-glass-border py-1 text-[10px] text-white/45">
    <span className="flex items-center gap-0.5">
      <MaiaCheck /> Maia&apos;s first choice
    </span>
    <span>
      <span className="text-white/60">#2</span> its second
    </span>
  </p>
)

export const Controls: React.FC<{
  at: number
  last: number
  go: (ply: number) => void
  onFlip: () => void
}> = ({ at, last, go, onFlip }) => (
  <div className="grid grid-cols-5 text-white/70">
    <button
      type="button"
      aria-label="Flip the board"
      title="Flip the board (F)"
      onClick={onFlip}
      className="flex h-8 items-center justify-center opacity-70 hover:bg-glass-stronger hover:opacity-100"
    >
      {FlipIcon}
    </button>
    {(
      [
        ['first_page', 0, 'The start'],
        ['arrow_back_ios', at - 1, 'Back a move'],
        ['arrow_forward_ios', at + 1, 'On a move'],
        ['last_page', last, 'The latest move'],
      ] as [string, number, string][]
    ).map(([icon, to, label]) => (
      <button
        key={icon}
        type="button"
        aria-label={label}
        title={label}
        onClick={() => go(to)}
        className="flex h-8 items-center justify-center hover:bg-glass-stronger hover:text-white"
      >
        <span className="material-symbols-outlined !text-[18px]">{icon}</span>
      </button>
    ))}
  </div>
)

/** What the arrows on the board are. */
export const ArrowLegend: React.FC<{ third?: string }> = ({ third }) => (
  <div className="flex items-center justify-center gap-4 text-[11px] font-normal text-white/60">
    {(
      [
        ['Maia', MAIA],
        ['Stockfish', ENGINE],
        ...(third ? [[third, '#e8e8e8']] : []),
      ] as [string, string][]
    ).map(([label, c]) => (
      <span key={label} className="flex items-center gap-1.5">
        <svg width="18" height="8" viewBox="0 0 18 8" aria-hidden>
          <line x1="0" y1="4" x2="12" y2="4" stroke={c} strokeWidth="2.5" />
          <path d="M11 0.5 L17.5 4 L11 7.5 Z" fill={c} />
        </svg>
        {label}
      </span>
    ))}
  </div>
)

/**
 * Maia's chances beside the board: each side's share at its end of the board
 * (Black's at the top, White's at the bottom, until the board is flipped).
 */
export const HumanBar: React.FC<{
  bar: Wdl | null
  size?: string
  flipped?: boolean
}> = ({ bar, size = 'var(--board)', flipped = false }) => {
  const [ref, { height }] = useElementSize<HTMLDivElement>()
  if (!bar)
    return (
      <div
        className="flex w-full items-center justify-center rounded border border-white/15 bg-white/[0.04] text-[11px] text-white/35"
        style={{ height: size }}
        title="Maia is reading the position"
      >
        –
      </div>
    )
  const seg = (v: number, cls: string, label: string) => (
    <div
      className={`flex items-center justify-center overflow-hidden text-[13px] font-bold tabular-nums transition-all duration-500 ${cls}`}
      style={{ height: `${v * 100}%` }}
      title={label}
    >
      {fitsLabel(v, height, true) ? Math.round(v * 100) : ''}
    </div>
  )
  return (
    <div
      ref={ref}
      className={`flex w-full overflow-hidden rounded border border-white/25 ${
        flipped ? 'flex-col-reverse' : 'flex-col'
      }`}
      style={{ height: size }}
    >
      {seg(bar[2], 'bg-[#2a2526] text-white', `Black wins ${pct(bar[2])}`)}
      {seg(bar[1], 'bg-[#8f8a88] text-black', `Draw ${pct(bar[1])}`)}
      {seg(bar[0], 'bg-[#f1eee9] text-black', `White wins ${pct(bar[0])}`)}
    </div>
  )
}

/** Stockfish's eval beside the board, from White's side. */
export const EvalBar: React.FC<{
  cp: number | null | undefined
  mate?: number | null
  nodes?: number | null
  size?: string
  compact?: boolean
  /** White's share at the top, as on a flipped board. */
  flipped?: boolean
}> = ({
  cp,
  mate,
  nodes,
  size = 'var(--board)',
  compact = false,
  flipped = false,
}) => {
  const white = cp == null ? 0.5 : 0.5 + 0.5 * Math.tanh(cp / 300)
  const text = formatEval(cp, mate)
  const edge = (flipped ? white : 1 - white) * 100
  return (
    <div
      className={`relative flex w-full flex-col rounded border border-white/10 bg-[#1f2a36] ${
        flipped ? 'justify-start' : 'justify-end'
      }`}
      style={{ height: size }}
      title={`Stockfish ${text}${nodes ? `, ${formatNodes(nodes)} nodes` : ''}`}
    >
      <div
        className={`bg-engine-2/80 transition-all duration-500 ${
          flipped ? 'rounded-t' : 'rounded-b'
        }`}
        style={{ height: `${white * 100}%` }}
      />
      <div className="absolute inset-x-0 top-1/2 h-px bg-white/25" />
      {text ? (
        <span
          className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded border border-engine-2/60 bg-[#141a21] py-px font-mono ${compact ? 'px-0.5 text-[9px]' : 'px-1 text-[10px]'} font-semibold tabular-nums text-white transition-all duration-500`}
          style={{ top: `${Math.min(96, Math.max(4, edge))}%` }}
        >
          {text}
        </span>
      ) : null}
    </div>
  )
}

const ordinal = (n: number) => {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}

/** "15. " or "15... " before the move that leads to `ply`. */
const moveNo = (ply: number) =>
  `${Math.ceil(ply / 2)}${ply % 2 ? '. ' : '... '}`

const share = (n: number, of: number) =>
  of ? `${Math.round((n / of) * 100)}%` : '–'

const SummaryRow: React.FC<{
  side: Side
  player: LivePlayer | undefined
  sum: SideSummary
}> = ({ side, player, sum }) => (
  <div className="grid grid-cols-[1fr_84px_84px] items-center gap-2 px-4 py-1.5 text-sm">
    <span className="flex min-w-0 items-center gap-2 font-medium text-white/90">
      <SideMark side={side} />
      <span className="truncate">{surname(player?.name)}</span>
    </span>
    <span className="text-right tabular-nums text-white/85">
      {share(sum.first, sum.moves)}
      <span className="ml-1 text-[11px] text-white/40">
        {sum.first}/{sum.moves}
      </span>
    </span>
    <span className="text-right tabular-nums text-white/85">
      {share(sum.top3, sum.moves)}
    </span>
  </div>
)

/** A finished game's result, large: the score, and who won. */
const ResultHead: React.FC<{
  result: string | undefined
  white: LivePlayer | undefined
  black: LivePlayer | undefined
  compact?: boolean
}> = ({ result, white, black, compact }) => {
  const decided = result === '1-0' || result === '0-1'
  const winner = result === '1-0' ? white : black
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-white/45">
        Game over
      </p>
      <h2 className="mt-0.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-white">
        <span
          className={`font-bold tabular-nums leading-none ${
            compact ? 'text-3xl' : 'text-4xl'
          }`}
        >
          {result === '1/2-1/2' ? '½-½' : decided ? result : ''}
        </span>
        <span
          className={`font-semibold ${compact ? 'text-lg' : 'text-xl'} leading-tight`}
        >
          {decided
            ? `${surname(winner?.name) || (result === '1-0' ? 'White' : 'Black')} won`
            : result === '1/2-1/2'
              ? 'Draw'
              : ''}
        </span>
      </h2>
    </div>
  )
}

/** Back to a finished game's summary, from any other move of it. */
const SummaryButton: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="flex w-full shrink-0 items-center justify-center gap-1.5 bg-human-1 px-3 py-2 text-sm font-semibold text-black transition hover:brightness-110"
  >
    <span className="material-symbols-outlined !text-[18px]">analytics</span>
    Game summary
  </button>
)

/**
 * A finished game: how well Maia read each player, its win chances through
 * the game, and the key moments.
 */
const Summary: React.FC<{
  plies: Map<number, LivePly>
  last: number
  white: LivePlayer | undefined
  black: LivePlayer | undefined
  story: Story
  /** The time control's base, in seconds (what a long think is). */
  base?: number | null
  compact?: boolean
}> = ({ plies, last, white, black, story, base, compact }) => {
  const sum = useMemo(() => summarise(plies, last, base), [plies, last, base])
  // MaiaGM's game if it read any of it (a position it didn't reach in time keeps Maia's own reading).
  const who = useMemo(
    () =>
      [...plies.values()].some((p) => (p.moves_source ?? 'maia') !== 'maia')
        ? 'MaiaGM'
        : 'Maia',
    [plies],
  )
  return (
    <div className="red-scrollbar min-h-0 flex-1 overflow-y-auto pb-2">
      <div className="grid grid-cols-[1fr_84px_84px] items-end gap-2 px-4 pb-1 pt-1 text-[10px] text-white/40">
        <span className="text-[14px] font-semibold" style={{ color: MAIA }}>
          {who} called
        </span>
        <span className="text-right">First choice</span>
        <span className="text-right">In its top 3</span>
      </div>
      <SummaryRow side="white" player={white} sum={sum.white} />
      <SummaryRow side="black" player={black} sum={sum.black} />
      <div className={compact ? 'px-2.5' : 'px-4'}>
        <GlanceChart
          plies={plies}
          last={last}
          moments={sum.moments}
          story={story}
          white={white}
          black={black}
          who={who}
        />
        <KeyMoments
          moments={sum.moments}
          story={story}
          white={white}
          black={black}
          who={who}
        />
      </div>
    </div>
  )
}

/**
 * The position on the board as Maia reads it: who is to move, the move then
 * played (once it has been), each of Maia's moves with its chance, and
 * Stockfish's eval after it.
 */
export const MovePanel: React.FC<{
  pos: LivePly
  /** The position after the move played from here, once it has been. */
  next: LivePly | undefined
  mover: LivePlayer | undefined
  /**
   * The game is over and its summary is up: at the last position, or while a
   * moment picked from the summary is on the board.
   */
  story: Story | null
  /** The time control's base, in seconds. */
  base?: number | null
  /** Back to the summary, when the game is over and another move is up. */
  onSummary?: () => void
  result: string | undefined
  plies: Map<number, LivePly>
  last: number
  white: LivePlayer | undefined
  black: LivePlayer | undefined
  /** Pointing at a move shows it on the board. */
  onShow: (uci: string | null) => void
  shown: string | null
  className?: string
}> = ({
  pos,
  next,
  mover,
  story,
  base,
  onSummary,
  result,
  plies,
  last,
  white,
  black,
  onShow,
  shown,
  className = '',
}) => {
  const who = surname(mover?.name) || (pos.side === 'white' ? 'White' : 'Black')
  const gm = (pos.moves_source ?? 'maia') !== 'maia'
  const played = next?.played ?? null
  const over = !!story
  const final = over && !played
  const mark = feedMark(next?.grade)
  const top = Math.max(0.01, ...pos.moves.map((m) => m.p_elite))
  const risk = pos.blunder_risk
  return (
    <div
      className={`flex min-h-0 flex-col overflow-hidden rounded-md border border-glass-border bg-glass backdrop-blur-md ${className}`}
    >
      {onSummary ? <SummaryButton onClick={onSummary} /> : null}
      <div className="px-4 pb-2.5 pt-3">
        {final ? (
          <ResultHead result={result} white={white} black={black} />
        ) : (
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold leading-6 text-white">
            {played
              ? `Here ${who} played ${moveNo(pos.ply + 1)}${played.san}`
              : `What will ${who} play?`}
            {mark ? <MarkChip mark={mark} size="md" /> : null}
          </h2>
        )}
        {played ? (
          <p className="mt-0.5 text-xs text-white/50">
            {gm ? 'MaiaGM' : 'Maia'} gave it{' '}
            <b className="font-semibold text-white/80">
              {formatShare(played.p_elite)}
            </b>
            {played.rank_elite === 1
              ? ', its first choice'
              : played.rank_elite
                ? `, its ${ordinal(played.rank_elite)} choice`
                : ''}
            {mark && next?.wp_loss
              ? `. It gave up ${Math.round(next.wp_loss * 100)} points of win chance`
              : ''}
            .
          </p>
        ) : null}
        {risk != null && !over ? (
          <p className="mt-0.5 text-xs text-white/50">
            <span title="Maia's chance that the mover plays a move that gives up a tenth of the win chance or more here. Even in the riskiest positions most moves are fine.">
              Chance of a blunder here:{' '}
              <b className="font-semibold text-white/80">{formatShare(risk)}</b>
            </span>
          </p>
        ) : null}
      </div>

      {story ? (
        <Summary
          plies={plies}
          last={last}
          white={white}
          black={black}
          story={story}
          base={base}
        />
      ) : (
        <div className="red-scrollbar min-h-0 flex-1 overflow-y-auto pb-2">
          <div className="grid grid-cols-[104px_1fr_40px_56px] items-end gap-2 px-4 pb-1.5 pt-1 text-[10px] text-white/40">
            <span>Move</span>
            <span
              className="text-[14px] font-semibold"
              style={{ color: MAIA }}
              title={
                gm
                  ? pos.moves_source === 'maiagm'
                    ? 'MaiaGM, our model of elite rapid and blitz play, with a deeper look at every move'
                    : 'MaiaGM, our model of elite rapid and blitz play'
                  : undefined
              }
            >
              {gm ? 'MaiaGM' : 'Maia'}
            </span>
            <span />
            <span className="text-right" style={{ color: ENGINE }}>
              Stockfish
            </span>
          </div>
          {pos.moves.length === 0 ? (
            <p className="px-4 py-3 text-sm text-white/45">
              Maia is reading the position…
            </p>
          ) : null}
          {pos.moves.slice(0, 10).map((m, i) => {
            const isPlayed = played?.uci === m.uci
            return (
              <div
                key={m.uci}
                onMouseEnter={() => onShow(m.uci)}
                onMouseLeave={() => onShow(null)}
                className={`grid h-7 w-full grid-cols-[104px_1fr_40px_56px] items-center gap-2 px-4 text-left text-sm ${
                  isPlayed
                    ? 'bg-white/[0.09]'
                    : shown === m.uci
                      ? 'bg-glass-stronger'
                      : ''
                }`}
              >
                <span className="flex items-center gap-1.5 font-medium text-white/90">
                  {m.san}
                  {isPlayed ? (
                    <span className="rounded-sm bg-white/15 px-1 text-[9px] uppercase leading-[14px] text-white/80">
                      played
                    </span>
                  ) : null}
                </span>
                <span className="relative h-2 rounded-sm bg-white/[0.05]">
                  <span
                    className="block h-2 rounded-sm transition-[width] duration-700"
                    style={{
                      width: `${(m.p_elite / top) * 100}%`,
                      background: i === 0 ? MAIA : 'rgb(254 127 109 / 0.55)',
                    }}
                  />
                </span>
                <span className="text-right text-xs tabular-nums text-white/70">
                  {formatShare(m.p_elite)}
                </span>
                <span
                  className="text-right font-mono text-xs tabular-nums"
                  title={
                    m.sf_nodes
                      ? `Stockfish after this move, ${formatNodes(m.sf_nodes)} nodes`
                      : undefined
                  }
                  style={{
                    color:
                      m.uci === pos.sf_best ? ENGINE : 'rgba(255,255,255,0.55)',
                  }}
                >
                  {formatEval(m.sf_cp)}
                </span>
              </div>
            )
          })}
        </div>
      )}
      <p className="border-t border-glass-border px-4 py-2 text-[11px] leading-4 text-white/40">
        {gm ? 'MaiaGM' : 'Maia'} reads each position for these two players, at
        this time control and these clocks.
        {!over && pos.sf_nodes
          ? ` Stockfish searched ${formatNodes(pos.sf_nodes)} nodes here; its choice is in blue.`
          : ''}
      </p>
    </div>
  )
}

/** How many of Maia's moves a phone shows before "all" is asked for. */
const CHIPS = 6

/**
 * The move panel on a phone, as the World Championship broadcast had it:
 * Maia's moves as small chips, three to a row (the move, its chance,
 * Stockfish's eval after it). A tap shows the move on the board.
 */
export const MoveChips: React.FC<{
  pos: LivePly
  /** The position after the move played from here, once it has been. */
  next: LivePly | undefined
  mover: LivePlayer | undefined
  /**
   * The game is over and its summary is up: at the last position, or while a
   * moment picked from the summary is on the board.
   */
  story: Story | null
  /** The time control's base, in seconds. */
  base?: number | null
  /** Back to the summary, when the game is over and another move is up. */
  onSummary?: () => void
  result: string | undefined
  plies: Map<number, LivePly>
  last: number
  white: LivePlayer | undefined
  black: LivePlayer | undefined
  onShow: (uci: string | null) => void
  shown: string | null
}> = ({
  pos,
  next,
  mover,
  story,
  base,
  onSummary,
  result,
  plies,
  last,
  white,
  black,
  onShow,
  shown,
}) => {
  const [all, setAll] = useState(false)
  const who = surname(mover?.name) || (pos.side === 'white' ? 'White' : 'Black')
  const gm = (pos.moves_source ?? 'maia') !== 'maia'
  const model = gm ? 'MaiaGM' : 'Maia'
  const played = next?.played ?? null
  const over = !!story
  const final = over && !played
  const mark = feedMark(next?.grade)
  const top = Math.max(0.01, ...pos.moves.map((m) => m.p_elite))
  const risk = pos.blunder_risk
  let chips = all ? pos.moves : pos.moves.slice(0, CHIPS)
  // The move played is always among them.
  if (!all && played && !chips.find((m) => m.uci === played.uci)) {
    const p = pos.moves.find((m) => m.uci === played.uci)
    if (p) chips = [...chips.slice(0, CHIPS - 1), p]
  }
  return (
    <div className="overflow-hidden rounded-md border border-glass-border bg-glass">
      {onSummary ? <SummaryButton onClick={onSummary} /> : null}
      <div className="flex items-center justify-between gap-2 px-2.5 pb-1 pt-1.5">
        {final ? (
          <ResultHead result={result} white={white} black={black} compact />
        ) : (
          <h2 className="flex min-w-0 items-center gap-1.5 text-[15px] font-semibold text-white">
            <span className="truncate">
              {played
                ? `Here ${who} played ${moveNo(pos.ply + 1)}${played.san}`
                : `What will ${who} play?`}
            </span>
            {mark ? <MarkChip mark={mark} /> : null}
          </h2>
        )}
        {over ? null : (
          <div className="flex shrink-0 items-center gap-1.5 text-[10px] text-white/45">
            <span className="text-[12px] font-semibold" style={{ color: MAIA }}>
              {model} %
            </span>
            <span style={{ color: ENGINE }}>SF</span>
            {pos.moves.length > CHIPS ? (
              <button
                type="button"
                onClick={() => setAll((x) => !x)}
                className="ml-1 text-white/55"
              >
                {all ? 'fewer' : `all ${pos.moves.length}`}
              </button>
            ) : null}
          </div>
        )}
      </div>
      {over ? null : played ? (
        <p className="px-2.5 pb-1 text-[12px] text-white/50">
          {model} gave it{' '}
          <b className="font-semibold text-white/80">
            {formatShare(played.p_elite)}
          </b>
          {played.rank_elite === 1
            ? ', its first choice'
            : played.rank_elite
              ? `, its ${ordinal(played.rank_elite)} choice`
              : ''}
          .
        </p>
      ) : risk != null ? (
        <p className="px-2.5 pb-1 text-[12px] text-white/50">
          Chance of a blunder here:{' '}
          <b className="font-semibold text-white/80">{formatShare(risk)}</b>
        </p>
      ) : null}
      {story ? (
        <Summary
          plies={plies}
          last={last}
          white={white}
          black={black}
          story={story}
          base={base}
          compact
        />
      ) : pos.moves.length === 0 ? (
        <p className="px-2.5 pb-2 text-[12px] text-white/45">
          Maia is reading the position…
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-1 px-1.5 pb-1.5">
          {chips.map((m, i) => {
            const isPlayed = played?.uci === m.uci
            return (
              <button
                key={m.uci}
                type="button"
                onClick={() => onShow(shown === m.uci ? null : m.uci)}
                className={`relative flex h-8 items-center justify-between gap-0.5 overflow-hidden rounded border px-1 pb-0.5 text-left ${
                  isPlayed
                    ? 'border-emerald-300/60 bg-emerald-400/[0.10]'
                    : shown === m.uci
                      ? 'border-white/25 bg-glass-stronger'
                      : i === 0
                        ? 'border-human-1/50 bg-white/[0.03]'
                        : 'border-white/10 bg-white/[0.03]'
                }`}
              >
                <span className="shrink-0 text-[13px] font-semibold tracking-tight text-white">
                  {m.san}
                </span>
                {/* Maia's % never shrinks; a tight chip clips the eval's end. */}
                <span className="ml-auto flex min-w-0 items-baseline gap-2 pl-1 tabular-nums">
                  <span
                    className="shrink-0 text-[13px] font-semibold"
                    style={{ color: MAIA }}
                  >
                    {formatShare(m.p_elite)}
                  </span>
                  <span
                    className="min-w-0 overflow-hidden whitespace-nowrap font-mono text-[11px] tracking-tight"
                    style={{
                      color:
                        m.uci === pos.sf_best
                          ? ENGINE
                          : 'rgba(255,255,255,0.5)',
                    }}
                  >
                    {formatEval(m.sf_cp)}
                  </span>
                </span>
                <span className="absolute inset-x-0 bottom-0 h-[2px] bg-white/[0.06]">
                  <span
                    className="block h-full transition-[width] duration-700"
                    style={{
                      width: `${(m.p_elite / top) * 100}%`,
                      background: i === 0 ? MAIA : 'rgb(254 127 109 / 0.6)',
                    }}
                  />
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * The moves on a phone: one row of chips that scrolls sideways, with a step
 * button at each end. While the game is on, the chip after the last move
 * follows it.
 */
export const MoveStrip: React.FC<{
  plies: Map<number, LivePly>
  last: number
  /** The ply on the board. */
  at: number
  following: boolean
  over: boolean
  onPick: (ply: number) => void
  onFollow: () => void
  onFlip: () => void
}> = ({ plies, last, at, following, over, onPick, onFollow, onFlip }) => {
  const ref = useRef<HTMLDivElement>(null)
  const live = following && !over
  // Following: the end of the strip; otherwise the move on the board, centred.
  useEffect(() => {
    const strip = ref.current
    if (!strip) return
    if (live) {
      strip.scrollLeft = strip.scrollWidth
      return
    }
    const el = strip.querySelector<HTMLElement>('[data-sel="true"]')
    strip.scrollLeft = el
      ? el.offsetLeft - (strip.clientWidth - el.offsetWidth) / 2
      : 0
  }, [at, live, last])

  const moves: number[] = []
  for (let n = 1; n <= last; n += 1) if (plies.get(n)?.played) moves.push(n)
  const step = (icon: string, to: number, label: string) => (
    <button
      type="button"
      aria-label={label}
      onClick={() => onPick(to)}
      className="flex h-10 w-9 shrink-0 items-center justify-center text-white/70"
    >
      <span className="material-symbols-outlined !text-[16px]">{icon}</span>
    </button>
  )
  return (
    <div className="flex items-center overflow-hidden rounded-md border border-glass-border bg-glass">
      <button
        type="button"
        aria-label="Flip the board"
        onClick={onFlip}
        className="flex h-10 w-9 shrink-0 items-center justify-center border-r border-glass-border opacity-70"
      >
        {FlipIcon}
      </button>
      {step('arrow_back_ios', at - 1, 'Back a move')}
      <div
        ref={ref}
        className="no-scrollbar relative flex flex-1 gap-0.5 overflow-x-auto py-1"
      >
        {moves.map((n) => {
          const played = plies.get(n)?.played
          const selected = !live && at === n
          return (
            <button
              key={n}
              type="button"
              data-sel={selected}
              onClick={() => onPick(n)}
              className={`flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-[13px] ${
                selected ? 'bg-white/15 text-white' : 'text-white/80'
              }`}
            >
              {n % 2 === 1 ? (
                <span className="text-[11px] text-white/40">
                  {(n + 1) / 2}.
                </span>
              ) : null}
              {played?.san}
              {played?.rank_elite === 1 ? <MaiaCheck /> : null}
            </button>
          )
        })}
        {over ? null : (
          <button
            type="button"
            data-sel={live}
            onClick={onFollow}
            className={`flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-[13px] ${
              live
                ? 'bg-rose-500/20 text-white ring-1 ring-inset ring-rose-400/60'
                : 'text-white/80'
            }`}
          >
            {last % 2 === 0 ? (
              <span className="text-[11px] text-white/40">{last / 2 + 1}.</span>
            ) : null}
            <span className="flex items-center gap-1 text-rose-200">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />
              live
            </span>
          </button>
        )}
      </div>
      {step('arrow_forward_ios', at + 1, 'On a move')}
    </div>
  )
}
