import React, { useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/router'

import Link from 'src/components/Common/Link'

import { GameRow, LiveDot, SlimBar, gamePoints } from './boardParts'
import { countdownParts, eventStart, shortEventName } from './countdown'
import {
  BoardSort,
  LiveBoard,
  LivePlayer,
  LiveRoundRef,
  LiveSection,
  boardMatches,
  currentRound,
  currentSection,
  feedElapsed,
  formatClock,
  formatEval,
  formatShare,
  runningClocks,
  sortBoards,
  surname,
  upsetChance,
} from './feed'
import { MiniBoard } from './MiniBoard'
import { Standings } from './Standings'
import {
  useLiveEvent,
  useLiveRound,
  useLiveStandings,
  useNow,
} from './useLiveFeed'
import { Flag } from './players'

/** How many boards are drawn: the round's top ones. The rest are a line each. */
const TOP_CARDS = 30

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
      <span className="flex min-w-0 items-center gap-1 text-xs text-primary sm:text-sm">
        <Flag
          player={player}
          className="hidden !h-2.5 !w-[15px] self-center sm:block"
        />
        <span className="min-w-0 truncate">{surname(player.name)}</span>
      </span>
      <span
        className={`shrink-0 text-[11px] tabular-nums sm:text-xs ${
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
interface Fetched {
  asOf: number
  at: number
}

/** Which games are shown. */
type Show = 'all' | 'live' | 'done'

const SORTS: [BoardSort, string][] = [
  ['board', 'Board'],
  ['rating', 'Rating'],
  ['upset', 'Upset chance'],
  ['heat', 'Most action'],
]

/** An order that follows the games is settled again this often, so the boards don't jump with every move. */
const REORDER_MS = 15000

/** The number a list sorted by upset chance shows for a game. */
const upsetNote = (board: LiveBoard) => {
  const chance = upsetChance(board)
  if (chance == null || board.status === 'done') return undefined
  return {
    text: formatShare(chance),
    title: "Maia's chance that the lower-rated player wins",
  }
}

/** A top board: the two players and their clocks, the position, Maia's bar and the eval. */
const BoardCard: React.FC<{
  board: LiveBoard
  fetched: Fetched
  href: string
  note?: { text: string; title: string }
}> = ({ board, fetched, href, note }) => {
  const now = useNow(1000)
  const clocks = runningClocks(
    board,
    feedElapsed(board.moved_utc, fetched.asOf, fetched.at, now),
  )
  return (
    <Link
      href={href}
      className="flex min-w-0 flex-col gap-1 rounded-lg p-1.5 transition-colors hover:bg-white/[0.06] sm:gap-1.5 sm:p-2"
    >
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
    </Link>
  )
}

/** When a round starts, in the reader's own time: "11:05", or "Sat 11:05" on another day. */
const startsAt = (utc: string | null | undefined) => {
  const t = utc ? new Date(utc) : null
  if (!t || Number.isNaN(t.getTime())) return ''
  const time = t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return t.toDateString() === new Date().toDateString()
    ? time
    : `${t.toLocaleDateString([], { weekday: 'short' })} ${time}`
}

/** Before the first round: how long until it starts, counted down each second. */
const Countdown: React.FC<{ start: number; name?: string }> = ({
  start,
  name,
}) => {
  const what = shortEventName(name)
  const subject = what ? `The ${what}` : 'The first round'
  const now = useNow(1000)
  const left = countdownParts(start - now)
  const when = new Date(start).toLocaleString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
  const plural = (n: number, unit: string) => (n === 1 ? unit : `${unit}s`)
  // The days are left out on the last day.
  const cells: [string, string][] = left
    ? [
        ...(left.days > 0
          ? [[String(left.days), plural(left.days, 'day')] as [string, string]]
          : []),
        [String(left.hours).padStart(2, '0'), plural(left.hours, 'hour')],
        [String(left.minutes).padStart(2, '0'), plural(left.minutes, 'minute')],
        [String(left.seconds).padStart(2, '0'), plural(left.seconds, 'second')],
      ]
    : []
  return (
    <section
      aria-label="Time until the event starts"
      className="mt-5 rounded-lg border border-white/10 bg-white/[0.03] px-4 py-7 text-center"
    >
      <p className="text-sm text-secondary">
        {left ? `${subject} starts in` : `${subject} is about to start`}
      </p>
      {left ? (
        <div role="timer" className="mt-3 flex justify-center gap-5 sm:gap-9">
          {cells.map(([n, label]) => (
            <div key={label.replace(/s$/, '')} className="w-14 sm:w-20">
              <div className="text-4xl font-semibold tabular-nums text-primary sm:text-5xl">
                {n}
              </div>
              <div className="mt-1 text-xs text-secondary">{label}</div>
            </div>
          ))}
        </div>
      ) : null}
      <p className="mt-4 text-sm text-secondary">{when}</p>
    </section>
  )
}

/** The round on the page, the way to the one before and the next, and how far along it is. */
const RoundLine: React.FC<{
  section: LiveSection
  round: LiveRoundRef
  live: number
  done: number
  onPick: (round: string) => void
}> = ({ section, round, live, done, onPick }) => {
  const at = section.rounds.findIndex((r) => r.id === round.id)
  const of = Math.max(0, ...section.rounds.map((r) => r.number ?? 0))
  const step = (to: LiveRoundRef | undefined, icon: string, what: string) => (
    <button
      type="button"
      disabled={!to}
      onClick={() => to && onPick(to.id)}
      title={to ? to.name : undefined}
      aria-label={what}
      className="flex h-7 w-7 items-center justify-center rounded-md text-secondary transition-colors hover:bg-white/10 hover:text-primary disabled:opacity-25 disabled:hover:bg-transparent"
    >
      <span className="material-symbols-outlined !text-sm">{icon}</span>
    </button>
  )
  return (
    <div className="flex items-center gap-1">
      {section.rounds.length > 1
        ? step(section.rounds[at - 1], 'arrow_back_ios', 'The round before')
        : null}
      <h2 className="px-1 text-lg font-semibold text-primary">
        {round.number != null ? `Round ${round.number}` : round.name}
        {round.number != null && of > 1 ? (
          <span className="ml-1.5 text-sm font-normal text-secondary">
            of {of}
          </span>
        ) : null}
      </h2>
      {section.rounds.length > 1
        ? step(
            at >= 0 ? section.rounds[at + 1] : undefined,
            'arrow_forward_ios',
            'The next round',
          )
        : null}
      <p className="ml-2 flex items-center gap-2 text-sm text-secondary">
        {round.status === 'live' ? <LiveDot /> : null}
        {round.status === 'live'
          ? `${live} playing${done ? `, ${done} finished` : ''}`
          : round.status === 'done'
            ? 'Finished'
            : startsAt(round.starts_utc)
              ? `Starts ${startsAt(round.starts_utc)}`
              : 'Not started'}
      </p>
    </div>
  )
}

/** On a narrow screen the games and the standings take turns. */
type View = 'games' | 'standings'

/**
 * A tournament at a glance: the round being played, its top boards drawn,
 * every game as a line (the two players, Maia's bar, the eval or the result),
 * and the standings beside them. Everything that names a game opens it.
 */
export const LiveLobby: React.FC<{ eventId: string }> = ({ eventId }) => {
  const router = useRouter()
  const { status, event } = useLiveEvent(eventId)
  const [query, setQuery] = useState('')
  const [view, setView] = useState<View>('games')
  const [show, setShow] = useState<Show>('all')
  const [sort, setSort] = useState<BoardSort>('board')

  const pick = (q: string | string[] | undefined) =>
    typeof q === 'string' ? q : undefined
  const section =
    event?.sections.find((s) => s.id === pick(router.query.section)) ??
    currentSection(event)
  const roundRef =
    section?.rounds.find((r) => r.id === pick(router.query.round)) ??
    currentRound(section)
  const {
    status: roundStatus,
    round,
    asOf,
    fetchedAt,
  } = useLiveRound(eventId, roundRef?.id ?? null)
  const fetched = useMemo(() => ({ asOf, at: fetchedAt }), [asOf, fetchedAt])
  const table = useLiveStandings(
    eventId,
    section?.id ?? null,
    section?.standings_utc,
  )
  // Before the first pairings the table has nobody in it: nothing to show.
  const standings = table && table.players.length > 0 ? table : null

  const go = (next: { section?: string; round?: string }) =>
    void router.replace(
      { pathname: router.pathname, query: { event: eventId, ...next } },
      undefined,
      { shallow: true },
    )

  // The order is settled when it is chosen and again every few seconds, not
  // with every move: sorted by something that changes as the games go, the
  // boards would otherwise keep changing places.
  const latest = useRef<LiveBoard[]>([])
  latest.current = round?.boards ?? []
  const tick = Math.floor(useNow(REORDER_MS) / REORDER_MS)
  const count = round?.boards.length ?? 0
  const order = useMemo(
    () => sortBoards(latest.current, sort).map((b) => b.game_id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sort, roundRef?.id, count, tick],
  )
  const boards = useMemo(() => {
    const byId = new Map((round?.boards ?? []).map((b) => [b.game_id, b]))
    const placed = order.flatMap((id) => byId.get(id) ?? [])
    // A game the order hasn't met yet (the round's file changed) goes last.
    const known = new Set(order)
    return [
      ...placed,
      ...(round?.boards ?? []).filter((b) => !known.has(b.game_id)),
    ]
  }, [round, order])
  const searching = query.trim() !== ''
  const shown = useMemo(
    () => (show === 'all' ? boards : boards.filter((b) => b.status === show)),
    [boards, show],
  )
  const listed = useMemo(
    () => shown.filter((b) => boardMatches(b, query)),
    [shown, query],
  )
  const top = searching ? [] : shown.slice(0, TOP_CARDS)
  const live = boards.filter((b) => b.status === 'live').length
  const done = boards.filter((b) => b.status === 'done').length
  const note = sort === 'upset' ? upsetNote : () => undefined
  const href = (b: LiveBoard) => `/live/${eventId}/${b.game_id}`
  const start = useMemo(() => eventStart(event), [event])
  // Only the sections that have begun, once one has.
  const started = (event?.sections ?? []).filter((s) => s.rounds.length > 0)
  const sections = started.length > 0 ? started : (event?.sections ?? [])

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

  return (
    <main className="mx-auto w-full max-w-[1280px] px-4 pb-16 pt-6 md:px-6 3xl:max-w-[1840px]">
      <h1 className="text-2xl font-semibold tracking-tight text-primary md:text-3xl">
        {event?.name ?? ' '}
      </h1>

      {start != null ? <Countdown start={start} name={event?.name} /> : null}

      {sections.length > 1 ? (
        <div className="-mx-4 mt-4 flex gap-5 overflow-x-auto border-b border-white/10 px-4 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden">
          {sections.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => go({ section: s.id })}
              className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 pb-2 text-sm transition-colors ${
                s.id === section?.id
                  ? 'border-human-3 font-semibold text-primary'
                  : 'border-transparent text-secondary hover:text-primary'
              }`}
            >
              {s.name}
              {s.rounds.some((r) => r.status === 'live') ? <LiveDot /> : null}
            </button>
          ))}
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        {section && roundRef ? (
          <RoundLine
            section={section}
            round={round ? { ...roundRef, status: round.status } : roundRef}
            live={round ? live : roundRef.live}
            done={round ? done : roundRef.done}
            onPick={(id) => go({ section: section.id, round: id })}
          />
        ) : (
          <span />
        )}
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a player"
          aria-label="Find a player"
          className="w-full rounded-md border border-white/10 bg-white/[0.04] px-3 py-1.5 text-sm text-primary placeholder:text-secondary/70 focus:border-white/30 focus:outline-none sm:w-56"
        />
      </div>

      {standings ? (
        <div className="mt-4 flex w-fit overflow-hidden rounded-md border border-white/10 text-sm lg:hidden">
          {(
            [
              ['games', 'Games'],
              ['standings', 'Standings'],
            ] as [View, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setView(key)}
              className={`px-4 py-1.5 transition-colors ${
                view === key
                  ? 'bg-white/15 text-primary'
                  : 'text-secondary hover:text-primary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}

      <div
        className={`mt-5 ${
          standings
            ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start lg:gap-10'
            : ''
        }`}
      >
        <div
          className={
            standings && view === 'standings' ? 'hidden lg:block' : 'min-w-0'
          }
        >
          {!roundRef ? (
            <p className="mt-10 text-center text-secondary">
              {status === 'loading'
                ? 'Fetching the event...'
                : 'No round of this section has started yet.'}
            </p>
          ) : !round ? (
            <p className="mt-10 text-center text-secondary">
              {roundStatus === 'loading'
                ? 'Fetching the boards...'
                : 'This round is not in the feed yet.'}
            </p>
          ) : (
            <>
              {boards.length > 0 ? (
                <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                  <div className="flex overflow-hidden rounded-md border border-white/10">
                    {(
                      [
                        ['all', 'All', boards.length],
                        ['live', 'Playing', live],
                        ['done', 'Finished', done],
                      ] as [Show, string, number][]
                    ).map(([key, label, n]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setShow(key)}
                        aria-pressed={show === key}
                        className={`px-3 py-1 transition-colors ${
                          show === key
                            ? 'bg-white/15 text-primary'
                            : 'text-secondary hover:text-primary'
                        }`}
                      >
                        {label}
                        <span className="ml-1.5 text-xs tabular-nums text-secondary/70">
                          {n}
                        </span>
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-secondary">
                    Sort by
                    <select
                      value={sort}
                      onChange={(e) => setSort(e.target.value as BoardSort)}
                      className="rounded-md border border-white/10 bg-[#1c1a1b] px-2 py-1 text-sm text-primary focus:border-white/30 focus:outline-none"
                    >
                      {SORTS.map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {sort === 'upset' ? (
                    <span className="text-xs text-secondary/70">
                      Maia&apos;s chance that the lower-rated player wins
                    </span>
                  ) : null}
                </div>
              ) : null}

              {top.length > 0 ? (
                <div className="-mx-1.5 mb-6 grid grid-cols-3 gap-x-1 gap-y-3 sm:-mx-2 sm:grid-cols-4 sm:gap-x-2 md:grid-cols-5 xl:grid-cols-6 3xl:grid-cols-10">
                  {top.map((b) => (
                    <BoardCard
                      key={b.game_id}
                      board={b}
                      fetched={fetched}
                      href={href(b)}
                      note={note(b)}
                    />
                  ))}
                </div>
              ) : null}

              <h2 className="px-2 pb-2 text-base font-semibold text-primary">
                {searching
                  ? 'Games'
                  : show === 'live'
                    ? 'Games being played'
                    : show === 'done'
                      ? 'Finished games'
                      : 'All games'}
              </h2>
              <div className="flex flex-col">
                {listed.map((b) => (
                  <GameRow
                    key={b.game_id}
                    board={b}
                    href={href(b)}
                    note={note(b)}
                  />
                ))}
              </div>
              {listed.length === 0 ? (
                <p className="px-2 py-6 text-sm text-secondary">
                  {boards.length === 0
                    ? 'The pairings appear here once the round is set.'
                    : searching
                      ? 'No game matches.'
                      : show === 'live'
                        ? 'No game is being played.'
                        : 'No game has finished yet.'}
                </p>
              ) : null}

              <p className="mt-6 px-2 text-[11px] leading-snug text-secondary/70">
                The bar is Maia&apos;s read of the game between these two
                players: White&apos;s chances, a draw, Black&apos;s. The number
                is{' '}
                {sort === 'upset'
                  ? "Maia's chance that the lower-rated player wins."
                  : "Stockfish's eval."}
              </p>
            </>
          )}
        </div>

        {standings ? (
          <Standings
            eventId={eventId}
            standings={standings}
            query={query}
            className={`lg:sticky lg:top-3 lg:max-h-[calc(100vh-1.5rem)] ${
              view === 'games' ? 'hidden lg:flex' : ''
            }`}
          />
        ) : null}
      </div>
    </main>
  )
}
