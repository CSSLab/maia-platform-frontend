import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/router'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'

import Link from 'src/components/Common/Link'
import { feedBar } from 'src/components/WCh/feed'
import { WchBoard } from 'src/components/WCh/ui'

import { BoardCard, Fetched, LiveDot } from './boardParts'
import {
  LiveBoard,
  LivePly,
  boardMatches,
  currentRound,
  currentSection,
  feedElapsed,
  resultText,
  runningClocks,
  sortBoards,
  surname,
} from './feed'
import {
  BAR_W,
  ENGINE,
  EvalBar,
  HumanBar,
  MAIA,
  MoveChips,
  MovePanel,
  PlayerStrip,
  pointsOf,
} from './gameParts'
import { Story } from './GameStory'
import { Flag } from './players'
import {
  CARD,
  currentLink,
  EVENT_STREAMS,
  Frame,
  StreamSource,
  makeMain,
  promote,
  screenIds,
  streamEmbed,
  theatreLayout,
  toggleScreen,
} from './theatre'
import { useLiveEvent, useLiveGame, useLiveRound, useNow } from './useLiveFeed'
import { WinChances } from './WinChances'

/** The boards on screen when none is chosen: the round's first ones. */
const FIRST = 4
/** The most boards on screen at once, the main one among them. */
const MOST = 13

/** The main board and the wall side by side from here up; one column below. */
const SIDED_FROM = 1024
/** A bar and the gap between it and the board. */
const BAR = BAR_W + 8
/**
 * The room Maia's moves have under the main board: two rows of chips under
 * their heading. One height for every position, so what is under them (the
 * win chances) stays where it is from move to move.
 */
const MOVES_H = 132
/**
 * What the main board's column has above and below the board itself: its
 * line and the two players' rows, then Maia's moves and the win chances.
 */
const AROUND = 28 + 2 * 36 + MOVES_H + 112 + 5 * 8
/** The page's line: back to the round, and what round it is. */
const HEAD_H = 28

/** The site's header, until it is measured; and the room over the row and under it. */
const HEADER = 70
const EDGE = 8 + 8

/** The sizes around the main board that a wide window is laid out by. */
const FRAME: Frame = {
  // The site's header (measured, once the page is up), and a little over
  // the row and under it.
  top: HEADER + EDGE,
  pad: 2 * 24,
  gap: 24,
  bars: 2 * BAR,
  // With the page's line (where it is, the round) over the board's own.
  underAround: AROUND + HEAD_H + 8,
  // The board's line, the players' rows, the chart (130 at least), the gaps.
  besideAround: 28 + 2 * 36 + 130 + 4 * 8,
  panelMin: 300,
  panelMax: 380,
  panelGap: 12,
  // The wall begins level with the board's own lines, not over them.
  wallDrop: HEAD_H + 8,
}

// --board: the main board's side. In one column, the window's width; in a
// wide window the page sets it (and --avail-h, the row's height) itself,
// from the window's size.
const SIZE_CSS = `
.theatre-root {
  --board: min(calc(100vw - ${16 + 2 * BAR}px), 560px);
}`

/** Chrome's way to frame a page that has not opted in, on a site that asks for it. */
const UNCREDENTIALED = { credentialless: '' } as object

const pick = (q: string | string[] | undefined) =>
  typeof q === 'string' && q ? q : undefined

/** The window's size (the page's width without a scrollbar); null until we know. */
const useViewport = () => {
  const [size, setSize] = useState<{
    w: number
    h: number
    /** Where the page begins, under the site's header. */
    top: number
  } | null>(null)
  useEffect(() => {
    const read = () => {
      const page = document.querySelector('.theatre-root')
      setSize({
        w: document.documentElement.clientWidth,
        h: window.innerHeight,
        top: page
          ? Math.round(page.getBoundingClientRect().top + window.scrollY)
          : HEADER,
      })
    }
    read()
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  }, [])
  return size
}

const arrow = (uci: string, brush: string): DrawShape => ({
  orig: uci.slice(0, 2) as Key,
  dest: uci.slice(2, 4) as Key,
  brush,
})

const NO_PLIES = new Map<number, LivePly>()
const NO_SOURCES: StreamSource[] = []

/**
 * The main board, as the game's own page has it: the two players, the
 * position with Maia's and Stockfish's arrows and their bars, Maia's moves
 * and the win chances through the game. The round's line for the board
 * stands in until the game itself has been read.
 */
const Stage: React.FC<{
  eventId: string
  board: LiveBoard
  fetched: Fetched
  /** Beside the wall (a column as tall as the window allows), not above it. */
  sided: boolean
  /** The width of a panel for Maia's moves beside the board; 0 puts them under it. */
  panel: number
  /** The page's line, which a wide window has over this side of it. */
  head: React.ReactNode
}> = ({ eventId, board, fetched, sided, panel, head }) => {
  const game = useLiveGame(eventId, board.game_id)
  // The game before this one is still held for a moment after a switch.
  const mine = game.manifest?.game_id === board.game_id
  const plies = mine ? game.plies : NO_PLIES
  const manifest = mine ? game.manifest : null
  const now = useNow(1000)
  /** The position looked at; null follows the game. */
  const [picked, setPicked] = useState<number | null>(null)
  /** A move of Maia's list being pointed at (UCI). */
  const [shown, setShown] = useState<string | null>(null)
  /** A moment of a finished game's summary that is on the board. */
  const [storyAt, setStoryAt] = useState<number | null>(null)

  const last = useMemo(() => Math.max(-1, ...Array.from(plies.keys())), [plies])
  const at = picked == null ? last : Math.min(picked, last)
  const pos = plies.get(at)
  const next = plies.get(at + 1)
  const result = manifest?.result ?? board.result
  const over = !!result && result !== '*'
  const following = picked == null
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
      if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || last < 0) return
      if (e.key === 'ArrowLeft') go(at - 1)
      else if (e.key === 'ArrowRight') go(at + 1)
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(last)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [at, last, go])

  const white = manifest?.white ?? board.white
  const black = manifest?.black ?? board.black
  const ticking = !!pos && at === last && !over && at > 0
  const elapsed = pos
    ? feedElapsed(
        pos.seen_utc ?? manifest?.moved_utc,
        game.asOf,
        game.fetchedAt,
        now,
      )
    : feedElapsed(board.moved_utc, fetched.asOf, fetched.at, now)
  const clocks = !pos
    ? runningClocks(board, elapsed)
    : ticking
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
  const onMove = pos
    ? ticking
      ? pos.side
      : null
    : board.status === 'live' && board.ply >= 1
      ? board.fen.split(' ')[1] !== 'b'
        ? 'white'
        : 'black'
      : null
  const bar = pos
    ? feedBar(pos)
    : board.status === 'live'
      ? (board.bar ?? null)
      : null

  const shapes: DrawShape[] = []
  if (pos?.sf_best) shapes.push(arrow(pos.sf_best, 'engine'))
  if (pos?.maia_best) shapes.push(arrow(pos.maia_best, 'maia'))
  if (shown) shapes.push(arrow(shown, 'you'))
  else if (next?.played) shapes.push(arrow(next.played.uci, 'you'))

  const story: Story | null =
    over && pos && (at === last || pinned)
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

  const inset = { paddingLeft: BAR, paddingRight: BAR }
  const strip = (side: 'white' | 'black') => (
    <div style={inset}>
      <PlayerStrip
        player={side === 'white' ? white : black}
        side={side}
        clock={clocks[side]}
        active={onMove === side}
        points={pointsOf(result, side)}
      />
    </div>
  )
  const columns = { gridTemplateColumns: `${BAR_W}px var(--board) ${BAR_W}px` }
  const moves = pos
    ? {
        pos,
        next,
        mover: pos.side === 'white' ? white : black,
        story,
        base: manifest?.time_control?.base,
        result,
        plies,
        last,
        white,
        black,
        onShow: setShown,
        shown,
      }
    : null
  const waiting = (
    <p className="flex flex-1 items-center justify-center rounded-md border border-glass-border bg-glass px-4 py-6 text-center text-sm text-secondary">
      {game.status === 'loading' || !mine
        ? 'Fetching the game...'
        : board.status === 'upcoming'
          ? 'Maia reads the game once it starts.'
          : 'This game is not in the feed.'}
    </p>
  )
  const chart = (className: string) =>
    pos ? (
      <div
        className={`overflow-hidden rounded-md border border-glass-border bg-[#28252a] ${className}`}
      >
        <WinChances
          plies={plies}
          last={last}
          at={at}
          onPick={go}
          className="h-full"
        />
      </div>
    ) : null
  const label = (name: string, what: string, color: string) =>
    sided ? (
      <span
        className="whitespace-nowrap text-center text-[11px] leading-[13px]"
        style={{ color }}
      >
        <span className="block text-[13px] font-semibold">{name}</span>
        <span className="block text-[10px] text-white/60">{what}</span>
      </span>
    ) : (
      <span />
    )
  // A finished game's summary has the win chances in it: it takes the
  // chart's room too.
  const summary = !!story && at === last

  return (
    <section
      id="theatre-stage"
      aria-label="The main board"
      className="flex shrink-0"
      style={{ gap: FRAME.panelGap }}
    >
      {panel ? (
        <div
          className="flex min-h-0 shrink-0 flex-col gap-2"
          style={{ width: panel, height: 'var(--avail-h)' }}
        >
          {head}
          {moves ? (
            <MovePanel
              {...moves}
              onSummary={onSummary}
              className="min-h-0 flex-1"
            />
          ) : (
            waiting
          )}
        </div>
      ) : null}
      <div
        className="flex shrink-0 flex-col gap-2"
        style={{
          width: `calc(var(--board) + ${2 * BAR}px)`,
          ...(sided ? { height: 'var(--avail-h)' } : {}),
        }}
      >
        {panel ? null : head}
        <div className="grid h-7 shrink-0 items-center gap-2" style={columns}>
          {label('Maia', 'Win %', MAIA)}
          <div className="flex min-w-0 items-center gap-3">
            <h2 className="shrink-0 text-sm font-semibold text-primary">
              {board.board != null ? `Board ${board.board}` : 'Main board'}
            </h2>
            {over ? (
              <span className="shrink-0 rounded bg-white/10 px-2 py-0.5 text-base font-semibold tabular-nums text-white">
                {resultText(result)}
              </span>
            ) : null}
            {onSummary && !panel ? (
              // Here, not over Maia's moves, whose box keeps one height.
              <button
                type="button"
                onClick={onSummary}
                className="flex shrink-0 items-center gap-1 rounded bg-human-1 px-2 py-0.5 text-xs font-semibold text-black transition hover:brightness-110"
              >
                <span className="material-symbols-outlined !text-sm">
                  analytics
                </span>
                Summary
              </button>
            ) : null}
            {over ? null : !following ? (
              <button
                type="button"
                onClick={() => go(last)}
                className="shrink-0 rounded bg-rose-500/20 px-2 py-0.5 text-xs font-semibold text-rose-100 transition-colors hover:bg-rose-500/35"
              >
                Back to live
              </button>
            ) : board.status === 'live' ? (
              <LiveDot />
            ) : (
              <span className="shrink-0 text-xs text-secondary">
                Not started
              </span>
            )}
            <Link
              href={`/live/${eventId}/${board.game_id}`}
              className="ml-auto flex min-w-0 items-center gap-1 text-sm text-secondary transition-colors hover:text-primary"
            >
              <span className="truncate">Open the game</span>
              <span className="material-symbols-outlined shrink-0 !text-base">
                arrow_forward
              </span>
            </Link>
          </div>
          {label('SF', 'Eval', ENGINE)}
        </div>
        <div className="shrink-0">{strip('black')}</div>
        <div className="grid shrink-0 items-stretch gap-2" style={columns}>
          {bar || board.status === 'live' ? <HumanBar bar={bar} /> : <span />}
          <WchBoard
            fen={pos?.fen ?? board.fen}
            lastMove={pos ? pos.played?.uci : board.last?.uci}
            shapes={shapes}
            coordinates={false}
          />
          {pos || board.status === 'live' ? (
            <EvalBar
              cp={pos ? pos.sf_eval_cp : board.sf_cp}
              mate={pos ? pos.sf_mate : board.sf_mate}
              nodes={pos?.sf_nodes}
            />
          ) : (
            <span />
          )}
        </div>
        <div className="shrink-0">{strip('white')}</div>
        {panel ? (
          // The moves are beside the board: under it, the win chances alone.
          chart('max-h-[220px] min-h-0 flex-1')
        ) : !moves ? (
          waiting
        ) : !sided ? (
          <>
            <div
              className="flex flex-col [&>div]:flex-1"
              style={summary ? undefined : { minHeight: MOVES_H }}
            >
              <MoveChips {...moves} />
            </div>
            {summary ? null : chart('h-44')}
          </>
        ) : (
          <>
            <div
              className={`overflow-y-auto rounded-md ${
                summary ? 'min-h-0 flex-1' : 'shrink-0 [&>div]:min-h-full'
              }`}
              style={summary ? undefined : { height: MOVES_H }}
            >
              <MoveChips {...moves} />
            </div>
            {summary ? null : chart('min-h-0 flex-1')}
          </>
        )}
      </div>
    </section>
  )
}

/**
 * The round's games: tick the ones to follow, and say which is the main
 * board.
 */
const Picker: React.FC<{
  boards: LiveBoard[]
  ids: string[]
  onToggle: (id: string) => void
  onMain: (id: string) => void
  onClose: () => void
  /** The most height the list of games takes. */
  listMax: number | string
}> = ({ boards, ids, onToggle, onMain, onClose, listMax }) => {
  const [query, setQuery] = useState('')
  const listed = boards.filter((b) => boardMatches(b, query))
  const full = ids.length >= MOST
  const name = (board: LiveBoard, white: boolean) => {
    const player = white ? board.white : board.black
    return (
      <span
        className={`flex min-w-0 items-center gap-1.5 ${white ? 'justify-end' : ''}`}
      >
        <Flag player={player} className="!h-2.5 !w-[15px]" />
        <span className="min-w-0 truncate">{surname(player.name)}</span>
      </span>
    )
  }
  return (
    <div className="flex min-h-0 flex-col rounded-lg border border-white/15 bg-[#221f20] p-2 shadow-2xl">
      <div className="flex items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a player"
          aria-label="Find a player"
          className="min-w-0 flex-1 rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1 text-sm text-primary placeholder:text-secondary/70 focus:border-white/30 focus:outline-none"
        />
        <span
          className="shrink-0 text-xs tabular-nums text-secondary"
          title={`Up to ${MOST} boards at once`}
        >
          {ids.length} of {MOST}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded-md bg-white/15 px-3 py-1 text-sm text-primary transition-colors hover:bg-white/25"
        >
          Done
        </button>
      </div>
      <p className="px-1 py-1.5 text-xs text-secondary">
        Tick the games to follow. One of them is the main board.
      </p>
      <div
        className="flex flex-col overflow-y-auto"
        style={{ maxHeight: listMax }}
      >
        {listed.map((b) => {
          const on = ids.includes(b.game_id)
          const isMain = ids[0] === b.game_id
          const pair = `${surname(b.white.name)} v ${surname(b.black.name)}`
          return (
            <div
              key={b.game_id}
              className={`flex h-8 shrink-0 items-center gap-1 rounded-md pr-1 text-sm transition-colors ${
                on
                  ? 'bg-white/10 text-primary'
                  : 'text-secondary hover:bg-white/[0.07] hover:text-primary'
              }`}
            >
              <button
                type="button"
                aria-pressed={on}
                aria-label={`Follow ${pair}`}
                disabled={!on && full}
                onClick={() => onToggle(b.game_id)}
                className="grid h-full min-w-0 flex-1 grid-cols-[1rem_1.25rem_minmax(0,1fr)_2.25rem_minmax(0,1fr)] items-center gap-2 pl-1.5 text-left disabled:opacity-40"
              >
                <span
                  className={`flex h-4 w-4 items-center justify-center rounded-[3px] border ${
                    on
                      ? 'border-human-2 bg-human-2 text-black'
                      : 'border-white/30'
                  }`}
                >
                  {on ? (
                    <span className="material-symbols-outlined !text-sm !font-bold">
                      check
                    </span>
                  ) : null}
                </span>
                <span className="text-right text-xs tabular-nums text-secondary/70">
                  {b.board ?? ''}
                </span>
                {name(b, true)}
                <span className="flex items-center justify-center text-xs tabular-nums">
                  {b.status === 'done' ? (
                    resultText(b.result)
                  ) : b.status === 'live' ? (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-rose-500"
                      title="Being played"
                    />
                  ) : (
                    'v'
                  )}
                </span>
                {name(b, false)}
              </button>
              {isMain ? (
                <span className="w-[5.25rem] shrink-0 rounded bg-human-1 py-0.5 text-center text-xs font-semibold text-black">
                  Main board
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onMain(b.game_id)}
                  aria-label={`Put ${pair} on the main board`}
                  className="w-[5.25rem] shrink-0 rounded border border-white/15 py-0.5 text-center text-xs text-secondary transition-colors hover:border-white/40 hover:text-primary"
                >
                  Make main
                </button>
              )}
            </div>
          )
        })}
        {listed.length === 0 ? (
          <p className="px-2 py-4 text-sm text-secondary">No game matches.</p>
        ) : null}
      </div>
    </div>
  )
}

interface StreamChoice {
  link: string
  on: boolean
}

/** The viewer's stream for an event, kept in this browser. */
const useStream = (eventId: string) => {
  const key = `maia-live-stream:${eventId}`
  // The event's first broadcast, shown until the viewer says otherwise.
  const sources = EVENT_STREAMS[eventId] ?? NO_SOURCES
  const official = sources[0]?.link ?? ''
  const [choice, setChoice] = useState<StreamChoice>({
    link: official,
    on: official !== '',
  })
  useEffect(() => {
    try {
      const kept = JSON.parse(window.localStorage.getItem(key) ?? 'null')
      if (kept && typeof kept.link === 'string')
        setChoice({
          link: currentLink(sources, kept.link) || official,
          on: kept.on === true,
        })
    } catch {
      // Nothing kept, or nowhere to keep it: the event's own broadcast.
    }
  }, [key, official, sources])
  const save = useCallback(
    (next: StreamChoice) => {
      setChoice(next)
      try {
        window.localStorage.setItem(key, JSON.stringify(next))
      } catch {
        // It lasts for this visit.
      }
    },
    [key],
  )
  return [choice, save] as const
}

/**
 * The stream and its row of controls: that site's player (when a stream is
 * on), and under it the broadcasts the event offers to switch between, a
 * place to paste the link of any other, and "No stream". The row's far end
 * is the caller's (the boards to choose, which are under it).
 */
const Streams: React.FC<{
  link: string
  on: boolean
  sources: StreamSource[]
  /** Show this stream. */
  onLink: (link: string) => void
  onOff: () => void
  extra?: React.ReactNode
}> = ({ link, on, sources, onLink, onOff, extra }) => {
  // The page's host (Twitch asks for it), and whether a player can be framed:
  // the site is cross-origin isolated for the engines' threads, where only
  // Chrome's browsers can frame a page that has not opted in.
  const [page, setPage] = useState<{ host: string; frames: boolean }>()
  useEffect(() => {
    setPage({
      host: window.location.hostname,
      frames:
        !window.crossOriginIsolated ||
        'credentialless' in HTMLIFrameElement.prototype,
    })
  }, [])
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  // The box for a link takes the typing as soon as it is asked for.
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    // A link already there is selected, so a pasted one replaces it.
    if (editing) box.current?.select()
  }, [editing])
  if (!page) return null
  const embed = streamEmbed(link, page.host)
  const drafted = streamEmbed(draft, page.host)
  const own = !!embed && !sources.some((source) => source.link === link)

  const form = (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!drafted) return
        onLink(draft.trim())
        setEditing(false)
      }}
      className="flex min-w-0 flex-1 items-center gap-1.5"
    >
      <input
        ref={box}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        aria-label="Link to a stream"
        aria-invalid={draft.trim() !== '' && !drafted}
        placeholder="YouTube video or channel link, or a Twitch channel"
        className={`h-7 min-w-0 flex-1 rounded-md border bg-white/[0.04] px-2.5 text-sm text-primary placeholder:text-secondary/70 focus:outline-none ${
          draft.trim() && !drafted
            ? 'border-rose-400/60'
            : 'border-white/10 focus:border-white/30'
        }`}
      />
      <button
        type="submit"
        disabled={!drafted}
        title={
          draft.trim() && !drafted
            ? 'Not a link this page can play: paste a YouTube video or channel link, or a Twitch channel'
            : undefined
        }
        className="h-7 shrink-0 rounded-md bg-white/15 px-3 text-sm text-primary transition-colors hover:bg-white/25 disabled:opacity-40"
      >
        Show
      </button>
      {embed || !on ? (
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="h-7 shrink-0 rounded-md px-2 text-sm text-secondary transition-colors hover:text-primary"
        >
          Cancel
        </button>
      ) : null}
    </form>
  )
  const chip = (on: boolean) =>
    `h-7 shrink-0 rounded-md border px-1.5 text-[13px] transition-colors ${
      on
        ? 'border-white/25 bg-white/15 text-primary'
        : 'border-white/10 text-secondary hover:border-white/30 hover:text-primary'
    }`

  return (
    <div>
      {on ? (
        <div className="mb-1.5 aspect-video w-full overflow-hidden rounded-lg bg-black">
          {!embed ? (
            <p className="flex h-full items-center justify-center px-4 text-center text-sm text-secondary">
              Paste the link of a stream below to watch it here.
            </p>
          ) : page.frames ? (
            <iframe
              key={embed.src}
              src={embed.src}
              title={`${embed.site} stream`}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              className="h-full w-full border-0"
              {...UNCREDENTIALED}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-sm text-secondary">
              <p>This browser can not play the stream inside the page.</p>
              <a
                href={embed.watch}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-md bg-white/15 px-3 py-1 text-primary transition-colors hover:bg-white/25"
              >
                Open it on {embed.site}
              </a>
            </div>
          )}
        </div>
      ) : null}
      <div className="flex min-h-7 flex-wrap items-center gap-1.5">
        {editing || (on && !embed) ? (
          form
        ) : (
          <>
            {sources.map((source) => (
              <button
                key={source.link}
                type="button"
                aria-pressed={on && source.link === link}
                onClick={() => onLink(source.link)}
                className={chip(on && source.link === link)}
              >
                {source.name}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={on && own}
              onClick={() => {
                setDraft(own ? link : '')
                setEditing(true)
              }}
              className={chip(on && own)}
            >
              {sources.length > 0 ? 'Other link' : 'Add a stream'}
            </button>
            <button
              type="button"
              aria-pressed={!on}
              onClick={onOff}
              className={chip(!on)}
            >
              No stream
            </button>
          </>
        )}
        {extra ? <div className="ml-auto">{extra}</div> : null}
      </div>
    </div>
  )
}

/**
 * A round as a theatre: one board large, with Maia's moves and the win
 * chances under it, and beside it a wall: the event's broadcast, and under
 * that the other chosen boards, as large as the room allows (so fewer are
 * larger). A small board changes places with the main one at a click (or its
 * number's key). The boards on screen are in the address, the main one
 * first, so a theatre can be shared.
 */
export const LiveTheatre: React.FC<{ eventId: string }> = ({ eventId }) => {
  const router = useRouter()
  const { status, event } = useLiveEvent(eventId)
  const [picking, setPicking] = useState(false)
  const [stream, saveStream] = useStream(eventId)
  const viewport = useViewport()

  const sectionAsked = pick(router.query.section)
  const roundAsked = pick(router.query.round)
  const boardsAsked = pick(router.query.boards)
  const section =
    event?.sections.find((s) => s.id === sectionAsked) ?? currentSection(event)
  const roundRef =
    section?.rounds.find((r) => r.id === roundAsked) ?? currentRound(section)
  const {
    status: roundStatus,
    round,
    asOf,
    fetchedAt,
  } = useLiveRound(eventId, roundRef?.id ?? null)
  const fetched = useMemo(() => ({ asOf, at: fetchedAt }), [asOf, fetchedAt])

  const all = useMemo(() => sortBoards(round?.boards ?? [], 'board'), [round])
  const byId = useMemo(() => new Map(all.map((b) => [b.game_id, b])), [all])
  // The boards chosen on this page, which the address follows a moment
  // later: a second click right after a first builds on it, not on the
  // address as it still reads.
  const [chosen, setChosen] = useState<string | null>(null)
  const roundId = roundRef?.id
  useEffect(() => setChosen(null), [roundId])
  const ids = useMemo(
    () =>
      screenIds(
        chosen ?? boardsAsked,
        (id) => byId.has(id),
        all.slice(0, FIRST).map((b) => b.game_id),
        MOST,
      ),
    [chosen, boardsAsked, byId, all],
  )
  const idsKey = ids.join(',')

  // Written as the address reads (the ids apart by commas), not as a query
  // object, which would spell each comma out.
  const show = useCallback(
    (next: string[]) => {
      setChosen(next.join(','))
      const q = new URLSearchParams()
      if (sectionAsked) q.set('section', sectionAsked)
      if (roundAsked) q.set('round', roundAsked)
      const kept = q.toString()
      const boards = `boards=${next.map(encodeURIComponent).join(',')}`
      void router.replace(
        `/live/${encodeURIComponent(eventId)}/theatre?${kept ? `${kept}&` : ''}${boards}`,
        undefined,
        { shallow: true },
      )
    },
    [router, eventId, sectionAsked, roundAsked],
  )

  // 1 to 9: that small board to the main one. Escape: the list away.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement | null
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        (at &&
          (['INPUT', 'TEXTAREA', 'SELECT'].includes(at.tagName) ||
            at.isContentEditable))
      )
        return
      if (e.key === 'Escape') setPicking(false)
      const on = idsKey.split(',')
      const n = /^[1-9]$/.test(e.key) ? Number(e.key) : 0
      if (n >= 1 && n < on.length) show(promote(on, on[n]))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [idsKey, show])

  if (status === 'missing' || status === 'error')
    return (
      <main className="mx-auto w-full max-w-[1100px] px-4 py-16 text-center md:px-6">
        <h1 className="text-2xl font-semibold text-primary">
          {status === 'missing'
            ? 'This event is not live yet'
            : 'The live feed can not be reached'}
        </h1>
        <p className="mt-3 text-secondary">
          {status === 'missing'
            ? 'The boards appear here when the first round starts.'
            : 'This page keeps trying. Nothing is lost: the games are followed on our side.'}
        </p>
      </main>
    )

  const main = byId.get(ids[0] ?? '')
  const small = ids.slice(1).flatMap((id) => byId.get(id) ?? [])
  // Maia's bar and Stockfish's under the small boards, while any is played.
  const bars = small.some((b) => b.status === 'live')
  // A wide window is laid out from its size: the wall, then the main board
  // beside it. Null in a narrow one (a single column) and until we know.
  const layout =
    viewport && viewport.w >= SIDED_FROM
      ? theatreLayout(viewport.w, viewport.h, small.length, stream.on, {
          ...FRAME,
          top: viewport.top + EDGE,
          cardH: CARD.padH + (bars ? CARD.barsH : 0),
        })
      : null
  const sided = viewport ? layout !== null : null
  const alone = 'Only this board is on screen. Add others with Choose boards.'
  const playing = all.filter((b) => b.status === 'live').length
  const lobby = `/live/${eventId}${
    section && roundRef ? `?section=${section.id}&round=${roundRef.id}` : ''
  }`
  const title =
    [
      section?.name,
      roundRef
        ? roundRef.number != null
          ? `Round ${roundRef.number}`
          : roundRef.name
        : undefined,
    ]
      .filter(Boolean)
      .join(', ') || 'All boards'
  /** The page's line: back to the round's boards, by the round's name. */
  const head = (
    <div
      className="flex min-w-0 shrink-0 items-center gap-3"
      style={{ height: HEAD_H }}
    >
      <Link
        href={lobby}
        title="All boards"
        className="flex min-w-0 items-center gap-1 text-primary transition-colors hover:text-white"
      >
        <span className="material-symbols-outlined shrink-0 !text-base text-secondary">
          arrow_back
        </span>
        <h1 className="truncate text-base font-semibold">{title}</h1>
      </Link>
      {round ? (
        <p className="flex shrink-0 items-center gap-2 text-sm text-secondary">
          {round.status === 'live' ? <LiveDot /> : null}
          {round.status === 'live'
            ? `${playing} playing`
            : round.status === 'done'
              ? 'Finished'
              : 'Not started'}
        </p>
      ) : null}
    </div>
  )
  // The boards to choose: beside the stream's links in a wide window (the
  // small boards are under that row), over the small boards in a narrow one.
  // Its list opens over the stream, leaving the boards it changes in view.
  const videoH = layout ? (layout.wall.videoW * 9) / 16 : 0
  const up = stream.on && videoH > 0
  const choose = (
    <div className="relative">
      {picking ? (
        <div
          className={`absolute z-30 w-[min(30rem,calc(100vw-1rem))] ${
            layout ? 'right-0' : 'left-0'
          } ${up ? 'bottom-full mb-1' : 'top-full mt-1'}`}
        >
          <Picker
            boards={all}
            ids={ids}
            onToggle={(id) => show(toggleScreen(ids, id, MOST))}
            onMain={(id) => show(makeMain(ids, id, MOST))}
            onClose={() => setPicking(false)}
            listMax={up ? Math.max(160, videoH - 96) : '60vh'}
          />
        </div>
      ) : null}
      <button
        type="button"
        aria-pressed={picking}
        onClick={() => setPicking((was) => !was)}
        className={`flex h-7 items-center gap-1 rounded-md border px-1.5 text-[13px] transition-colors ${
          picking
            ? 'border-white/25 bg-white/15 text-primary'
            : 'border-white/10 text-secondary hover:border-white/30 hover:text-primary'
        }`}
      >
        <span className="material-symbols-outlined !text-base">grid_view</span>
        Choose boards
      </button>
    </div>
  )
  const streams = (extra?: React.ReactNode) => (
    <Streams
      link={stream.link}
      on={stream.on}
      sources={EVENT_STREAMS[eventId] ?? NO_SOURCES}
      onLink={(link) => saveStream({ link, on: true })}
      onOff={() => saveStream({ ...stream, on: false })}
      extra={extra}
    />
  )
  /** A small board: a click puts it on the main board; its corner takes it off. */
  const card = (b: LiveBoard, i: number) => (
    <>
      <BoardCard
        board={b}
        fetched={fetched}
        bars={bars}
        onPick={() => {
          show(promote(ids, b.game_id))
          // On a phone the main board is above the small ones.
          document
            .getElementById('theatre-stage')
            ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        }}
        title={`Put on the main board${i < 9 ? ` (key ${i + 1})` : ''}`}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded bg-black/75 px-2 py-1 text-xs font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:none)]:hidden"
      >
        Make main
      </span>
      <button
        type="button"
        onClick={() => show(toggleScreen(ids, b.game_id, MOST))}
        aria-label={`Take ${surname(b.white.name)} v ${surname(b.black.name)} off the screen`}
        title="Take off the screen"
        className="absolute right-3 top-9 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white opacity-0 transition-opacity hover:bg-black focus:opacity-100 group-hover:opacity-100 [@media(hover:none)]:hidden"
      >
        <span className="material-symbols-outlined !text-sm">close</span>
      </button>
    </>
  )
  return (
    <main
      className="theatre-root mx-auto w-full px-2 pb-10 pt-2 lg:px-6 lg:pb-2"
      style={
        layout
          ? ({
              '--board': `${layout.board}px`,
              '--avail-h': `${layout.height}px`,
            } as React.CSSProperties)
          : undefined
      }
    >
      <style>{SIZE_CSS}</style>
      {/* In one column, or with no board yet, the page's line is its own. */}
      {!layout || !main ? (
        <div className="mx-auto w-full max-w-[560px] pb-2">{head}</div>
      ) : null}

      {!main ? (
        <p className="mt-10 text-center text-secondary">
          {!roundRef
            ? status === 'loading'
              ? 'Fetching the event...'
              : 'No round of this section has started yet.'
            : !round
              ? roundStatus === 'loading'
                ? 'Fetching the boards...'
                : 'This round is not in the feed yet.'
              : 'The pairings appear here once the round is set.'}
        </p>
      ) : (
        <div
          className={
            layout
              ? 'flex items-start justify-center'
              : 'flex flex-col items-center gap-4'
          }
          style={layout ? { gap: FRAME.gap } : undefined}
        >
          {/* On a narrow screen the stream is the first thing on the page. */}
          {sided === false ? (
            <div className="w-full max-w-[560px]">{streams()}</div>
          ) : null}
          <Stage
            key={main.game_id}
            eventId={eventId}
            board={main}
            fetched={fetched}
            sided={sided === true}
            panel={layout?.panel ?? 0}
            head={layout ? head : null}
          />
          {layout ? (
            // The wall: the stream, the row of controls and, under them
            // and as wide, the small boards.
            <div
              className="flex shrink-0 flex-col items-center gap-3"
              style={{
                width: layout.wall.width,
                height: layout.wallHeight,
                marginTop: FRAME.wallDrop,
              }}
            >
              <div className="w-full">{streams(choose)}</div>
              {small.length > 0 ? (
                <div
                  className="grid justify-center"
                  style={{
                    gap: CARD.gap,
                    gridTemplateColumns: `repeat(${layout.wall.cols}, ${layout.wall.side + CARD.padW}px)`,
                    visibility: layout.wall.side > 0 ? undefined : 'hidden',
                  }}
                >
                  {small.map((b, i) => (
                    <div key={b.game_id} className="group relative min-w-0">
                      {card(b, i)}
                    </div>
                  ))}
                </div>
              ) : stream.on ? null : (
                <p className="w-full px-1 text-sm text-secondary">{alone}</p>
              )}
            </div>
          ) : sided === false ? (
            <>
              <div className="flex w-full max-w-[560px]">{choose}</div>
              {small.length > 0 ? (
                <div className="grid w-full max-w-[560px] grid-cols-2 gap-x-1 gap-y-2 sm:grid-cols-3">
                  {small.map((b, i) => (
                    <div key={b.game_id} className="group relative min-w-0">
                      {card(b, i)}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="px-1 text-sm text-secondary">{alone}</p>
              )}
            </>
          ) : null}
        </div>
      )}
    </main>
  )
}
