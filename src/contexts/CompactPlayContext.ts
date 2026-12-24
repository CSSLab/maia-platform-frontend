import { createContext } from 'react'

/**
 * Whether a phone's finished game says its result in the slimmer form, one
 * row with the two buttons, for a screen too short to show the result on a
 * band of its own with the rest of the game.
 */
export const CompactPlayContext = createContext(false)
