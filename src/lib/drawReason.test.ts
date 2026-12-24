import { drawReason } from './drawReason'

const ROOK_A = '4k3/8/8/8/8/8/8/R3K3 w - - 4 10'
const ROOK_B = '4k3/8/8/8/8/8/8/1R2K3 b - - 5 10'

describe("a drawn game's reason", () => {
  it('is stalemate or insufficient material when the last position is', () => {
    expect(drawReason([ROOK_A, 'k7/8/1Q6/8/8/8/8/2K5 b - - 0 1'])).toBe(
      'Stalemate',
    )
    expect(drawReason([ROOK_A, '4k3/8/8/8/8/8/8/4K3 w - - 0 1'])).toBe(
      'Insufficient material',
    )
  })

  it('is repetition when the last position has come up three times', () => {
    // The move counters differ each time: they aren't part of the position.
    const again = (fen: string, n: number) =>
      fen.replace(/\d+ \d+$/, `${n} ${n}`)
    expect(
      drawReason([
        ROOK_A,
        ROOK_B,
        again(ROOK_A, 6),
        again(ROOK_B, 7),
        again(ROOK_A, 8),
      ]),
    ).toBe('Threefold repetition')
    expect(drawReason([ROOK_A, ROOK_B, again(ROOK_A, 6)])).toBeUndefined()
  })

  it('is the fifty-move rule after 100 half-moves without progress', () => {
    expect(drawReason([ROOK_A, '4k3/8/8/8/8/8/8/R3K3 w - - 100 80'])).toBe(
      'Fifty-move rule',
    )
  })

  it("is the server's move limit for a game that long", () => {
    expect(drawReason([...Array(600).fill(ROOK_A), ROOK_B])).toBe(
      'Move limit reached',
    )
  })

  it('is unknown without positions, or when none of the rules fits', () => {
    expect(drawReason([])).toBeUndefined()
    expect(drawReason([ROOK_A, ROOK_B])).toBeUndefined()
    expect(drawReason(['not a fen'])).toBeUndefined()
  })
})
