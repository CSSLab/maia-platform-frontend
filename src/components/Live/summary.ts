/*
 * A finished game from Maia's point of view, as the World Championship's
 * summary had it: how often each player made Maia's first choice, and the
 * game's key moments (the moves Maia least expected, where its win chances
 * swung, the positions where a blunder was likeliest, the longest thinks).
 * Everything comes from the plies on the page.
 */
import { feedBar } from 'src/components/WCh/feed'

import type { LivePly, Wdl } from './feed'

export type Side = 'white' | 'black'

export interface SideSummary {
  /** Moves Maia had a reading for. */
  moves: number
  /** Of those, the ones that were its first choice, and in its first three. */
  first: number
  top3: number
}

/** Why a move is one of the game's moments. */
export type Why =
  | { kind: 'surprise'; p: number; rank: number }
  | {
      kind: 'swing'
      /** Whose winning chances these are: the side's they changed most for. */
      side: Side
      before: number
      after: number
    }
  | { kind: 'danger'; risk: number; slipped: boolean }
  | { kind: 'think'; seconds: number }

export interface KeyMoment {
  /** The position the move led to (the move is `plies.get(ply).played`). */
  ply: number
  side: Side
  san: string
  grade: string | null
  /** Every reason it made the summary (a long think can also be a surprise). */
  why: Why[]
}

export interface GameSummary {
  white: SideSummary
  black: SideSummary
  /** The key moments in the order they were played. */
  moments: KeyMoment[]
}

/** How many of each kind (the panel has room for a few). */
const TOP = 3
/** A move Maia gave at least this much isn't a surprise. */
const SURPRISE_BELOW = 0.15
/** A swing smaller than this (expected score) isn't a turning point. */
const SWING_FROM = 0.05
/** Positions under this chance of a blunder aren't worth a mention. */
const RISK_FROM = 0.02

/**
 * The shortest think worth a mention, in seconds: a fifteenth of the base
 * time (a minute in a 15-minute game, 15 seconds in a 3-minute one).
 */
export const longThink = (base: number | null | undefined) =>
  Math.max(15, (base && base > 0 ? base : 900) / 15)

/** The side that made the move leading to `ply`. */
export const moverOf = (ply: number): Side => (ply % 2 ? 'white' : 'black')

/** A side's part of Maia's bar: its win chance and expected score. */
const forSide = (bar: Wdl, side: Side) => {
  const win = side === 'white' ? bar[0] : bar[2]
  return { win, score: win + bar[1] / 2 }
}

interface Found {
  ply: number
  why: Why
  /** Smallest first. */
  key: number
}

export const summarise = (
  plies: Map<number, LivePly>,
  last: number,
  base?: number | null,
): GameSummary => {
  const sides: Record<Side, SideSummary> = {
    white: { moves: 0, first: 0, top3: 0 },
    black: { moves: 0, first: 0, top3: 0 },
  }
  const swings: Found[] = []
  const surprises: Found[] = []
  const dangers: Found[] = []
  const thinks: Found[] = []
  const thinkFrom = longThink(base)

  for (let ply = 1; ply <= last; ply++) {
    const p = plies.get(ply)
    const played = p?.played
    if (!p || !played) continue
    const before = plies.get(ply - 1)
    const side = moverOf(ply)

    if (Number.isFinite(played.p_elite)) {
      const rank = played.rank_elite
      sides[side].moves += 1
      if (rank === 1) sides[side].first += 1
      if (rank >= 1 && rank <= 3) sides[side].top3 += 1
      if (rank !== 1 && played.p_elite < SURPRISE_BELOW)
        surprises.push({
          ply,
          why: { kind: 'surprise', p: played.p_elite, rank },
          key: played.p_elite,
        })
    }

    const was = feedBar(before)
    const now = feedBar(p)
    if (was && now) {
      const delta = forSide(now, side).score - forSide(was, side).score
      // Told as the winning chances that moved the most (a swing can be
      // all draw against loss, which one side's chances barely show).
      const gained: Side =
        Math.abs(now[0] - was[0]) >= Math.abs(now[2] - was[2])
          ? 'white'
          : 'black'
      if (Math.abs(delta) >= SWING_FROM)
        swings.push({
          ply,
          why: {
            kind: 'swing',
            side: gained,
            before: forSide(was, gained).win,
            after: forSide(now, gained).win,
          },
          key: -Math.abs(delta),
        })
    }

    const risk = before?.blunder_risk
    if (risk != null && risk >= RISK_FROM)
      dangers.push({
        ply,
        why: {
          kind: 'danger',
          risk,
          slipped: p.grade === '?' || p.grade === '??',
        },
        key: -risk,
      })

    const think = p.think_s
    if (think != null && think >= thinkFrom)
      thinks.push({ ply, why: { kind: 'think', seconds: think }, key: -think })
  }

  const at = new Map<number, KeyMoment>()
  for (const list of [swings, surprises, dangers, thinks])
    for (const m of [...list]
      .sort((a, b) => a.key - b.key || a.ply - b.ply)
      .slice(0, TOP)) {
      const p = plies.get(m.ply)
      const e = at.get(m.ply) ?? {
        ply: m.ply,
        side: moverOf(m.ply),
        san: p?.played?.san ?? '',
        grade: p?.grade ?? null,
        why: [],
      }
      e.why.push(m.why)
      at.set(m.ply, e)
    }

  return {
    ...sides,
    moments: [...at.values()].sort((a, b) => a.ply - b.ply),
  }
}
