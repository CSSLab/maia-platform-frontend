import { useContext, useEffect, useState } from 'react'
import { usePostGameCtas } from 'src/hooks/usePostGameCtas'

import { PlayedGame } from 'src/types'
import { ResignationConfirmModal } from 'src/components'
import { AuthContext } from 'src/contexts/AuthContext'
import { WindowSizeContext } from 'src/contexts/WindowSizeContext'
import { LichessSignInButton } from 'src/components/Common/LichessSignInButton'
import { GameOverBar } from './GameOverBar'
import { BarAction, FlipAction, ThinkingTimeAction } from './BarAction'

type PracticeAction = 'takeBack' | 'addTime'

// How long a practice button waits for its confirming tap.
const CONFIRM_TIMEOUT_MS = 4000

/**
 * A practice action's button. The first tap turns it into a confirm button
 * (until it's tapped again, the focus leaves it, or the wait runs out); the
 * second tap does the action.
 */
const PracticeButton: React.FC<{
  action: PracticeAction
  confirming: PracticeAction | null
  setConfirming: (action: PracticeAction | null) => void
  onConfirm?: () => void
  icon: string
  label: string
  confirmLabel: string
  title: string
}> = ({
  action,
  confirming,
  setConfirming,
  onConfirm,
  icon,
  label,
  confirmLabel,
  title,
}) => {
  const isConfirming = confirming === action && !!onConfirm
  return (
    <button
      onClick={() => {
        if (!onConfirm) return
        if (isConfirming) {
          setConfirming(null)
          onConfirm()
        } else {
          setConfirming(action)
        }
      }}
      onBlur={() => {
        if (isConfirming) setConfirming(null)
      }}
      disabled={!onConfirm}
      title={title}
      className={`flex w-full items-center justify-center gap-1 whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-medium transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
        isConfirming
          ? 'border-human-4 bg-human-4 text-white hover:bg-human-4/90'
          : 'border-glass-border bg-glass text-white/90 hover:bg-glass-stronger'
      }`}
    >
      <span className="material-symbols-outlined !text-sm">{icon}</span>
      {isConfirming ? confirmLabel : label}
    </button>
  )
}

interface Props {
  game: PlayedGame
  playerActive: boolean
  gameOver: boolean
  resign?: () => void
  offerDraw?: () => void
  playAgain?: () => void
  returnTo?: () => void
  returnToLabel?: string
  /** Opens a way to share the challenge just played with friends. */
  onShare?: () => void
  /** How the game went, shown first once it's over (a challenge's result). */
  result?: React.ReactNode
  /** Shown after the buttons once the game is over: asks how it went. */
  feedback?: React.ReactNode
  simulateMaiaTime?: boolean
  setSimulateMaiaTime?: (value: boolean) => void
  // Practice games: unrated, with takebacks and extra time. Each button is
  // shown when its handler is given (and is usable now).
  practice?: boolean
  takeBack?: () => void
  addTime?: () => void
}

export const PlayControls: React.FC<Props> = ({
  game,
  playerActive,
  gameOver,
  resign,
  offerDraw,
  playAgain,
  returnTo,
  returnToLabel = 'RETURN',
  onShare,
  result,
  feedback,
  simulateMaiaTime,
  setSimulateMaiaTime,
  practice = false,
  takeBack,
  addTime,
}: Props) => {
  const { user } = useContext(AuthContext)
  // A phone (and a tablet: the stacked layout) gets a bar of actions under
  // the moves in place of the side panel's stack of buttons.
  const { isMobile } = useContext(WindowSizeContext)
  const [showResignConfirm, setShowResignConfirm] = useState(false)
  // Practice actions ask first, so a stray tap doesn't undo a move: the
  // first tap turns the button into a confirm button, the second acts.
  const [confirming, setConfirming] = useState<PracticeAction | null>(null)
  const postGameClick = usePostGameCtas(
    game.id,
    'vs_maia',
    false,
    gameOver
      ? [
          ...(game.id ? (['analyze'] as const) : []),
          ...(playAgain ? (['play_again'] as const) : []),
        ]
      : [],
  )
  useEffect(() => {
    if (!confirming) return
    const timeout = setTimeout(() => setConfirming(null), CONFIRM_TIMEOUT_MS)
    return () => clearTimeout(timeout)
  }, [confirming])

  const practiceBarAction = (
    action: PracticeAction,
    onConfirm: (() => void) | undefined,
    icon: string,
    label: string,
    title: string,
  ) => {
    const isConfirming = confirming === action && !!onConfirm
    return (
      <BarAction
        icon={isConfirming ? 'check' : icon}
        label={isConfirming ? 'Confirm' : label}
        title={title}
        tone={isConfirming ? 'confirm' : 'plain'}
        disabled={!onConfirm}
        onBlur={() => {
          if (isConfirming) setConfirming(null)
        }}
        onClick={() => {
          if (!onConfirm) return
          if (isConfirming) {
            setConfirming(null)
            onConfirm()
          } else {
            setConfirming(action)
          }
        }}
      />
    )
  }

  const handleResignClick = () => {
    setShowResignConfirm(true)
  }

  const handleConfirmResign = () => {
    if (resign) {
      resign()
    }
  }

  const showSignIn = !!user && !user.lichessId
  const hasGameOverExtras = !!onShare || !!returnTo || !!feedback || showSignIn
  // After the result and its buttons, on a phone or in the side panel.
  const gameOverExtras = (
    <>
      {onShare ? (
        <button
          onClick={onShare}
          className="flex items-center justify-center gap-2 rounded-md bg-human-4 px-4 py-2 text-sm font-semibold tracking-wide text-white transition-colors duration-200 hover:bg-human-4/80"
        >
          <span className="material-symbols-outlined !text-base">link</span>
          SHARE THIS CHALLENGE
        </button>
      ) : null}
      {returnTo ? (
        <button
          onClick={returnTo}
          className="flex items-center justify-center rounded-md border border-glass-border bg-glass px-4 py-2 text-sm font-semibold tracking-wide text-white/90 transition-colors duration-200 hover:bg-glass-stronger"
        >
          {returnToLabel}
        </button>
      ) : null}
      {feedback}
      {/* Guests only (`user` is null until the account has loaded). A
              first sign-in keeps the guest's rating and games, and only
              signed-in players are on the leaderboard. It comes back to
              /play: this page, without its game, would start a new one. */}
      {showSignIn ? (
        <div className="mt-1 flex flex-col gap-2 border-t border-glass-border pt-3">
          <p className="text-center text-xs leading-relaxed text-white/70">
            Sign in to keep your rating and games on any device, and to appear
            on the leaderboard.
          </p>
          <LichessSignInButton
            source="game_over"
            returnTo="/play"
            className="whitespace-nowrap px-2 md:text-[13px]"
          />
        </div>
      ) : null}
    </>
  )

  return (
    <div className="flex w-full flex-col">
      {gameOver && isMobile ? (
        // On a phone the result and its two buttons take the place of the
        // game's bar of actions; the rest (the questions about the game
        // first) follows under it.
        <>
          <GameOverBar
            onAnalyze={
              game.id
                ? () => {
                    postGameClick('analyze')
                    window.open(`/analysis/${game.id}/play`, '_blank')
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
          {result || hasGameOverExtras ? (
            // The questions and the sign-in prompt each bring their own rule
            // above them.
            <div
              className={`flex flex-col gap-2 px-3 pb-3 ${result || onShare || returnTo ? 'border-t border-glass-border pt-3' : ''}`}
            >
              {result}
              {gameOverExtras}
            </div>
          ) : null}
        </>
      ) : gameOver ? (
        <div className="flex flex-col gap-2 py-1">
          {result}
          {/* Side by side where both labels fit on one line (a phone, a wide
              screen); one under the other in the side panel on a laptop. */}
          {game.id || playAgain ? (
            <div className="flex flex-wrap gap-2">
              {game.id ? (
                <button
                  onClick={() => {
                    postGameClick('analyze')
                    window.open(`/analysis/${game.id}/play`, '_blank')
                  }}
                  className="flex flex-auto items-center justify-center whitespace-nowrap rounded-md border border-glass-border bg-glass px-1 py-2 text-[13px] font-semibold text-white/90 transition-colors duration-200 hover:bg-glass-stronger"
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
                  className="flex flex-auto items-center justify-center whitespace-nowrap rounded-md border border-human-4 bg-human-4 px-1 py-2 text-[13px] font-semibold tracking-wide text-white transition-colors duration-200 hover:bg-human-4/80"
                >
                  PLAY AGAIN
                </button>
              ) : null}
            </div>
          ) : null}
          {gameOverExtras}
        </div>
      ) : isMobile ? (
        <div className="flex w-full items-stretch">
          <p className="sr-only" aria-live="polite">
            {playerActive ? 'Your turn' : 'Waiting for opponent'}
          </p>
          <FlipAction />
          {practice
            ? practiceBarAction(
                'takeBack',
                takeBack,
                'undo',
                'Takeback',
                'Take back your last move',
              )
            : null}
          {practice && addTime
            ? practiceBarAction(
                'addTime',
                addTime,
                'more_time',
                '+15s',
                'Add 15 seconds to your clock',
              )
            : null}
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
      ) : (
        <>
          <div className="bg-transparent px-4 py-3">
            <p
              className={`text-center text-sm font-semibold uppercase tracking-wider ${
                playerActive ? 'text-white' : 'text-white/60'
              }`}
            >
              {playerActive ? 'Your Turn' : 'Waiting for Opponent'}
            </p>
            {practice && (
              <p className="mt-1 text-center text-[11px] uppercase tracking-wider text-white/50">
                Practice · Unrated
              </p>
            )}
          </div>

          {practice && (
            <div className="px-4 pb-1">
              {/* Stacked: the side panel can be narrow. */}
              <div className="flex flex-col gap-2">
                <PracticeButton
                  action="takeBack"
                  confirming={confirming}
                  setConfirming={setConfirming}
                  onConfirm={takeBack}
                  icon="undo"
                  label="Takeback"
                  confirmLabel="Confirm takeback"
                  title="Take back your last move"
                />
                {addTime && (
                  <PracticeButton
                    action="addTime"
                    confirming={confirming}
                    setConfirming={setConfirming}
                    onConfirm={addTime}
                    icon="more_time"
                    label="+15s"
                    confirmLabel="Confirm +15s"
                    title="Add 15 seconds to your clock"
                  />
                )}
              </div>
            </div>
          )}

          {simulateMaiaTime !== undefined && setSimulateMaiaTime && (
            <div className="bg-transparent px-4 py-2">
              <div className="flex flex-col gap-2">
                <p className="text-center text-xs font-medium uppercase tracking-wider text-white/70">
                  Maia Thinking Time
                </p>
                <div className="flex overflow-hidden rounded-md border border-glass-border bg-glass">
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

          <div className="px-4 py-3">
            <div className="flex flex-col gap-3">
              {offerDraw && (
                <button
                  onClick={offerDraw}
                  disabled={!playerActive}
                  className={`w-full rounded-md border border-glass-border px-4 py-2 text-sm font-semibold transition-colors duration-200 ${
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

      <ResignationConfirmModal
        isOpen={showResignConfirm}
        onClose={() => setShowResignConfirm(false)}
        onConfirm={handleConfirmResign}
      />
    </div>
  )
}
