import { Chess } from 'chess.ts'
import { fetchGameMove, fetchOpeningBookMoves } from 'src/api/play'
import { logOpeningDrill } from 'src/api/openings'
import { useLocalStorage } from '../useLocalStorage'
import { GameTree, GameNode, Color } from 'src/types'
import {
  useState,
  useMemo,
  useCallback,
  useEffect,
  useRef,
  useContext,
} from 'react'
import { whenPageCloses } from 'src/lib/posthogClient'
import { useTreeController } from '../useTreeController'
import {
  MoveAnalysis,
  EvaluationPoint,
  CompletedDrill,
  RatingPrediction,
  RatingComparison,
  OpeningDrillGame,
  DrillPerformanceData,
  DrillConfiguration,
  OpeningSelection,
  Opening,
} from 'src/types/openings'
import { useSound } from 'src/hooks/useSound'
import {
  trackDrillCompleted,
  trackDrillRetried,
  trackDrillReviewSkipped,
  trackDrillSessionEnded,
  trackDrillSessionStarted,
} from 'src/lib/analytics'
import { shuffledDrillOrder } from 'src/lib/drillOrder'
import { MAIA_MODELS } from 'src/constants/common'
import { DeepAnalysisProgress, MaiaEvaluation } from 'src/types/analysis'
import { StockfishEngineContext, MaiaEngineContext } from 'src/contexts'

const MAIA_ELO_VALUES = MAIA_MODELS.map((model) =>
  parseInt(model.replace('maia_kdd_', ''), 10),
)

const DRILL_STOCKFISH_TARGET_DEPTH = 18
const DRILL_BOOK_SAMPLING_MAX_PLIES = 6
const DRILL_BOOK_DEBUG_TAG = '[DRILL_BOOK]'

const sampleWeightedMove = (
  moveWeights: Record<string, number>,
): string | null => {
  const entries = Object.entries(moveWeights).filter(
    ([, weight]) => Number.isFinite(weight) && weight > 0,
  )

  if (!entries.length) {
    return null
  }

  const totalWeight = entries.reduce((sum, [, weight]) => sum + weight, 0)
  if (totalWeight <= 0) {
    return entries[0][0]
  }

  let threshold = Math.random() * totalWeight
  for (const [move, weight] of entries) {
    threshold -= weight
    if (threshold <= 0) {
      return move
    }
  }

  return entries[entries.length - 1][0]
}

const ensureValidFen = (fen: string): string => {
  const trimmed = fen.trim()
  if (!trimmed) return trimmed

  const parts = trimmed.split(/\s+/)

  if (parts.length >= 6) {
    return parts.slice(0, 6).join(' ')
  }

  const defaults: Record<number, string> = {
    1: 'w',
    2: '-',
    3: '-',
    4: '0',
    5: '1',
  }

  const normalized = [...parts]

  for (let index = parts.length; index < 6; index += 1) {
    normalized[index] = defaults[index] ?? '0'
  }

  if (!normalized[1]) {
    normalized[1] = 'w'
  }
  if (!normalized[2]) {
    normalized[2] = '-'
  }
  if (!normalized[3]) {
    normalized[3] = '-'
  }

  return normalized.slice(0, 6).join(' ')
}

const expandDrillSelections = (
  selections: OpeningSelection[],
): OpeningSelection[] => {
  const expanded: OpeningSelection[] = []

  selections.forEach((selection) => {
    if (
      selection.opening.categoryType === 'endgame' &&
      selection.endgamePositions?.length
    ) {
      const baseName = selection.variation
        ? `${selection.opening.name} → ${selection.variation.name}`
        : selection.opening.name

      selection.endgamePositions.forEach((position) => {
        const fen = ensureValidFen(position.fen)
        const sideToMove = fen.split(' ')[1] === 'w' ? 'white' : 'black'

        const openingForPosition: Opening = {
          id: `${selection.id}__${position.trait}-${position.index}`,
          name:
            position.traitLabel && baseName
              ? `${baseName} (${position.traitLabel})`
              : baseName,
          description: `${position.traitLabel} endgame drill`,
          fen,
          pgn: '',
          variations: [],
          categoryType: 'endgame',
          isCustom: selection.opening.isCustom,
          setupFen: fen,
        }

        const derivedSelection: OpeningSelection = {
          ...selection,
          id: `${selection.id}__${position.trait}-${position.index}`,
          opening: openingForPosition,
          variation: null,
          playerColor: sideToMove,
          targetMoveNumber: null,
          endgameMeta: {
            categoryName: position.categoryName,
            categorySlug: position.categorySlug,
            subcategoryName: position.subcategoryName,
            subcategorySlug: position.subcategorySlug,
            trait: position.trait,
            traitLabel: position.traitLabel,
            positionIndex: position.index,
            groupId: selection.id,
            groupLabel: baseName,
          },
          endgamePositions: undefined,
          endgameTraits: [position.trait],
          endgameScope: selection.endgameScope,
        }

        expanded.push(derivedSelection)
      })
    } else {
      expanded.push(selection)
    }
  })

  return expanded
}

const getRootNode = (node: GameNode): GameNode => {
  let current = node
  while (current.parent) {
    current = current.parent
  }
  return current
}

const createGameTreeFromRootNode = (rootNode: GameNode): GameTree => {
  const tree = new GameTree(rootNode.fen)
  ;(tree as unknown as { root: GameNode }).root = rootNode
  return tree
}

type DrillCompletionReason =
  | 'target_moves_reached'
  | 'threefold_repetition'
  | 'insufficient_material'
  | 'checkmate'
  | 'stalemate'
  | 'draw'
  | 'game_over'
  | 'manual_end'

const resolveBoardTerminationReason = (
  chess: Chess,
): DrillCompletionReason | null => {
  if (!chess.gameOver()) {
    return null
  }

  if (chess.inCheckmate()) {
    return 'checkmate'
  }
  if (chess.inThreefoldRepetition()) {
    return 'threefold_repetition'
  }
  if (chess.insufficientMaterial()) {
    return 'insufficient_material'
  }
  if (chess.inStalemate()) {
    return 'stalemate'
  }
  if (chess.inDraw()) {
    return 'draw'
  }

  return 'game_over'
}

const getDrillEndReasonMessage = (
  reason: DrillCompletionReason,
  drillGame: OpeningDrillGame,
): string => {
  if (reason === 'insufficient_material') {
    return 'Drill ended: draw by insufficient material.'
  }

  if (reason === 'threefold_repetition') {
    return 'Drill ended: draw by threefold repetition.'
  }

  if (reason === 'stalemate') {
    return 'Drill ended: draw by stalemate.'
  }

  if (reason === 'checkmate') {
    return 'Drill ended: checkmate.'
  }

  if (reason === 'manual_end') {
    return 'Drill ended early by you.'
  }
  if (reason === 'draw') {
    return 'Drill ended: draw by rule (for example, 50-move rule).'
  }
  if (reason === 'game_over') {
    return 'Drill ended: game over.'
  }

  const target = drillGame.selection.targetMoveNumber
  if (target !== null) {
    return `Drill ended: target reached (${drillGame.playerMoveCount}/${target} moves).`
  }
  return 'Drill ended: target reached.'
}

const getInitialAnalysisProgress = (): DeepAnalysisProgress => ({
  currentMoveIndex: 0,
  totalMoves: 0,
  currentMove: '',
  isAnalyzing: false,
  isComplete: false,
  isCancelled: false,
})

const delay = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

const parsePgnToTree = (pgn: string, gameTree: GameTree): GameNode | null => {
  const rootNode = gameTree.getRoot()

  if (!pgn || pgn.trim() === '') return rootNode

  const chess = new Chess()
  if (rootNode?.fen && chess.fen() !== rootNode.fen) {
    chess.load(rootNode.fen)
  }

  let currentNode = rootNode

  const moveText = pgn.replace(/\d+\./g, '').trim()
  const moves = moveText.split(/\s+/).filter((move) => move && move !== '')

  for (const moveStr of moves) {
    try {
      const moveObj = chess.move(moveStr)
      if (!moveObj) break

      const moveUci = moveObj.from + moveObj.to + (moveObj.promotion || '')
      const existingChild = currentNode.children.find(
        (child: GameNode) => child.move === moveUci,
      )

      if (existingChild) {
        currentNode = existingChild
      } else {
        // Add along the mainline so the opening becomes the tree's main line
        const newNode = gameTree.addMainlineNode(
          currentNode,
          chess.fen(),
          moveUci,
          moveObj.san,
        )
        if (newNode) {
          currentNode = newNode
        } else {
          break
        }
      }
    } catch (error) {
      console.error('Error parsing move:', moveStr, error)
      break
    }
  }

  return currentNode
}

export const useOpeningDrillController = (
  configuration: DrillConfiguration,
) => {
  const { playMoveSound } = useSound()
  const [currentDrill, setCurrentDrill] = useState<OpeningSelection | null>(
    null,
  )
  const [currentDrillGame, setCurrentDrillGame] =
    useState<OpeningDrillGame | null>(null)
  const [analysisEnabled, setAnalysisEnabled] = useState(false)
  const [completedDrills, setCompletedDrills] = useState<CompletedDrill[]>([])
  const [currentDrillNumber, setCurrentDrillNumber] = useState(0)
  const attemptCountersRef = useRef<Record<string, number>>({})
  const expandedSelections = useMemo(
    () => expandDrillSelections(configuration.selections),
    [configuration.selections],
  )
  const baseSelectionsRef = useRef<OpeningSelection[]>(expandedSelections)
  const [initialCycleComplete, setInitialCycleComplete] = useState(false)
  // The drills still to come in this round (indices into the queue), in the
  // order they'll be played, and the last one handed out.
  const drillOrderRef = useRef<number[]>([])
  const lastDrillIndexRef = useRef<number | undefined>(undefined)
  // The drill on the board, for work that finishes after it may have been
  // left (a review, retried or skipped meanwhile).
  const currentDrillIdRef = useRef<string | null>(null)
  // Drills already sent to the backend's log, so a review asked for later
  // doesn't send one again.
  const loggedDrillIdsRef = useRef<Set<string>>(new Set())

  const [showPerformanceModal, setShowPerformanceModal] = useState(false)
  const [currentPerformanceData, setCurrentPerformanceData] =
    useState<DrillPerformanceData | null>(null)
  const [isAnalyzingDrill, setIsAnalyzingDrill] = useState(false)
  const [drillEndReasonMessage, setDrillEndReasonMessage] = useState<
    string | null
  >(null)
  const [waitingForMaiaResponse, setWaitingForMaiaResponse] = useState(false)
  const [continueAnalyzingMode, setContinueAnalyzingMode] = useState(false)
  const [isAwaitingExtensionDecision, setIsAwaitingExtensionDecision] =
    useState(false)
  const [isCurrentDrillExtended, setIsCurrentDrillExtended] = useState(false)
  const loadedCompletedDrillGameRef = useRef<OpeningDrillGame | null>(null)
  const loadedCompletedDrillFinalNodeRef = useRef<GameNode | null>(null)
  const loadedCompletedDrillSelectionIdRef = useRef<string | null>(null)

  const stockfish = useContext(StockfishEngineContext)
  const maiaEngine = useContext(MaiaEngineContext)
  const { maia: maiaInstance, status: maiaStatus } = maiaEngine

  const analysisCancellationRef = useRef(false)
  const [drillAnalysisProgress, setDrillAnalysisProgress] =
    useState<DeepAnalysisProgress>(getInitialAnalysisProgress())

  const [currentMaiaModel, setCurrentMaiaModel] = useLocalStorage(
    'currentMaiaModel',
    MAIA_MODELS[0],
  )

  const createDrillInstance = useCallback(
    (selection: OpeningSelection): OpeningSelection => {
      const templateId = selection.id
      const nextAttempt = (attemptCountersRef.current[templateId] ?? 0) + 1
      attemptCountersRef.current[templateId] = nextAttempt

      const instanceId = `${templateId}__attempt_${nextAttempt}`

      return {
        ...selection,
        id: instanceId,
      }
    },
    [],
  )

  // The next drill in the queue's shuffled order: each drill once before any
  // comes again (src/lib/drillOrder.ts).
  const takeNextDrillIndex = useCallback((): number | null => {
    const count = baseSelectionsRef.current.length
    if (!count) return null
    if (!drillOrderRef.current.length) {
      if (lastDrillIndexRef.current !== undefined) {
        setInitialCycleComplete(true)
      }
      drillOrderRef.current = shuffledDrillOrder(
        count,
        lastDrillIndexRef.current,
      )
    }
    const index = drillOrderRef.current.shift() as number
    lastDrillIndexRef.current = index
    return index
  }, [])

  // Starts the drills from a new shuffled order.
  const restartDrillOrder = useCallback(() => {
    drillOrderRef.current = []
    lastDrillIndexRef.current = undefined
  }, [])

  const assignNextDrill = useCallback(() => {
    const index = takeNextDrillIndex()
    if (index === null) {
      setCurrentDrill(null)
      setCurrentDrillNumber(0)
      return null
    }

    const instance = createDrillInstance(baseSelectionsRef.current[index])
    setCurrentDrill(instance)
    setCurrentDrillNumber((prev) => (prev <= 0 ? 1 : prev + 1))
    return instance
  }, [createDrillInstance, takeNextDrillIndex])

  useEffect(() => {
    currentDrillIdRef.current = currentDrill?.id ?? null
  }, [currentDrill])

  useEffect(() => {
    if (!MAIA_MODELS.includes(currentMaiaModel)) {
      setCurrentMaiaModel(MAIA_MODELS[0])
    }
  }, [currentMaiaModel, setCurrentMaiaModel])

  // The run of drills under way, reported when it ends: new drills chosen,
  // or the page left.
  const session = useRef<{
    queue: number
    completed: number
    startedAt: number
  } | null>(null)
  const endSession = useCallback((outcome: 'reconfigured' | 'left') => {
    const s = session.current
    if (!s) return
    session.current = null
    trackDrillSessionEnded(
      outcome,
      s.queue,
      s.completed,
      Math.round((Date.now() - s.startedAt) / 1000),
    )
  }, [])
  useEffect(() => {
    const stopWatching = whenPageCloses(() => endSession('left'))
    return () => {
      stopWatching()
      endSession('left')
    }
  }, [endSession])

  useEffect(() => {
    if (!expandedSelections.length) return

    endSession('reconfigured')
    session.current = {
      queue: expandedSelections.length,
      completed: 0,
      startedAt: Date.now(),
    }
    trackDrillSessionStarted(
      expandedSelections.length,
      Array.from(new Set(expandedSelections.map((s) => s.opening.name))),
    )
  }, [expandedSelections])

  useEffect(() => {
    baseSelectionsRef.current = expandedSelections
    attemptCountersRef.current = {}
    restartDrillOrder()
    bgCancelledRef.current = true
    bgChainRef.current = Promise.resolve()
    bgAnalyzedFensRef.current = new Set()
    bgDrillIdRef.current = null
    stockfish.stopEvaluation()
    setCompletedDrills([])
    setInitialCycleComplete(false)
    setCurrentDrillNumber(0)
    setShowPerformanceModal(false)
    setCurrentPerformanceData(null)
    setCurrentDrillGame(null)
    setDrillEndReasonMessage(null)
    setIsAwaitingExtensionDecision(false)
    setIsCurrentDrillExtended(false)
    analysisCancellationRef.current = false
    setDrillAnalysisProgress(getInitialAnalysisProgress())

    if (!expandedSelections.length) {
      setCurrentDrill(null)
      return
    }

    const firstIndex = takeNextDrillIndex() ?? 0
    const firstSelection = createDrillInstance(expandedSelections[firstIndex])
    setCurrentDrill(firstSelection)
    setCurrentDrillNumber(1)
    setWaitingForMaiaResponse(false)
    setContinueAnalyzingMode(false)
  }, [
    expandedSelections,
    createDrillInstance,
    restartDrillOrder,
    stockfish,
    takeNextDrillIndex,
  ])

  useEffect(() => {
    if (!currentDrill) {
      setCurrentDrillGame(null)
      return
    }

    const loadedCompletedDrillGame = loadedCompletedDrillGameRef.current
    if (
      loadedCompletedDrillGame &&
      loadedCompletedDrillGame.selection.id === currentDrill.id
    ) {
      setCurrentDrillGame(loadedCompletedDrillGame)
      setWaitingForMaiaResponse(false)
      setContinueAnalyzingMode(true)
      setIsAwaitingExtensionDecision(false)
      setIsCurrentDrillExtended(false)
      loadedCompletedDrillGameRef.current = null
      return
    }

    const startingFen =
      currentDrill.variation?.setupFen ||
      currentDrill.opening.setupFen ||
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
    const safeStartingFen = ensureValidFen(startingFen)
    const gameTree = new GameTree(safeStartingFen)

    const pgn = currentDrill.variation
      ? currentDrill.variation.pgn
      : currentDrill.opening.pgn
    const endNode = parsePgnToTree(pgn, gameTree)
    const endNodeFen = ensureValidFen(endNode?.fen || safeStartingFen)

    const drillGame: OpeningDrillGame = {
      id: currentDrill.id,
      selection: currentDrill,
      moves: [],
      tree: gameTree,
      currentFen: endNodeFen,
      toPlay: new Chess(endNodeFen).turn() === 'w' ? 'white' : 'black',
      openingEndNode: endNode,
      playerMoveCount: 0,
    }

    setCurrentDrillGame(drillGame)
    setWaitingForMaiaResponse(false)
    setContinueAnalyzingMode(false)
    setIsAwaitingExtensionDecision(false)
    setIsCurrentDrillExtended(false)
    setDrillEndReasonMessage(null)
  }, [currentDrill])

  const fallbackGameTree = useMemo(() => new GameTree(new Chess().fen()), [])

  const gameTree = currentDrillGame?.tree || fallbackGameTree

  // Delegate navigation/orientation to the shared tree controller
  const treeController = useTreeController(
    gameTree,
    (currentDrill?.playerColor as Color) || 'white',
  )

  useEffect(() => {
    if (currentDrillGame && currentDrillGame.moves.length === 0) {
      if (currentDrillGame.openingEndNode) {
        treeController.setCurrentNode(currentDrillGame.openingEndNode)
      } else if (currentDrillGame.tree) {
        treeController.setCurrentNode(currentDrillGame.tree.getRoot())
      }
    }
  }, [currentDrillGame?.id, treeController])

  useEffect(() => {
    if (!currentDrillGame) {
      return
    }

    const pendingFinalNode = loadedCompletedDrillFinalNodeRef.current
    const pendingSelectionId = loadedCompletedDrillSelectionIdRef.current

    if (
      !pendingFinalNode ||
      !pendingSelectionId ||
      currentDrillGame.selection.id !== pendingSelectionId
    ) {
      return
    }

    treeController.setCurrentNode(pendingFinalNode)
    loadedCompletedDrillFinalNodeRef.current = null
    loadedCompletedDrillSelectionIdRef.current = null
  }, [currentDrillGame?.id, treeController])

  const isPlayerTurn = useMemo(() => {
    if (!currentDrillGame || !treeController.currentNode) return true
    const chess = new Chess(treeController.currentNode.fen)
    const currentTurn = chess.turn() === 'w' ? 'white' : 'black'
    return currentTurn === currentDrill?.playerColor
  }, [currentDrillGame, treeController.currentNode, currentDrill?.playerColor])

  const isDrillComplete = useMemo(() => {
    if (!currentDrillGame || !currentDrill || continueAnalyzingMode)
      return false

    if (isAwaitingExtensionDecision || isCurrentDrillExtended) {
      return false
    }

    const boardTerminationReason = resolveBoardTerminationReason(
      gameTree.toChess(),
    )
    if (boardTerminationReason) {
      return true
    }

    if (currentDrill.targetMoveNumber === null) return false

    return currentDrillGame.playerMoveCount >= currentDrill.targetMoveNumber
  }, [
    continueAnalyzingMode,
    currentDrill,
    currentDrillGame,
    gameTree,
    isAwaitingExtensionDecision,
    isCurrentDrillExtended,
    treeController.currentNode,
  ])

  const isAtOpeningEnd = useMemo(() => {
    if (!currentDrillGame || !treeController.currentNode) return false
    return treeController.currentNode === currentDrillGame.openingEndNode
  }, [currentDrillGame, treeController.currentNode])

  const availableMoves = useMemo(() => {
    if (!treeController.currentNode || !isPlayerTurn)
      return new Map<string, string[]>()

    const moveMap = new Map<string, string[]>()
    const chess = new Chess(treeController.currentNode.fen)
    const legalMoves = chess.moves({ verbose: true })

    legalMoves.forEach((move) => {
      const { from, to } = move
      moveMap.set(from, (moveMap.get(from) ?? []).concat([to]))
    })

    return moveMap
  }, [treeController.currentNode, isPlayerTurn])

  const getDrillMaiaPolicy = useCallback(
    async (fen: string, maiaVersion: string) => {
      let retries = 0
      const maxRetries = 30

      while (
        maiaStatus !== 'ready' &&
        retries < maxRetries &&
        !analysisCancellationRef.current
      ) {
        await delay(100)
        retries++
      }

      if (
        maiaStatus !== 'ready' ||
        !maiaInstance ||
        analysisCancellationRef.current
      ) {
        return null
      }

      const rating = parseInt(maiaVersion.replace('maia_kdd_', ''), 10)
      if (!Number.isFinite(rating)) {
        return null
      }

      try {
        const { result } = await maiaInstance.batchEvaluateMaia3(
          [fen],
          [rating],
          [rating],
        )

        return result?.[0]?.policy ?? null
      } catch (error) {
        console.warn(
          DRILL_BOOK_DEBUG_TAG,
          'Failed to evaluate Maia policy for drill:',
          error,
        )
        return null
      }
    },
    [maiaInstance, maiaStatus],
  )

  // Function to evaluate drill performance by extracting analysis from GameTree nodes
  const evaluateDrillPerformance = useCallback(
    async (drillGame: OpeningDrillGame): Promise<DrillPerformanceData> => {
      const { selection } = drillGame
      const finalNode = treeController.currentNode || drillGame.tree.getRoot()
      // Use the centralized minimum depth constant

      const moveAnalyses: MoveAnalysis[] = []
      const evaluationChart: EvaluationPoint[] = []

      const extractNodeAnalysis = (
        node: GameNode,
        path: GameNode[] = [],
      ): void => {
        const currentPath = [...path, node]

        if (node.move && node.san) {
          const moveIndex = currentPath.length - 2
          const prevNode = currentPath[currentPath.length - 2]
          const moverColor = prevNode
            ? new Chess(prevNode.fen).turn() === 'w'
              ? 'white'
              : 'black'
            : null
          const isPlayerMove = moverColor === selection.playerColor

          const stockfishEval = node.analysis?.stockfish
          const maiaEval = node.analysis?.maia?.[currentMaiaModel]

          // Check if analysis meets minimum depth requirement
          if (
            stockfishEval &&
            stockfishEval.depth < DRILL_STOCKFISH_TARGET_DEPTH
          ) {
            console.warn(
              `Stockfish analysis depth ${stockfishEval.depth} is below target depth ${DRILL_STOCKFISH_TARGET_DEPTH} for position ${node.fen}`,
            )
          }

          if (!maiaEval) {
            console.warn(`Missing Maia analysis for position ${node.fen}`)
          }

          const evaluation = stockfishEval?.model_optimal_cp as number

          const prevEvaluation = prevNode?.analysis?.stockfish
            ?.model_optimal_cp as number
          const evaluationLoss = Math.abs(evaluation - prevEvaluation)

          const stockfishBestMove = stockfishEval?.model_move
          const maiaBestMove = maiaEval?.policy
            ? Object.keys(maiaEval.policy).sort(
                (a, b) => maiaEval.policy[b] - maiaEval.policy[a],
              )[0]
            : undefined

          let classification: 'excellent' | 'inaccuracy' | 'blunder' | 'good' =
            'good'

          if (isPlayerMove && prevNode && node.move) {
            const nodeClassification = GameNode.classifyMove(
              prevNode,
              node.move,
              currentMaiaModel,
            )

            if (nodeClassification.blunder) {
              classification = 'blunder'
            } else if (nodeClassification.inaccuracy) {
              classification = 'inaccuracy'
            } else if (nodeClassification.excellent) {
              classification = 'excellent'
            } else {
              classification = 'good'
            }
          }

          const moveAnalysis: MoveAnalysis = {
            move: node.move,
            san: node.san,
            fen: node.fen,
            fenBeforeMove: prevNode?.fen,
            moveNumber: prevNode
              ? parseInt(prevNode.fen.split(' ')[5], 10) || 1
              : 1,
            isPlayerMove,
            evaluation,
            classification,
            evaluationLoss,
            bestMove: stockfishBestMove || maiaBestMove,
            bestEvaluation: stockfishEval?.model_optimal_cp,
            stockfishBestMove,
            maiaBestMove,
          }

          moveAnalyses.push(moveAnalysis)

          const evaluationPoint: EvaluationPoint = {
            moveNumber: moveAnalysis.moveNumber,
            evaluation,
            isPlayerMove,
            moveClassification: classification,
          }

          evaluationChart.push(evaluationPoint)
        }

        if (node.children.length > 0) {
          extractNodeAnalysis(node.children[0], currentPath)
        }
      }

      // Start analysis from the opening end node, not from the game root
      // This ensures the evaluation chart only includes post-opening moves that the player actually played
      const startingNode = drillGame.openingEndNode || drillGame.tree.getRoot()
      extractNodeAnalysis(startingNode)

      const playerMoves = moveAnalyses.filter((m) => m.isPlayerMove)
      const excellentMoves = playerMoves.filter(
        (m) => m.classification === 'excellent',
      )
      const goodMoves = playerMoves.filter((m) => m.classification === 'good')
      const inaccuracyMoves = playerMoves.filter(
        (m) => m.classification === 'inaccuracy',
      )
      const mistakeMoves = playerMoves.filter(
        (m) => m.classification === 'mistake',
      )
      const blunderMoves = playerMoves.filter(
        (m) => m.classification === 'blunder',
      )

      const accuracy =
        playerMoves.length > 0
          ? ((excellentMoves.length + goodMoves.length) / playerMoves.length) *
            100
          : 100

      const averageEvaluationLoss =
        playerMoves.length > 0
          ? playerMoves.reduce((sum, move) => sum + move.evaluationLoss, 0) /
            playerMoves.length
          : 0

      const completedDrill: CompletedDrill = {
        selection,
        finalNode,
        playerMoves: playerMoves.map((m) => m.move),
        allMoves: moveAnalyses.map((m) => m.move),
        totalMoves: playerMoves.length,
        blunders: blunderMoves.map((m) => m.move),
        goodMoves: [...excellentMoves, ...goodMoves].map((m) => m.move),
        finalEvaluation:
          evaluationChart[evaluationChart.length - 1]?.evaluation ?? 0,
        completedAt: new Date(),
        moveAnalyses,
        accuracyPercentage: accuracy,
        averageEvaluationLoss,
      }

      const feedback: string[] = []
      if (accuracy >= 90) {
        feedback.push('Excellent performance! You played very accurately.')
      } else if (accuracy >= 70) {
        feedback.push('Good job! Most of your moves were strong.')
      } else {
        feedback.push('This opening needs more practice.')
      }

      if (blunderMoves.length > 0) {
        feedback.push(
          `Watch out for ${blunderMoves.length} critical mistake${blunderMoves.length > 1 ? 's' : ''}.`,
        )
      }

      const nodesByFen = new Map<string, GameNode>()
      const collectNodes = (node: GameNode): void => {
        nodesByFen.set(node.fen, node)
        node.children.forEach(collectNodes)
      }
      collectNodes(drillGame.tree.getRoot())

      const ratingDistribution: RatingComparison[] = MAIA_MODELS.map(
        (model) => {
          const rating = parseInt(model.replace('maia_kdd_', ''))

          let totalLogLikelihood = 0
          let totalProbability = 0
          let validMoves = 0

          for (const move of playerMoves) {
            const beforeMoveNode = move.fenBeforeMove
              ? nodesByFen.get(move.fenBeforeMove)
              : null
            const maiaAnalysis = beforeMoveNode?.analysis?.maia?.[model]

            if (maiaAnalysis?.policy && move.move in maiaAnalysis.policy) {
              const moveProb = maiaAnalysis.policy[move.move]
              totalProbability += moveProb
              totalLogLikelihood += Math.log(Math.max(moveProb, 0.001))
              validMoves++
            }
          }

          const averageMoveProb =
            validMoves > 0 ? totalProbability / validMoves : 0
          const logLikelihood =
            validMoves > 0 ? totalLogLikelihood / validMoves : -10

          const normalizedLikelihood = Math.max(
            0,
            Math.min(1, (logLikelihood + 8) / 8),
          )

          return {
            rating,
            probability: averageMoveProb,
            moveMatch: false,
            logLikelihood,
            likelihoodProbability: normalizedLikelihood,
            averageMoveProb,
          }
        },
      )

      const bestRating = ratingDistribution.reduce((best, current) =>
        current.likelihoodProbability > best.likelihoodProbability
          ? current
          : best,
      )

      const ratingPrediction: RatingPrediction = {
        predictedRating: bestRating.rating,
        standardDeviation: 150,
        sampleSize: playerMoves.length,
        ratingDistribution,
      }

      return {
        drill: completedDrill,
        evaluationChart,
        accuracy,
        blunderCount: blunderMoves.length,
        goodMoveCount: goodMoves.length + excellentMoves.length,
        inaccuracyCount: inaccuracyMoves.length,
        mistakeCount: mistakeMoves.length,
        excellentMoveCount: excellentMoves.length,
        feedback,
        moveAnalyses,
        ratingComparison: [],
        ratingPrediction,
        bestPlayerMoves: playerMoves
          .filter((m) => m.classification === 'excellent')
          .slice(0, 3),
        worstPlayerMoves: [...blunderMoves, ...mistakeMoves].slice(0, 3),
        averageEvaluationLoss,
        openingKnowledge: Math.max(0, Math.min(100, accuracy)),
      }
    },
    [treeController.currentNode],
  )

  const ensureMaiaForNode = useCallback(
    async (node: GameNode) => {
      const existingMaia = node.analysis.maia
      const hasAllMaiaModels =
        existingMaia && MAIA_MODELS.every((model) => existingMaia[model])

      if (hasAllMaiaModels || analysisCancellationRef.current) {
        return
      }

      let retries = 0
      const maxRetries = 50

      while (
        maiaStatus !== 'ready' &&
        retries < maxRetries &&
        !analysisCancellationRef.current
      ) {
        await delay(100)
        retries++
      }

      if (
        maiaStatus !== 'ready' ||
        !maiaInstance ||
        analysisCancellationRef.current
      ) {
        return
      }

      try {
        const boards = Array(MAIA_MODELS.length).fill(node.fen)
        const { result } = await maiaInstance.batchEvaluateMaia3(
          boards,
          MAIA_ELO_VALUES,
          MAIA_ELO_VALUES,
        )

        const maiaEvaluations: { [rating: string]: MaiaEvaluation } = {}
        MAIA_MODELS.forEach((model, index) => {
          maiaEvaluations[model] = result[index]
        })

        node.addMaiaAnalysis(maiaEvaluations, currentMaiaModel)
      } catch (error) {
        console.error('Failed to compute Maia analysis for drill node:', error)
      }
    },
    [currentMaiaModel, maiaInstance, maiaStatus],
  )

  const ensureStockfishForNode = useCallback(
    async (node: GameNode) => {
      const existingStockfish = node.analysis.stockfish
      if (
        (existingStockfish &&
          existingStockfish.depth >= DRILL_STOCKFISH_TARGET_DEPTH &&
          !existingStockfish.partial) ||
        analysisCancellationRef.current
      ) {
        return
      }

      const chess = new Chess(node.fen)
      const legalMoves = chess
        .moves({ verbose: true })
        .map((move) => `${move.from}${move.to}${move.promotion || ''}`)
      const legalMoveSet = new Set(legalMoves)

      if (legalMoves.length === 0) {
        return
      }

      let retries = 0
      const maxRetries = 50

      while (
        !stockfish.isReady() &&
        retries < maxRetries &&
        !analysisCancellationRef.current
      ) {
        await delay(100)
        retries++
      }

      if (!stockfish.isReady() || analysisCancellationRef.current) {
        return
      }

      // Build Maia candidate moves for staged search
      const maiaPolicy = node.analysis.maia?.[currentMaiaModel]?.policy
      const maiaCandidateMoves: string[] = []
      if (maiaPolicy) {
        let cumulative = 0
        const sortedMoves = Object.entries(maiaPolicy)
          .filter(([, prob]) => Number.isFinite(prob) && prob > 0)
          .sort(([, a], [, b]) => b - a)
        for (const [move, prob] of sortedMoves) {
          if (!legalMoveSet.has(move)) continue
          maiaCandidateMoves.push(move)
          cumulative += prob
          if (cumulative >= 0.95) break
        }
      }

      const playedMove = node.mainChild?.move
      const forcedCandidateMoves =
        playedMove && legalMoveSet.has(playedMove) ? [playedMove] : []

      const evaluationStream = stockfish.streamEvaluations(
        node.fen,
        legalMoves.length,
        DRILL_STOCKFISH_TARGET_DEPTH,
        {
          maiaCandidateMoves,
          forcedCandidateMoves,
          maiaPolicy,
        },
      )

      if (!evaluationStream) {
        return
      }

      try {
        for await (const evaluation of evaluationStream) {
          if (analysisCancellationRef.current) {
            break
          }

          node.addStockfishAnalysis(evaluation, currentMaiaModel)
        }
      } catch (error) {
        console.error(
          'Failed to compute Stockfish analysis for drill node:',
          error,
        )
      }
    },
    [currentMaiaModel, stockfish],
  )

  // Background analysis: run Maia + Stockfish on drill positions as they are
  // played so post-drill analysis has less (or no) work to do.
  //
  // Uses a simple promise-chain pattern: each node's analysis is chained onto
  // a single promise ref. No queue management, no running flags — just append
  // work to the chain. Nodes are tracked by FEN in a Set to avoid duplicates.
  const bgChainRef = useRef<Promise<void>>(Promise.resolve())
  const bgAnalyzedFensRef = useRef<Set<string>>(new Set())
  const bgCancelledRef = useRef(false)
  const bgDrillIdRef = useRef<string | null>(null)
  const ensureMaiaRef = useRef(ensureMaiaForNode)
  const ensureStockfishRef = useRef(ensureStockfishForNode)
  useEffect(() => {
    ensureMaiaRef.current = ensureMaiaForNode
  }, [ensureMaiaForNode])
  useEffect(() => {
    ensureStockfishRef.current = ensureStockfishForNode
  }, [ensureStockfishForNode])

  useEffect(() => {
    if (!currentDrillGame || isAnalyzingDrill) {
      return
    }

    // If drill changed, reset for the new drill
    if (currentDrillGame.id !== bgDrillIdRef.current) {
      bgCancelledRef.current = true
      stockfish.stopEvaluation()
      bgChainRef.current = Promise.resolve()
      bgAnalyzedFensRef.current = new Set()
      bgDrillIdRef.current = currentDrillGame.id
      bgCancelledRef.current = false
    }

    const mainLine = gameTree.getMainLine()
    const openingEndNode = currentDrillGame.openingEndNode
    const startIndex = openingEndNode
      ? Math.max(mainLine.indexOf(openingEndNode), 0)
      : 0
    const drillNodes = mainLine.slice(startIndex)
    const scheduledDrillId = currentDrillGame.id

    for (const node of drillNodes) {
      if (bgAnalyzedFensRef.current.has(node.fen)) continue
      bgAnalyzedFensRef.current.add(node.fen)

      // Chain this node's analysis onto the promise chain.
      // Wrapped in try/catch so one failure doesn't break the whole chain.
      bgChainRef.current = bgChainRef.current.then(async () => {
        try {
          if (
            bgCancelledRef.current ||
            bgDrillIdRef.current !== scheduledDrillId
          ) {
            return
          }
          await ensureMaiaRef.current(node)
          const hasMaia = !!(
            node.analysis.maia &&
            MAIA_MODELS.every((m) => node.analysis.maia?.[m])
          )
          if (
            bgCancelledRef.current ||
            bgDrillIdRef.current !== scheduledDrillId
          ) {
            return
          }
          await ensureStockfishRef.current(node)
        } catch (error) {
          console.error('[bg] error analyzing node:', error)
        }
      })
    }
  }, [
    currentDrillGame,
    gameTree,
    isAnalyzingDrill,
    stockfish,
    treeController.currentNode,
  ])

  // Stop background analysis. Signals cancellation and stops stockfish so
  // ensureDrillAnalysis can use stockfish immediately. The chain's remaining
  // .then() callbacks will see the cancelled flag and return quickly.
  // Does NOT await the chain — avoids hanging if a step is stuck.
  const stopBackgroundAnalysis = useCallback(() => {
    bgCancelledRef.current = true
    stockfish.stopEvaluation()
  }, [stockfish])

  const ensureDrillAnalysis = useCallback(
    async (drillGame: OpeningDrillGame): Promise<boolean> => {
      // Signal background to stop and give the generator a tick to clean up
      stopBackgroundAnalysis()
      await delay(50)

      const mainLine = drillGame.tree.getMainLine()
      const startingNode = drillGame.openingEndNode || mainLine[0]
      const startIndex = startingNode
        ? Math.max(mainLine.indexOf(startingNode), 0)
        : 0
      const nodesToAnalyze = mainLine.slice(startIndex)

      const nodesNeedingAnalysis = nodesToAnalyze.filter((node) => {
        const maiaData = node.analysis.maia
        const needsMaia =
          !maiaData || MAIA_MODELS.some((model) => !maiaData[model])
        const stockfishData = node.analysis.stockfish
        const needsStockfish =
          !stockfishData ||
          stockfishData.depth < DRILL_STOCKFISH_TARGET_DEPTH ||
          !!stockfishData.partial
        return needsMaia || needsStockfish
      })

      if (nodesNeedingAnalysis.length === 0) {
        setDrillAnalysisProgress((prev) => ({
          ...prev,
          currentMoveIndex: 0,
          totalMoves: 0,
          currentMove: '',
          isAnalyzing: false,
          isComplete: true,
          isCancelled: false,
        }))
        return true
      }

      analysisCancellationRef.current = false

      setDrillAnalysisProgress({
        ...getInitialAnalysisProgress(),
        totalMoves: nodesNeedingAnalysis.length,
        isAnalyzing: true,
      })

      // Stopped when skipped, or when the drill is retried or left.
      const stopped = () =>
        analysisCancellationRef.current ||
        currentDrillIdRef.current !== drillGame.id

      for (let i = 0; i < nodesNeedingAnalysis.length; i++) {
        if (stopped()) {
          break
        }

        const node = nodesNeedingAnalysis[i]
        const moveLabel =
          node.san || node.move || `Position ${startIndex + i + 1}`

        setDrillAnalysisProgress((prev) => ({
          ...prev,
          currentMoveIndex: i + 1,
          currentMove: moveLabel,
        }))

        await ensureMaiaForNode(node)
        if (stopped()) {
          break
        }

        await ensureStockfishForNode(node)
      }

      const wasCancelled = stopped()

      setDrillAnalysisProgress((prev) => ({
        ...prev,
        isAnalyzing: false,
        isComplete: !wasCancelled,
        isCancelled: wasCancelled,
      }))

      analysisCancellationRef.current = false

      return !wasCancelled
    },
    [
      ensureMaiaForNode,
      ensureStockfishForNode,
      setDrillAnalysisProgress,
      stopBackgroundAnalysis,
    ],
  )

  // Skips the review: the drill is over, and its moves are on the board to
  // look through, with Review (the analysis, when wanted after all), Retry
  // and Next Drill.
  const cancelDrillAnalysis = useCallback(() => {
    analysisCancellationRef.current = true
    stockfish.stopEvaluation()
    setDrillAnalysisProgress((prev) => ({
      ...prev,
      isAnalyzing: false,
      isCancelled: true,
    }))
    setIsAnalyzingDrill(false)
    setIsAwaitingExtensionDecision(false)
    setWaitingForMaiaResponse(false)
    setAnalysisEnabled(true)
    setContinueAnalyzingMode(true)
    if (currentDrillGame) {
      trackDrillReviewSkipped(
        currentDrillGame.selection.opening.name,
        currentDrillGame.playerMoveCount,
      )
    }
  }, [currentDrillGame, setIsAnalyzingDrill, stockfish])

  const persistCompletedDrill = useCallback((drill: CompletedDrill) => {
    setCompletedDrills((prev) => {
      const existingIndex = prev.findIndex((existing) => {
        return (
          existing.selection.id === drill.selection.id &&
          existing.finalNode.fen === drill.finalNode.fen
        )
      })

      if (existingIndex === -1) {
        return [...prev, drill]
      }

      const next = [...prev]
      next[existingIndex] = {
        ...next[existingIndex],
        ...drill,
      }
      return next
    })
  }, [])

  const resolveDrillEndReason = useCallback(
    (
      drillGame: OpeningDrillGame,
      completionReason?: DrillCompletionReason,
    ): DrillCompletionReason | null => {
      if (completionReason) return completionReason

      const chess = drillGame.tree.toChess()
      const boardTerminationReason = resolveBoardTerminationReason(chess)
      if (boardTerminationReason) return boardTerminationReason

      if (
        !isCurrentDrillExtended &&
        drillGame.selection.targetMoveNumber !== null &&
        drillGame.playerMoveCount >= drillGame.selection.targetMoveNumber
      ) {
        return 'target_moves_reached'
      }

      return null
    },
    [isCurrentDrillExtended],
  )

  const buildPerformanceData = useCallback(
    async (
      drillGame: OpeningDrillGame,
      completionReason?: DrillCompletionReason,
    ) => {
      const resolvedReason = resolveDrillEndReason(drillGame, completionReason)
      const completionNote = resolvedReason
        ? getDrillEndReasonMessage(resolvedReason, drillGame)
        : null

      // Sent once: a review asked for after a skipped one doesn't send it
      // again.
      if (!loggedDrillIdsRef.current.has(drillGame.id)) {
        loggedDrillIdsRef.current.add(drillGame.id)
        try {
          await logOpeningDrill({
            opening_fen: drillGame.selection.variation
              ? drillGame.selection.variation.fen
              : drillGame.selection.opening.fen,
            side_played: drillGame.selection.playerColor,
            opponent: drillGame.selection.maiaVersion,
            num_moves: drillGame.moves.length,
            moves_played_uci: drillGame.moves,
          })
        } catch (error) {
          console.error('Failed to log opening drill:', error)
        }
      }

      const analysisSuccessful = await ensureDrillAnalysis(drillGame)
      if (!analysisSuccessful) {
        return null
      }

      const performanceData = await evaluateDrillPerformance(drillGame)
      const feedback = completionNote
        ? [
            completionNote,
            ...performanceData.feedback.filter(
              (entry) => entry !== completionNote,
            ),
          ]
        : performanceData.feedback
      const completedDrill = {
        ...performanceData.drill,
        feedback,
      }
      const enrichedPerformanceData = {
        ...performanceData,
        drill: completedDrill,
        feedback,
      }

      persistCompletedDrill(completedDrill)
      return enrichedPerformanceData
    },
    [
      ensureDrillAnalysis,
      evaluateDrillPerformance,
      persistCompletedDrill,
      resolveDrillEndReason,
    ],
  )

  const promptExtendCurrentDrill = useCallback(
    (drillGame: OpeningDrillGame) => {
      const target = drillGame.selection.targetMoveNumber
      setIsAwaitingExtensionDecision(true)
      setIsCurrentDrillExtended(false)
      setIsAnalyzingDrill(false)
      setWaitingForMaiaResponse(false)
      setDrillEndReasonMessage(
        target !== null
          ? `Target reached (${drillGame.playerMoveCount}/${target} moves). Extend drill or end with feedback.`
          : 'Target reached. Extend drill or end with feedback.',
      )
    },
    [],
  )

  const completeDrill = useCallback(
    async (
      gameToComplete?: OpeningDrillGame,
      completionReason?: DrillCompletionReason,
    ) => {
      const drillGame = gameToComplete || currentDrillGame
      if (!drillGame) return
      const resolvedReason = resolveDrillEndReason(drillGame, completionReason)
      const completionNote = resolvedReason
        ? getDrillEndReasonMessage(resolvedReason, drillGame)
        : null
      if (completionNote) {
        setDrillEndReasonMessage(completionNote)
      }

      try {
        setIsAwaitingExtensionDecision(false)
        setIsAnalyzingDrill(true)
        const enrichedPerformanceData = await buildPerformanceData(
          drillGame,
          completionReason,
        )
        // Skipped, or the drill retried or left while it ran.
        if (
          !enrichedPerformanceData ||
          currentDrillIdRef.current !== drillGame.id
        ) {
          return
        }
        if (session.current) session.current.completed += 1
        trackDrillCompleted(
          drillGame.selection.opening.name,
          drillGame.selection.maiaVersion,
          drillGame.selection.playerColor,
          drillGame.playerMoveCount,
          drillGame.selection.targetMoveNumber,
          resolvedReason,
          enrichedPerformanceData.accuracy,
        )
        setCurrentPerformanceData(enrichedPerformanceData)
        setShowPerformanceModal(true)
      } catch (error) {
        console.error('Error completing drill analysis:', error)
        setShowPerformanceModal(true)
      } finally {
        setIsAnalyzingDrill(false)
      }
    },
    [buildPerformanceData, currentDrillGame, resolveDrillEndReason],
  )

  const completeDrillWithDelay = useCallback(
    (drillGame: OpeningDrillGame, completionReason?: DrillCompletionReason) => {
      const resolvedReason = resolveDrillEndReason(drillGame, completionReason)
      if (resolvedReason) {
        setDrillEndReasonMessage(
          getDrillEndReasonMessage(resolvedReason, drillGame),
        )
      }
      setIsAnalyzingDrill(true)
      setWaitingForMaiaResponse(false)
      setTimeout(() => {
        // Retried in the meantime.
        if (currentDrillIdRef.current !== drillGame.id) return
        completeDrill(drillGame, completionReason)
      }, 1500)
    },
    [completeDrill, resolveDrillEndReason],
  )

  // Leaves the drill as it is: one whose review was skipped goes on without
  // it (it was logged when it ended).
  const leaveCurrentDrill = useCallback(() => {
    if (currentPerformanceData?.drill) {
      persistCompletedDrill(currentPerformanceData.drill)
    }
    // A review still running stops (ensureDrillAnalysis checks the drill).
    currentDrillIdRef.current = null
    bgCancelledRef.current = true
    stockfish.stopEvaluation()
    setIsAnalyzingDrill(false)
    setShowPerformanceModal(false)
    setCurrentPerformanceData(null)
    setContinueAnalyzingMode(false)
    setAnalysisEnabled(false)
    setIsAwaitingExtensionDecision(false)
    setIsCurrentDrillExtended(false)
    setDrillEndReasonMessage(null)
    setWaitingForMaiaResponse(false)
    analysisCancellationRef.current = false
    setDrillAnalysisProgress(getInitialAnalysisProgress())
    setCurrentDrillGame(null)
  }, [currentPerformanceData, persistCompletedDrill, stockfish])

  const moveToNextDrill = useCallback(() => {
    leaveCurrentDrill()
    assignNextDrill()
  }, [assignNextDrill, leaveCurrentDrill])

  // The same drill again from its start, as a new attempt (its number stays).
  const retryCurrentDrill = useCallback(() => {
    if (!currentDrill) return
    const templateId = currentDrill.id.replace(/__attempt_\d+$/, '')
    const template = baseSelectionsRef.current.find(
      (selection) => selection.id === templateId,
    )
    if (!template) return
    trackDrillRetried(
      currentDrill.opening.name,
      currentDrillGame?.playerMoveCount ?? 0,
      !!currentPerformanceData,
    )
    leaveCurrentDrill()
    setCurrentDrill(createDrillInstance(template))
  }, [
    createDrillInstance,
    currentDrill,
    currentDrillGame,
    currentPerformanceData,
    leaveCurrentDrill,
  ])

  // Continue analyzing current drill
  const continueAnalyzing = useCallback(() => {
    const analysisStartNode =
      currentDrillGame?.openingEndNode || currentDrillGame?.tree.getRoot()
    if (analysisStartNode) {
      treeController.setCurrentNode(analysisStartNode)
    }

    setShowPerformanceModal(false)
    setAnalysisEnabled(true)
    setContinueAnalyzingMode(true)
    setIsAwaitingExtensionDecision(false)
    setWaitingForMaiaResponse(false)
  }, [currentDrillGame, treeController])

  const extendCurrentDrill = useCallback(() => {
    if (!currentDrillGame || !isAwaitingExtensionDecision) {
      return
    }

    setIsCurrentDrillExtended(true)
    setIsAwaitingExtensionDecision(false)
    setDrillEndReasonMessage(null)
    setWaitingForMaiaResponse(true)
  }, [currentDrillGame, isAwaitingExtensionDecision])

  const showPerformance = useCallback(async () => {
    if (!currentDrillGame) return

    try {
      setIsAnalyzingDrill(true)
      const completionReason = isAwaitingExtensionDecision
        ? 'target_moves_reached'
        : (resolveDrillEndReason(currentDrillGame) ?? undefined)

      if (completionReason) {
        const performanceData = await buildPerformanceData(
          currentDrillGame,
          completionReason,
        )
        if (!performanceData) {
          return
        }
        setCurrentPerformanceData(performanceData)
      } else {
        const analysisSuccessful = await ensureDrillAnalysis(currentDrillGame)
        if (!analysisSuccessful) {
          return
        }
        const performanceData = await evaluateDrillPerformance(currentDrillGame)
        setCurrentPerformanceData(performanceData)
      }
      setShowPerformanceModal(true)
    } catch (error) {
      console.error('Error analyzing current drill performance:', error)
    } finally {
      setIsAnalyzingDrill(false)
    }
  }, [
    buildPerformanceData,
    currentDrillGame,
    ensureDrillAnalysis,
    evaluateDrillPerformance,
    isAwaitingExtensionDecision,
    resolveDrillEndReason,
  ])

  // Shows performance modal for current drill
  const showCurrentPerformance = useCallback(() => {
    if (currentPerformanceData) {
      setShowPerformanceModal(true)
      return
    }

    showPerformance()
  }, [currentPerformanceData, showPerformance])

  const loadCompletedDrill = useCallback((completedDrill: CompletedDrill) => {
    const rootNode = getRootNode(completedDrill.finalNode)
    const restoredTree = createGameTreeFromRootNode(rootNode)
    const finalPath = completedDrill.finalNode.getPath()
    const openingEndNodeIndex = Math.max(
      0,
      finalPath.length - completedDrill.allMoves.length - 1,
    )
    const openingEndNode =
      finalPath[openingEndNodeIndex] || restoredTree.getRoot()

    const restoredGame: OpeningDrillGame = {
      id: completedDrill.selection.id,
      selection: completedDrill.selection,
      moves: completedDrill.allMoves,
      tree: restoredTree,
      currentFen: completedDrill.finalNode.fen,
      toPlay:
        new Chess(completedDrill.finalNode.fen).turn() === 'w'
          ? 'white'
          : 'black',
      openingEndNode,
      playerMoveCount: completedDrill.totalMoves,
    }

    loadedCompletedDrillGameRef.current = restoredGame
    loadedCompletedDrillFinalNodeRef.current = completedDrill.finalNode
    loadedCompletedDrillSelectionIdRef.current = completedDrill.selection.id
    setCurrentDrill(completedDrill.selection)
    setCurrentDrillGame(restoredGame)
    setAnalysisEnabled(true)
    setContinueAnalyzingMode(true)
    setIsAwaitingExtensionDecision(false)
    setIsCurrentDrillExtended(false)
    setShowPerformanceModal(false)
    setCurrentPerformanceData(null)
    setWaitingForMaiaResponse(false)
    setDrillEndReasonMessage(null)
  }, [])

  // Reset drill to start over
  const resetDrillSession = useCallback(() => {
    attemptCountersRef.current = {}
    restartDrillOrder()
    bgCancelledRef.current = true
    bgChainRef.current = Promise.resolve()
    bgAnalyzedFensRef.current = new Set()
    bgDrillIdRef.current = null
    stockfish.stopEvaluation()
    setCompletedDrills([])
    setInitialCycleComplete(false)
    setCurrentDrillNumber(0)
    setCurrentDrill(null)
    setCurrentDrillGame(null)
    setAnalysisEnabled(false)
    setContinueAnalyzingMode(false)
    setIsAwaitingExtensionDecision(false)
    setIsCurrentDrillExtended(false)
    setShowPerformanceModal(false)
    setCurrentPerformanceData(null)
    setDrillEndReasonMessage(null)
    setWaitingForMaiaResponse(false)
    analysisCancellationRef.current = false
    setDrillAnalysisProgress(getInitialAnalysisProgress())

    if (!baseSelectionsRef.current.length) {
      return
    }

    const firstIndex = takeNextDrillIndex() ?? 0
    const firstInstance = createDrillInstance(
      baseSelectionsRef.current[firstIndex],
    )
    setCurrentDrill(firstInstance)
    setCurrentDrillNumber(1)
  }, [createDrillInstance, restartDrillOrder, stockfish, takeNextDrillIndex])

  // Make a move for the player
  const makePlayerMove = useCallback(
    async (moveUci: string, fromNode?: GameNode) => {
      if (
        !currentDrillGame ||
        !treeController.currentNode ||
        !isPlayerTurn ||
        isDrillComplete ||
        isAnalyzingDrill
      )
        return

      try {
        const nodeToMoveFrom = fromNode || treeController.currentNode

        const chess = new Chess(nodeToMoveFrom.fen)
        const moveObj = chess.move(moveUci, { sloppy: true })

        if (!moveObj) {
          return
        }

        // A move from an earlier position of a running drill takes back the
        // moves after it, like a takeback: the new move becomes the main line
        // and Maia answers it. (It used to start a side line that Maia never
        // answered, leaving the drill stuck on "Waiting for Maia".)
        const tipNode = gameTree.getLastMainlineNode()
        if (
          !continueAnalyzingMode &&
          nodeToMoveFrom !== tipNode &&
          nodeToMoveFrom.isMainline
        ) {
          const openingEndNode = currentDrillGame.openingEndNode
          const beforeDrillStart =
            !!openingEndNode &&
            nodeToMoveFrom.getPath().length < openingEndNode.getPath().length
          if (beforeDrillStart || waitingForMaiaResponse) return
          nodeToMoveFrom.removeAllChildren()
        }

        let newNode: GameNode | null = null

        const existingChild = nodeToMoveFrom.children.find(
          (child: GameNode) => child.move === moveUci,
        )

        if (existingChild) {
          newNode = existingChild
        } else {
          if (nodeToMoveFrom.mainChild?.move === moveUci) {
            newNode = nodeToMoveFrom.mainChild
          } else if (nodeToMoveFrom.mainChild) {
            newNode = nodeToMoveFrom.addChild(
              chess.fen(),
              moveUci,
              moveObj.san,
              false,
              currentMaiaModel,
            )
          } else {
            newNode = nodeToMoveFrom.addChild(
              chess.fen(),
              moveUci,
              moveObj.san,
              true,
              currentMaiaModel,
            )
          }
        }

        if (newNode) {
          treeController.setCurrentNode(newNode)

          // Update the moves array by getting all moves after the opening
          const mainLine = gameTree.getMainLine()
          const openingLength = currentDrillGame.openingEndNode
            ? currentDrillGame.openingEndNode.getPath().length
            : 1
          const movesAfterOpening = mainLine.slice(openingLength)

          // Count the player's moves on the main line (a node's mover is the
          // side not to move in it), so that a takeback lowers the count.
          const playerTurn = currentDrill?.playerColor === 'black' ? 'b' : 'w'
          const updatedPlayerMoveCount = continueAnalyzingMode
            ? currentDrillGame.playerMoveCount + 1
            : movesAfterOpening.filter((node) => node.turn !== playerTurn)
                .length

          const updatedGame = {
            ...currentDrillGame,
            moves: movesAfterOpening
              .map((node) => node.move)
              .filter(Boolean) as string[],
            currentFen: newNode.fen,
            playerMoveCount: updatedPlayerMoveCount,
          }

          setCurrentDrillGame(updatedGame)

          if (!continueAnalyzingMode) {
            const boardTerminationReason = resolveBoardTerminationReason(
              gameTree.toChess(),
            )

            if (boardTerminationReason) {
              completeDrillWithDelay(updatedGame, boardTerminationReason)
            } else if (
              !isCurrentDrillExtended &&
              currentDrill &&
              currentDrill.targetMoveNumber !== null &&
              updatedGame.playerMoveCount >= currentDrill.targetMoveNumber
            ) {
              promptExtendCurrentDrill(updatedGame)
            } else {
              setWaitingForMaiaResponse(true)
            }
          }
        }
      } catch (error) {
        console.error('Error making player move:', error)
      }
    },
    [
      currentDrillGame,
      treeController.currentNode,
      gameTree,
      isPlayerTurn,
      currentDrill,
      completeDrillWithDelay,
      continueAnalyzingMode,
      isCurrentDrillExtended,
      isDrillComplete,
      isAnalyzingDrill,
      promptExtendCurrentDrill,
      treeController,
      waitingForMaiaResponse,
    ],
  )

  const makeMaiaMove = useCallback(
    async (_fromNode: GameNode | null) => {
      if (!currentDrillGame || !currentDrill) return

      try {
        // Always respond from the tip of the main line, regardless of current view
        const tipNode = gameTree.getLastMainlineNode()
        const drillStartFen =
          currentDrillGame.openingEndNode?.fen ||
          currentDrillGame.tree.getRoot().fen
        const chess = new Chess(tipNode.fen)
        const legalMoveSet = new Set(
          chess
            .moves({ verbose: true })
            .map((move) => `${move.from}${move.to}${move.promotion || ''}`),
        )
        let maiaMove: string | null = null

        if (currentDrillGame.moves.length < DRILL_BOOK_SAMPLING_MAX_PLIES) {
          try {
            const openingBookMoves = await fetchOpeningBookMoves(tipNode.fen)
            const modelBookMoves = openingBookMoves?.[currentDrill.maiaVersion]
            if (modelBookMoves && Object.keys(modelBookMoves).length > 0) {
              const filteredBookMoves = Object.entries(modelBookMoves).reduce<
                Record<string, number>
              >((acc, [move, weight]) => {
                if (legalMoveSet.has(move) && typeof weight === 'number') {
                  acc[move] = weight
                }
                return acc
              }, {})
              maiaMove = sampleWeightedMove(filteredBookMoves)
            }
          } catch (error) {
            console.warn(
              DRILL_BOOK_DEBUG_TAG,
              'Failed to fetch opening book moves for drill:',
              error,
            )
          }
        }

        if (
          !maiaMove &&
          currentDrillGame.moves.length < DRILL_BOOK_SAMPLING_MAX_PLIES
        ) {
          const maiaPolicy = await getDrillMaiaPolicy(
            tipNode.fen,
            currentDrill.maiaVersion,
          )
          const filteredPolicy = maiaPolicy
            ? Object.entries(maiaPolicy).reduce<Record<string, number>>(
                (acc, [move, weight]) => {
                  if (
                    legalMoveSet.has(move) &&
                    typeof weight === 'number' &&
                    weight > 0
                  ) {
                    acc[move] = weight
                  }
                  return acc
                },
                {},
              )
            : null

          if (filteredPolicy && Object.keys(filteredPolicy).length > 0) {
            maiaMove = sampleWeightedMove(filteredPolicy)
          }
        }

        if (!maiaMove) {
          const response = await fetchGameMove(
            currentDrillGame.moves,
            currentDrill.maiaVersion,
            drillStartFen,
            null,
            0,
            0,
          )

          maiaMove = response.top_move
        }

        if (maiaMove && maiaMove.length >= 4) {
          let newNode: GameNode | null = null
          const chess = new Chess(tipNode.fen)

          const existingChild = tipNode.children.find(
            (child: GameNode) => child.move === maiaMove,
          )

          if (existingChild) {
            newNode = existingChild
          } else {
            const moveObj = chess.move(maiaMove, { sloppy: true })

            if (moveObj) {
              newNode = tipNode.addChild(
                chess.fen(),
                maiaMove,
                moveObj.san,
                true,
              )
            }
          }

          if (newNode) {
            treeController.setCurrentNode(newNode)

            const tempChess = new Chess(tipNode.fen)
            const tempMoveObj = tempChess.move(maiaMove, { sloppy: true })
            const isCapture = tempMoveObj?.captured !== undefined
            playMoveSound(isCapture)

            // Update the moves array by getting all moves after the opening
            const mainLine = gameTree.getMainLine()
            const openingLength = currentDrillGame.openingEndNode
              ? currentDrillGame.openingEndNode.getPath().length
              : 1
            const movesAfterOpening = mainLine.slice(openingLength)

            const updatedGame = {
              ...currentDrillGame,
              moves: movesAfterOpening
                .map((node) => node.move)
                .filter(Boolean) as string[],
              currentFen: newNode.fen,
              // Don't change playerMoveCount when Maia makes a move
              playerMoveCount: currentDrillGame.playerMoveCount,
            }

            setCurrentDrillGame(updatedGame)
            setWaitingForMaiaResponse(false)

            if (!continueAnalyzingMode) {
              const boardTerminationReason = resolveBoardTerminationReason(
                gameTree.toChess(),
              )
              if (boardTerminationReason) {
                completeDrillWithDelay(updatedGame, boardTerminationReason)
              }
            }
          }
        }
      } catch (error) {
        console.error('Error making Maia move:', error)
      }
    },
    [
      currentDrillGame,
      gameTree,
      currentDrill,
      continueAnalyzingMode,
      completeDrillWithDelay,
      playMoveSound,
      treeController,
    ],
  )

  const endCurrentDrillWithFeedback = useCallback(() => {
    if (
      !currentDrillGame ||
      continueAnalyzingMode ||
      isAnalyzingDrill ||
      showPerformanceModal
    ) {
      return
    }

    setWaitingForMaiaResponse(false)
    completeDrill(currentDrillGame, 'manual_end')
  }, [
    completeDrill,
    continueAnalyzingMode,
    currentDrillGame,
    isAnalyzingDrill,
    showPerformanceModal,
  ])

  // This ref stores the move-making function to ensure the `useEffect` has the latest version
  const makeMaiaMoveRef = useRef(makeMaiaMove)
  useEffect(() => {
    makeMaiaMoveRef.current = makeMaiaMove
  })

  // Handle Maia's response after player moves
  useEffect(() => {
    if (
      currentDrillGame &&
      waitingForMaiaResponse &&
      !isDrillComplete &&
      !continueAnalyzingMode
    ) {
      // Decide based on the tip of the main line, not the viewed node
      const tip = gameTree.getLastMainlineNode()
      const chess = new Chess(tip.fen)
      const playerTurnsColor = currentDrill?.playerColor === 'white' ? 'w' : 'b'
      const isMaiaTurnAtTip = chess.turn() !== playerTurnsColor

      if (isMaiaTurnAtTip) {
        const timeoutId = setTimeout(() => {
          makeMaiaMoveRef.current(tip)
        }, 1500)
        return () => clearTimeout(timeoutId)
      }
    }
  }, [
    currentDrillGame,
    waitingForMaiaResponse,
    isDrillComplete,
    continueAnalyzingMode,
    gameTree,
    currentDrill,
  ])

  // Handle initial Maia move if needed
  useEffect(() => {
    if (
      currentDrillGame &&
      treeController.currentNode &&
      !isPlayerTurn &&
      currentDrillGame.moves.length === 0 &&
      currentDrillGame.openingEndNode &&
      treeController.currentNode === currentDrillGame.openingEndNode &&
      !isDrillComplete &&
      !continueAnalyzingMode
    ) {
      setWaitingForMaiaResponse(true)
      const timeoutId = setTimeout(() => {
        const tip = gameTree.getLastMainlineNode()
        makeMaiaMoveRef.current(tip)
      }, 1000)

      return () => clearTimeout(timeoutId)
    }
  }, [
    currentDrillGame,
    treeController.currentNode,
    isPlayerTurn,
    isDrillComplete,
    continueAnalyzingMode,
    gameTree,
  ])

  return {
    // Drill state
    currentDrill,
    currentDrillGame,
    currentDrillNumber,
    selectionPool: configuration.selections,
    completedDrills,
    hasCompletedInitialCycle: initialCycleComplete,
    isPlayerTurn,
    isDrillComplete,
    isAtOpeningEnd,
    isAwaitingExtensionDecision,
    isCurrentDrillExtended,
    drillEndReasonMessage,

    // Tree controller
    gameTree,
    currentNode: treeController.currentNode,
    setCurrentNode: treeController.setCurrentNode,
    goToNode: treeController.goToNode,
    goToNextNode: treeController.goToNextNode,
    goToPreviousNode: treeController.goToPreviousNode,
    goToRootNode: treeController.goToRootNode,
    plyCount: treeController.plyCount,
    orientation: treeController.orientation,
    setOrientation: treeController.setOrientation,

    // Available moves
    availableMoves,

    // Actions
    makePlayerMove,
    retryCurrentDrill,
    completeDrill,
    moveToNextDrill,
    continueAnalyzing,
    extendCurrentDrill,
    endCurrentDrillWithFeedback,

    // Analysis
    analysisEnabled,
    setAnalysisEnabled,
    continueAnalyzingMode,
    drillAnalysisProgress,
    cancelDrillAnalysis,

    // Modal states
    showPerformanceModal,
    currentPerformanceData,
    isAnalyzingDrill,

    // Reset drill session
    resetDrillSession,

    // Show performance modal for current drill
    showCurrentPerformance,

    // Load a previously completed drill into analysis mode
    loadCompletedDrill,
  }
}
