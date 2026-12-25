/* eslint-disable @typescript-eslint/no-explicit-any */
import { Chess } from 'chess.ts'
import { useSound } from 'src/hooks/useSound'
import { defaults } from 'chessground/state'
import type { Key } from 'chessground/types'
import Chessground from '@react-chess/chessground'
import { BaseGame, GameNode, Color } from 'src/types'
import { MoveClassificationIcon } from 'src/components/Common/MoveIcons'
import type { MoveMark } from 'src/lib/humanBar'
import type { DrawBrushes, DrawShape } from 'chessground/draw'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  Dispatch,
  SetStateAction,
} from 'react'
import { createPortal } from 'react-dom'

interface MoveClassification {
  blunder: boolean
  inaccuracy: boolean
  excellent: boolean
  bestMove: boolean
}

interface DestinationBadge {
  square: string
  classification: MoveClassification
  /** The human bars' mark for it (see MoveClassificationIcon); undefined: the site's. */
  mark?: MoveMark | null
}

interface Props {
  game?: BaseGame
  currentNode: GameNode
  orientation?: Color
  availableMoves?: Map<string, string[]>
  onSelectSquare?: (square: Key) => void
  onPlayerMakeMove?: (move: [string, string]) => void
  onSetPremove?: (move: [string, string]) => void
  onUnsetPremove?: () => void
  setCurrentSquare?: Dispatch<SetStateAction<Key | null>>
  shapes?: DrawShape[]
  brushes?: DrawBrushes
  goToNode?: (node: GameNode) => void
  gameTree?: any
  destinationBadges?: DestinationBadge[]
  movableColor?: Color | 'both'
  premovesEnabled?: boolean
  premoveResetKey?: number
  /**
   * The position on show is where the game ended: the side that won, or
   * 'draw'. The king that lost gets a red glow behind it; after a draw both
   * kings get a grey one (.board-king-glow, tailwind.css).
   */
  ended?: Color | 'draw'
}

const getBoardSquarePosition = (square: string, orientation: Color) => {
  if (!/^[a-h][1-8]$/.test(square)) {
    return null
  }

  const file = square.charCodeAt(0) - 'a'.charCodeAt(0)
  const rank = parseInt(square[1], 10)

  if (Number.isNaN(rank)) {
    return null
  }

  return {
    left: orientation === 'white' ? file : 7 - file,
    top: orientation === 'white' ? 8 - rank : rank - 1,
  }
}

/** Where each side's king stands in a position. */
const kingSquares = (fen: string) => {
  const kings: Partial<Record<Color, string>> = {}
  fen
    .split(' ')[0]
    .split('/')
    .forEach((row, index) => {
      let file = 0
      for (const char of row) {
        if (/\d/.test(char)) {
          file += Number(char)
          continue
        }
        if (char === 'K' || char === 'k') {
          kings[char === 'K' ? 'white' : 'black'] =
            String.fromCharCode(97 + file) + (8 - index)
        }
        file += 1
      }
    })
  return kings
}

export const GameBoard: React.FC<Props> = ({
  game,
  shapes,
  brushes,
  goToNode,
  gameTree,
  currentNode,
  orientation = 'white',
  availableMoves,
  onPlayerMakeMove,
  onSetPremove,
  onUnsetPremove,
  setCurrentSquare,
  onSelectSquare,
  destinationBadges = [],
  movableColor = 'both',
  premovesEnabled = false,
  premoveResetKey = 0,
  ended,
}: Props) => {
  const { playMoveSound } = useSound()
  const boardInstanceKey = `${game?.id ?? 'board'}-${premoveResetKey}`

  const after = useCallback(
    (from: string, to: string) => {
      if (onPlayerMakeMove) onPlayerMakeMove([from, to])
      if (setCurrentSquare) setCurrentSquare(null)

      const currentFen = currentNode.fen
      if (currentFen) {
        const chess = new Chess(currentFen)
        const pieceAtDestination = chess.get(to)
        const isCapture = !!pieceAtDestination

        // Handle analysis board move creation (if gameTree and goToNode are provided)
        if (
          gameTree &&
          goToNode &&
          currentNode &&
          game &&
          'tree' in game &&
          game.tree
        ) {
          const moveAttempt = chess.move({ from: from, to: to })
          if (moveAttempt) {
            playMoveSound(isCapture)

            const newFen = chess.fen()
            const moveString = from + to
            const san = moveAttempt.san

            if (currentNode.mainChild?.move === moveString) {
              goToNode(currentNode.mainChild)
            } else {
              const newVariation = game.tree.addVariationNode(
                currentNode,
                newFen,
                moveString,
                san,
              )
              goToNode(newVariation)
            }
          }
        } else {
          playMoveSound(isCapture)
        }
      } else {
        playMoveSound(false)
      }
    },
    [
      game,
      gameTree,
      goToNode,
      currentNode,
      onPlayerMakeMove,
      setCurrentSquare,
      playMoveSound,
    ],
  )

  const boardConfig = useMemo(() => {
    const fen = currentNode.fen

    const lastMove = currentNode.move
      ? ([currentNode.move.slice(0, 2), currentNode.move.slice(2, 4)] as [
          Key,
          Key,
        ])
      : []

    return {
      fen,
      lastMove,
      check: currentNode.check
        ? ((currentNode.turn === 'w' ? 'white' : 'black') as 'white' | 'black')
        : false,
      orientation: orientation as 'white' | 'black',
      turnColor: (currentNode.turn === 'w' ? 'white' : 'black') as
        | 'white'
        | 'black',
    }
  }, [currentNode, game, orientation])

  // The glows behind the kings of a finished game. They go inside the
  // board's own element, under its pieces (which it leaves alone: it only
  // manages its squares and pieces). The board makes that element anew when
  // it is turned around or started again, so it is looked up after each.
  const wrapperRef = useRef<HTMLDivElement>(null)
  const [boardElement, setBoardElement] = useState<Element | null>(null)
  useEffect(() => {
    setBoardElement(
      ended ? (wrapperRef.current?.querySelector('cg-board') ?? null) : null,
    )
  }, [ended, boardInstanceKey, orientation])
  const kingGlows = useMemo(() => {
    if (!ended || !currentNode.fen) return []
    const kings = kingSquares(currentNode.fen)
    const marked: { square?: string; tone: 'lost' | 'drawn' }[] =
      ended === 'draw'
        ? [
            { square: kings.white, tone: 'drawn' },
            { square: kings.black, tone: 'drawn' },
          ]
        : [
            {
              square: kings[ended === 'white' ? 'black' : 'white'],
              tone: 'lost',
            },
          ]
    return marked.flatMap(({ square, tone }) => {
      const position = square && getBoardSquarePosition(square, orientation)
      return position ? [{ square, tone, position }] : []
    })
  }, [ended, currentNode.fen, orientation])

  return (
    <div ref={wrapperRef} className="relative h-full w-full">
      {boardElement
        ? createPortal(
            kingGlows.map(({ square, tone, position }) => (
              <div
                key={square}
                data-king-glow={tone}
                className={`board-king-glow board-king-glow-${tone}`}
                style={{
                  left: `${position.left * 12.5}%`,
                  top: `${position.top * 12.5}%`,
                }}
              />
            )),
            boardElement,
          )
        : null}
      <Chessground
        key={boardInstanceKey}
        contained
        config={{
          movable: {
            free: false,
            color: movableColor,
            dests: availableMoves as any,
            events: {
              after,
            },
          },
          premovable: {
            enabled: premovesEnabled,
            events: {
              set: (from, to) => {
                onSetPremove && onSetPremove([from, to])
              },
              unset: () => {
                onUnsetPremove && onUnsetPremove()
              },
            },
          },
          events: {
            select: (key) => {
              onSelectSquare && onSelectSquare(key)
              setCurrentSquare && setCurrentSquare(key)
            },
          },
          drawable: {
            autoShapes: shapes || [],
            brushes: { ...defaults().drawable.brushes, ...brushes },
          },
          fen: boardConfig.fen,
          lastMove: boardConfig.lastMove as Key[],
          check: boardConfig.check as boolean | 'white' | 'black' | undefined,
          orientation: boardConfig.orientation,
          turnColor: boardConfig.turnColor,
        }}
      />
      {destinationBadges.length > 0 ? (
        <div className="pointer-events-none absolute inset-0 z-[40]">
          {destinationBadges.map((badge, index) => {
            const squarePosition = getBoardSquarePosition(
              badge.square,
              orientation,
            )
            if (!squarePosition) {
              return null
            }

            return (
              <div
                key={`${badge.square}-${index}`}
                className="absolute h-[12.5%] w-[12.5%] overflow-hidden"
                style={{
                  left: `${squarePosition.left * 12.5}%`,
                  top: `${squarePosition.top * 12.5}%`,
                }}
              >
                <div className="absolute right-0 top-0">
                  <MoveClassificationIcon
                    classification={badge.classification}
                    mark={badge.mark}
                    size="small"
                    className="pointer-events-none !ml-0 !h-3.5 !w-3.5 !text-[9px]"
                  />
                </div>
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
