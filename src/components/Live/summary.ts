/*
 * A finished game in a few numbers: how often each player made Maia's first
 * choice, the moves it expected least, and the ones that cost the most.
 */
import type { LivePly } from './feed'

type Side = 'white' | 'black'

export interface SideSummary {
  /** Moves Maia had a reading for. */
  moves: number
  /** Of those, the ones that were its first choice, and in its first three. */
  first: number
  top3: number
}

export interface Moment {
  /** The position the move led to (the move is `plies.get(ply).played`). */
  ply: number
  side: Side
  san: string
  /** Maia's chance for the move, and its place among Maia's moves. */
  p: number
  rank: number
  grade: string | null
  /** The win chance the move gave up (0-1). */
  loss: number
}

export interface GameSummary {
  white: SideSummary
  black: SideSummary
  /** The moves Maia gave the least chance, least first. */
  surprises: Moment[]
  /** The moves marked ? or ??, costliest first. */
  errors: Moment[]
}

export const summarise = (
  plies: Map<number, LivePly>,
  last: number,
  keep = 4,
): GameSummary => {
  const sides: Record<Side, SideSummary> = {
    white: { moves: 0, first: 0, top3: 0 },
    black: { moves: 0, first: 0, top3: 0 },
  }
  const moments: Moment[] = []
  for (let ply = 1; ply <= last; ply++) {
    const p = plies.get(ply)
    const played = p?.played
    if (!p || !played || !Number.isFinite(played.p_elite)) continue
    const side: Side = ply % 2 ? 'white' : 'black'
    const rank = played.rank_elite
    sides[side].moves += 1
    if (rank === 1) sides[side].first += 1
    if (rank >= 1 && rank <= 3) sides[side].top3 += 1
    moments.push({
      ply,
      side,
      san: played.san,
      p: played.p_elite,
      rank,
      grade: p.grade ?? null,
      loss: p.wp_loss ?? 0,
    })
  }
  return {
    ...sides,
    surprises: [...moments]
      .filter((m) => m.rank !== 1)
      .sort((a, b) => a.p - b.p || a.ply - b.ply)
      .slice(0, keep),
    errors: moments
      .filter((m) => m.grade === '?' || m.grade === '??')
      .sort((a, b) => b.loss - a.loss || a.ply - b.ply)
      .slice(0, keep),
  }
}
