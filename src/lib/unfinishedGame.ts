import { PlayGameConfig } from 'src/types'

/**
 * A game's moves and clocks as a play page starts from them: the server's
 * game as it was when the page got it (serverGameStart in
 * src/lib/serverGames.ts), so that the board shows it from its first render.
 */
export interface UnfinishedGame {
  id: string
  config: PlayGameConfig
  moves: string[]
  moveTimes: number[]
  // Each clock's time left (ms) at the last move.
  whiteClock: number
  blackClock: number
  savedAt: number
}
