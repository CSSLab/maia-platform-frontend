import { backOff } from 'exponential-backoff'
import { buildUrl } from './utils'
import { fetchAsGuest } from './guest'

const normalizeOpeningBookFen = (fen: string) => {
  const parts = fen.trim().split(/\s+/)
  if (parts.length >= 4) {
    return parts.slice(0, 4).join(' ')
  }
  return fen.trim()
}

export const fetchGameMove = async (
  moves: string[],
  maiaVersion = 'maia_kdd_1900',
  fen: string | null = null,
  piece: string | null = null,
  initial_clock = 0,
  current_clock = 0,
  increment = 0,
) => {
  const params: Record<string, string> = {
    maia_name: maiaVersion,
    initial_clock: initial_clock.toString(),
    increment: increment.toString(),
    current_clock: current_clock.toString(),
    maia_version: 'maia3',
  }
  if (fen) params.fen = fen
  if (piece) params.piece = piece
  const res = await fetch(
    buildUrl('play/get_move?' + new URLSearchParams(params)),
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(moves),
    },
  )

  const body = await res.json().catch(() => null)
  if (!res.ok || typeof body?.top_move !== 'string') {
    const detail = body?.detail
    throw new MoveRequestError(
      res.status,
      `Maia's move: HTTP ${res.status}${
        detail
          ? ` ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`
          : ''
      }`,
    )
  }
  return body
}

/** The server answered, but not with what was asked for (a move, a game). */
export class MoveRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

/**
 * For `backOff`: a request the server rejected (an illegal move list, for
 * example) would be rejected again, so only other failures are retried.
 */
export const retryUnlessRejected = (error: unknown) =>
  !(
    error instanceof MoveRequestError &&
    error.status >= 400 &&
    error.status < 500
  )

export const fetchOpeningBookMoves = async (fen: string) => {
  const normalizedFen = normalizeOpeningBookFen(fen)
  const res = await fetch(
    buildUrl(
      'play/get_book_moves?' +
        new URLSearchParams({
          fen: normalizedFen,
        }),
    ),
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        moves: [],
        maia_names: [
          'maia_kdd_1100',
          'maia_kdd_1200',
          'maia_kdd_1300',
          'maia_kdd_1400',
          'maia_kdd_1500',
          'maia_kdd_1600',
          'maia_kdd_1700',
          'maia_kdd_1800',
          'maia_kdd_1900',
        ],
      }),
    },
  )

  if (!res.ok) throw new Error(`get_book_moves: HTTP ${res.status}`)
  return res.json()
}

const loadPlayPlayerStats = async () => {
  const res = await fetch(buildUrl('play/get_player_stats'))
  if (!res.ok) throw new Error(`play/get_player_stats: HTTP ${res.status}`)
  const data = await res.json()
  return {
    playGamesPlayed: data.play_games_played as number,
    handGamesPlayed: data.hand_games_played as number,
    brainGamesPlayed: data.brain_games_played as number,
    playWon: data.play_won as number,
    playDrawn: data.play_drawn as number,
    handWon: data.hand_won as number,
    handDrawn: data.hand_drawn as number,
    brainWon: data.brain_won as number,
    brainDrawn: data.brain_drawn as number,
    playElo: data.play_elo as number,
    handElo: data.hand_elo as number,
    brainElo: data.brain_elo as number,
    playProvisional: data.play_provisional === true,
    handProvisional: data.hand_provisional === true,
    brainProvisional: data.brain_provisional === true,
  }
}

/** How long one answer of fetchPlayPlayerStats is used. */
export const PLAY_STATS_REUSE_MS = 30 * 1000

let playStats:
  | { at: number; answer: ReturnType<typeof loadPlayPlayerStats> }
  | undefined

/**
 * The player's games and ratings against Maia. The play pages ask as the
 * board is drawn, and the board is drawn afresh about four times as a game
 * starts (its state, then its id, arrive from the server), so this was asked
 * four times per game, each one billed by the site's host. Those boards
 * share one answer: for half a minute, or until a game ends on this page
 * (forgetPlayPlayerStats), which changes the numbers.
 */
export const fetchPlayPlayerStats = () => {
  if (playStats && Date.now() - playStats.at < PLAY_STATS_REUSE_MS) {
    return playStats.answer
  }
  const answer = loadPlayPlayerStats()
  playStats = { at: Date.now(), answer }
  // A failure is not kept: the next board asks again.
  answer.catch(() => {
    if (playStats?.answer === answer) playStats = undefined
  })
  return answer
}

/** A game ended, so the numbers have changed: the next board asks again. */
export const forgetPlayPlayerStats = () => {
  playStats = undefined
}

/** How strong Maia felt for its rating. */
export type FeedbackStrength = 'too_weak' | 'about_right' | 'too_strong'

/** What a player says about a game of theirs once it is over. */
export interface GameFeedback {
  /** How much they enjoyed the game, 1 (not at all) to 5 (a lot). */
  enjoyment?: number
  /** How human-like Maia played, 1 (like a computer) to 5 (like a person). */
  humanlike?: number
  strength?: FeedbackStrength
  comment?: string
}

/**
 * Sends the player's feedback on a game (play/game_feedback). Each call sets
 * what it sends and the server keeps the rest, so a rating is sent as soon as
 * it is picked. Retried a little, and again if the server says the game
 * isn't over yet (a 409).
 */
export const sendGameFeedback = (gameId: string, feedback: GameFeedback) =>
  backOff(
    async () => {
      const res = await fetchAsGuest(buildUrl('play/game_feedback'), {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ game_id: gameId, ...feedback }),
      })
      if (!res.ok) {
        throw new MoveRequestError(
          res.status,
          `game_feedback: HTTP ${res.status}`,
        )
      }
    },
    {
      jitter: 'full',
      numOfAttempts: 3,
      startingDelay: 500,
      retry: (error: unknown) =>
        error instanceof MoveRequestError && error.status === 409
          ? true
          : retryUnlessRejected(error),
    },
  )
