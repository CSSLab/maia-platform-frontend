/*
 * Reading a section's standings (the feed's standings file: every player,
 * the leader first, with their games by round).
 */
import type {
  LivePlayer,
  LiveStandings,
  StandingsGame,
  StandingsPlayer,
} from './feed'

/** How the feed knows a player: by FIDE id, else by name. */
export const playerKey = (
  player: Pick<LivePlayer, 'fide_id' | 'name'> | null | undefined,
) =>
  player?.fide_id
    ? `f${player.fide_id}`
    : `n${(player?.name ?? '').toLowerCase().split(/\s+/).filter(Boolean).join(' ')}`

/** Points as a table shows them: 9½, ½, 0. */
export const formatPoints = (points: number | null | undefined) => {
  if (points == null || !Number.isFinite(points)) return ''
  const whole = Math.floor(points)
  return points - whole >= 0.25 ? `${whole || ''}½` : String(whole)
}

/** Every player of the table by `playerKey`. */
export const standingsByPlayer = (standings: LiveStandings | null) => {
  const out = new Map<string, StandingsPlayer>()
  standings?.players.forEach((p) => out.set(playerKey(p), p))
  return out
}

/** The last round the table counts (the one being played, while one is). */
export const latestRound = (standings: LiveStandings | null) =>
  standings?.rounds.length ? Math.max(...standings.rounds) : null

/** A player's game of a round. */
export const gameOfRound = (
  player: StandingsPlayer,
  round: number | null,
): StandingsGame | undefined =>
  round == null ? undefined : player.games.find((g) => g[0] === round)

/** The players a search finds: by name, title or federation; all of them for nothing typed. */
export const findPlayers = (players: StandingsPlayer[], query: string) => {
  const q = query.trim().toLowerCase()
  if (!q) return players
  return players.filter((p) =>
    `${p.title ?? ''} ${p.name} ${p.fed ?? ''}`.toLowerCase().includes(q),
  )
}
