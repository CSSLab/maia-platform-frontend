import { Chess } from 'chess.ts'

// The server ends a game that gets this long (half-moves) as a draw.
const MAX_PLIES = 600

// A position as the repetition rule compares it: the board, the side to move
// and the castling rights.
const positionOf = (fen: string) => fen.split(' ').slice(0, 3).join(' ')

/**
 * Why a game that ended on the board without a winner is a draw, from its
 * positions in order (FENs, the start first). The server only says that the
 * game is drawn; these are the ways it draws one, tried in the order a
 * player would name them. Undefined if none of them fits.
 */
export const drawReason = (fens: string[]): string | undefined => {
  const last = fens.at(-1)
  if (!last) return undefined
  let final: Chess
  try {
    final = new Chess(last)
  } catch {
    return undefined
  }
  if (final.inStalemate()) return 'Stalemate'
  if (final.insufficientMaterial()) return 'Insufficient material'
  const position = positionOf(last)
  if (fens.filter((fen) => positionOf(fen) === position).length >= 3) {
    return 'Threefold repetition'
  }
  // The FEN's count of half-moves since a capture or a pawn move.
  if (Number(last.split(' ')[4]) >= 100) return 'Fifty-move rule'
  if (fens.length - 1 >= MAX_PLIES) return 'Move limit reached'
  return undefined
}
