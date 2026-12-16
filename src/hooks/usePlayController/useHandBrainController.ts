import { PieceSymbol, Chess } from 'chess.ts'
import type { Key } from 'chessground/types'
import type { DrawShape } from 'chessground/draw'
import { useCallback, useMemo, useState } from 'react'

import { PlayGameConfig } from 'src/types'
import { useStats } from 'src/hooks/useStats'
import { usePlayController } from './usePlayController'
import { fetchPlayPlayerStats, forgetPlayPlayerStats } from 'src/api'
import { useSound } from 'src/hooks/useSound'
import { safeUpdateRating } from 'src/lib/ratingUtils'
import { useServerTurns } from './useServerTurns'
import { ServerGame } from 'src/lib/serverGames'
import { UnfinishedGame } from 'src/lib/unfinishedGame'

const brainStatsLoader = async () => {
  const stats = await fetchPlayPlayerStats()
  return {
    gamesPlayed: stats.brainGamesPlayed,
    gamesWon: stats.brainWon,
    rating: stats.brainElo,
    provisional: stats.brainProvisional,
  }
}

const handStatsLoader = async () => {
  const stats = await fetchPlayPlayerStats()
  return {
    gamesPlayed: stats.handGamesPlayed,
    gamesWon: stats.handWon,
    rating: stats.handElo,
    provisional: stats.handProvisional,
  }
}

export const useHandBrainController = (
  id: string,
  playGameConfig: PlayGameConfig,
  simulateMaiaTime: boolean,
  // The game as the server holds it (src/lib/serverGames.ts): `resume` has
  // the moves to show at once, `serverGame` its state. The server names the
  // brain's piece (hand games) or makes the hand's move (brain games).
  resume?: UnfinishedGame,
  serverGame?: ServerGame,
  onServerResync?: (game: ServerGame) => void,
) => {
  const isBrain = playGameConfig.isBrain
  const hasGame = !!serverGame
  const controller = usePlayController(id, playGameConfig, resume)
  const { playMoveSound } = useSound()

  const [selectedPiece, setSelectedPiece] = useState<PieceSymbol | undefined>(
    undefined,
  )

  const [stats, incrementStats, updateRating] = useStats(
    isBrain ? brainStatsLoader : handStatsLoader,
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
      if (rating) {
        safeUpdateRating(rating.player_elo, (elo) =>
          updateRating(elo, rating.player_provisional ?? undefined),
        )
      }
      incrementStats(1, game.winner == playGameConfig.player ? 1 : 0)
    },
    // Hand: the brain's piece for the next move comes with each answer.
    // Brain: the piece the player named has been played.
    onShown: (game) => {
      setSelectedPiece(
        !isBrain && game.state === 'not_over' && game.partner_piece
          ? (game.partner_piece as PieceSymbol)
          : undefined,
      )
    },
    // The piece can be chosen again.
    onSendFailed: () => {
      if (isBrain) setSelectedPiece(undefined)
    },
  })

  const movablePieceTypes = useMemo(() => {
    return new Set(controller.availableMoves.map((m) => m.piece))
  }, [controller.availableMoves])

  const availableMoves = useMemo(() => {
    if (isBrain) {
      return [] // Brain may not make moves directly
    } else if (selectedPiece) {
      return controller.availableMoves.filter((m) => m.piece == selectedPiece)
    } else {
      return []
    }
  }, [isBrain, selectedPiece, controller.availableMoves])

  const makePlayerMove = useCallback(
    async (moveUci: string) => {
      // Not a move in the game (made on an earlier position): ignored.
      if (!hasGame || !server.canPlay(moveUci)) return

      const chess = new Chess(controller.currentNode.fen)
      const destinationSquare = moveUci.slice(2, 4)
      const isCapture = !!chess.get(destinationSquare)

      const thinkMs = server.thinkMs()
      controller.updateClock()
      server.sendMove(moveUci, thinkMs)
      setSelectedPiece(undefined)

      playMoveSound(isCapture)
    },
    [
      controller,
      playMoveSound,
      hasGame,
      server.thinkMs,
      server.sendMove,
      server.canPlay,
    ],
  )

  const selectPiece = useCallback(
    async (piece: PieceSymbol) => {
      if (!hasGame || !movablePieceTypes.has(piece)) return
      setSelectedPiece(piece)
      // The server has the partner Maia make the move with this piece, and
      // answers with it and the opponent's reply.
      server.sendPiece(piece, server.thinkMs())
    },
    [movablePieceTypes, hasGame, server.sendPiece, server.thinkMs],
  )

  const boardShapes: DrawShape[] = useMemo(() => {
    if (!isBrain && selectedPiece) {
      return Object.entries(controller.pieces)
        .filter(([, piece]) => piece.color == controller.player.substring(0, 1))
        .filter(([, piece]) => selectedPiece == piece.type)
        .map(([square]) => {
          return {
            orig: square as Key,
            brush: 'green',
          }
        })
    } else {
      return []
    }
  }, [isBrain, selectedPiece, controller.pieces, controller.player])

  const reset = () => {
    setSelectedPiece(undefined)
    controller.reset()
  }

  const resign = useCallback(() => {
    if (hasGame) server.resign()
  }, [hasGame, server.resign])

  return {
    ...controller,
    availableMoves,
    makePlayerMove,
    boardShapes,
    selectedPiece,
    movablePieceTypes,
    selectPiece,
    reset,
    resign,
    stats,
  }
}
