import { buildUrl } from './utils'
import { PlayerStats } from 'src/types'
import { parseRatingCertainty } from 'src/lib/ratingUtils'
import { parseTimeMs } from 'src/lib/relativeTime'

/**
 * A player's stats couldn't be loaded. `status`: the HTTP status of the reply
 * (404 for a name with no Maia account).
 */
export class PlayerStatsError extends Error {
  constructor(readonly status: number) {
    super(`auth/get_player_stats: HTTP ${status}`)
    this.name = 'PlayerStatsError'
  }
}

export const fetchPlayerStats = async (name?: string): Promise<PlayerStats> => {
  const res = await fetch(
    buildUrl(`auth/get_player_stats${name ? `/${name}` : ''}`),
  )
  // An error page (a 429 from the site's host, a 5xx) isn't JSON: reading it
  // as JSON failed as "The string did not match the expected pattern."
  if (!res.ok) throw new PlayerStatsError(res.status)
  const data = await res.json()
  return {
    regularRating: data.play_elo as number,
    regularWins: data.play_won as number,
    regularDraws: data.play_drawn as number,
    regularGames: data.play_games_played as number,
    regularMax: data.play_elo_max as number,
    regularMin: data.play_elo_min as number,
    regularHours: data.play_game_time as number,
    regularCertainty: parseRatingCertainty(data, 'play'),

    handRating: data.hand_elo as number,
    handWins: data.hand_won as number,
    handDraws: data.hand_drawn as number,
    handGames: data.hand_games_played as number,
    handMax: data.hand_elo_max as number,
    handMin: data.hand_elo_min as number,
    handHours: data.hand_game_time as number,
    handCertainty: parseRatingCertainty(data, 'hand'),

    brainRating: data.brain_elo as number,
    brainWins: data.brain_won as number,
    brainDraws: data.brain_drawn as number,
    brainGames: data.brain_games_played as number,
    brainMax: data.brain_elo_max as number,
    brainMin: data.brain_elo_min as number,
    brainHours: data.brain_game_time as number,
    brainCertainty: parseRatingCertainty(data, 'brain'),

    trainRating: data.puzzles_elo as number,
    trainCorrect: data.puzzles_correct as number,
    trainGames: data.puzzles_played as number,
    trainMax: data.puzzles_elo_max as number,
    trainMin: data.puzzles_elo_min as number,
    trainHours: data.puzzle_game_time as number,
    trainCertainty: parseRatingCertainty(data, 'puzzles'),

    botNotRating: data.turing_elo as number,
    botNotCorrect: data.turing_guesses_correct as number,
    botNotWrong: data.turing_guesses_wrong as number,
    botNotGames: (data.turing_guesses_correct +
      data.turing_guesses_wrong) as number,
    botNotMax: data.turing_elo_max as number,
    botNotMin: data.turing_elo_min as number,
    botNotHours: data.turing_game_time as number,
    botNotCertainty: parseRatingCertainty(data, 'turing'),

    // Times are UTC; older backends send `created_at` without a zone (or
    // empty) and none of the others.
    joinedAt: parseTimeMs(data.created_at),
    regularLastPlayed: parseTimeMs(data.play_last_played),
    handLastPlayed: parseTimeMs(data.hand_last_played),
    brainLastPlayed: parseTimeMs(data.brain_last_played),
    trainLastPlayed: parseTimeMs(data.puzzles_last_played),
    botNotLastPlayed: parseTimeMs(data.turing_last_played),
  }
}
