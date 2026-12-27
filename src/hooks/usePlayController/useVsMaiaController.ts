import { useCallback, useRef, useState } from 'react'
import { Chess } from 'chess.ts'
import { HeldPremove, PlayGameConfig, QueuedPremove } from 'src/types'
import { useStats } from 'src/hooks/useStats'
import { usePlayController } from 'src/hooks/usePlayController'
import { fetchPlayPlayerStats, forgetPlayPlayerStats } from 'src/api'
import {
  ServerGameConflict,
  addTimeServerGame,
  takeBackServerGame,
} from 'src/api/serverGames'
import { ServerGame } from 'src/lib/serverGames'
import { useServerTurns } from './useServerTurns'
import { reportMaiaMoveFailed } from 'src/components/Common/maiaMoveFailedToast'
import { useSound } from 'src/hooks/useSound'
import { safeUpdateRating } from 'src/lib/ratingUtils'
import { UnfinishedGame } from 'src/lib/unfinishedGame'
import { getUserSettings } from 'src/lib/settings'

const playStatsLoader = async () => {
  const stats = await fetchPlayPlayerStats()
  return {
    gamesPlayed: stats.playGamesPlayed,
    gamesWon: stats.playWon,
    rating: stats.playElo,
    provisional: stats.playProvisional,
  }
}

const PREMOVE_SOUND_DELAY_MS = 120

export const useVsMaiaPlayController = (
  id: string,
  playGameConfig: PlayGameConfig,
  simulateMaiaTime: boolean,
  // The game's moves and clocks as the page got them, to show at once.
  resume?: UnfinishedGame,
  // The game as the server holds it (src/lib/serverGames.ts): each of the
  // player's moves is sent to it and answered with Maia's reply, the clocks
  // and the result. Not there yet while the server creates the game: the
  // board is shown, and nothing can be played or asked for.
  serverGame?: ServerGame,
  // The server says the game isn't where this page thought: start again from
  // its state.
  onServerResync?: (game: ServerGame) => void,
) => {
  const hasGame = !!serverGame
  const controller = usePlayController(id, playGameConfig, resume)
  const [stats, incrementStats, updateRating] = useStats(playStatsLoader)
  const { playMoveSound } = useSound()
  const [queuedPremove, setQueuedPremove] = useState<QueuedPremove | null>(null)
  const queuedPremoveRef = useRef<QueuedPremove | null>(null)
  const [premoveResetKey, setPremoveResetKey] = useState(0)
  const [heldPremove, setHeldPremove] = useState<HeldPremove | null>(null)

  const clearPremove = useCallback(() => {
    if (!queuedPremoveRef.current) {
      return
    }

    queuedPremoveRef.current = null
    setQueuedPremove(null)
    setPremoveResetKey((prev) => prev + 1)
  }, [])

  const setPremove = useCallback((from: string, to: string) => {
    const nextPremove = { from, to }
    queuedPremoveRef.current = nextPremove
    setQueuedPremove(nextPremove)
  }, [])

  const getLegalPremoveUci = useCallback(
    (fen: string, premove: QueuedPremove): string | null => {
      const chess = new Chess(fen)
      const matchingMoves = chess
        .moves({ verbose: true })
        .filter((move) => move.from === premove.from && move.to === premove.to)

      if (matchingMoves.length === 0) {
        return null
      }

      const matchingPromotion =
        matchingMoves.find((move) => move.promotion === 'q') || matchingMoves[0]

      return (
        matchingPromotion.from +
        matchingPromotion.to +
        (matchingPromotion.promotion || '')
      )
    },
    [],
  )

  const server = useServerTurns({
    controller,
    id,
    serverGame,
    player: playGameConfig.player,
    simulateMaiaTime,
    initialPlies: resume?.moves.length ?? 0,
    playMoveSound,
    onServerResync,
    onGameEnd: (game) => {
      // The next game's board asks for the numbers this game changed.
      forgetPlayPlayerStats()
      const rating = game.rating
      if (rating && !playGameConfig.practice) {
        safeUpdateRating(rating.player_elo, (elo) =>
          updateRating(elo, rating.player_provisional ?? undefined),
        )
      }
      incrementStats(1, game.winner == playGameConfig.player ? 1 : 0)
    },
    // A queued premove is played as soon as Maia's move is on the board.
    // With move confirmation on (a setting, read as the move comes due), it
    // is shown on the board instead, to be confirmed like any other move.
    onShown: (game, afterMaia) => {
      if (!afterMaia) return
      const legalPremoveUci =
        queuedPremoveRef.current && game.state === 'not_over'
          ? getLegalPremoveUci(afterMaia.fen(), queuedPremoveRef.current)
          : null
      if (queuedPremoveRef.current) {
        clearPremove()
      }
      if (legalPremoveUci) {
        const isPremoveCapture = !!afterMaia.get(legalPremoveUci.slice(2, 4))
        if (getUserSettings().moveConfirmation) {
          setHeldPremove({ uci: legalPremoveUci, fen: afterMaia.fen() })
        } else {
          server.sendMove(legalPremoveUci, 0)
        }
        setTimeout(
          () => playMoveSound(isPremoveCapture),
          PREMOVE_SOUND_DELAY_MS,
        )
      }
    },
  })

  const resign = useCallback(() => {
    if (hasGame) server.resign()
  }, [hasGame, server.resign])

  const makePlayerMove = async (moveUci: string, moveTimeOverride?: number) => {
    // Not a move in the game (made on an earlier position): ignored.
    if (!hasGame || !server.canPlay(moveUci)) return
    const thinkMs = moveTimeOverride ?? server.thinkMs()
    // Charged here too, so that Maia's clock is the one running while its
    // reply is on the way; the server's answer sets both clocks right.
    controller.updateClock()
    clearPremove()
    server.sendMove(moveUci, thinkMs)
  }

  // A takeback and extra time (practice games) are asked of the server; the
  // board is then drawn again from its state.
  const practiceRequest = useCallback(
    (request: (gameId: string) => Promise<ServerGame>, redraw: boolean) => {
      request(id)
        .then((game) => (redraw ? onServerResync?.(game) : server.show(game)))
        .catch((error) => {
          if (error instanceof ServerGameConflict) {
            onServerResync?.(error.game)
            return
          }
          reportMaiaMoveFailed(error, () => practiceRequest(request, redraw))
        })
    },
    [id, onServerResync, server.show],
  )

  const takeBack = useCallback(() => {
    clearPremove()
    if (hasGame) practiceRequest(takeBackServerGame, true)
  }, [clearPremove, hasGame, practiceRequest])

  const addTime = useCallback(() => {
    if (hasGame) practiceRequest(addTimeServerGame, false)
  }, [hasGame, practiceRequest])

  return {
    ...controller,
    takeBack,
    addTime,
    makePlayerMove,
    resign,
    // Maia (a beta model) is offering to resign: Accept or Keep playing.
    resignOffer: server.resignOffer,
    answeringResignOffer: server.answeringOffer,
    acceptResignOffer: () => server.answerResignOffer(true),
    declineResignOffer: () => server.answerResignOffer(false),
    premovesEnabled: true,
    queuedPremove,
    heldPremove,
    setPremove,
    clearPremove,
    premoveResetKey,
    stats,
  }
}
