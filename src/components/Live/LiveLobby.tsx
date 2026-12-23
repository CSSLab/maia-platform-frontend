import React, { useMemo, useState } from 'react'
import { useRouter } from 'next/router'

import Link from 'src/components/Common/Link'

import {
  BoardSort,
  FLAG_TEXT,
  LiveBoard,
  LivePlayer,
  LiveSection,
  boardMatches,
  currentRound,
  currentSection,
  feedElapsed,
  formatClock,
  formatEval,
  formatNodes,
  formatShare,
  runningClocks,
  sortBoards,
  surname,
} from './feed'
import { MiniBoard } from './MiniBoard'
import { useLiveEvent, useLiveRound, useNow } from './useLiveFeed'

/** How many boards get a card with a board on it: the top ones, and the liveliest. */
const TOP_CARDS = 4
const HOT_CARDS = 4

/** Maia's chances as a thin bar: White, draw, Black. */
export const SlimBar: React.FC<{
  bar: LiveBoard['bar']
  className?: string
}> = ({ bar, className = '' }) => {
  if (!bar)
    return <div className={`h-1.5 rounded-full bg-white/[0.06] ${className}`} />
  const [w, d, b] = bar
  const pct = (v: number) => `${Math.round(v * 100)}%`
  return (
    <div
      className={`flex h-1.5 overflow-hidden rounded-full ${className}`}
      title={`Maia: White ${pct(w)}, draw ${pct(d)}, Black ${pct(b)}`}
    >
      <div className="bg-[#ececec]" style={{ width: `${w * 100}%` }} />
      <div className="bg-[#8f8f8f]" style={{ width: `${d * 100}%` }} />
      <div className="bg-[#3f3a3b]" style={{ width: `${b * 100}%` }} />
    </div>
  )
}

const FLAG_STYLE = {
  surprise: 'bg-human-3/20 text-human-2',
  blunder: 'bg-red-500/20 text-red-300',
  time: 'bg-amber-400/20 text-amber-200',
} as const
const FLAG_LABEL = { surprise: 'Surprise', blunder: 'Blunder', time: 'Time' }

const Flags: React.FC<{ board: LiveBoard }> = ({ board }) =>
  board.status === 'live' && board.flags.length ? (
    <>
      {board.flags.map((f) => (
        <span
          key={f}
          title={FLAG_TEXT[f]}
          className={`rounded px-1 py-px text-[10px] font-semibold uppercase leading-tight tracking-wide ${FLAG_STYLE[f]}`}
        >
          {FLAG_LABEL[f]}
        </span>
      ))}
    </>
  ) : null

/** The points a player has from the game, once it's over. */
const points = (result: string, white: boolean) =>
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

const PlayerLine: React.FC<{
  player: LivePlayer
  white: boolean
  board: LiveBoard
  clock: number | null
}> = ({ player, white, board, clock }) => {
  const toMove =
    board.status === 'live' && (board.fen.split(' ')[1] !== 'b') === white
  const low = toMove && clock != null && clock < 20
  return (
    <div className="flex min-w-0 items-baseline gap-1.5">
      <span
        className={`mt-px h-2 w-2 shrink-0 self-center rounded-full border ${
          white
            ? 'border-white/40 bg-[#ececec]'
            : 'border-white/30 bg-[#2b2728]'
        }`}
      />
      {player.title ? (
        <span className="hidden shrink-0 text-[10px] font-semibold text-human-2 sm:inline">
          {player.title}
        </span>
      ) : null}
      <span className="min-w-0 truncate text-sm text-primary">
        {surname(player.name)}
      </span>
      {player.rating ? (
        <span className="hidden shrink-0 text-[11px] tabular-nums text-secondary sm:inline">
          {player.rating}
        </span>
      ) : null}
      <span className="flex-1" />
      {board.status === 'done' ? (
        <span className="shrink-0 text-sm font-semibold tabular-nums text-primary">
          {points(board.result, white)}
        </span>
      ) : (
        <span
          className={`shrink-0 rounded px-1 text-xs tabular-nums ${
            low
              ? 'bg-red-500/25 text-red-200'
              : toMove
                ? 'bg-white/10 text-primary'
                : 'text-secondary'
          }`}
        >
          {formatClock(clock)}
        </span>
      )}
    </div>
  )
}

/** "28. Qxd4" or "28... Qxd4" for the move that led to `ply`. */
const numbered = (ply: number, san: string) =>
  `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'} ${san}`

/** The last move, what Maia gave it, and Stockfish's eval. */
const LastMove: React.FC<{ board: LiveBoard }> = ({ board }) => {
  if (board.status === 'upcoming' || !board.last)
    return (
      <span className="text-[11px] text-secondary">
        {board.status === 'upcoming' ? 'Not started' : ''}
      </span>
    )
  const { last } = board
  const p = last.p_elite
  return (
    <span className="flex min-w-0 items-baseline gap-1.5 text-xs">
      <span className="truncate font-medium text-primary">
        {numbered(board.ply, last.san)}
        {last.grade ? (
          <span className="ml-0.5 font-bold text-red-300">{last.grade}</span>
        ) : null}
      </span>
      {p != null ? (
        <span
          title="What Maia gave this move before it was played"
          className={`shrink-0 tabular-nums ${p < 0.05 ? 'font-semibold text-human-2' : 'text-secondary'}`}
        >
          {formatShare(p)}
        </span>
      ) : null}
      <span className="flex-1" />
      <span
        className="shrink-0 tabular-nums text-engine-2"
        title="Stockfish, from White's side"
      >
        {formatEval(board.sf_cp, board.sf_mate)}
      </span>
    </span>
  )
}

/** When the round's file was fetched: by the feed's clock and by ours. */
interface Fetched {
  asOf: number
  at: number
}

const useClocks = (board: LiveBoard, fetched: Fetched) => {
  const now = useNow(1000)
  return runningClocks(
    board,
    feedElapsed(board.moved_utc, fetched.asOf, fetched.at, now),
  )
}

interface BoardProps {
  board: LiveBoard
  fetched: Fetched
  href: string
}

/** A board with its position drawn: the top boards and the liveliest. */
const BoardCard: React.FC<BoardProps> = ({ board, fetched, href }) => {
  const clocks = useClocks(board, fetched)
  return (
    <Link
      href={href}
      className="group flex flex-col gap-2 rounded-lg border border-glass-border bg-glass p-3 transition-colors hover:border-white/25 hover:bg-glass-strong"
    >
      <div className="flex h-4 items-center gap-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-secondary">
          Board {board.board ?? ''}
        </span>
        <span className="flex-1" />
        <Flags board={board} />
      </div>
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
      <SlimBar bar={board.bar} />
      <LastMove board={board} />
    </Link>
  )
}

/** A board as two lines: every board of the round gets one. */
const BoardRow: React.FC<BoardProps> = ({ board, fetched, href }) => {
  const clocks = useClocks(board, fetched)
  return (
    <Link
      href={href}
      className="flex items-stretch gap-3 rounded-md border border-transparent bg-white/[0.03] px-2.5 py-1.5 transition-colors hover:border-white/20 hover:bg-white/[0.07]"
      style={{ contentVisibility: 'auto', containIntrinsicSize: '0 3.25rem' }}
    >
      <span className="w-6 shrink-0 self-center text-right text-xs tabular-nums text-secondary">
        {board.board ?? ''}
      </span>
      <div className="flex min-w-0 flex-[5] flex-col justify-center gap-0.5">
        <PlayerLine
          player={board.white}
          white
          board={board}
          clock={clocks.white}
        />
        <PlayerLine
          player={board.black}
          white={false}
          board={board}
          clock={clocks.black}
        />
      </div>
      <div className="flex min-w-0 flex-[4] flex-col justify-center gap-1.5">
        <div className="flex items-center gap-1.5">
          <SlimBar bar={board.bar} className="flex-1" />
          <Flags board={board} />
        </div>
        <LastMove board={board} />
      </div>
    </Link>
  )
}

const Tab: React.FC<{
  on: boolean
  onClick: () => void
  children: React.ReactNode
  title?: string
}> = ({ on, onClick, children, title }) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    className={`flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm transition-colors ${
      on
        ? 'border-human-4/60 bg-human-4/25 text-primary'
        : 'border-glass-border bg-glass text-secondary hover:text-primary'
    }`}
  >
    {children}
  </button>
)

const LiveDot = () => (
  <span className="relative flex h-2 w-2">
    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-60" />
    <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
  </span>
)

const minutes = (tc: LiveSection['time_control']) =>
  `${Math.round(tc.base / 60)}+${tc.increment}`

export const LiveLobby: React.FC<{ eventId: string }> = ({ eventId }) => {
  const router = useRouter()
  const { status, event } = useLiveEvent(eventId)
  const [sort, setSort] = useState<BoardSort>('board')
  const [query, setQuery] = useState('')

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

  const go = (next: { section?: string; round?: string }) =>
    void router.replace(
      { pathname: router.pathname, query: { event: eventId, ...next } },
      undefined,
      { shallow: true },
    )

  const boards = useMemo(() => round?.boards ?? [], [round])
  const featured = useMemo(() => {
    const live = sortBoards(
      boards.filter((b) => b.status === 'live'),
      'board',
    )
    const top = live.slice(0, TOP_CARDS)
    const hot = sortBoards(live.slice(TOP_CARDS), 'heat')
      .filter((b) => b.heat > 0)
      .slice(0, HOT_CARDS)
    // By board number, so a card doesn't jump about as its heat changes.
    return [...top, ...sortBoards(hot, 'board')]
  }, [boards])
  const listed = useMemo(
    () =>
      sortBoards(
        boards.filter((b) => boardMatches(b, query)),
        sort,
      ),
    [boards, query, sort],
  )
  const live = boards.filter((b) => b.status === 'live').length
  const done = boards.filter((b) => b.status === 'done').length
  const href = (b: LiveBoard) => `/live/${eventId}/${b.game_id}`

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
    <main className="mx-auto w-full max-w-[1500px] px-4 pb-16 pt-6 md:px-6">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-[0.22em] text-human-2">
            Live with Maia
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-primary md:text-3xl">
            {event?.name ?? ' '}
          </h1>
        </div>
        <p className="max-w-[46rem] flex-1 text-sm text-secondary">
          Every board, read by Maia as it is played: the chances between these
          two players, how expected each move was, and Stockfish&apos;s eval.
        </p>
      </header>

      <div className="mt-5 flex flex-wrap gap-2">
        {(event?.sections ?? []).map((s) => (
          <Tab
            key={s.id}
            on={s.id === section?.id}
            onClick={() => go({ section: s.id })}
            title={`${minutes(s.time_control)} minutes`}
          >
            {s.rounds.some((r) => r.status === 'live') ? <LiveDot /> : null}
            {s.name}
            <span className="text-xs text-secondary">
              {minutes(s.time_control)}
            </span>
          </Tab>
        ))}
      </div>

      {section && section.rounds.length > 0 ? (
        <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
          {section.rounds.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => go({ section: section.id, round: r.id })}
              title={r.name}
              className={`flex shrink-0 items-center gap-1.5 rounded px-2.5 py-1 text-xs tabular-nums transition-colors ${
                r.id === roundRef?.id
                  ? 'bg-white/15 text-primary'
                  : r.status === 'upcoming'
                    ? 'text-secondary/60 hover:text-primary'
                    : 'text-secondary hover:text-primary'
              }`}
            >
              {r.status === 'live' ? <LiveDot /> : null}
              {r.number != null ? `Round ${r.number}` : r.name}
            </button>
          ))}
        </div>
      ) : null}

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
          {featured.length > 0 ? (
            <section className="mt-5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-secondary">
                Top boards and the most going on
              </h2>
              <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-8">
                {featured.map((b) => (
                  <BoardCard
                    key={b.game_id}
                    board={b}
                    fetched={fetched}
                    href={href(b)}
                  />
                ))}
              </div>
            </section>
          ) : null}

          <section className="mt-6">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-secondary">
                {round.name}: {boards.length} boards
                <span className="ml-2 font-normal normal-case tracking-normal">
                  {live} being played, {done} finished
                </span>
              </h2>
              <span className="flex-1" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find a player or a board"
                aria-label="Find a player or a board"
                className="w-52 rounded-md border border-glass-border bg-glass px-2.5 py-1 text-sm text-primary placeholder:text-secondary/70 focus:border-white/30 focus:outline-none"
              />
              <div className="flex overflow-hidden rounded-md border border-glass-border text-xs">
                {(
                  [
                    ['board', 'By board'],
                    ['heat', 'Most going on'],
                  ] as [BoardSort, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSort(key)}
                    className={`px-2.5 py-1.5 transition-colors ${
                      sort === key
                        ? 'bg-white/15 text-primary'
                        : 'bg-glass text-secondary hover:text-primary'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-2 grid grid-cols-1 gap-1.5 md:grid-cols-2 2xl:grid-cols-3">
              {listed.map((b) => (
                <BoardRow
                  key={b.game_id}
                  board={b}
                  fetched={fetched}
                  href={href(b)}
                />
              ))}
            </div>
            {listed.length === 0 ? (
              <p className="mt-6 text-center text-sm text-secondary">
                No board matches.
              </p>
            ) : null}
          </section>

          <p className="mt-6 text-xs leading-relaxed text-secondary/80">
            The bar is Maia&apos;s chances for White, a draw and Black. The
            percentage after a move is what Maia gave it before it was played.
            Stockfish&apos;s evals are quick looks during a game (
            {formatNodes(event?.tiers?.fast?.nodes) || 'a few thousand'} nodes,
            more on the top boards), and every game is gone over again once it
            ends.
          </p>
        </>
      )}
    </main>
  )
}
