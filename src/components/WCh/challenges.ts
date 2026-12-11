/*
 * The Maia Challenge for each round: a position from the game (or a what-if
 * from it), the side you play, and the question.
 */
import { Chess } from 'chess.ts'

import type { PlayerId } from './data'

export interface Challenge {
  round: number
  /** How many plies of the game come before the position. */
  plies: number
  /** Moves played instead, after those (a what-if), in SAN. */
  then?: string[]
  you: PlayerId
  title: string
  setup: string
  /** What passes: a win (the default), or a draw or better (holding it). */
  pass?: 'win' | 'draw'
}

export const WCH_CHALLENGES: Challenge[] = [
  {
    round: 1,
    plies: 54,
    you: 'sindarov',
    title: 'Sindarov has an active position. Can you press and win?',
    setup:
      "The position is objectively level but it's a tense moment in the first World Championship game and there are chances for both sides. Can you win it against a Maia level of your choice?",
  },
  {
    round: 2,
    plies: 32,
    then: ['a5'],
    you: 'sindarov',
    title: 'Can you win if White plays on?',
    setup:
      "In Game 2, the players repeated moves and it was drawn early. If your opponent had played on with 17. a5 instead, it would be anyone's game. How would you do?",
  },
  {
    round: 3,
    plies: 59,
    you: 'gukesh',
    pass: 'draw',
    title: 'Can you hold it?',
    setup:
      "Sindarov has just surprised Gukesh with the active 29. f4. You're a pawn up after 30.Rf3, but you could be in danger with imprecise play. Try to play this one out.",
  },
  {
    round: 4,
    plies: 37,
    you: 'sindarov',
    pass: 'draw',
    title: 'Gukesh is pressing. Can you hold the draw?',
    setup:
      'After 19. Bf3, Gukesh has his best winning chances since the opening, although Stockfish calls it equal. Can you hold it against a Maia level of your choice?',
  },
  {
    round: 5,
    plies: 64,
    you: 'sindarov',
    title: 'Sindarov has a winning endgame. Can you convert it?',
    setup:
      'Gukesh blundered with 31...Qd2 in a level position, and after 32...Rxd2 the queens are off. Material is even, but Stockfish gives White +4 and Maia gives Sindarov 83%. Can you finish it off against a Maia level of your choice?',
  },
  {
    round: 6,
    plies: 45,
    you: 'sindarov',
    title: 'Can you break through like Sindarov?',
    setup:
      'Gukesh has just played 23.Qg4?? and Black is objectively winning. Can you break through against a Maia level of your choice?',
  },
  {
    round: 7,
    plies: 32,
    you: 'sindarov',
    title: 'Sindarov is pressing. Can you make it count?',
    setup:
      'Both kings have castled queenside, and Gukesh has just spent 13 minutes on 16...Nf8. Stockfish calls it only +0.24, but Maia gives Sindarov his best chances since the opening. Can you win it against a Maia level of your choice?',
  },
  {
    round: 8,
    plies: 27,
    you: 'sindarov',
    title: "Can you punish Gukesh's queenside castling surprise?",
    setup:
      "Gukesh has just played 14.O-O-O, a move his own Maia model gave only 0.5%. Stockfish gives Black a slim -0.42, but Maia jumps Sindarov's chances to win from 5% to 42%. Can you make it count against a Maia level of your choice?",
  },
  {
    round: 9,
    plies: 62,
    you: 'sindarov',
    title: 'Sindarov let it slip. Can you win the game?',
    setup:
      'After 31...exd4, Stockfish gives White +2.88 and Maia gives Sindarov 69% to win. With four minutes left, he played 32.e5?? and the win was gone. Can you win it against a Maia level of your choice?',
  },
  {
    round: 10,
    plies: 48,
    you: 'gukesh',
    title: 'Gukesh missed his best chance. Can you win the game?',
    setup:
      'After 24...Re8, Stockfish gives White +1.10. Maia judged it the trickiest position of the game: a 50% chance of a blunder. Gukesh played 25.f4?, and his edge slipped away. Can you win it against a Maia level of your choice?',
  },
  {
    round: 11,
    plies: 107,
    you: 'gukesh',
    title: 'Sindarov blundered the draw away. Can you win it?',
    setup:
      'After 54.Rc4??, Stockfish gives Black -4.12, but Maia still gives an 82% chance of a draw: rook endings like this often slip away. Gukesh converted it. Can you win it against a Maia level of your choice?',
  },
  {
    round: 12,
    plies: 53,
    you: 'sindarov',
    title: 'Gukesh’s king walked into trouble. Can you win it?',
    setup:
      'After 27.c3, Stockfish gives Black -3.48 and Maia gives Sindarov an 87% chance to win. Sindarov finished it with the queen sacrifice 33…Qe2+!! Can you win it with Black against a Maia level of your choice?',
  },
  {
    round: 13,
    plies: 112,
    you: 'sindarov',
    pass: 'draw',
    title: 'Gukesh is pressing for the win. Can you defend like Sindarov?',
    setup:
      'After 56...Qe4+?, Stockfish calls it nearly equal (-0.20), but Maia gives Gukesh his highest chances of the game at 54% to win. Sindarov found a string of only moves to hold the draw and become the 19th World Chess Champion. Can you hold it with White against a Maia level of your choice?',
  },
]

export interface ChallengePosition {
  fen: string
  color: 'white' | 'black'
  /** The move that led here, for the board ("f2f3"). */
  lastMove: string | null
}

/**
 * The challenge's position from the game's moves ("1.e4 e5 2.Nf3 ..."), or
 * null if they don't reach it.
 */
export const challengePosition = (
  c: Challenge,
  pgn: string,
): ChallengePosition | null => {
  const sans = pgn
    .split(/\s+/)
    .map((t) => t.replace(/^\d+(\.|…)/, ''))
    .filter(Boolean)
  if (sans.length < c.plies) return null
  const chess = new Chess()
  let last: string | null = null
  for (const san of [...sans.slice(0, c.plies), ...(c.then ?? [])]) {
    const m = chess.move(san)
    if (!m) return null
    last = `${m.from}${m.to}`
  }
  return {
    fen: chess.fen(),
    color: chess.turn() === 'w' ? 'white' : 'black',
    lastMove: last,
  }
}

/** The id a challenge's games are recorded under. */
export const challengeId = (round: number) => `wch-r${round}`

/** The challenge for a recorded id ("wch-r3"), if it is one. */
export const challengeFor = (id: string | undefined) => {
  const round = Number(id?.match(/^wch-r(\d+)$/)?.[1])
  return WCH_CHALLENGES.find((c) => c.round === round) ?? null
}

/** Whether a result passes the challenge. */
export const passes = (c: Challenge, outcome: 'win' | 'draw' | 'loss') =>
  outcome === 'win' || (outcome === 'draw' && c.pass === 'draw')
