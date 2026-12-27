import { Color, Check, GameTree, Termination, PlayGameConfig } from 'src/types'
import { AllStats } from '../useStats'
import { HeldPremove, PlayedGame, QueuedPremove } from 'src/types/play'
import { Chess, Piece, SQUARES } from 'chess.ts'
import { useTreeController } from '../useTreeController'
import { usePlayGameTracking } from './usePlayGameTracking'
import { useMemo, useState, useCallback, useEffect } from 'react'
import { initialClockSeconds } from 'src/lib/timeControl'
import { buildClockState, publishClockState } from 'src/lib/clockState'
import { UnfinishedGame } from 'src/lib/unfinishedGame'

const nullFen = new Chess().fen()

export const usePlayController = (
  id: string,
  config: PlayGameConfig,
  // The moves and clocks the game starts from: the server's game as it was
  // when the page got it (serverGameStart in src/lib/serverGames.ts).
  resume?: UnfinishedGame,
) => {
  // The server holds the game (src/lib/serverGames.ts): it says how the game
  // ends (setServerTermination) and what the clocks read (syncClocks), and is
  // asked when a clock runs out here (clockExpired).
  const [gameTree, setGameTree] = useState<GameTree>(() => {
    const tree = new GameTree(config.startFen || nullFen)
    if (resume) tree.addMovesToMainLine(resume.moves, resume.moveTimes)
    return tree
  })

  const controller = useTreeController(gameTree, config.player)

  // A continued game opens on its last position (the tree controller starts
  // at the root).
  useEffect(() => {
    if (resume) controller.setCurrentNode(gameTree.getLastMainlineNode())
  }, [])

  const [treeVersion, setTreeVersion] = useState<number>(0)
  const [serverTermination, setServerTermination] = useState<
    Termination | undefined
  >(undefined)
  // The side whose clock reached zero on this screen: the server's clock
  // decides whether it really has.
  const [clockExpired, setClockExpired] = useState<{
    color: Color
    at: number
  } | null>(null)

  const incrementSeconds =
    config.timeControl == 'unlimited'
      ? 0
      : Number(config.timeControl.split('+')[1]) || 0
  // "0+N" starts at 3 seconds (see initialClockSeconds).
  const initialClockValue = initialClockSeconds(config.timeControl) * 1000

  // A continued game's clocks were paused while it was away: they run again
  // from now.
  const [whiteClock, setWhiteClock] = useState<number>(
    resume?.whiteClock ?? initialClockValue,
  )
  const [blackClock, setBlackClock] = useState<number>(
    resume?.blackClock ?? initialClockValue,
  )
  const [lastMoveTime, setLastMoveTime] = useState<number>(() =>
    resume && resume.moves.length >= 2 ? Date.now() : 0,
  )

  const moveList = useMemo(
    () => gameTree.toMoveArray(),
    [gameTree, treeVersion],
  )

  const moveTimes = useMemo(
    () => gameTree.toTimeArray(),
    [gameTree, treeVersion],
  )

  const game: PlayedGame = useMemo(() => {
    const mainLine = gameTree.getMainLine()

    const lastNode = mainLine[mainLine.length - 1]
    const turn = lastNode.turn
    const termination = serverTermination

    const moves = []
    const rootNode = gameTree.getRoot()
    const rootChess = new Chess(rootNode.fen)
    moves.push({
      board: rootNode.fen,
      check: rootChess.inCheck()
        ? ((rootChess.turn() === 'w' ? 'white' : 'black') as Check)
        : false,
    })

    for (let i = 1; i < mainLine.length; i++) {
      const node = mainLine[i]
      const nodeChess = new Chess(node.fen)
      moves.push({
        board: node.fen,
        san: node.san || undefined,
        lastMove: node.move
          ? ([node.move.slice(0, 2), node.move.slice(2, 4)] as [string, string])
          : undefined,
        uci: node.move || undefined,
        check: nodeChess.inCheck()
          ? ((nodeChess.turn() === 'w' ? 'white' : 'black') as Check)
          : false,
      })
    }

    return {
      id,
      termination,
      tree: gameTree,
      turn: turn == 'b' ? 'black' : 'white',
    }
  }, [
    gameTree,
    treeVersion,
    whiteClock,
    blackClock,
    id,
    serverTermination,
    config.player,
  ])

  usePlayGameTracking(id, config, moveList.length, game.termination)

  const toPlay: Color | null = game.termination ? null : game.turn
  const playerActive = toPlay == config.player

  const { availableMoves, pieces } = useMemo(() => {
    if (!controller.currentNode) return { availableMoves: [], pieces: {} }

    const chess = new Chess(controller.currentNode.fen)
    const verboseMoves = chess.moves({ verbose: true })

    // No moves until the game has its id (/play/maia shows the board while
    // the server creates the game).
    const cantMove = !playerActive || game.termination || !id

    const availableMoves = cantMove
      ? []
      : verboseMoves.map((move) => ({
          from: move.from,
          to: move.to,
          promotion: move.promotion,
          piece: move.piece,
        }))

    const pieces: Record<string, Piece> = {}
    for (const [square] of Object.entries(SQUARES)) {
      const piece = chess.get(square)
      if (piece) {
        pieces[square] = piece
      }
    }

    return { availableMoves, pieces }
  }, [controller.currentNode, playerActive, game.termination, treeVersion, id])

  const updateClockForColor = useCallback(
    (
      color: Color,
      overrideTime: number | undefined = undefined,
      forceClockUpdate = false,
    ): number => {
      if (moveList.length < 2 && !forceClockUpdate) {
        return 0 // Clock does not start until first two moves made
      }

      const now = Date.now()
      const elapsed =
        overrideTime === undefined ? now - lastMoveTime : overrideTime

      if (lastMoveTime > 0) {
        if (color == 'white') {
          setWhiteClock(
            Math.max(whiteClock - elapsed + incrementSeconds * 1000, 0),
          )
        } else {
          setBlackClock(
            Math.max(blackClock - elapsed + incrementSeconds * 1000, 0),
          )
        }
      }

      setLastMoveTime(now)
      return elapsed
    },
    [moveList.length, lastMoveTime, whiteClock, blackClock, incrementSeconds],
  )

  const updateClock = useCallback(
    (overrideTime: number | undefined = undefined): number => {
      if (!toPlay) {
        return 0
      }

      return updateClockForColor(toPlay, overrideTime)
    },
    [toPlay, updateClockForColor],
  )

  useEffect(() => {
    if (
      !game.termination &&
      moveList.length > 1 &&
      config.timeControl != 'unlimited' &&
      toPlay
    ) {
      const activeColor = toPlay
      const clockNow = activeColor == 'white' ? whiteClock : blackClock
      // A clock set by the server started at lastMoveTime, which can be
      // before this ran.
      const timeRemaining =
        lastMoveTime > 0
          ? Math.max(0, clockNow - (Date.now() - lastMoveTime))
          : clockNow
      const timeout = setTimeout(
        () => setClockExpired({ color: activeColor, at: Date.now() }),
        timeRemaining,
      )

      return () => clearTimeout(timeout)
    }
  }, [
    game.termination,
    blackClock,
    moveList.length,
    config.timeControl,
    toPlay,
    whiteClock,
    lastMoveTime,
  ])

  // The clocks, for tools that drive a physical board or clock.
  useEffect(() => {
    publishClockState(
      buildClockState({
        timeControl: config.timeControl,
        whiteClock,
        blackClock,
        initialClock: initialClockValue,
        incrementSeconds,
        lastMoveTime,
        movesPlayed: moveList.length,
        toPlay,
        termination: game.termination,
        now: Date.now(),
      }),
    )
  }, [
    config.timeControl,
    whiteClock,
    blackClock,
    initialClockValue,
    incrementSeconds,
    lastMoveTime,
    moveList.length,
    toPlay,
    game.termination,
  ])

  useEffect(() => () => publishClockState(null), [])

  // Sets the clocks to what the server says they read now. `running`: the
  // side to move's clock runs from this moment.
  const syncClocks = useCallback(
    (white: number, black: number, running: boolean) => {
      setWhiteClock(white)
      setBlackClock(black)
      setLastMoveTime(running ? Date.now() : 0)
    },
    [],
  )

  // The time the server's clock charged each move (its move_times), in place
  // of the time the board first gave it: the player's move as this page
  // timed it, and Maia's as its delay.
  const syncMoveTimes = useCallback(
    (times: number[]) => {
      const mainLine = gameTree.getMainLine()
      for (let i = 1; i < mainLine.length && i <= times.length; i++) {
        mainLine[i].time = times[i - 1]
      }
    },
    [gameTree],
  )

  const addMoveWithTime = useCallback(
    (moveUci: string, moveTime: number) => {
      const lastNode = gameTree.getLastMainlineNode()
      const board = new Chess(lastNode.fen)
      const result = board.move(moveUci, { sloppy: true })

      if (result) {
        const newNode = lastNode.addChild(
          board.fen(),
          moveUci,
          result.san,
          true,
          undefined,
          moveTime,
        )

        if (newNode) {
          // Tree is modified in place, so we need to trigger re-renders
          setTreeVersion((prev) => prev + 1)
          controller.setCurrentNode(newNode)
        }
      }
    },
    [gameTree, controller.setCurrentNode],
  )

  // A practice game's takeback (the player's last move, and Maia's reply to
  // it if there is one) and extra time are asked of the server by the page's
  // controller; here, whether each can be asked for.
  const playerMovesPlayed = useMemo(() => {
    const mainLine = gameTree.getMainLine()
    const playerTurn = config.player === 'white' ? 'w' : 'b'
    // A node's mover is the side not to move in it.
    return mainLine.slice(1).filter((node) => node.turn !== playerTurn).length
  }, [gameTree, treeVersion, config.player])
  const canTakeBack =
    !!config.practice && !game.termination && playerMovesPlayed > 0

  const canAddTime =
    !!config.practice && !game.termination && config.timeControl != 'unlimited'
  const reset = () => {
    const newTree = new GameTree(config.startFen || nullFen)
    setGameTree(newTree)
    setServerTermination(undefined)
    setLastMoveTime(0)
    setWhiteClock(initialClockValue)
    setBlackClock(initialClockValue)
    setTreeVersion((prev) => prev + 1)
  }

  const makePlayerMove = async (
    _moveUci: string,
    _moveTimeOverride?: number,
  ): Promise<void> => {
    throw new Error(
      'makePlayerMove should be overridden by the consuming component',
    )
  }

  const queuedPremove = null as QueuedPremove | null
  const heldPremove = null as HeldPremove | null
  const setPremove = (_from: string, _to: string) => {
    return
  }
  const clearPremove = () => {
    return
  }

  const stats: AllStats = {
    lifetime: undefined,
    session: { gamesWon: 0, gamesPlayed: 0 },
    lastRating: undefined,
    rating: 0,
  }

  return {
    game,
    gameTree: controller.tree,
    currentNode: controller.currentNode,
    player: config.player,
    playType: config.playType,
    maiaVersion: config.maiaVersion,
    toPlay,
    playerActive,
    moveList,
    moves: moveList,
    moveTimes,
    availableMoves,
    pieces,
    timeControl: config.timeControl,
    whiteClock,
    blackClock,
    lastMoveTime,
    stats,

    setCurrentNode: controller.setCurrentNode,
    goToNode: controller.goToNode,
    goToNextNode: controller.goToNextNode,
    goToPreviousNode: controller.goToPreviousNode,
    goToRootNode: controller.goToRootNode,
    plyCount: controller.plyCount,
    orientation: controller.orientation,
    setOrientation: controller.setOrientation,

    addMoveWithTime,
    syncMoveTimes,
    setServerTermination,
    syncClocks,
    clockExpired,
    reset,
    practice: !!config.practice,
    canTakeBack,
    canAddTime,
    makePlayerMove,
    updateClock,
    updateClockForColor,
    premovesEnabled: false,
    queuedPremove,
    heldPremove,
    setPremove,
    clearPremove,
    premoveResetKey: 0,
  }
}
