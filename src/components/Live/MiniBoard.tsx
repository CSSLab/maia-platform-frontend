import React, { useMemo } from 'react'

const PIECES: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
}

/** The pieces of a FEN: where (0-7 from the a-file, 0-7 from the 8th rank) and which. */
export const fenPieces = (fen: string) => {
  const out: { file: number; rank: number; asset: string }[] = []
  const rows = (fen.split(' ')[0] ?? '').split('/')
  rows.slice(0, 8).forEach((row, rank) => {
    let file = 0
    for (const ch of row) {
      if (/\d/.test(ch)) {
        file += +ch
        continue
      }
      const kind = PIECES[ch.toLowerCase()]
      if (kind && file < 8)
        out.push({
          file,
          rank,
          asset: `${ch === ch.toLowerCase() ? 'black' : 'white'} ${kind}`,
        })
      file += 1
    }
  })
  return out
}

const square = (name: string) => ({
  file: name.charCodeAt(0) - 97,
  rank: 8 - +name[1],
})

interface Props {
  fen: string
  /** The last move (UCI): its two squares are tinted. */
  lastMove?: string | null
  className?: string
}

/**
 * A board to look at, not to play on: a tinted background and one image per
 * piece. The lobby shows many at once, where a chessground each would be
 * heavy.
 */
export const MiniBoard: React.FC<Props> = React.memo(function MiniBoard({
  fen,
  lastMove,
  className = '',
}) {
  const pieces = useMemo(() => fenPieces(fen), [fen])
  const marked =
    lastMove && lastMove.length >= 4
      ? [square(lastMove.slice(0, 2)), square(lastMove.slice(2, 4))]
      : []
  return (
    <div
      className={`relative aspect-square w-full overflow-hidden rounded-sm ${className}`}
      style={{
        background:
          'conic-gradient(#b58863 90deg, #f0d9b5 90deg 180deg, #b58863 180deg 270deg, #f0d9b5 270deg) 0 0 / 25% 25%',
      }}
      aria-hidden
    >
      {marked.map((s, i) => (
        <div
          key={i}
          className="absolute h-[12.5%] w-[12.5%] bg-[rgba(155,199,0,0.41)]"
          style={{ left: `${s.file * 12.5}%`, top: `${s.rank * 12.5}%` }}
        />
      ))}
      {pieces.map((p) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={`${p.file}${p.rank}${p.asset}`}
          src={`/assets/pieces/${p.asset}.svg`}
          alt=""
          draggable={false}
          className="absolute h-[12.5%] w-[12.5%]"
          style={{ left: `${p.file * 12.5}%`, top: `${p.rank * 12.5}%` }}
        />
      ))}
    </div>
  )
})
