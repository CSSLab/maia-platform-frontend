import type { LiveStandings, StandingsPlayer } from './feed'
import {
  findPlayers,
  formatPoints,
  gameOfRound,
  latestRound,
  playerKey,
  standingsByPlayer,
} from './table'

const player = (
  rank: number,
  name: string,
  points: number,
  games: StandingsPlayer['games'],
  more: Partial<StandingsPlayer> = {},
): StandingsPlayer => ({
  rank,
  name,
  points,
  played: games.filter((g) => g[3] != null).length,
  w: 0,
  d: 0,
  l: 0,
  tb: 0,
  games,
  ...more,
})

const standings: LiveStandings = {
  event: 'wrb-test',
  section: 'blitz-open',
  rounds: [1, 2, 3],
  players: [
    player(
      1,
      'Carlsen, Magnus',
      1.5,
      [
        [1, 'w', 1, 1, 'aaaa'],
        [2, 'b', 2, 0.5, null],
        [3, 'w', 1, null, 'cccc'],
      ],
      { fide_id: '1503014', title: 'GM', fed: 'NOR' },
    ),
    player(2, 'Erigaisi Arjun', 1, [
      [1, 'b', 0, 0, 'aaaa'],
      [3, 'b', 0, null, 'cccc'],
    ]),
    player(3, 'Dubov, Daniil', 0.5, [[2, 'w', 0, 0.5, null]]),
  ],
}

describe('the standings', () => {
  it('knows a player by FIDE id, else by name', () => {
    expect(playerKey({ name: 'Carlsen, Magnus', fide_id: '1503014' })).toBe(
      'f1503014',
    )
    expect(playerKey({ name: '  Erigaisi   Arjun ' })).toBe('nerigaisi arjun')
    const table = standingsByPlayer(standings)
    expect(table.get('f1503014')?.rank).toBe(1)
    expect(table.get(playerKey({ name: 'Erigaisi Arjun' }))?.rank).toBe(2)
    expect(standingsByPlayer(null).size).toBe(0)
  })

  it('writes points with a half', () => {
    expect(formatPoints(9.5)).toBe('9½')
    expect(formatPoints(0.5)).toBe('½')
    expect(formatPoints(0)).toBe('0')
    expect(formatPoints(11)).toBe('11')
    expect(formatPoints(null)).toBe('')
  })

  it('finds the latest round and a player’s game of it', () => {
    expect(latestRound(standings)).toBe(3)
    expect(latestRound(null)).toBeNull()
    const [carlsen, , dubov] = standings.players
    expect(gameOfRound(carlsen, 3)).toEqual([3, 'w', 1, null, 'cccc'])
    // No game that round (a bye, or not paired).
    expect(gameOfRound(dubov, 3)).toBeUndefined()
  })

  it('finds players by name, title or federation', () => {
    expect(findPlayers(standings.players, '')).toHaveLength(3)
    expect(findPlayers(standings.players, 'dub').map((p) => p.rank)).toEqual([
      3,
    ])
    expect(findPlayers(standings.players, 'NOR').map((p) => p.rank)).toEqual([
      1,
    ])
    expect(findPlayers(standings.players, 'nobody')).toHaveLength(0)
  })
})
