import { Color, Termination } from 'src/types'
import { drawReason } from 'src/lib/drawReason'

const other = (color: Color): Color => (color === 'white' ? 'black' : 'white')
const capitalized = (color: Color) => (color === 'white' ? 'White' : 'Black')

/**
 * A game against Maia ended by resignation: `resigning` is the side that
 * resigned, and `by` says whether that was the player or Maia. The other
 * side wins.
 */
export const resignTermination = (
  resigning: Color,
  by: 'player' | 'maia',
): Termination => {
  const winner = other(resigning)
  return {
    result: winner === 'white' ? '1-0' : '0-1',
    winner,
    type: 'resign',
    resignedBy: by,
    condition: `${capitalized(resigning)} resigned`,
  }
}

/**
 * What the game-over panel says about a resignation, for the player playing
 * `player` ("Maia resigned. You win."); undefined for any other ending, which
 * the result says well enough.
 */
export const describeTermination = (
  termination: Termination | undefined,
  player: Color,
): string | undefined => {
  if (termination?.type !== 'resign') return undefined
  const by =
    termination.resignedBy ??
    (termination.winner === player ? 'maia' : 'player')
  return by === 'maia' ? 'Maia resigned. You win.' : 'You resigned. Maia wins.'
}

/**
 * A finished game as the player playing `player` reads it, for the phone
 * layout's result line: which side won ("White won"), and how the game ended
 * ("Maia resigned"), when that is known and says more than the result does.
 * A draw's reason is read from the game's positions (`fens`, the start first).
 */
export const describeResult = (
  termination: Termination,
  player: Color,
  fens: string[] = [],
): { headline: string; detail?: string } => {
  const { winner, type } = termination
  if (winner !== 'white' && winner !== 'black') {
    return {
      headline: 'Draw',
      // A clock that runs out only draws when the other side can't mate.
      detail:
        type === 'time' ? 'Timeout vs insufficient material' : drawReason(fens),
    }
  }
  const won = winner === player
  // The side that won, whoever played it: a win and a loss read alike.
  const headline = winner === 'white' ? 'White won' : 'Black won'
  if (type === 'resign') {
    const by = termination.resignedBy ?? (won ? 'maia' : 'player')
    return {
      headline,
      detail: by === 'maia' ? 'Maia resigned' : 'You resigned',
    }
  }
  if (type === 'time') {
    return {
      headline,
      detail: won ? 'Maia ran out of time' : 'You ran out of time',
    }
  }
  return { headline, detail: type === 'rules' ? 'Checkmate' : undefined }
}
