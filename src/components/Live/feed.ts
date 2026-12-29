/*
 * The live events feed (GET /api/v1/live/v1/...): a tournament with many
 * boards at once. Three kinds of file: the event (its sections and rounds),
 * a round (one summary line per board, for the lobby) and a game (one entry
 * per position, as the World Championship feed had: ply N is the position
 * after N half-moves, `played` the move that led to it). Evals and bars are
 * from White's side; times in seconds.
 */
import { buildUrl } from 'src/api/utils'

import type { FeedPly } from 'src/components/WCh/feed'

export type Wdl = [number, number, number]

export interface LivePlayer {
  name: string
  title?: string | null
  rating?: number | null
  fide_id?: string | null
  fed?: string | null
}

export interface LiveRoundRef {
  id: string
  name: string
  number: number | null
  starts_utc?: string | null
  status: 'upcoming' | 'live' | 'done'
  boards: number
  live: number
  done: number
}

export interface LiveSection {
  id: string
  name: string
  time_control: { base: number; increment: number }
  rounds: LiveRoundRef[]
  /** When the section's standings were last written (absent: it has none). */
  standings_utc?: string
}

export interface LiveEvent {
  event: string
  name: string
  updated_utc?: string
  model?: string
  engine?: string
  /** The nodes behind each tier's Stockfish numbers. */
  tiers?: Record<string, { nodes: number; candidate_nodes?: number }>
  health?: {
    lag_p50_s: number | null
    lag_p95_s: number | null
    positions_last_minute: number
  }
  sections: LiveSection[]
}

export type BoardFlag = 'surprise' | 'blunder' | 'time'

/** One board of a round, as the lobby shows it. */
export interface LiveBoard {
  game_id: string
  board: number | null
  white: LivePlayer
  black: LivePlayer
  result: string
  status: 'upcoming' | 'live' | 'done'
  ply: number
  fen: string
  clock_white_s?: number | null
  clock_black_s?: number | null
  /** When the last move was seen. */
  moved_utc?: string | null
  /** 'deep': a watched board (deeper Stockfish, sooner). */
  tier: 'fast' | 'deep'
  /** 0-100: how much is going on (a surprise, a swing, a risk, the clock). */
  heat: number
  flags: BoardFlag[]
  last?: {
    uci: string
    san: string
    /** What Maia gave the move before it was played. */
    p_elite?: number | null
    rank_elite?: number | null
    grade?: string | null
  } | null
  /** Maia's chances from here: White, draw, Black. */
  bar?: Wdl | null
  sf_cp?: number | null
  sf_mate?: number | null
  /** The mover's chance of a blunder here (0-1). */
  risk?: number | null
}

export interface LiveRound {
  event: string
  round: string
  section: string
  name: string
  number: number | null
  status: 'upcoming' | 'live' | 'done'
  starts_utc?: string | null
  updated_utc?: string
  boards: LiveBoard[]
}

/**
 * One game of a player's, in the standings: the round's number, their
 * colour, the opponent's place in the players' list (from 0), their points
 * (null while it is played), and the game's id where the feed has the game.
 */
export type StandingsGame = [
  round: number,
  colour: 'w' | 'b',
  opponent: number,
  points: number | null,
  gameId: string | null,
]

export interface StandingsPlayer extends LivePlayer {
  rank: number
  points: number
  played: number
  w: number
  d: number
  l: number
  /** The tie-break: the opponents' points less the lowest. */
  tb: number
  games: StandingsGame[]
}

/** A section's table, the leader first. */
export interface LiveStandings {
  event: string
  section: string
  updated_utc?: string
  /** The numbers of the rounds counted. */
  rounds: number[]
  players: StandingsPlayer[]
}

export interface LiveManifest {
  game_id: string
  event?: string
  section?: string
  round?: string
  board?: number | null
  white?: LivePlayer
  black?: LivePlayer
  result?: string
  time_control?: { base: number; increment: number }
  plies?: number
  tier?: 'fast' | 'deep'
  moved_utc?: string | null
  updated_utc?: string
  model?: string
  engine?: string
}

/** A position of a live game: the World Championship's ply, a little wider. */
export interface LivePly extends FeedPly {
  sf_mate?: number | null
  blunder_risk_cover?: number | null
  /** The mover's win chance lost by the move that led here (0-1). */
  wp_loss?: number | null
  seen_utc?: string
  /**
   * Whose move chances these are: Maia's own at first, then MaiaGM's (the
   * full model on the watched boards, the fast one elsewhere).
   */
  moves_source?: 'maia' | 'maiagm' | 'maiagm-fast'
  /** Whose win chances: Maia's own value at first, then the bar's. */
  wdl_source?: 'maia' | 'bar'
  /** Bumped on every rewrite: the cursor a poll asks from. */
  v?: number
}

export interface LiveGameAnswer {
  game_id: string
  manifest: LiveManifest | null
  plies: LivePly[]
  last_ply: number
  cursor: string
}

/*
 * Where the pages read the feed: in production, straight from the API's host
 * and never through the site's /api proxy, where Vercel bills every request
 * and every byte of every viewer (the API lets any site read the feed).
 * Elsewhere through the development server's proxy, unless
 * NEXT_PUBLIC_LIVE_FEED_URL names an API.
 */
const PROXY_BASE = buildUrl('live')
const DIRECT_BASE = 'https://dock2.csslab.ca/api/v1/live'
const feedBase =
  process.env.NEXT_PUBLIC_LIVE_FEED_URL?.replace(/\/$/, '') ??
  (process.env.NODE_ENV === 'production' ? DIRECT_BASE : PROXY_BASE)

const feedFetch = (path: string, signal?: AbortSignal) =>
  fetch(`${feedBase}${path}`, { signal, cache: 'no-store' })

export class LiveMissing extends Error {}

/** An answer, and the feed's own time when it was given (for running clocks). */
export interface Timed<T> {
  data: T
  /** The API's clock when it answered (ms), where the answer said. */
  serverNow: number | null
}

const getJson = async <T>(
  path: string,
  signal?: AbortSignal,
): Promise<Timed<T>> => {
  const res = await feedFetch(path, signal)
  if (res.status === 404) throw new LiveMissing('Not in the feed')
  if (!res.ok) throw new Error(`The feed answered ${res.status}`)
  const date = Date.parse(res.headers.get('date') ?? '')
  return {
    data: (await res.json()) as T,
    serverNow: Number.isFinite(date) ? date : null,
  }
}

const enc = encodeURIComponent

export const fetchLiveEvents = (signal?: AbortSignal) =>
  getJson<{ events: { event: string; name: string; updated_utc?: string }[] }>(
    '/v1/events',
    signal,
  )

export const fetchLiveEvent = (event: string, signal?: AbortSignal) =>
  getJson<LiveEvent>(`/v1/events/${enc(event)}`, signal)

export const fetchLiveRound = (
  event: string,
  round: string,
  signal?: AbortSignal,
) => getJson<LiveRound>(`/v1/events/${enc(event)}/rounds/${enc(round)}`, signal)

export const fetchLiveStandings = (
  event: string,
  section: string,
  signal?: AbortSignal,
) =>
  getJson<LiveStandings>(
    `/v1/events/${enc(event)}/standings/${enc(section)}`,
    signal,
  )

export const fetchLiveGame = (
  event: string,
  gameId: string,
  since: string | null,
  signal?: AbortSignal,
) =>
  getJson<LiveGameAnswer>(
    `/v1/events/${enc(event)}/games/${enc(gameId)}${
      since ? `?${new URLSearchParams({ since })}` : ''
    }`,
    signal,
  )

/*
 * The stream (GET .../events/{event}/stream, Server-Sent Events): one
 * connection per open page, down which the API sends each change as it
 * arrives. `now` is the API's clock when it wrote the message (ms).
 */
export interface LiveStreamWant {
  /** A round whose boards to be sent. */
  round?: string | null
  /** A game whose plies to be sent, */
  game?: string | null
  /** and the cursor the page has it at: only what changed since is sent. */
  since?: string | null
}

export const liveStreamUrl = (event: string, want: LiveStreamWant = {}) => {
  const query = new URLSearchParams()
  if (want.round) query.set('round', want.round)
  if (want.game) query.set('game', want.game)
  if (want.game && want.since) query.set('since', want.since)
  const q = query.toString()
  return `${feedBase}/v1/events/${enc(event)}/stream${q ? `?${q}` : ''}`
}

export interface StreamEventMessage {
  now: number
  event: LiveEvent
}

export interface StreamRoundMessage {
  now: number
  /** The whole round; otherwise its head and only the boards that changed. */
  full: boolean
  round: LiveRound
}

export interface StreamGameMessage {
  now: number
  game: LiveGameAnswer
}

/**
 * A board as it is now, over what the page had. A move arrives a moment
 * before its numbers (Maia's chances, the eval, the risk): until they do, the
 * board keeps the ones it had, so its bars move from one reading to the next
 * and never go blank in between.
 */
export const carryBoard = (had: LiveBoard | undefined, now: LiveBoard) => {
  if (!had || now.status !== 'live') return now
  const noEval = now.sf_cp == null && now.sf_mate == null
  if (now.bar && !noEval && now.risk != null) return now
  return {
    ...now,
    bar: now.bar ?? had.bar,
    sf_cp: noEval ? had.sf_cp : now.sf_cp,
    sf_mate: noEval ? had.sf_mate : now.sf_mate,
    risk: now.risk ?? had.risk,
  }
}

/** The round after a stream's message: whole, or the changed boards put in. */
export const mergeRound = (
  had: LiveRound | null,
  message: Pick<StreamRoundMessage, 'full' | 'round'>,
): LiveRound => {
  if (!had || had.round !== message.round.round) return message.round
  if (message.full) {
    const before = new Map(had.boards.map((b) => [b.game_id, b]))
    return {
      ...message.round,
      boards: message.round.boards.map((b) =>
        carryBoard(before.get(b.game_id), b),
      ),
    }
  }
  const changed = new Map(message.round.boards.map((b) => [b.game_id, b]))
  const boards = had.boards.map((b) => {
    const next = changed.get(b.game_id)
    if (next) changed.delete(b.game_id)
    return next ? carryBoard(b, next) : b
  })
  // A board the page hasn't seen (the API sends the whole round then; still).
  changed.forEach((b) => boards.push(b))
  return { ...message.round, boards }
}

/**
 * The feed's time when an answer was given: the API's own clock, else when
 * the file was written, else ours.
 */
export const feedTime = (
  serverNow: number | null,
  written: string | null | undefined,
  fetchedAt: number,
) => {
  if (serverNow != null) return serverNow
  const w = written ? Date.parse(written) : NaN
  return Number.isFinite(w) ? w : fetchedAt
}

/* ---- Reading the feed ---- */

/**
 * The round to open: the one being played; else the next one once it has its
 * pairings; else the last one played; else the first.
 */
export const currentRound = (section: LiveSection | undefined) => {
  const rounds = section?.rounds ?? []
  const live = rounds.find((r) => r.status === 'live')
  if (live) return live
  let done = -1
  rounds.forEach((r, i) => {
    if (r.status === 'done') done = i
  })
  const next = rounds[done + 1]
  if (next && next.status === 'upcoming' && next.boards > 0) return next
  return rounds[done] ?? rounds[0]
}

/**
 * The section to open: the first with a round being played; else the first
 * that still has a round to play (once the rapid is over, the blitz); else,
 * with every round played, the last one.
 */
export const currentSection = (event: LiveEvent | null) => {
  const begun = (event?.sections ?? []).filter((s) => s.rounds.length > 0)
  return (
    begun.find((s) => s.rounds.some((r) => r.status === 'live')) ??
    begun.find((s) => s.rounds.some((r) => r.status !== 'done')) ??
    begun[begun.length - 1] ??
    event?.sections[0]
  )
}

export type BoardSort = 'board' | 'heat' | 'rating' | 'upset'

/** The two players' average rating; null when either has none. */
export const averageRating = (board: LiveBoard) =>
  board.white.rating != null && board.black.rating != null
    ? (board.white.rating + board.black.rating) / 2
    : null

/** Ratings closer than this make no favourite, so no upset. */
export const UPSET_GAP = 50

/**
 * Maia's chance that the lower-rated player wins (0-1): from its bar while
 * the game is played or still to come, and 1 or 0 once it is over. Null when
 * the two are rated within UPSET_GAP of each other, or nothing is known.
 */
export const upsetChance = (board: LiveBoard) => {
  const white = board.white.rating
  const black = board.black.rating
  if (white == null || black == null || Math.abs(white - black) < UPSET_GAP)
    return null
  const underdogIsWhite = white < black
  if (board.status === 'done')
    return board.result === (underdogIsWhite ? '1-0' : '0-1') ? 1 : 0
  return board.bar ? board.bar[underdogIsWhite ? 0 : 2] : null
}

/**
 * The lobby's order. By board: as paired. By heat: the games being played
 * first, the most going on first, then the finished and the unstarted. By
 * rating: the highest average first. By upset: the likeliest upset first.
 * Games the order has no number for come last, as paired.
 */
export const sortBoards = (boards: LiveBoard[], sort: BoardSort) => {
  const byBoard = (a: LiveBoard, b: LiveBoard) =>
    (a.board ?? 1e9) - (b.board ?? 1e9)
  if (sort === 'board') return [...boards].sort(byBoard)
  if (sort === 'rating' || sort === 'upset') {
    const value = sort === 'rating' ? averageRating : upsetChance
    return [...boards].sort(
      (a, b) => (value(b) ?? -1) - (value(a) ?? -1) || byBoard(a, b),
    )
  }
  const rank = (b: LiveBoard) =>
    b.status === 'live' ? 0 : b.status === 'done' ? 1 : 2
  return [...boards].sort(
    (a, b) => rank(a) - rank(b) || b.heat - a.heat || byBoard(a, b),
  )
}

/** Whether a board matches what was typed (a name, a title, a board number). */
export const boardMatches = (board: LiveBoard, query: string) => {
  const q = query.trim().toLowerCase()
  if (!q) return true
  if (/^\d+$/.test(q)) return String(board.board ?? '') === q
  return [board.white, board.black].some((p) =>
    `${p.title ?? ''} ${p.name}`.toLowerCase().includes(q),
  )
}

/** "Nepomniachtchi, Ian" as "Ian Nepomniachtchi". */
export const fullName = (name: string | undefined) => {
  if (!name) return ''
  const [last, first] = name.split(',').map((s) => s.trim())
  return first ? `${first} ${last}` : last
}

/** "Nepomniachtchi, Ian" as "Nepomniachtchi" (a card has little room). */
export const surname = (name: string | undefined) =>
  (name ?? '').split(',')[0].trim()

export const formatClock = (seconds: number | null | undefined) => {
  if (seconds == null || !Number.isFinite(seconds)) return ''
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const pad = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`
}

/**
 * The two clocks now. The side to move has been thinking since the last move
 * was seen: `elapsed` seconds ago by the feed's own clock (see `feedElapsed`),
 * so the reader's clock being off doesn't matter.
 */
export const runningClocks = (
  board: Pick<
    LiveBoard,
    'fen' | 'status' | 'ply' | 'clock_white_s' | 'clock_black_s'
  >,
  elapsed: number,
) => {
  const white = board.clock_white_s ?? null
  const black = board.clock_black_s ?? null
  // Before White's first move the clocks haven't started for the page.
  if (board.status !== 'live' || board.ply < 1) return { white, black }
  const whiteToMove = board.fen.split(' ')[1] !== 'b'
  const spent = Math.max(0, elapsed)
  return {
    white: white != null && whiteToMove ? Math.max(0, white - spent) : white,
    black: black != null && !whiteToMove ? Math.max(0, black - spent) : black,
  }
}

/**
 * Seconds since `moved` by the feed's clock: from the move to the feed's time
 * when we fetched (`asOf`, see feedTime), plus our own time since then.
 */
export const feedElapsed = (
  moved: string | null | undefined,
  asOf: number,
  fetchedAt: number,
  now: number,
) => {
  const m = moved ? Date.parse(moved) : NaN
  const before = Number.isFinite(m) ? (asOf - m) / 1000 : 0
  return Math.max(0, before) + Math.max(0, (now - fetchedAt) / 1000)
}

/** An eval from White's side as text: "+0.3", "-1.2", "#4", "#-3". */
export const formatEval = (
  cp: number | null | undefined,
  mate?: number | null,
) => {
  if (mate != null) return mate === 0 ? '#' : `#${mate}`
  if (cp == null) return ''
  if (Math.abs(cp) >= 29000) return cp > 0 ? '#' : '#-'
  // A hundredth of a pawn either way is level: never "-0.0".
  const pawns = Math.abs(cp) < 5 ? 0 : cp / 100
  if (pawns === 0) return '0.0'
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(Math.abs(pawns) >= 10 ? 0 : 1)}`
}

/** Nodes as "60k", "2M". */
export const formatNodes = (nodes: number | null | undefined) => {
  if (!nodes) return ''
  if (nodes >= 1e6) return `${+(nodes / 1e6).toFixed(1)}M`
  if (nodes >= 1e3) return `${Math.round(nodes / 1e3)}k`
  return String(nodes)
}

/** A probability as a percentage: "58%", "4%", "<1%". */
export const formatShare = (p: number | null | undefined) => {
  if (p == null || !Number.isFinite(p)) return ''
  const n = p * 100
  return n > 0 && n < 0.5 ? '<1%' : `${Math.round(n)}%`
}

/** White's expected score (win + half a draw), 0-1. */
export const expectedScore = (bar: Wdl | null | undefined) =>
  bar ? bar[0] + bar[1] / 2 : null

/** The result as a round's table shows it. */
export const resultText = (result: string | undefined) =>
  result === '1/2-1/2' ? '½-½' : result && result !== '*' ? result : ''

/** What a board's flag says. */
export const FLAG_TEXT: Record<BoardFlag, string> = {
  surprise: 'Maia did not expect the last move',
  blunder: 'The last move was a blunder',
  time: 'Short of time',
}
