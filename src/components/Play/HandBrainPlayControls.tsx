/* eslint-disable @next/next/no-img-element */
/* eslint-disable jsx-a11y/alt-text */
import { useContext, useState } from 'react'
import { usePostGameCtas } from 'src/hooks/usePostGameCtas'
import { PieceSymbol } from 'chess.ts'

import { BaseGame, Color } from 'src/types'
import { ResignationConfirmModal } from 'src/components'
import { WindowSizeContext } from 'src/contexts/WindowSizeContext'
import { GameOverBar } from './GameOverBar'
import { BarAction, FlipAction, ThinkingTimeAction } from './BarAction'

const pieceTypes: PieceSymbol[] = ['k', 'q', 'r', 'b', 'n', 'p']

const pieceColorMap: { [key: string]: string } = {
  wp: 'white pawn',
  wk: 'white king',
  wq: 'white queen',
  wr: 'white rook',
  wb: 'white bishop',
  wn: 'white knight',
  bp: 'black pawn',
  bk: 'black king',
  bq: 'black queen',
  br: 'black rook',
  bb: 'black bishop',
  bn: 'black knight',
}

// As the hand is told which to move: "Move a pawn".
const pieceToMove: Record<PieceSymbol, string> = {
  p: 'a pawn',
  n: 'a knight',
  b: 'a bishop',
  r: 'a rook',
  q: 'a queen',
  k: 'your king',
}

interface Props {
  game: BaseGame
  isBrain: boolean
  color: Color
  movablePieceTypes: PieceSymbol[]
  selectedPiece?: PieceSymbol
  playerActive: boolean
  gameOver: boolean
  selectPiece: (selectedPiece: PieceSymbol) => void
  resign?: () => void
  offerDraw?: () => void
  playAgain?: () => void
  simulateMaiaTime?: boolean
  setSimulateMaiaTime?: (value: boolean) => void
}

export const HandBrainPlayControls: React.FC<Props> = ({
  game,
  playerActive,
  gameOver,
  isBrain,
  color,
  selectedPiece,
  movablePieceTypes,
  selectPiece,
  resign,
  offerDraw,
  playAgain,
  simulateMaiaTime,
  setSimulateMaiaTime,
}: Props) => {
  const { isMobile } = useContext(WindowSizeContext)
  const [showResignConfirm, setShowResignConfirm] = useState(false)
  const postGameClick = usePostGameCtas(
    game.id,
    'hand_and_brain',
    isBrain,
    gameOver
      ? [
          ...(game.id ? (['analyze'] as const) : []),
          ...(playAgain ? (['play_again'] as const) : []),
        ]
      : [],
  )

  const handleResignClick = () => {
    setShowResignConfirm(true)
  }

  const handleConfirmResign = () => {
    if (resign) {
      resign()
    }
  }
  const status = playerActive
    ? isBrain
      ? selectedPiece
        ? 'Waiting for hand'
        : 'Select a piece'
      : selectedPiece
        ? 'Your turn'
        : 'Waiting for brain'
    : 'Waiting for opponent'
  // The same, as a phone says it: in a sentence, on the row with the piece.
  const prompt = !playerActive
    ? 'Waiting for opponent'
    : isBrain
      ? selectedPiece
        ? 'Your hand is moving'
        : 'Pick a piece for your hand'
      : selectedPiece
        ? `Move ${pieceToMove[selectedPiece]}`
        : 'Your brain is choosing'

  return (
    <div className="flex w-full flex-col">
      <div id="play-controls" className="flex h-full flex-col">
        {gameOver && isMobile ? (
          <GameOverBar
            onAnalyze={
              game.id
                ? () => {
                    postGameClick('analyze')
                    window.open(
                      `/analysis/${game.id}/${isBrain ? 'brain' : 'hand'}`,
                      '_blank',
                    )
                  }
                : undefined
            }
            onPlayAgain={
              playAgain
                ? () => {
                    postGameClick('play_again')
                    playAgain()
                  }
                : undefined
            }
          />
        ) : gameOver ? (
          <div className="flex flex-col gap-3 p-4">
            {game.id ? (
              <button
                onClick={() => {
                  postGameClick('analyze')
                  window.open(
                    `/analysis/${game.id}/${isBrain ? 'brain' : 'hand'}`,
                    '_blank',
                  )
                }}
                className="flex items-center justify-center rounded border border-glass-border bg-glass px-4 py-2 text-sm font-semibold text-white/90 transition-colors duration-200 hover:bg-glass-stronger"
              >
                ANALYZE GAME
              </button>
            ) : null}
            {playAgain ? (
              <button
                onClick={() => {
                  postGameClick('play_again')
                  playAgain()
                }}
                className="flex w-full items-center justify-center rounded border border-glass-border bg-glass px-4 py-2 text-sm font-semibold tracking-wide text-white/90 transition-colors duration-200 hover:bg-glass-stronger"
              >
                PLAY AGAIN
              </button>
            ) : null}
          </div>
        ) : isMobile ? (
          // A phone: one row for the piece (the brain's six to pick from, or
          // the one the hand was given), then the game's bar of actions, so
          // that all of it is on screen with the board. On a short screen
          // (`phone-short:`) the row is slimmer, and the brain's says its
          // prompt with the buttons alone: lit to pick from, dimmed to wait.
          <>
            {isBrain ? (
              <div className="flex flex-col gap-1.5 px-3 pb-2.5 pt-2 phone-short:py-1">
                <p className="flex items-baseline justify-between gap-3 phone-short:sr-only">
                  <span
                    className={`truncate text-sm font-semibold ${
                      playerActive ? 'text-white' : 'text-white/60'
                    }`}
                    aria-live="polite"
                  >
                    {prompt}
                  </span>
                  <span className="shrink-0 text-[11px] text-white/45">
                    You are the brain
                  </span>
                </p>
                <div className="grid grid-cols-6 gap-1.5">
                  {pieceTypes.map((p) => {
                    const isSelectable =
                      movablePieceTypes.indexOf(p) !== -1 &&
                      playerActive &&
                      !selectedPiece
                    const isSelected = playerActive && selectedPiece === p

                    return (
                      <button
                        key={p}
                        onClick={() => selectPiece(p)}
                        disabled={!isSelectable}
                        className={`flex h-11 touch-manipulation items-center justify-center rounded border transition-colors duration-200 phone-short:h-10 ${
                          isSelected
                            ? 'border-human-4 bg-human-4/30'
                            : isSelectable
                              ? 'border-glass-border bg-glass-strong active:bg-glass-stronger'
                              : 'cursor-not-allowed border-transparent bg-glass opacity-40'
                        }`}
                      >
                        <img
                          src={`/assets/pieces/${pieceColorMap[color[0] + p]}.svg`}
                          className="h-7 w-7"
                          alt={pieceColorMap[color[0] + p]}
                        />
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : (
              <div className="flex h-[52px] items-center gap-3 px-3 phone-short:h-11">
                {selectedPiece && playerActive ? (
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded border border-glass-border bg-glass-strong phone-short:h-9 phone-short:w-9">
                    <img
                      src={`/assets/pieces/${pieceColorMap[color[0] + selectedPiece]}.svg`}
                      className="h-8 w-8"
                      alt={pieceColorMap[color[0] + selectedPiece]}
                    />
                  </span>
                ) : (
                  <span className="h-10 w-10 shrink-0 rounded border border-dashed border-glass-border bg-glass phone-short:h-9 phone-short:w-9" />
                )}
                <div className="min-w-0">
                  <p
                    className={`truncate text-[15px] font-semibold leading-tight ${
                      playerActive ? 'text-white' : 'text-white/60'
                    }`}
                    aria-live="polite"
                  >
                    {prompt}
                  </p>
                  <p className="text-[11px] leading-tight text-white/45">
                    You are the hand
                  </p>
                </div>
              </div>
            )}
            <div className="flex w-full items-stretch border-t border-glass-border">
              <FlipAction />
              {simulateMaiaTime !== undefined && setSimulateMaiaTime ? (
                <ThinkingTimeAction
                  simulateMaiaTime={simulateMaiaTime}
                  setSimulateMaiaTime={setSimulateMaiaTime}
                />
              ) : null}
              {offerDraw ? (
                <BarAction
                  icon="handshake"
                  label="Draw"
                  title="Offer a draw"
                  onClick={offerDraw}
                  disabled={!playerActive}
                />
              ) : null}
              <BarAction
                icon="flag"
                label="Resign"
                title="Resign the game"
                tone="danger"
                onClick={handleResignClick}
                disabled={!resign || !playerActive}
              />
            </div>
          </>
        ) : (
          <>
            <div className="bg-transparent px-4 py-3">
              <div className="space-y-1 text-center">
                <p
                  className={`text-sm font-semibold uppercase tracking-wider ${
                    playerActive ? 'text-white' : 'text-white/60'
                  }`}
                >
                  {status}
                </p>
                <p className="text-xs font-medium text-white/70">
                  {isBrain ? 'You are the brain' : 'You are the hand'}
                </p>
              </div>
            </div>

            <div className="bg-transparent px-4 py-2">
              {isBrain ? (
                <div className="flex flex-col gap-3">
                  <p className="text-center text-xs font-semibold uppercase tracking-wide text-white/70">
                    SELECT PIECE
                  </p>
                  <div className="mx-auto grid max-w-full grid-cols-6 gap-2 md:max-w-48 md:grid-cols-3">
                    {pieceTypes.map((p) => {
                      const isSelectable =
                        movablePieceTypes.indexOf(p) !== -1 &&
                        playerActive &&
                        !selectedPiece

                      return (
                        <button
                          key={p}
                          onClick={() => selectPiece(p)}
                          disabled={!isSelectable}
                          className={`flex h-10 w-10 items-center justify-center rounded transition-colors duration-200 md:h-12 md:w-12 ${
                            isSelectable
                              ? 'border border-glass-border bg-glass-strong hover:bg-glass-stronger'
                              : 'cursor-not-allowed bg-glass opacity-40'
                          }`}
                        >
                          <img
                            src={`/assets/pieces/${pieceColorMap[color[0] + p]}.svg`}
                            className="h-5 w-5 md:h-6 md:w-6"
                            alt={pieceColorMap[color[0] + p]}
                          />
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3">
                  <p className="text-center text-xs font-medium uppercase tracking-wider text-white/70">
                    SELECTED PIECE
                  </p>
                  <div className="flex h-16 w-16 items-center justify-center">
                    {selectedPiece ? (
                      <div className="flex items-center justify-center rounded border border-glass-border bg-glass-strong p-2">
                        <img
                          src={`/assets/pieces/${pieceColorMap[color[0] + selectedPiece]}.svg`}
                          className="h-12 w-12"
                          alt={pieceColorMap[color[0] + selectedPiece]}
                        />
                      </div>
                    ) : (
                      <div className="flex h-12 w-12 items-center justify-center rounded border border-dashed border-glass-border bg-glass">
                        <span className="text-xs text-white/40">...</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {simulateMaiaTime !== undefined && setSimulateMaiaTime && (
              <div className="bg-transparent px-4 py-3">
                <div className="flex flex-col gap-2">
                  <p className="text-center text-xs font-medium uppercase tracking-wider text-white/70">
                    Maia Thinking Time
                  </p>
                  <div className="flex overflow-hidden rounded border border-glass-border bg-glass">
                    <button
                      className={`flex-1 px-3 py-1.5 text-xs font-medium transition-colors duration-200 ${
                        !simulateMaiaTime
                          ? 'bg-human-4 text-white hover:bg-human-4/90'
                          : 'text-white/70 hover:bg-glass-strong hover:text-white'
                      }`}
                      onClick={() => setSimulateMaiaTime(false)}
                    >
                      Instant
                    </button>
                    <button
                      className={`flex-1 px-3 py-1.5 text-xs font-medium transition-colors duration-200 ${
                        simulateMaiaTime
                          ? 'bg-human-4 text-white hover:bg-human-4/90'
                          : 'text-white/70 hover:bg-glass-strong hover:text-white'
                      }`}
                      onClick={() => setSimulateMaiaTime(true)}
                    >
                      Human-like
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="flex-1 px-4 py-3">
              <div className="flex flex-col gap-3">
                {offerDraw && (
                  <button
                    onClick={offerDraw}
                    disabled={!playerActive}
                    className={`w-full rounded border border-glass-border px-4 py-2 text-sm font-semibold transition-colors duration-200 ${
                      playerActive
                        ? 'bg-glass text-white/90 hover:bg-glass-stronger'
                        : 'cursor-not-allowed bg-white/5 text-white/40'
                    }`}
                  >
                    OFFER DRAW
                  </button>
                )}

                <div className="flex justify-center">
                  <button
                    onClick={handleResignClick}
                    disabled={!resign || !playerActive}
                    // A full-size target for a thumb on a phone.
                    className={`rounded px-3 py-1 text-xs font-medium transition-colors duration-200 max-md:min-h-11 max-md:min-w-28 max-md:text-sm ${
                      resign && playerActive
                        ? 'text-rose-300 hover:bg-rose-500/10 hover:text-rose-200'
                        : 'cursor-not-allowed text-white/30'
                    }`}
                  >
                    Resign
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      <ResignationConfirmModal
        isOpen={showResignConfirm}
        onClose={() => setShowResignConfirm(false)}
        onConfirm={handleConfirmResign}
      />
    </div>
  )
}
