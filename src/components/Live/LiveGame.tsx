import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Head from 'next/head'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'

import Link from 'src/components/Common/Link'
import { feedBar } from 'src/components/WCh/feed'
import { WchBoard } from 'src/components/WCh/ui'

import {
  LiveManifest,
  LivePlayer,
  feedElapsed,
  fullName,
  resultText,
  runningClocks,
} from './feed'
import {
  ArrowLegend,
  BAR_W,
  Controls,
  ENGINE,
  EvalBar,
  HumanBar,
  MAIA,
  MoveChips,
  MoveList,
  MoveListLegend,
  MovePanel,
  MoveStrip,
  PlayerHalf,
  PlayerRow,
  pointsOf,
} from './gameParts'
import { GameNav } from './GameNav'
import { formatPoints, playerKey, standingsByPlayer } from './table'
import {
  useLiveEvent,
  useLiveGame,
  useLiveStandings,
  useNow,
} from './useLiveFeed'
import { Story } from './GameStory'
import { WinChances } from './WinChances'

/** The chart under the board. */
const PANE_H = 180
/** Three columns from here up; one centred column below. */
const WIDE_FROM = 1280
/** The row that leads to the round's other games (the narrow layout's). */
const NAV_H = 28 + 6

// --board: what the window leaves under the site's header. Wide: below the
// board go the labels row, the chart and a margin; across, the two side
// columns, the bars and the gaps. Narrow: the width less the two bars, short
// enough to leave the players and Maia's moves in sight.
const SIZE_CSS = `
.live-root {
  --avail-h: calc(100vh - ${70 + NAV_H}px);
  --avail-w: calc(100vw - 20px);
  --board: min(
    calc(min(var(--avail-w), 640px) - 78px),
    max(280px, calc(var(--avail-h) - 210px))
  );
}
@media (min-width: ${WIDE_FROM}px) {
  .live-root {
    --avail-h: calc(100vh - 70px);
    --board: min(680px, calc(var(--avail-h) - ${PANE_H + 76}px), calc(var(--avail-w) - 880px));
  }
}`
const COL_H = `calc(var(--board) + ${32 + PANE_H + 8}px)`

const arrow = (uci: string, brush: string): DrawShape => ({
  orig: uci.slice(0, 2) as Key,
  dest: uci.slice(2, 4) as Key,
  brush,
})

/** Whether the window is wide enough for three columns; null until we know. */
const useWide = () => {
  const [wide, setWide] = useState<boolean | null>(null)
  useEffect(() => {
    const query = window.matchMedia(`(min-width: ${WIDE_FROM}px)`)
    const read = () => setWide(query.matches)
    read()
    query.addEventListener('change', read)
    return () => query.removeEventListener('change', read)
  }, [])
  return wide
}

const lobbyHref = (event: string, manifest: LiveManifest | null) =>
  manifest?.section && manifest.round
    ? `/live/${event}?section=${manifest.section}&round=${manifest.round}`
    : `/live/${event}`

const StatusChip: React.FC<{ over: boolean; result: string | undefined }> = ({
  over,
  result,
}) =>
  over ? (
    <span className="shrink-0 rounded bg-white/10 px-2 py-0.5 text-sm font-semibold tabular-nums text-white">
      {resultText(result)}
    </span>
  ) : (
    <span className="flex shrink-0 items-center gap-1.5 rounded bg-rose-500/20 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-rose-100">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />
      Live
    </span>
  )

export const LiveGame: React.FC<{ eventId: string; gameId: string }> = ({
  eventId,
  gameId,
}) => {
  const { event } = useLiveEvent(eventId)
  const { status, manifest, plies, asOf, fetchedAt } = useLiveGame(
    eventId,
    gameId,
  )
  // The players' places in the table.
  const standings = useLiveStandings(
    eventId,
    manifest?.section ?? null,
    event?.sections.find((s) => s.id === manifest?.section)?.standings_utc,
  )
  const table = useMemo(() => standingsByPlayer(standings), [standings])
  const standing = (player: LivePlayer | undefined) => {
    const row = player ? table.get(playerKey(player)) : undefined
    return row ? `#${row.rank} · ${formatPoints(row.points)} pts` : undefined
  }
  const now = useNow(1000)
  const wide = useWide()
  /** The position looked at; null follows the game. */
  const [picked, setPicked] = useState<number | null>(null)
  /** A move of Maia's list being pointed at (UCI). */
  const [shown, setShown] = useState<string | null>(null)
  useEffect(() => {
    setPicked(null)
    setShown(null)
    setStoryAt(null)
  }, [gameId])

  const last = useMemo(() => Math.max(-1, ...Array.from(plies.keys())), [plies])
  const at = picked == null ? last : Math.min(picked, last)
  const pos = plies.get(at)
  const next = plies.get(at + 1)
  const over = !!manifest?.result && manifest.result !== '*'
  const following = picked == null
  // A finished game's summary stays up while a moment picked from it is on
  // the board (the position the move was played in); any other move brings
  // the move panel back.
  const [storyAt, setStoryAt] = useState<number | null>(null)
  /** The board from Black's side. */
  const [flipped, setFlipped] = useState(false)
  const flip = useCallback(() => setFlipped((v) => !v), [])
  const pinned = over && storyAt !== null && at === storyAt - 1

  const go = useCallback(
    (n: number) => {
      setShown(null)
      setPicked(n >= last ? null : Math.max(0, n))
    },
    [last],
  )
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return
      // With Shift the arrows go from board to board.
      if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'f' || e.key === 'F') flip()
      else if (e.key === 'ArrowLeft') go(at - 1)
      else if (e.key === 'ArrowRight') go(at + 1)
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(last)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [at, last, go, flip])

  const title = manifest
    ? `${fullName(manifest.white?.name)} vs ${fullName(manifest.black?.name)}`
    : 'Live game'
  const section = event?.sections.find((s) => s.id === manifest?.section)
  const roundName = section?.rounds.find((r) => r.id === manifest?.round)?.name
  const where = [
    section?.name,
    roundName,
    manifest?.board != null ? `Board ${manifest.board}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  if (!pos)
    return (
      <main className="mx-auto w-full max-w-[1100px] px-4 py-16 text-center md:px-6">
        <Head>
          <title>{`${title} · Maia Chess`}</title>
        </Head>
        <p className="text-secondary">
          {status === 'loading'
            ? 'Fetching the game...'
            : status === 'missing'
              ? 'This game is not in the feed.'
              : 'The live feed can not be reached. This page keeps trying.'}
        </p>
        <Link
          href={`/live/${eventId}`}
          className="mt-4 inline-block text-sm text-human-2 hover:underline"
        >
          All boards
        </Link>
      </main>
    )

  const whiteToMove = pos.side === 'white'
  const ticking = at === last && !over && at > 0
  const elapsed = feedElapsed(
    pos.seen_utc ?? manifest?.moved_utc,
    asOf,
    fetchedAt,
    now,
  )
  const clocks = ticking
    ? runningClocks(
        {
          fen: pos.fen,
          status: 'live',
          ply: at,
          clock_white_s: pos.clock_white_s,
          clock_black_s: pos.clock_black_s,
        },
        elapsed,
      )
    : { white: pos.clock_white_s ?? null, black: pos.clock_black_s ?? null }
  const onMove = ticking ? pos.side : null
  const bar = feedBar(pos)

  const shapes: DrawShape[] = []
  if (pos.sf_best) shapes.push(arrow(pos.sf_best, 'engine'))
  if (pos.maia_best) shapes.push(arrow(pos.maia_best, 'maia'))
  if (shown) shapes.push(arrow(shown, 'you'))
  else if (next?.played) shapes.push(arrow(next.played.uci, 'you'))

  const head = (
    <>
      <Head>
        <title>{`${title} · Live with Maia`}</title>
      </Head>
      <style>{SIZE_CSS}</style>
    </>
  )
  const back = (
    <Link
      href={lobbyHref(eventId, manifest)}
      className="flex min-w-0 items-center gap-1 text-sm font-semibold text-white hover:text-human-1"
    >
      <span className="material-symbols-outlined !text-base">arrow_back</span>
      <span className="truncate">{event?.name ?? 'All boards'}</span>
    </Link>
  )
  const nav = (
    <GameNav
      eventId={eventId}
      roundId={manifest?.round ?? null}
      gameId={gameId}
    />
  )
  const board = (coordinates: boolean) => (
    <WchBoard
      fen={pos.fen}
      lastMove={pos.played?.uci}
      orientation={flipped ? 'black' : 'white'}
      shapes={shapes}
      coordinates={coordinates}
    />
  )
  const playerRow = (side: 'white' | 'black') => (
    <PlayerRow
      player={manifest?.[side]}
      side={side}
      clock={clocks[side]}
      active={onMove === side}
      thinking={elapsed}
      points={pointsOf(manifest?.result, side)}
      standing={standing(manifest?.[side])}
    />
  )
  const moveList = (className: string) => (
    <MoveList
      plies={plies}
      last={last}
      at={at}
      following={following}
      over={over}
      onPick={go}
      onFollow={() => setPicked(null)}
      className={className}
    />
  )
  const story: Story | null =
    over && (at === last || pinned)
      ? {
          at: pinned ? storyAt : null,
          onPick: (ply) => {
            const off = pinned && ply === storyAt
            setStoryAt(off ? null : ply)
            go(off ? last : ply - 1)
          },
        }
      : null
  const onSummary =
    over && !story
      ? () => {
          setStoryAt(null)
          go(last)
        }
      : undefined
  const base = manifest?.time_control?.base
  const movePanel = (className: string) => (
    <MovePanel
      pos={pos}
      next={next}
      mover={whiteToMove ? manifest?.white : manifest?.black}
      story={story}
      base={base}
      onSummary={onSummary}
      result={manifest?.result}
      plies={plies}
      last={last}
      white={manifest?.white}
      black={manifest?.black}
      onShow={setShown}
      shown={shown}
      className={className}
    />
  )
  const chart = (
    <WinChances
      plies={plies}
      last={last}
      at={at}
      onPick={go}
      className="h-full"
    />
  )
  const thirdArrow = next?.played ? 'Played next' : undefined

  if (wide === null)
    return <main className="live-root min-h-[60vh] w-full">{head}</main>

  if (!wide)
    return (
      <main className="live-root w-full pb-10">
        {head}
        <div className="mx-auto flex max-w-[640px] flex-col gap-1.5 px-2 pt-1">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              {back}
              <p className="truncate text-xs text-white/50">{where}</p>
            </div>
            <StatusChip over={over} result={manifest?.result} />
          </div>
          {nav}
          <div className="flex h-11 items-center gap-3">
            <PlayerHalf
              player={manifest?.white}
              side="white"
              clock={clocks.white}
              active={onMove === 'white'}
              points={pointsOf(manifest?.result, 'white')}
              standing={standing(manifest?.white)}
            />
            <PlayerHalf
              player={manifest?.black}
              side="black"
              clock={clocks.black}
              active={onMove === 'black'}
              points={pointsOf(manifest?.result, 'black')}
              standing={standing(manifest?.black)}
              alignRight
            />
          </div>
          <div className="flex items-stretch justify-center gap-1.5">
            <div className="flex w-6 shrink-0">
              <HumanBar bar={bar} size="100%" flipped={flipped} />
            </div>
            <div className="min-w-0" style={{ flex: '0 1 var(--board)' }}>
              {board(false)}
            </div>
            <div className="flex w-6 shrink-0">
              <EvalBar
                cp={pos.sf_eval_cp}
                mate={pos.sf_mate}
                nodes={pos.sf_nodes}
                size="100%"
                compact
                flipped={flipped}
              />
            </div>
          </div>
          <MoveChips
            pos={pos}
            next={next}
            mover={whiteToMove ? manifest?.white : manifest?.black}
            story={story}
            base={base}
            onSummary={onSummary}
            result={manifest?.result}
            plies={plies}
            last={last}
            white={manifest?.white}
            black={manifest?.black}
            onShow={setShown}
            shown={shown}
          />
          <MoveStrip
            plies={plies}
            last={last}
            at={at}
            following={following}
            over={over}
            onPick={go}
            onFollow={() => setPicked(null)}
            onFlip={flip}
          />
          <div className="h-44 overflow-hidden rounded-md border border-glass-border bg-[#28252a]">
            {chart}
          </div>
        </div>
      </main>
    )

  return (
    <main className="live-root w-full pb-10">
      {head}
      <div className="mx-auto w-full max-w-[1680px] px-6 pt-3">
        <div className="grid grid-cols-[280px_calc(var(--board)+76px)_minmax(340px,1fr)] gap-7">
          {/* Left: the players, the moves */}
          <section
            className="flex min-h-0 flex-col gap-3"
            style={{ height: COL_H }}
          >
            <div className="overflow-hidden rounded-md border border-glass-border bg-glass backdrop-blur-md">
              <div className="border-b border-glass-border px-3 py-2">
                {back}
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <p className="truncate text-xs text-white/50">{where}</p>
                  <StatusChip over={over} result={manifest?.result} />
                </div>
              </div>
              <div className="border-b border-glass-border px-1.5 py-1 empty:hidden">
                {nav}
              </div>
              {/* In the board's order: the side at the top of it first. */}
              {playerRow(flipped ? 'white' : 'black')}
              <div className="mx-3 h-px bg-glass-border" />
              {playerRow(flipped ? 'black' : 'white')}
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-glass-border bg-glass backdrop-blur-md">
              {moveList('flex-1')}
              <MoveListLegend />
              <Controls at={at} last={last} go={go} onFlip={flip} />
            </div>
          </section>

          {/* Middle: the bars, the board, the chances through the game */}
          <section className="flex flex-col gap-2">
            <div>
              <div
                className="grid h-7 items-end gap-3 text-[11px] font-semibold"
                style={{
                  gridTemplateColumns: `${BAR_W}px var(--board) ${BAR_W}px`,
                }}
              >
                <span
                  className="whitespace-nowrap text-center leading-[13px]"
                  style={{ color: MAIA }}
                >
                  <span className="block text-[13px] font-semibold">Maia</span>
                  <span className="block text-[10px] text-white/60">Win %</span>
                </span>
                <ArrowLegend third={thirdArrow} />
                <span
                  className="whitespace-nowrap text-center leading-[13px]"
                  style={{ color: ENGINE }}
                >
                  <span className="block text-[13px] font-semibold">SF</span>
                  <span className="block text-[10px] text-white/60">Eval</span>
                </span>
              </div>
              <div
                className="mt-1 grid items-stretch gap-3"
                style={{
                  gridTemplateColumns: `${BAR_W}px var(--board) ${BAR_W}px`,
                }}
              >
                <HumanBar bar={bar} flipped={flipped} />
                <div className="max-w-full">{board(true)}</div>
                <EvalBar
                  cp={pos.sf_eval_cp}
                  mate={pos.sf_mate}
                  nodes={pos.sf_nodes}
                  flipped={flipped}
                />
              </div>
            </div>
            <div
              className="overflow-hidden rounded-md border border-glass-border bg-[#28252a]"
              style={{ height: PANE_H }}
            >
              {chart}
            </div>
          </section>

          {/* Right: what Maia expects, and Stockfish */}
          <section className="flex min-h-0 flex-col" style={{ height: COL_H }}>
            {movePanel('flex-1')}
          </section>
        </div>
      </div>
    </main>
  )
}
