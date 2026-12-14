import React, {
  useMemo,
  Dispatch,
  useState,
  useEffect,
  useLayoutEffect,
  useContext,
  useCallback,
  useRef,
  SetStateAction,
} from 'react'
import {
  fetchPgnOfLichessGame,
  fetchAnalyzedMaiaGame,
  fetchAnalyzedPgnGame,
  fetchAnalyzedWorldChampionshipGame,
  isGameNotFound,
  retrieveGameAnalysisCache,
  sendPgnGame,
  storeCustomGame,
} from 'src/api'
import {
  endAnalysisVisit,
  noteAnalysisPosition,
  noteAnalysisTool,
  startAnalysisVisit,
} from 'src/lib/analysisVisit'
import {
  AnalyzedGame,
  MaiaEvaluation,
  StockfishEvaluation,
  GameNode,
} from 'src/types'
import {
  AuthContext,
  WindowSizeContext,
  TreeControllerContext,
  useTour,
} from 'src/contexts'
import { UnderlineTabs } from 'src/components'
import { AnalysisShell } from 'src/components/Analysis/AnalysisShell'
import { AuthenticatedWrapper } from 'src/components/Common/AuthenticatedWrapper'
import {
  AnalysisSidebar,
  SimplifiedAnalysisOverview,
} from 'src/components/Analysis'
import {
  AnalysisArrowLegend,
  AnalysisCompactBlunderMeter,
  AnalysisMaiaWinrateBar,
  AnalysisStockfishEvalBar,
} from 'src/components/Analysis/BoardChrome'
import {
  MovesByRating,
  ratingOfModel,
} from 'src/components/Analysis/MovesByRating'
import { HumanBarPanel } from 'src/components/Analysis/HumanBarPanel'
import { AnalysisGameList } from 'src/components/Analysis/AnalysisGameList'
import { GameLoadFailure } from 'src/components/Analysis/GameLoadFailure'
import { MaiaDownloadPrompt } from 'src/components/Common/MaiaDownloadPrompt'
import { CustomAnalysisModal } from 'src/components/Analysis/CustomAnalysisModal'
import { ConfigurableScreens } from 'src/components/Analysis/ConfigurableScreens'
import { AnalysisConfigModal } from 'src/components/Analysis/AnalysisConfigModal'
import { AnalysisNotification } from 'src/components/Analysis/AnalysisNotification'
import { AnalysisOverlay } from 'src/components/Analysis/AnalysisOverlay'
import { LearnFromMistakes } from 'src/components/Analysis/LearnFromMistakes'
import { GameBoard } from 'src/components/Board/GameBoard'
import { MovesContainer } from 'src/components/Board/MovesContainer'
import { BoardController } from 'src/components/Board/BoardController'
import { PromotionOverlay } from 'src/components/Board/PromotionOverlay'
import { GameInfo } from 'src/components/Common/GameInfo'
import { TimeAgo } from 'src/components/Common/TimeAgo'
import { MaterialBalance } from 'src/components/Common/MaterialBalance'
import Head from 'next/head'
import toast from 'react-hot-toast'
import {
  trackAnalysisGameLoaded,
  trackCustomGameInputUsed,
} from 'src/lib/analytics'
import { useRouter } from 'next/router'
import type { Key } from 'chessground/types'
import { Chess, PieceSymbol } from 'chess.ts'
import { AnimatePresence, motion, useSpring, useTransform } from 'framer-motion'
import {
  ANY_POSITION_MIN_PLY,
  plyOf,
  useAnalysisController,
  useAnyPositionBar,
  useAnyPositionMarks,
  useBoardWheelNavigation,
  useHumanBars,
  useLocalStorage,
  useTablebase,
} from 'src/hooks'
import { tourConfigs } from 'src/constants/tours'
import {
  ANALYSIS_LEFT_PANEL_TABS,
  AnalysisGameListName,
  AnalysisMenuRequest,
  OPEN_ANALYSIS_LIST_EVENT,
  OPEN_ANALYSIS_LIST_KEY,
  isAnalysisMenuRequest,
} from 'src/constants/analysis'
import type { DrawBrushes, DrawShape } from 'chessground/draw'
import { MAIA_MODELS, MAIA_RATINGS } from 'src/constants/common'
import { applyEngineAnalysisData } from 'src/lib/analysis'
import { isPhone } from 'src/lib/engine/maiaDownloadPrompt'
import {
  engineChance,
  moveMark,
  SMALL_NET_TO_SF19,
  timeControlOfPgn,
  usualBlunderRiskIn5,
} from 'src/lib/humanBar'
import { GameGraph } from 'src/components/Analysis/GameGraph'
import { formatMaiaName } from 'src/lib/maiaNames'
import { playerLabel } from 'src/lib/pgn'
import { cpToWinrate, parseLichessPgn } from 'src/lib'
import {
  applyImportedVariations,
  saveImportedVariations,
} from 'src/lib/customGameVariations'
import {
  openedByPageLoad,
  placeKey,
  restoreAnalysisPlace,
  saveAnalysisPlace,
} from 'src/lib/analysisPlace'
import { ANALYSIS_PROVIDERS } from 'src/contexts/pageProviders'

const EVAL_BAR_RANGE = 4
// Whether the first game since the page loaded has been opened (see
// analysisPlace).
let placeChecked = false

/**
 * The room the board's size allows for under the board with the game graph:
 * what the blunder meter's section takes, so the board stays the size it was.
 */
const GAME_GRAPH_SECTION_PX = 99
/**
 * The game graph under the board (each player's chance and blunder danger
 * over the game) is off for now: it went live by mistake (11-16). True puts
 * it back under the players' bars, with the room it takes.
 */
const GAME_GRAPH_ON = false
const CUSTOM_PGN_RESULT_OVERRIDES_STORAGE_KEY =
  'maia_custom_pgn_result_overrides'
const DEFAULT_STOCKFISH_EVAL_BAR = {
  hasEval: false,
  pawns: 0,
  displayPawns: 0,
  label: '--',
}
const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect

const PGN_HEADER_LINE_REGEX = /^\s*\[[^\]]+\]\s*$/

const ensureBlankLineAfterPgnHeaders = (pgn: string): string => {
  const normalizedNewlines = pgn.replace(/\r\n/g, '\n')
  const lines = normalizedNewlines.split('\n')

  let firstContentLine = 0
  while (
    firstContentLine < lines.length &&
    lines[firstContentLine].trim().length === 0
  ) {
    firstContentLine++
  }

  let headerEndLine = firstContentLine
  while (
    headerEndLine < lines.length &&
    PGN_HEADER_LINE_REGEX.test(lines[headerEndLine])
  ) {
    headerEndLine++
  }

  const hasHeaderBlock = headerEndLine > firstContentLine
  const hasMovetextAfterHeaders = headerEndLine < lines.length
  const needsSeparator =
    hasHeaderBlock &&
    hasMovetextAfterHeaders &&
    lines[headerEndLine].trim().length > 0

  if (needsSeparator) {
    lines.splice(headerEndLine, 0, '')
  }

  return lines.join('\n').trim()
}

const formatMoveHistoryAsPgn = (moves: string[]): string => {
  const tokens: string[] = []

  for (let i = 0; i < moves.length; i += 2) {
    tokens.push(`${Math.floor(i / 2) + 1}. ${moves[i]}`)
    if (moves[i + 1]) {
      tokens.push(moves[i + 1])
    }
  }

  return tokens.join(' ').trim()
}

// The backend gets the main line only; an imported game's variations are kept
// in the browser and added back when it opens (see customGameVariations).
const normalizeCustomPgnForBackendStore = (pgn: string): string => {
  const trimmed = pgn.trim()
  const candidates = Array.from(
    new Set([trimmed, ensureBlankLineAfterPgnHeaders(trimmed)]),
  )

  for (const candidate of candidates) {
    const chess = new Chess()
    if (!chess.loadPgn(candidate, { sloppy: true })) {
      continue
    }

    const header = { ...chess.header() }

    const moveText = formatMoveHistoryAsPgn(chess.history())
    const headerText = Object.entries(header)
      .map(([key, value]) => `[${key} "${value}"]`)
      .join('\n')

    if (!headerText) {
      return moveText
    }

    return moveText ? `${headerText}\n\n${moveText}` : headerText
  }

  return ensureBlankLineAfterPgnHeaders(trimmed)
}

const extractPgnResultToken = (pgn: string): string | undefined => {
  const headerMatch = pgn.match(/\[\s*Result\s+"(1-0|0-1|1\/2-1\/2|\*)"\s*\]/i)
  if (headerMatch) {
    return headerMatch[1]
  }

  const tailMatch = pgn.match(/(?:^|\s)(1-0|0-1|1\/2-1\/2|\*)(?:\s*)$/)
  return tailMatch?.[1]
}

const getCustomPgnResultOverrides = (): Record<string, string> => {
  if (typeof window === 'undefined') return {}

  try {
    const raw = window.localStorage.getItem(
      CUSTOM_PGN_RESULT_OVERRIDES_STORAGE_KEY,
    )
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch (error) {
    console.warn('Failed to read custom PGN result overrides:', error)
    return {}
  }
}

const setCustomPgnResultOverride = (gameId: string, result: string): void => {
  if (typeof window === 'undefined') return

  try {
    const overrides = getCustomPgnResultOverrides()
    overrides[gameId] = result
    window.localStorage.setItem(
      CUSTOM_PGN_RESULT_OVERRIDES_STORAGE_KEY,
      JSON.stringify(overrides),
    )
  } catch (error) {
    console.warn('Failed to store custom PGN result override:', error)
  }
}

const resultTokenToWinner = (result: string): 'white' | 'black' | 'none' => {
  if (result === '1-0') return 'white'
  if (result === '0-1') return 'black'
  return 'none'
}

const applyCustomPgnResultOverride = (
  gameId: string,
  game: AnalyzedGame,
): AnalyzedGame => {
  const result = getCustomPgnResultOverrides()[gameId]
  if (!result || result === '*') return game

  return {
    ...game,
    termination: {
      ...(game.termination || {}),
      result,
      winner: resultTokenToWinner(result),
    },
  }
}

/**
 * Lichess PGN requests started before AnalysisPage mounts (it waits for the
 * account to load), by game id. Each is used once, so opening a game again
 * fetches it again.
 */
const prefetchedLichessPgns = new Map<string, Promise<string>>()

declare global {
  interface Window {
    /** Started by the page's HTML on a first load (see _document.tsx). */
    __lichessPgn?: { id: string; request: Promise<string> }
  }
}

const requestLichessPgn = (gameId: string): Promise<string> => {
  const early = typeof window !== 'undefined' ? window.__lichessPgn : undefined
  if (early?.id === gameId) {
    delete window.__lichessPgn
    return fetchPgnOfLichessGame(gameId, early.request)
  }
  return fetchPgnOfLichessGame(gameId)
}

const prefetchLichessPgn = (gameId: string) => {
  if (prefetchedLichessPgns.has(gameId)) return
  const request = requestLichessPgn(gameId)
  // If the prefetch fails, the page makes its own request.
  request.catch(() => prefetchedLichessPgns.delete(gameId))
  prefetchedLichessPgns.set(gameId, request)
}

const takeLichessPgn = (gameId: string): Promise<string> => {
  const request = prefetchedLichessPgns.get(gameId)
  prefetchedLichessPgns.delete(gameId)
  return request ?? requestLichessPgn(gameId)
}

/**
 * Starts fetching a game's stored engine analysis, which needs only its id,
 * so it loads alongside the game rather than after it. If it is back by the
 * time the game is set, it is applied before the first render.
 */
const requestGameAnalysisCache = (gameId: string) => {
  const request = retrieveGameAnalysisCache(gameId)
  // Handled by loadGameAnalysisCache; this covers a failed game fetch.
  request.catch(() => undefined)
  return request
}

interface AnalysisPageProps {
  // Called with whether the game is on screen, before that frame is painted.
  onGameShown: (shown: boolean) => void
}

const AnalysisPage: React.FC<AnalysisPageProps> = ({ onGameShown }) => {
  const { startTour, tourState } = useTour()

  const router = useRouter()
  const { id } = router.query

  const [analyzedGame, setAnalyzedGame] = useState<AnalyzedGame | undefined>(
    undefined,
  )
  const [initialTourCheck, setInitialTourCheck] = useState(false)

  useEffect(() => {
    // Wait for tour system to be ready before starting tour
    if (!initialTourCheck && tourState.ready) {
      setInitialTourCheck(true)
      // Always attempt to start the tour - the tour context will handle completion checking
      startTour(tourConfigs.analysis.id, tourConfigs.analysis.steps, false)
    }
  }, [initialTourCheck, startTour, tourState.ready])
  const [currentId, setCurrentId] = useState<string[]>(id as string[])
  const [storedAnalysisRevision, setStoredAnalysisRevision] = useState(0)

  const loadGameAnalysisCache = useCallback(
    async (
      game: AnalyzedGame,
      storedAnalysisRequest?: ReturnType<typeof retrieveGameAnalysisCache>,
    ) => {
      if (!game.id || game.type === 'tournament') {
        return
      }

      try {
        const storedAnalysis = await (storedAnalysisRequest ??
          retrieveGameAnalysisCache(game.id))
        if (storedAnalysis && storedAnalysis.positions.length > 0) {
          applyEngineAnalysisData(game.tree, storedAnalysis.positions)
          setStoredAnalysisRevision((revision) => revision + 1)
        }
      } catch (error) {
        console.warn('Failed to load stored analysis:', error)
      }
    },
    [],
  )

  const getAndSetWorldChampionshipGame = useCallback(
    async (
      newId: string[],
      setCurrentMove?: Dispatch<SetStateAction<number>>,
      updateUrl = true,
    ) => {
      const game = await fetchAnalyzedWorldChampionshipGame(newId)
      if (setCurrentMove) setCurrentMove(0)

      trackAnalysisGameLoaded('tournament')
      setAnalyzedGame({ ...game, type: 'tournament' })
      setCurrentId(newId)

      if (updateUrl) {
        router.push(`/analysis/${newId.join('/')}`, undefined, {
          shallow: true,
        })
      }
    },
    [router, loadGameAnalysisCache],
  )

  const getAndSetLichessGame = useCallback(
    async (
      id: string,
      pgn: string,
      setCurrentMove?: Dispatch<SetStateAction<number>>,
      updateUrl = true,
    ) => {
      const storedAnalysisRequest = requestGameAnalysisCache(id)
      // Built here, rather than waiting ~0.5 s for the backend to parse the
      // PGN; variants and set-up positions are still left to the backend.
      const localGame = parseLichessPgn(id, pgn)
      if (localGame) sendPgnGame(pgn)
      const game = localGame ?? (await fetchAnalyzedPgnGame(id, pgn))

      if (setCurrentMove) setCurrentMove(0)

      trackAnalysisGameLoaded('lichess')
      setAnalyzedGame({
        ...game,
        type: 'lichess',
        pgn,
      })
      setCurrentId([id, 'lichess'])

      await loadGameAnalysisCache(
        { ...game, type: 'lichess' },
        storedAnalysisRequest,
      )

      if (updateUrl) {
        router.push(`/analysis/${id}/lichess`, undefined, { shallow: true })
      }
    },
    [router, loadGameAnalysisCache],
  )

  const getAndSetUserGame = useCallback(
    async (
      id: string,
      type: 'play' | 'hand' | 'brain' | 'custom',
      setCurrentMove?: Dispatch<SetStateAction<number>>,
      updateUrl = true,
    ) => {
      const storedAnalysisRequest = requestGameAnalysisCache(id)
      const rawGame = await fetchAnalyzedMaiaGame(id, type)
      const game =
        type === 'custom' ? applyCustomPgnResultOverride(id, rawGame) : rawGame
      if (type === 'custom') applyImportedVariations(id, game.tree)

      if (setCurrentMove) setCurrentMove(0)

      trackAnalysisGameLoaded(type)
      setAnalyzedGame({ ...game, type })
      setCurrentId([id, type])
      await loadGameAnalysisCache({ ...game, type }, storedAnalysisRequest)

      if (updateUrl) {
        router.push(`/analysis/${id}/${type}`, undefined, {
          shallow: true,
        })
      }
    },
    [router, loadGameAnalysisCache],
  )

  // The game in the URL that couldn't be loaded, and whether it doesn't exist
  // (rather than the server failing).
  const [loadFailure, setLoadFailure] = useState<{
    id: string
    notFound: boolean
  }>()

  useEffect(() => {
    ;(async () => {
      const queryId = id as string[]
      if (!queryId || queryId.length === 0) return

      const needsNewGame =
        !analyzedGame || currentId.join('/') !== queryId.join('/')
      if (!needsNewGame || loadFailure?.id === queryId.join('/')) return

      try {
        if (queryId[1] === 'lichess') {
          const pgn = await takeLichessPgn(queryId[0])
          await getAndSetLichessGame(queryId[0], pgn, undefined, false)
        } else if (['play', 'hand', 'brain', 'custom'].includes(queryId[1])) {
          await getAndSetUserGame(
            queryId[0],
            queryId[1] as 'play' | 'hand' | 'brain' | 'custom',
            undefined,
            false,
          )
        } else {
          await getAndSetWorldChampionshipGame(queryId, undefined, false)
        }
      } catch (error) {
        console.error('Failed to load game:', error)
        const notFound = isGameNotFound(error)
        setLoadFailure({ id: queryId.join('/'), notFound })
        // With a game already on screen, it stays there.
        if (analyzedGame) {
          toast.error(
            notFound
              ? "That game couldn't be found."
              : "Couldn't load that game. Try again in a moment.",
          )
        }
      }
    })()
  }, [
    id,
    analyzedGame,
    loadFailure,
    getAndSetWorldChampionshipGame,
    getAndSetLichessGame,
    getAndSetUserGame,
  ])

  const showLoadFailure = !analyzedGame && loadFailure !== undefined

  useIsomorphicLayoutEffect(() => {
    onGameShown(analyzedGame !== undefined || showLoadFailure)
  }, [analyzedGame, showLoadFailure, onGameShown])

  if (showLoadFailure) {
    return (
      <GameLoadFailure
        notFound={loadFailure.notFound}
        onRetry={() => setLoadFailure(undefined)}
      />
    )
  }

  return (
    <>
      {analyzedGame ? (
        <Analysis
          currentId={currentId}
          analyzedGame={analyzedGame}
          getAndSetTournamentGame={getAndSetWorldChampionshipGame}
          getAndSetLichessGame={getAndSetLichessGame}
          getAndSetUserGame={getAndSetUserGame}
          storedAnalysisRevision={storedAnalysisRevision}
          router={router}
        />
      ) : null}
    </>
  )
}

interface Props {
  currentId: string[]
  analyzedGame: AnalyzedGame

  getAndSetTournamentGame: (
    newId: string[],
    setCurrentMove?: Dispatch<SetStateAction<number>>,
    updateUrl?: boolean,
  ) => Promise<void>
  getAndSetLichessGame: (
    id: string,
    pgn: string,
    setCurrentMove?: Dispatch<SetStateAction<number>>,
    updateUrl?: boolean,
  ) => Promise<void>
  getAndSetUserGame: (
    id: string,
    type: 'play' | 'hand' | 'brain' | 'custom',
    setCurrentMove?: Dispatch<SetStateAction<number>>,
    updateUrl?: boolean,
  ) => Promise<void>
  /** Bumped when stored engine analysis has been applied to the game tree. */
  storedAnalysisRevision: number
  router: ReturnType<typeof useRouter>
}

// Stored games' names are already formatted with the game's date (see
// fetchAnalyzedMaiaGame); any other Maia name is taken to be current.
// A player without a name is shown as playerLabel says.
const formatAnalysisPlayerName = (
  name: string,
  color: 'white' | 'black',
  gameType?: string,
) => {
  const label = playerLabel(name, color, gameType)
  return /^maia_kdd_\d+$/i.test(label) ? formatMaiaName(label) : label
}

// Apart from the page so that it renders only when the game changes: each
// render of <Head> makes Next.js update the document's head, and the page
// re-renders on every engine update.
const AnalysisHead = React.memo(function AnalysisHead({
  whitePlayer,
  blackPlayer,
  gameType,
}: {
  whitePlayer?: string
  blackPlayer?: string
  gameType?: string
}) {
  const players =
    whitePlayer !== undefined && blackPlayer !== undefined
      ? `${formatAnalysisPlayerName(whitePlayer, 'white', gameType)} vs ${formatAnalysisPlayerName(blackPlayer, 'black', gameType)}`
      : null
  return (
    <Head>
      <title>
        {players ? `Analyze: ${players} – Maia Chess` : 'Analyze – Maia Chess'}
      </title>
      <meta
        name="description"
        content={
          players
            ? `Analyze ${players} with human-aware AI. See what real players would do, explore moves by rating level, and spot where blunders are most likely to occur.`
            : 'Analyze chess games with human-aware AI. Combine Stockfish precision with human tendencies learned from millions of games. See what works at your rating level, not just for computers.'
        }
      />
    </Head>
  )
})

const Analysis: React.FC<Props> = ({
  currentId,
  analyzedGame,
  getAndSetTournamentGame,
  getAndSetLichessGame,
  getAndSetUserGame,
  storedAnalysisRevision,
  router,
}: Props) => {
  const { width, height } = useContext(WindowSizeContext)
  const isMobile = useMemo(() => width > 0 && width <= 670, [width])
  const useMobileStyleAnalysisLayout = useMemo(() => {
    if (isMobile) return true

    // Use mobile-style analysis layout for tablet/medium widths to avoid the
    // cramped intermediate desktop layout (e.g. iPad and narrow desktop windows).
    return width > 670 && width <= 1120
  }, [isMobile, width])
  const isTabletUsingMobileStyleLayout = useMemo(
    () => useMobileStyleAnalysisLayout && !isMobile,
    [isMobile, useMobileStyleAnalysisLayout],
  )
  const desktopBoardHeaderStripRef = useRef<HTMLDivElement | null>(null)
  const desktopBlunderMeterSectionRef = useRef<HTMLDivElement | null>(null)
  const [desktopMiddleMeasuredHeights, setDesktopMiddleMeasuredHeights] =
    useState({
      boardHeaderStripPx: 28,
      blunderMeterSectionPx: 126,
    })

  useIsomorphicLayoutEffect(() => {
    if (useMobileStyleAnalysisLayout) return

    const headerEl = desktopBoardHeaderStripRef.current
    const blunderEl = desktopBlunderMeterSectionRef.current
    if (!headerEl && !blunderEl) return

    const updateHeights = () => {
      const next = {
        boardHeaderStripPx:
          headerEl?.getBoundingClientRect().height ??
          desktopMiddleMeasuredHeights.boardHeaderStripPx,
        blunderMeterSectionPx:
          blunderEl?.getBoundingClientRect().height ??
          desktopMiddleMeasuredHeights.blunderMeterSectionPx,
      }

      setDesktopMiddleMeasuredHeights((prev) => {
        if (
          Math.abs(prev.boardHeaderStripPx - next.boardHeaderStripPx) < 0.5 &&
          Math.abs(prev.blunderMeterSectionPx - next.blunderMeterSectionPx) <
            0.5
        ) {
          return prev
        }
        return next
      })
    }

    updateHeights()
    // Intentionally avoid observing live content changes here; the blunder-meter
    // rows can vary slightly by move, which causes distracting board-size jitter
    // during arrow-key paging. Re-measure on width changes only.
  }, [useMobileStyleAnalysisLayout, width])
  const [hoverArrow, setHoverArrow] = useState<DrawShape | null>(null)
  const [currentSquare, setCurrentSquare] = useState<Key | null>(null)
  const [promotionFromTo, setPromotionFromTo] = useState<
    [string, string] | null
  >(null)
  const [showCustomModal, setShowCustomModal] = useState(false)
  const [showAnalysisConfigModal, setShowAnalysisConfigModal] = useState(false)
  const [refreshTrigger, setRefreshTrigger] = useState(0)
  const [analysisEnabled, setAnalysisEnabled] = useState(true)
  const [
    desktopMoveListScrollResetSignal,
    setDesktopMoveListScrollResetSignal,
  ] = useState(0)
  const [lastMoveResult, setLastMoveResult] = useState<
    'correct' | 'incorrect' | 'not-learning'
  >('not-learning')

  // Someone else's game, opened by its link: its analysis is the viewer's to
  // look at, but only the owner's is saved (the server refuses the rest).
  const isOthersGame = analyzedGame.isOwner === false
  const controller = useAnalysisController(
    analyzedGame,
    undefined,
    !isOthersGame,
  )
  const autoSave = isOthersGame ? undefined : controller.gameAnalysis.autoSave

  // One visit for each game opened here, reported as it ends (see
  // src/lib/analysisVisit).
  const visitKey = `${analyzedGame.type}/${analyzedGame.id}/${analyzedGame.gameIndex ?? ''}`
  useEffect(() => {
    startAnalysisVisit(
      analyzedGame.type,
      analyzedGame.tree.getMainLine().length - 1,
    )
  }, [visitKey])
  useEffect(() => () => endAnalysisVisit('navigated'), [])
  useEffect(() => {
    let ply = 0
    for (let node = controller.currentNode?.parent; node; node = node.parent) {
      ply++
    }
    if (controller.currentNode) {
      noteAnalysisPosition(controller.currentNode.fen, ply)
    }
  }, [controller.currentNode])
  const shownMaiaModel = useRef<string | null>(null)
  useEffect(() => {
    const model = controller.currentMaiaModel
    if (shownMaiaModel.current && model !== shownMaiaModel.current) {
      noteAnalysisTool('maia_rating')
    }
    shownMaiaModel.current = model
  }, [controller.currentMaiaModel])
  const { refreshAnalysis } = controller
  // Exact endgame results (7 pieces or fewer) from the Lichess tablebase.
  // Not during Learn from mistakes, where it would give the answer away.
  const tablebase = useTablebase(
    controller.currentNode?.fen,
    analysisEnabled && !controller.learnFromMistakes.state.isActive,
  )
  useEffect(() => {
    // Stored analysis can arrive after the game is on screen: show it, and let
    // the engine effects see that the position is already analysed.
    if (storedAnalysisRevision > 0) refreshAnalysis()
  }, [storedAnalysisRevision, refreshAnalysis])
  // Off by default on phones until they are measured on a real one: nothing
  // may slow Stockfish there, and memory is tight.
  const [showHumanBars, setShowHumanBars] = useLocalStorage<boolean>(
    'analysis-show-human-bars',
    !isPhone(),
  )
  const humanBars = useHumanBars(
    analyzedGame,
    controller.currentNode,
    showHumanBars,
    analysisEnabled && !controller.learnFromMistakes.state.isActive,
  )
  // Design step 1: the human chance goes in the left bar; the panel stays out
  // so that nothing else on today's page changes.
  const showHumanBarPanel = false
  // The players' own bar is for main-line positions; a variation's position
  // gets the any-position bar below (it used to show its main-line parent's).
  const humanBarOnScreen =
    humanBars.available &&
    showHumanBars &&
    humanBars.ply !== null &&
    !humanBars.inVariation
      ? humanBars.bars[humanBars.ply]
      : undefined
  const humanBarsOnPage =
    humanBars.available &&
    showHumanBars &&
    humanBars.status !== 'unavailable' &&
    humanBars.status !== 'off'
  const gameGraphOnPage = humanBarsOnPage && GAME_GRAPH_ON
  const { rating: whiteRating = 1500 } = analyzedGame.whitePlayer
  const { rating: blackRating = 1500 } = analyzedGame.blackPlayer
  // The server's evals are already on SF19's scale; a forced mate fills the bar.
  const engineBarAt = useCallback(
    (cpw: number) => {
      if (Math.abs(cpw) >= 9000) return cpw > 0 ? 1 : 0
      const [w, d] = engineChance(
        cpw / 100,
        whiteRating,
        blackRating,
        humanBars.timeControl,
      )
      return w + d / 2
    },
    [whiteRating, blackRating, humanBars.timeControl],
  )
  const usualRiskIn5 = useMemo(
    () => ({
      white: usualBlunderRiskIn5(whiteRating, humanBars.timeControl),
      black: usualBlunderRiskIn5(blackRating, humanBars.timeControl),
    }),
    [whiteRating, blackRating, humanBars.timeControl],
  )
  // Main-line moves' marks from the human bars' two costs (practical LOG
  // §91), for the move list and the game graph: the move into node i.
  const { markOf: humanBarMarkOf, mainline: humanBarMainline } = humanBars
  const mainlineIndex = useMemo(
    () => new Map(humanBarMainline.map((node, i) => [node, i] as const)),
    [humanBarMainline],
  )
  const markAt = useCallback(
    (i: number) => (i > 0 ? humanBarMarkOf(i - 1) : undefined),
    [humanBarMarkOf],
  )
  const markOfNode = useCallback(
    (node: GameNode) => {
      const i = mainlineIndex.get(node)
      return i === undefined ? undefined : markAt(i)
    },
    [mainlineIndex, markAt],
  )
  const humanBarExpected =
    humanBars.available &&
    showHumanBars &&
    humanBars.ply !== null &&
    !humanBars.inVariation &&
    (humanBars.status === 'running' || humanBars.status === 'waiting-maia')
  // Wherever the players' own bars don't run (other games, variations, the
  // bars switched off): the any-position bar, for players of the rating
  // picked in the Maia dropdown, with the game's time control if it has one.
  const anyPositionRating =
    MAIA_RATINGS[MAIA_MODELS.indexOf(controller.currentMaiaModel)] ?? null
  const anyPositionTimeControl = useMemo(
    () => timeControlOfPgn(analyzedGame.pgn),
    [analyzedGame.pgn],
  )
  const anyPosition = useAnyPositionBar(
    controller.currentNode,
    anyPositionRating,
    anyPositionTimeControl,
    analysisEnabled &&
      !controller.learnFromMistakes.state.isActive &&
      !(humanBarsOnPage && humanBars.ply !== null && !humanBars.inVariation),
  )
  // The move marks everywhere else (practical LOG §98: other games,
  // variations, Lichess games without clocks, the bars switched off): the same
  // marks, their practical part from the any-position bar at that rating.
  // Only for the moves into and out of the position on screen. Pricing the
  // rest of the game in the background (as desktops did) was one request for
  // every position of every game opened, 76 in the first half minute of one
  // game with nobody stepping through it: about 740,000 a day, 43% of the
  // site's requests. A move further away keeps its plain ? or ?? (or no mark)
  // until the visitor reaches it, when ?! and !? are worked out, as on phones.
  const coveredByPlayers = useCallback(
    (node: GameNode) => humanBarsOnPage && mainlineIndex.has(node),
    [humanBarsOnPage, mainlineIndex],
  )
  const anyPositionMarks = useAnyPositionMarks(
    analyzedGame.tree,
    controller.currentNode,
    anyPositionRating,
    anyPositionTimeControl,
    analysisEnabled && !controller.learnFromMistakes.state.isActive,
    false,
    coveredByPlayers,
    anyPosition.expected,
  )
  const marksOnPage = humanBarsOnPage || anyPositionMarks.on
  const markOfMove = useCallback(
    (node: GameNode) =>
      coveredByPlayers(node) ? markOfNode(node) : anyPositionMarks.markOf(node),
    [coveredByPlayers, markOfNode, anyPositionMarks],
  )
  const humanBarLockedMessage = controller.learnFromMistakes.state.isActive
    ? 'Hidden during Learn from Mistakes'
    : !analysisEnabled
      ? 'Analysis hidden'
      : null
  const selectHumanBarPly = useCallback(
    (ply: number) => {
      const node = humanBars.mainline[ply]
      if (node && !controller.learnFromMistakes.state.isActive) {
        controller.goToNode(node)
      }
    },
    [humanBars.mainline, controller],
  )
  const userGamePovOrientation = useMemo(() => {
    if (!['play', 'hand', 'brain'].includes(analyzedGame.type)) {
      return null
    }

    const whiteName = analyzedGame.whitePlayer.name.toLowerCase()
    const blackName = analyzedGame.blackPlayer.name.toLowerCase()

    if (whiteName.includes('maia')) return 'black'
    if (blackName.includes('maia')) return 'white'

    return null
  }, [
    analyzedGame.blackPlayer.name,
    analyzedGame.type,
    analyzedGame.whitePlayer.name,
  ])
  const destinationBadges = useMemo(() => {
    if (
      !analysisEnabled ||
      !controller.showTopMoveBadges ||
      !controller.topHumanMoveBadge
    ) {
      return []
    }

    // With the human bars' marks on, the badge reads on their objective tiers
    // (?! 5-10 points, ? from 10, ?? from 15); it is Maia's move at the level
    // picked, not these players', so it has no practical part (no !?).
    const { move } = controller.topHumanMoveBadge
    const loss =
      controller.currentNode?.analysis?.stockfish?.winrate_loss_vec?.[move]
    return [
      {
        square: controller.topHumanMoveBadge.square,
        classification: controller.topHumanMoveBadge.classification,
        mark:
          marksOnPage && loss !== undefined && Number.isFinite(loss)
            ? moveMark(Math.abs(loss) * 100)
            : undefined,
      },
    ]
  }, [
    analysisEnabled,
    controller.showTopMoveBadges,
    controller.topHumanMoveBadge,
    controller.currentNode,
    marksOnPage,
  ])

  useEffect(() => {
    if (analyzedGame?.tree) {
      try {
        // The first game after the page loads opens where you were, if the
        // browser closed this tab in the background (see analysisPlace).
        let restored: GameNode | null = null
        if (!placeChecked) {
          placeChecked = true
          if (openedByPageLoad(window.location.pathname)) {
            restored = restoreAnalysisPlace(
              placeKey(analyzedGame),
              analyzedGame.tree,
            )
          }
        }
        const rootNode = analyzedGame.tree.getRoot()
        if (restored || rootNode) {
          controller.setCurrentNode(restored ?? rootNode)
        }
      } catch (error) {
        console.error('Error setting current node:', error)
      }
    }
  }, [analyzedGame])

  // Kept whenever the page goes into the background or is left: a browser
  // closes background tabs without warning.
  const placeRef = useRef({ game: analyzedGame, node: controller.currentNode })
  placeRef.current = { game: analyzedGame, node: controller.currentNode }
  useEffect(() => {
    const save = () => {
      const { game, node } = placeRef.current
      if (game?.id && game.tree && node) {
        saveAnalysisPlace(placeKey(game), game.tree, node)
      }
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') save()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pagehide', save)
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('pagehide', save)
    }
  }, [])

  useEffect(() => {
    if (!userGamePovOrientation) return
    controller.setOrientation(userGamePovOrientation)
  }, [analyzedGame.tree, controller.setOrientation, userGamePovOrientation])

  useEffect(() => {
    setHoverArrow(null)
  }, [controller.currentNode])

  const launchContinue = useCallback(() => {
    const fen = controller.currentNode?.fen as string
    const url = '/play' + '?fen=' + encodeURIComponent(fen)

    window.open(url)
  }, [controller.currentNode])

  const handleAnalyzeEntireGame = useCallback(() => {
    setShowAnalysisConfigModal(true)
  }, [])

  const handleAnalysisConfigConfirm = useCallback(
    (depth: number) => {
      controller.gameAnalysis.resetProgress()
      controller.gameAnalysis.startAnalysis(depth)
    },
    [controller.gameAnalysis],
  )

  const handleAnalysisCancel = useCallback(() => {
    controller.gameAnalysis.cancelAnalysis()
  }, [controller.gameAnalysis])

  const handleToggleAnalysis = useCallback(() => {
    setAnalysisEnabled((prev) => !prev)
  }, [])

  const handleCustomAnalysis = useCallback(
    (type: 'fen' | 'pgn', data: string, name?: string) => {
      ;(async () => {
        try {
          const pgnResult =
            type === 'pgn' ? extractPgnResultToken(data) : undefined
          const { game_id } = await storeCustomGame({
            name: name,
            pgn:
              type === 'pgn'
                ? normalizeCustomPgnForBackendStore(data)
                : undefined,
            fen: type === 'fen' ? data : undefined,
          })

          if (pgnResult && pgnResult !== '*') {
            setCustomPgnResultOverride(game_id, pgnResult)
          }
          if (type === 'pgn') saveImportedVariations(game_id, data)

          trackCustomGameInputUsed(type, data.length, true)
          setShowCustomModal(false)
          router.push(`/analysis/${game_id}/custom`)
        } catch (error) {
          trackCustomGameInputUsed(type, data.length, false)
          // The error holds the HTTP status and the backend's raw reply.
          console.error('Custom analysis import failed:', error)
          toast.error(
            "Couldn't import this game. Check the PGN or FEN and try again.",
          )
        }
      })()
    },
    [router],
  )

  const handleLearnFromMistakes = useCallback(() => {
    noteAnalysisTool('learn_mistakes')
    controller.learnFromMistakes.start()
    setAnalysisEnabled(false) // Auto-disable analysis when starting learn mode
  }, [controller.learnFromMistakes])

  const handleStopLearnFromMistakes = useCallback(() => {
    controller.learnFromMistakes.stop()
    setLastMoveResult('not-learning')
    setAnalysisEnabled(true) // Auto-enable analysis when stopping learn mode
  }, [controller.learnFromMistakes])

  const handleShowSolution = useCallback(() => {
    controller.learnFromMistakes.showSolution()
    setAnalysisEnabled(true) // Auto-enable analysis when showing solution
  }, [controller.learnFromMistakes])

  const handleNextMistake = useCallback(() => {
    controller.learnFromMistakes.goToNext()
    setLastMoveResult('not-learning')
    setAnalysisEnabled(false) // Auto-disable analysis when going to next mistake
  }, [controller.learnFromMistakes])

  const handleSelectPlayer = useCallback(
    (color: 'white' | 'black') => {
      controller.learnFromMistakes.startWithColor(color)
      setAnalysisEnabled(false)
    },
    [controller.learnFromMistakes],
  )

  const emptyBlunderMeterData = useMemo(
    () => ({
      goodMoves: { moves: [], probability: 0 },
      okMoves: { moves: [], probability: 0 },
      blunderMoves: { moves: [], probability: 0 },
    }),
    [],
  )

  const emptyRecommendations = useMemo(
    () => ({
      maia: undefined,
      stockfish: undefined,
    }),
    [],
  )

  const rawCompactBlunderMeterData = useMemo(
    () =>
      analysisEnabled && !controller.learnFromMistakes.state.isActive
        ? controller.blunderMeter
        : emptyBlunderMeterData,
    [
      analysisEnabled,
      controller.learnFromMistakes.state.isActive,
      controller.blunderMeter,
      emptyBlunderMeterData,
    ],
  )
  const [
    displayedCompactBlunderMeterData,
    setDisplayedCompactBlunderMeterData,
  ] = useState(rawCompactBlunderMeterData)

  const hasUsableBlunderMeterData = useMemo(() => {
    const totalProbability =
      rawCompactBlunderMeterData.goodMoves.probability +
      rawCompactBlunderMeterData.okMoves.probability +
      rawCompactBlunderMeterData.blunderMoves.probability
    const hasMoves =
      rawCompactBlunderMeterData.goodMoves.moves.length > 0 ||
      rawCompactBlunderMeterData.okMoves.moves.length > 0 ||
      rawCompactBlunderMeterData.blunderMoves.moves.length > 0

    return totalProbability > 0 || hasMoves
  }, [rawCompactBlunderMeterData])

  useIsomorphicLayoutEffect(() => {
    if (!analysisEnabled || controller.learnFromMistakes.state.isActive) {
      setDisplayedCompactBlunderMeterData(emptyBlunderMeterData)
      return
    }

    if (hasUsableBlunderMeterData) {
      setDisplayedCompactBlunderMeterData(rawCompactBlunderMeterData)
    }
  }, [
    analysisEnabled,
    controller.learnFromMistakes.state.isActive,
    emptyBlunderMeterData,
    hasUsableBlunderMeterData,
    rawCompactBlunderMeterData,
  ])

  const compactBlunderMeterData = displayedCompactBlunderMeterData

  const hover = (move?: string) => {
    if (move && analysisEnabled) {
      setHoverArrow({
        orig: move.slice(0, 2) as Key,
        dest: move.slice(2, 4) as Key,
        brush: 'green',
        modifiers: {
          lineWidth: 10,
        },
      })
    } else {
      setHoverArrow(null)
    }
  }

  const mockHover = useCallback(() => void 0, [])

  const makeMove = (move: string) => {
    if (!controller.currentNode || !analyzedGame.tree) return

    // Check if we're in learn from mistakes mode
    const learnResult = controller.learnFromMistakes.checkMove(move)
    setLastMoveResult(learnResult)

    // Don't allow moves if:
    // 1. Analysis is disabled and we're not in learn mode, OR
    // 2. We're in learn mode and puzzle is solved (analysis enabled)
    if (!analysisEnabled && learnResult === 'not-learning') return
    if (controller.learnFromMistakes.state.isActive && analysisEnabled) return

    const chess = new Chess(controller.currentNode.fen)
    const moveAttempt = chess.move({
      from: move.slice(0, 2),
      to: move.slice(2, 4),
      promotion: move[4] ? (move[4] as PieceSymbol) : undefined,
    })

    if (moveAttempt) {
      noteAnalysisTool('board_move')
      const newFen = chess.fen()

      const moveString =
        moveAttempt.from +
        moveAttempt.to +
        (moveAttempt.promotion ? moveAttempt.promotion : '')
      const san = moveAttempt.san

      // In learn from mistakes mode, if the move is incorrect, don't actually make it and return to original position
      if (learnResult === 'incorrect') {
        // Return to the original position after a half-second delay so the user can process what happened
        setTimeout(() => {
          controller.learnFromMistakes.returnToOriginalPosition()
        }, 750)
        return
      } else if (learnResult === 'correct') {
        // Auto-enable analysis when player gets the correct move
        setAnalysisEnabled(true)
      }

      if (controller.currentNode.mainChild?.move === moveString) {
        // Existing main line move - navigate to it
        controller.goToNode(controller.currentNode.mainChild)
      } else if (
        !controller.currentNode.mainChild &&
        controller.currentNode.isMainline
      ) {
        // No main child exists AND we're on main line - create main line move
        const newMainMove = analyzedGame.tree
          .getLastMainlineNode()
          .addChild(newFen, moveString, san, true, controller.currentMaiaModel)
        controller.goToNode(newMainMove)
      } else {
        // Either main child exists but different move, OR we're in a variation - create variation
        const newVariation = analyzedGame.tree.addVariationNode(
          controller.currentNode,
          newFen,
          moveString,
          san,
          controller.currentMaiaModel,
        )
        controller.goToNode(newVariation)
      }
    }
  }

  // Mock move handler for when analysis is disabled
  const mockMakeMove = useCallback(() => {
    // Intentionally empty - no moves when analysis disabled
  }, [])

  const onPlayerMakeMove = useCallback(
    (playedMove: [string, string] | null) => {
      if (!playedMove) return

      // Check for promotions in available moves
      const availableMoves = Array.from(
        controller.availableMoves.entries(),
      ).flatMap(([from, tos]) => tos.map((to) => ({ from, to })))

      const matching = availableMoves.filter((m) => {
        return m.from === playedMove[0] && m.to === playedMove[1]
      })

      if (matching.length > 1) {
        // Multiple matching moves (i.e. promotion)
        setPromotionFromTo(playedMove)
        return
      }

      // Single move
      const moveUci = playedMove[0] + playedMove[1]
      makeMove(moveUci)
    },
    [controller.availableMoves, makeMove],
  )

  const onPlayerSelectPromotion = useCallback(
    (piece: string) => {
      if (!promotionFromTo) {
        return
      }
      setPromotionFromTo(null)
      const moveUci = promotionFromTo[0] + promotionFromTo[1] + piece
      makeMove(moveUci)
    },
    [promotionFromTo, setPromotionFromTo, makeMove],
  )

  // Determine current player for promotion overlay
  const currentPlayer = useMemo(() => {
    if (!controller.currentNode) return 'white'
    const chess = new Chess(controller.currentNode.fen)
    return chess.turn() === 'w' ? 'white' : 'black'
  }, [controller.currentNode])

  const analysisArrowBrushes = useMemo(
    () => ({
      playedMoveOutline: {
        key: 'playedMoveOutline',
        color: '#4A8FB3',
        opacity: 0.95,
        lineWidth: 11,
      },
      playedMoveCore: {
        key: 'playedMoveCore',
        color: '#FFFFFF',
        opacity: 0.98,
        lineWidth: 8,
      },
    }),
    [],
  )

  // After "See solution", the best move as an arrow on the mistake's
  // position (the board stays there).
  const learnSolutionShapes = useMemo<DrawShape[]>(() => {
    const { state } = controller.learnFromMistakes
    if (!state.isActive || !state.showSolution) return []
    if (controller.currentNode?.fen !== state.originalPosition) return []
    const bestMove =
      controller.learnFromMistakes.getCurrentInfo()?.mistake.bestMove
    if (!bestMove || bestMove.length < 4) return []
    return [
      {
        brush: 'green',
        orig: bestMove.slice(0, 2) as Key,
        dest: bestMove.slice(2, 4) as Key,
        modifiers: { lineWidth: 10 },
      },
    ]
  }, [controller.learnFromMistakes, controller.currentNode?.fen])

  const playedMoveShapes = useMemo<DrawShape[]>(() => {
    const playedMove = controller.currentNode?.mainChild?.move
    if (!playedMove || playedMove.length < 4) {
      return []
    }

    return [
      {
        brush: 'playedMoveOutline',
        orig: playedMove.slice(0, 2) as Key,
        dest: playedMove.slice(2, 4) as Key,
      },
      {
        brush: 'playedMoveCore',
        orig: playedMove.slice(0, 2) as Key,
        dest: playedMove.slice(2, 4) as Key,
      },
    ] as DrawShape[]
  }, [controller.currentNode?.mainChild?.move])

  const staggerOverlappingArrows = useCallback((shapes: DrawShape[]) => {
    const overlapGroups = new Map<string, number[]>()

    shapes.forEach((shape, index) => {
      const arrow = shape as DrawShape & { orig?: string; dest?: string }
      if (!arrow.orig || !arrow.dest) return

      const key = `${arrow.orig}-${arrow.dest}`
      const indices = overlapGroups.get(key) ?? []
      indices.push(index)
      overlapGroups.set(key, indices)
    })

    const layeredShapes = shapes.map((shape) => {
      const arrow = shape as DrawShape & {
        modifiers?: { [key: string]: unknown; lineWidth?: number }
      }

      return {
        ...arrow,
        modifiers: arrow.modifiers ? { ...arrow.modifiers } : undefined,
      } as DrawShape
    })

    overlapGroups.forEach((indices) => {
      if (indices.length < 2) return

      indices.forEach((shapeIndex, order) => {
        const shape = layeredShapes[shapeIndex] as DrawShape & {
          modifiers?: { [key: string]: unknown; lineWidth?: number }
        }

        const baseWidth =
          typeof shape.modifiers?.lineWidth === 'number'
            ? shape.modifiers.lineWidth
            : 8

        const expandedWidth = baseWidth + (indices.length - order - 1) * 1.25
        const adjustedWidth = Math.min(13.5, Math.max(2.5, expandedWidth))

        shape.modifiers = {
          ...(shape.modifiers || {}),
          lineWidth: adjustedWidth,
        }
      })
    })

    return layeredShapes
  }, [])

  const rawStockfishEvalBar = useMemo(() => {
    const stockfish = controller.moveEvaluation?.stockfish
    const sideToMove = controller.currentNode?.turn || 'w'

    if (!stockfish) {
      return {
        ...DEFAULT_STOCKFISH_EVAL_BAR,
        depth: 0,
      }
    }

    const mateIn = stockfish.mate_vec?.[stockfish.model_move]
    if (mateIn !== undefined) {
      // Stockfish mate sign is relative to side-to-move; map to white/black perspective for the bar.
      const matingColor =
        mateIn > 0 ? sideToMove : sideToMove === 'w' ? 'b' : 'w'
      const whitePerspectiveSign = matingColor === 'w' ? 1 : -1
      return {
        hasEval: true,
        pawns: whitePerspectiveSign * EVAL_BAR_RANGE,
        displayPawns: whitePerspectiveSign * EVAL_BAR_RANGE,
        label: `M${Math.abs(mateIn)}`,
        depth: stockfish.depth ?? 0,
      }
    }

    const cp =
      stockfish.model_optimal_cp ?? Object.values(stockfish.cp_vec)[0] ?? 0
    const rawPawns = cp / 100
    const clampedPawns = Math.max(
      -EVAL_BAR_RANGE,
      Math.min(EVAL_BAR_RANGE, rawPawns),
    )

    return {
      hasEval: true,
      pawns: clampedPawns,
      displayPawns: rawPawns,
      label: `${rawPawns > 0 ? '+' : ''}${rawPawns.toFixed(2)}`,
      depth: stockfish.depth ?? 0,
    }
  }, [controller.currentNode?.turn, controller.moveEvaluation?.stockfish])

  const [displayedStockfishEvalBar, setDisplayedStockfishEvalBar] = useState(
    DEFAULT_STOCKFISH_EVAL_BAR,
  )

  useIsomorphicLayoutEffect(() => {
    if (!rawStockfishEvalBar.hasEval || rawStockfishEvalBar.depth <= 10) {
      return
    }

    setDisplayedStockfishEvalBar({
      hasEval: true,
      pawns: rawStockfishEvalBar.pawns,
      displayPawns: rawStockfishEvalBar.displayPawns,
      label: rawStockfishEvalBar.label,
    })
  }, [rawStockfishEvalBar])

  const evalPositionPercent = useMemo(() => {
    if (humanBarsOnPage) {
      if (displayedStockfishEvalBar.label.startsWith('M')) {
        return displayedStockfishEvalBar.pawns > 0 ? 100 : 0
      }
      const [w, d] = engineChance(
        displayedStockfishEvalBar.displayPawns * SMALL_NET_TO_SF19,
        whiteRating,
        blackRating,
        humanBars.timeControl,
      )
      return (w + d / 2) * 100
    }
    const normalized =
      (displayedStockfishEvalBar.pawns + EVAL_BAR_RANGE) / (EVAL_BAR_RANGE * 2)
    return Math.max(0, Math.min(1, normalized)) * 100
  }, [
    blackRating,
    displayedStockfishEvalBar.displayPawns,
    displayedStockfishEvalBar.label,
    displayedStockfishEvalBar.pawns,
    humanBars.timeControl,
    humanBarsOnPage,
    whiteRating,
  ])

  const displayedStockfishEvalText = useMemo(() => {
    if (!displayedStockfishEvalBar.hasEval) {
      return '--'
    }

    if (displayedStockfishEvalBar.label.startsWith('M')) {
      return displayedStockfishEvalBar.label
    }

    const roundedPawns =
      Math.round(displayedStockfishEvalBar.displayPawns * 10) / 10
    const safePawns = Math.abs(roundedPawns) < 0.05 ? 0 : roundedPawns
    return `${safePawns > 0 ? '+' : ''}${safePawns.toFixed(1)}`
  }, [
    displayedStockfishEvalBar.displayPawns,
    displayedStockfishEvalBar.hasEval,
    displayedStockfishEvalBar.label,
  ])

  const currentTurnForBars: 'w' | 'b' = controller.currentNode?.turn || 'w'

  const isCurrentPositionCheckmateForBars = useMemo(() => {
    if (!controller.currentNode) return false
    try {
      const chess = new Chess(controller.currentNode.fen)
      return chess.inCheckmate()
    } catch {
      return false
    }
  }, [controller.currentNode])

  const isInFirst10PlyForBars = useMemo(() => {
    if (!controller.currentNode) return false
    return plyOf(controller.currentNode.fen) < ANY_POSITION_MIN_PLY
  }, [controller.currentNode])

  const rawMaiaWhiteWinBar = useMemo(() => {
    const stockfishEval = controller.moveEvaluation?.stockfish

    if (isCurrentPositionCheckmateForBars) {
      const percent = currentTurnForBars === 'w' ? 0 : 100
      return { hasValue: true, percent, label: `${percent.toFixed(1)}%` }
    }

    if (stockfishEval?.is_checkmate) {
      const percent = currentTurnForBars === 'w' ? 0 : 100
      return { hasValue: true, percent, label: `${percent.toFixed(1)}%` }
    }

    // Maia's chance that White wins, for these two players, their clocks and
    // this position. While it is on its way the bar keeps its last reading
    // rather than jumping to a number from another model.
    if (humanBarOnScreen) {
      const percent = Math.max(0, Math.min(100, humanBarOnScreen.W * 100))
      return {
        hasValue: true,
        percent,
        label: `${(Math.round(percent * 10) / 10).toFixed(1)}%`,
      }
    }
    if (humanBarExpected) return { hasValue: false, percent: 50, label: '--' }

    // Elsewhere, from move 6: the any-position bar at the picked rating (its
    // heads saw no earlier position), holding its last reading meanwhile.
    if (!isInFirst10PlyForBars) {
      if (anyPosition.bar) {
        const percent = Math.max(0, Math.min(100, anyPosition.bar.W * 100))
        return {
          hasValue: true,
          percent,
          label: `${(Math.round(percent * 10) / 10).toFixed(1)}%`,
        }
      }
      if (anyPosition.expected)
        return { hasValue: false, percent: 50, label: '--' }
    }

    if (
      stockfishEval?.model_move &&
      stockfishEval.mate_vec &&
      stockfishEval.mate_vec[stockfishEval.model_move] !== undefined
    ) {
      const mateValue = stockfishEval.mate_vec[stockfishEval.model_move]
      const deliveringColor =
        mateValue > 0
          ? currentTurnForBars
          : currentTurnForBars === 'w'
            ? 'b'
            : 'w'
      const percent = deliveringColor === 'w' ? 100 : 0
      return { hasValue: true, percent, label: `${percent.toFixed(1)}%` }
    }

    if (
      isInFirst10PlyForBars &&
      stockfishEval?.model_optimal_cp !== undefined
    ) {
      const percent = Math.max(
        0,
        Math.min(100, cpToWinrate(stockfishEval.model_optimal_cp) * 100),
      )
      return {
        hasValue: true,
        percent,
        label: `${(Math.round(percent * 10) / 10).toFixed(1)}%`,
      }
    }

    if (controller.moveEvaluation?.maia) {
      const percent = Math.max(
        0,
        Math.min(100, controller.moveEvaluation.maia.value * 100),
      )
      return {
        hasValue: true,
        percent,
        label: `${(Math.round(percent * 10) / 10).toFixed(1)}%`,
      }
    }

    return { hasValue: false, percent: 50, label: '--' }
  }, [
    anyPosition.bar,
    anyPosition.expected,
    controller.moveEvaluation?.maia,
    controller.moveEvaluation?.stockfish,
    currentTurnForBars,
    humanBarExpected,
    humanBarOnScreen,
    isCurrentPositionCheckmateForBars,
    isInFirst10PlyForBars,
  ])

  const [displayedMaiaWhiteWinBar, setDisplayedMaiaWhiteWinBar] =
    useState(rawMaiaWhiteWinBar)

  useIsomorphicLayoutEffect(() => {
    if (!rawMaiaWhiteWinBar.hasValue) {
      return
    }

    setDisplayedMaiaWhiteWinBar(rawMaiaWhiteWinBar)
  }, [rawMaiaWhiteWinBar])

  const maiaWhiteWinPositionPercent = useMemo(
    () => Math.max(0, Math.min(100, displayedMaiaWhiteWinBar.percent)),
    [displayedMaiaWhiteWinBar.percent],
  )
  const renderedMaiaWhiteWinBar = useMemo(
    () =>
      analysisEnabled
        ? displayedMaiaWhiteWinBar
        : { hasValue: false, percent: 50, label: '--' },
    [analysisEnabled, displayedMaiaWhiteWinBar],
  )
  const maiaWhiteWinBarPositionTargetPercent = analysisEnabled
    ? maiaWhiteWinPositionPercent
    : 50

  const smoothedMaiaWhiteWinPosition = useSpring(50, {
    stiffness: 520,
    damping: 42,
    mass: 0.25,
  })
  const smoothedMaiaWhiteWinVerticalPositionLabel = useTransform(
    smoothedMaiaWhiteWinPosition,
    (value) => `${100 - value}%`,
  )

  useIsomorphicLayoutEffect(() => {
    smoothedMaiaWhiteWinPosition.set(maiaWhiteWinBarPositionTargetPercent)
  }, [maiaWhiteWinBarPositionTargetPercent, smoothedMaiaWhiteWinPosition])

  const desktopMaiaBubbleReservePx = useMemo(
    () => (width >= 1360 ? 62 : 52),
    [width],
  )

  const desktopEvalBubbleReservePx = useMemo(
    () => (width >= 1360 ? 56 : 48),
    [width],
  )

  const desktopEvalGutterWidthPx = useMemo(
    () => desktopEvalBubbleReservePx + 6,
    [desktopEvalBubbleReservePx],
  )
  const desktopMaiaGutterWidthPx = useMemo(
    () => desktopMaiaBubbleReservePx + 6,
    [desktopMaiaBubbleReservePx],
  )
  const desktopColumnTargetHeightCss = '85vh'
  const desktopBoardBaselineSizeCss = 'min(42vw, 72vh)'
  const desktopBoardWidthCapVw = useMemo(() => {
    if (width >= 1536) return 48
    if (width >= 1280) return 46
    return 42
  }, [width])
  const desktopBoardHeightCapPx = useMemo(() => {
    if (height <= 0) return null

    const targetColumnHeightPx = height * 0.85
    const extraGapPx = 4 // gap-1 between the top text strip and the board row
    const measuredNonBoardHeightPx =
      desktopMiddleMeasuredHeights.boardHeaderStripPx +
      (gameGraphOnPage
        ? GAME_GRAPH_SECTION_PX
        : desktopMiddleMeasuredHeights.blunderMeterSectionPx) +
      extraGapPx

    return Math.max(
      320,
      Math.floor(targetColumnHeightPx - measuredNonBoardHeightPx),
    )
  }, [desktopMiddleMeasuredHeights, height, gameGraphOnPage])
  const desktopBoardSizeCss = useMemo(() => {
    const heightCapCss =
      desktopBoardHeightCapPx !== null ? `${desktopBoardHeightCapPx}px` : '72vh'
    const expandedTargetCss = `min(${desktopBoardWidthCapVw}vw, ${heightCapCss})`

    // Never shrink below the prior desktop sizing behavior; only grow when extra room exists.
    return `max(${desktopBoardBaselineSizeCss}, ${expandedTargetCss})`
  }, [
    desktopBoardBaselineSizeCss,
    desktopBoardHeightCapPx,
    desktopBoardWidthCapVw,
  ])
  const desktopBoardMinSizeCss = useMemo(
    () => `calc(max(24rem, ${desktopBoardSizeCss}))`,
    [desktopBoardSizeCss],
  )
  const desktopConfigPanelHeightCss = '9.5rem'
  const desktopSidebarContentHeightCss = `calc(${desktopColumnTargetHeightCss} - ${desktopConfigPanelHeightCss} - 0.75rem)`
  const desktopBarChromeSize: 'compact' | 'expanded' =
    width >= 1360 ? 'expanded' : 'compact'
  const desktopCompactBlunderMaiaHeaderLabel = useMemo(() => {
    const ratingLevel =
      controller.currentMaiaModel?.replace('maia_kdd_', '') || '----'
    return `Maia %\n@ ${ratingLevel}`
  }, [controller.currentMaiaModel])
  const [desktopLeftPanelTab, setDesktopLeftPanelTab] = useState<
    (typeof ANALYSIS_LEFT_PANEL_TABS)[number]['id']
  >(ANALYSIS_LEFT_PANEL_TABS[0].id)
  const [showGameListMobile, setShowGameListMobile] = useState(false)

  // The site's Analysis menu opens one of the game lists (or the box for
  // pasting a PGN or FEN) with an event here, or from another page through
  // session storage.
  const [gameListRequest, setGameListRequest] = useState<{
    list: AnalysisGameListName
    nonce: number
  } | null>(null)
  useEffect(() => {
    const open = (request: AnalysisMenuRequest) => {
      if (request === 'import') {
        setShowCustomModal(true)
        return
      }
      setGameListRequest({ list: request, nonce: Date.now() })
      if (useMobileStyleAnalysisLayout) {
        setShowGameListMobile(true)
      } else {
        setDesktopLeftPanelTab('select-game')
      }
    }
    const onRequest = (event: Event) => {
      const request = (event as CustomEvent<unknown>).detail
      if (isAnalysisMenuRequest(request)) open(request)
    }
    window.addEventListener(OPEN_ANALYSIS_LIST_EVENT, onRequest)

    let pending: string | null = null
    try {
      pending = sessionStorage.getItem(OPEN_ANALYSIS_LIST_KEY)
      if (pending) sessionStorage.removeItem(OPEN_ANALYSIS_LIST_KEY)
    } catch {
      // Storage can be blocked; the menu still works on this page.
    }
    if (isAnalysisMenuRequest(pending)) open(pending)

    return () => window.removeEventListener(OPEN_ANALYSIS_LIST_EVENT, onRequest)
  }, [useMobileStyleAnalysisLayout])
  const showDesktopMovesAfterNavigation = useCallback(() => {
    if (desktopLeftPanelTab !== 'select-game') return

    setDesktopLeftPanelTab('moves')
    setDesktopMoveListScrollResetSignal((prev) => prev + 1)
  }, [desktopLeftPanelTab])

  useEffect(() => {
    if (useMobileStyleAnalysisLayout || desktopLeftPanelTab !== 'select-game') {
      return
    }

    const keyboardNavigationDisabled =
      controller.gameAnalysis.progress.isAnalyzing ||
      controller.learnFromMistakes.state.isActive

    if (keyboardNavigationDisabled) return

    const handleDesktopSelectGamePaging = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement ||
          target.isContentEditable)
      ) {
        return
      }

      if (event.key === 'ArrowLeft' && controller.currentNode?.parent) {
        event.preventDefault()
        event.stopPropagation()
        controller.goToPreviousNode()
        showDesktopMovesAfterNavigation()
        return
      }

      if (event.key === 'ArrowRight' && controller.currentNode?.mainChild) {
        event.preventDefault()
        event.stopPropagation()
        controller.goToNextNode()
        showDesktopMovesAfterNavigation()
      }
    }

    window.addEventListener('keydown', handleDesktopSelectGamePaging, true)
    return () =>
      window.removeEventListener('keydown', handleDesktopSelectGamePaging, true)
  }, [
    controller.currentNode,
    controller.gameAnalysis.progress.isAnalyzing,
    controller.goToNextNode,
    controller.goToPreviousNode,
    controller.learnFromMistakes.state.isActive,
    desktopLeftPanelTab,
    showDesktopMovesAfterNavigation,
    useMobileStyleAnalysisLayout,
  ])

  // Wheel over the board steps through the moves, like the arrow keys (and
  // like Lichess). Off whenever the arrow keys are: in Learn from mistakes,
  // which locks navigation, and while "Analyze entire game" walks the board
  // through the game itself; and while the promotion picker is open.
  const wheelNavigationDisabled =
    controller.learnFromMistakes.state.isActive ||
    controller.gameAnalysis.progress.isAnalyzing ||
    !!promotionFromTo
  const handleWheelNext = useCallback(() => {
    if (!controller.currentNode?.mainChild) return
    controller.goToNextNode()
    if (!useMobileStyleAnalysisLayout) showDesktopMovesAfterNavigation()
  }, [
    controller.currentNode,
    controller.goToNextNode,
    showDesktopMovesAfterNavigation,
    useMobileStyleAnalysisLayout,
  ])
  const handleWheelPrevious = useCallback(() => {
    if (!controller.currentNode?.parent) return
    controller.goToPreviousNode()
    if (!useMobileStyleAnalysisLayout) showDesktopMovesAfterNavigation()
  }, [
    controller.currentNode,
    controller.goToPreviousNode,
    showDesktopMovesAfterNavigation,
    useMobileStyleAnalysisLayout,
  ])
  const boardWheelRef = useBoardWheelNavigation<HTMLDivElement>({
    onNext: handleWheelNext,
    onPrevious: handleWheelPrevious,
    disabled: wheelNavigationDisabled,
  })

  const smoothedEvalPosition = useSpring(50, {
    stiffness: 520,
    damping: 42,
    mass: 0.25,
  })
  const smoothedEvalVerticalPositionLabel = useTransform(
    smoothedEvalPosition,
    (value) => `${100 - value}%`,
  )
  const renderedStockfishEvalBar = useMemo(
    () =>
      analysisEnabled
        ? displayedStockfishEvalBar
        : {
            hasEval: false,
            pawns: 0,
            displayPawns: 0,
            label: '--',
          },
    [analysisEnabled, displayedStockfishEvalBar],
  )
  const renderedStockfishEvalText = analysisEnabled
    ? displayedStockfishEvalText
    : '--'
  const evalBarPositionTargetPercent = analysisEnabled
    ? evalPositionPercent
    : 50

  useIsomorphicLayoutEffect(() => {
    smoothedEvalPosition.set(evalBarPositionTargetPercent)
  }, [evalBarPositionTargetPercent, smoothedEvalPosition])

  const NestedGameInfo = () => (
    <div className="flex w-full flex-col">
      <div className="hidden md:block">
        {[analyzedGame.whitePlayer, analyzedGame.blackPlayer].map(
          (player, index) => (
            <div
              key={index}
              className="flex items-center justify-between gap-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                <div
                  className={`h-2 w-2 shrink-0 rounded-full ${index === 0 ? 'bg-white' : 'border-[0.5px] bg-black'}`}
                />
                <div className="flex min-w-0 items-center gap-1">
                  <p className="truncate text-sm" title={player.name}>
                    {formatAnalysisPlayerName(
                      player.name,
                      index === 0 ? 'white' : 'black',
                      analyzedGame.type,
                    )}
                  </p>
                  <span className="shrink-0 text-xs">
                    {player.rating ? <>({player.rating})</> : null}
                  </span>
                </div>
              </div>
              {/* Nothing for a game without a result (still going). */}
              {!analyzedGame.termination?.winner ? null : analyzedGame
                  .termination.winner === (index == 0 ? 'white' : 'black') ? (
                <p className="text-xs text-engine-3">1</p>
              ) : analyzedGame.termination.winner !== 'none' ? (
                <p className="text-xs text-human-3">0</p>
              ) : (
                <p className="text-xs text-secondary">½</p>
              )}
            </div>
          ),
        )}
        {/* When the game was played (a custom game: imported), if known. */}
        <TimeAgo
          time={analyzedGame.createdAt}
          end={analyzedGame.endedAt}
          prefix={analyzedGame.type === 'custom' ? 'Imported ' : 'Played '}
          className="mt-0.5 block text-xs text-secondary"
        />
      </div>
      {/* Phones: one line, each name cut short rather than wrapped, and the
          result between them only if the game has one. */}
      <div className="flex w-full items-center gap-2 text-xs md:hidden">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <span className="inline-flex w-4 shrink-0 items-center justify-center">
            <div className="h-2 w-2 rounded-full bg-white" />
          </span>
          <span className="truncate font-medium">
            {formatAnalysisPlayerName(
              analyzedGame.whitePlayer.name,
              'white',
              analyzedGame.type,
            )}
          </span>
          {analyzedGame.whitePlayer.rating && (
            <span className="shrink-0 text-primary/60">
              ({analyzedGame.whitePlayer.rating})
            </span>
          )}
        </div>
        {analyzedGame.termination?.winner && (
          <span className="shrink-0 font-medium text-primary/70">
            {analyzedGame.termination.winner === 'white'
              ? '1-0'
              : analyzedGame.termination.winner === 'black'
                ? '0-1'
                : '½-½'}
          </span>
        )}
        <TimeAgo
          time={analyzedGame.createdAt}
          end={analyzedGame.endedAt}
          format="compact"
          className="shrink-0 text-primary/50"
        />
        <div className="flex min-w-0 flex-1 items-center justify-end gap-1">
          <span className="inline-flex w-4 shrink-0 items-center justify-center">
            <div className="h-2 w-2 rounded-full border-[0.5px] bg-black" />
          </span>
          <span className="truncate font-medium">
            {formatAnalysisPlayerName(
              analyzedGame.blackPlayer.name,
              'black',
              analyzedGame.type,
            )}
          </span>
          {analyzedGame.blackPlayer.rating && (
            <span className="shrink-0 text-primary/60">
              ({analyzedGame.blackPlayer.rating})
            </span>
          )}
        </div>
      </div>
    </div>
  )

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        duration: 0.2,
        staggerChildren: 0.05,
      },
    },
  }

  const itemVariants = {
    hidden: {
      opacity: 0,
      y: 4,
    },
    visible: {
      opacity: 1,
      y: 0,
      transition: {
        duration: 0.25,
        ease: [0.25, 0.46, 0.45, 0.94],
        type: 'tween',
      },
    },
    exit: {
      opacity: 0,
      y: -4,
      transition: {
        duration: 0.2,
        ease: [0.25, 0.46, 0.45, 0.94],
        type: 'tween',
      },
    },
  }

  // initial={false}: no fade-in when the game replaces the shell, which
  // already shows the panels and board.
  const desktopLayout = (
    <motion.div
      className="flex h-full w-full flex-col items-center py-4 2xl:items-end"
      variants={containerVariants}
      initial={false}
      animate="visible"
      exit="exit"
      style={{ willChange: 'transform, opacity' }}
    >
      <div className="flex h-full w-[92%] flex-row gap-4 xl:w-[94%] xl:gap-5 2xl:w-[97%]">
        <motion.div
          id="navigation"
          className="desktop-left-column-container flex min-h-0 flex-col gap-2"
          variants={itemVariants}
          style={{ willChange: 'transform, opacity' }}
        >
          <div className="w-full overflow-hidden rounded-md border border-glass-border bg-glass backdrop-blur-md">
            {/* Game info header */}
            <GameInfo
              title="Analysis"
              icon="bar_chart"
              type="analysis"
              embedded
            >
              <NestedGameInfo />
            </GameInfo>
          </div>
          {showHumanBarPanel ? (
            <div className="w-full shrink-0 overflow-hidden rounded-md border border-glass-border bg-glass backdrop-blur-md">
              <HumanBarPanel
                state={humanBars}
                onSelectPly={selectHumanBarPly}
                onHide={() => setShowHumanBars(false)}
                lockedMessage={humanBarLockedMessage}
              />
            </div>
          ) : null}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-glass-border bg-glass backdrop-blur-md">
            <UnderlineTabs
              tabs={ANALYSIS_LEFT_PANEL_TABS}
              selected={desktopLeftPanelTab}
              onSelect={setDesktopLeftPanelTab}
              layoutId="analysisDesktopLeftPanelTab"
              tabClassName="outline-none focus:outline-none focus-visible:outline-none"
            />
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="relative min-h-0 flex-1 overflow-hidden">
                <div
                  aria-hidden={desktopLeftPanelTab !== 'moves'}
                  className={`absolute inset-0 flex h-full flex-col transition-opacity duration-150 ${
                    desktopLeftPanelTab === 'moves'
                      ? 'visible opacity-100'
                      : 'pointer-events-none invisible opacity-0'
                  }`}
                >
                  <MovesContainer
                    game={analyzedGame}
                    termination={analyzedGame.termination}
                    showAnnotations={true}
                    markOf={marksOnPage ? markOfMove : undefined}
                    disableKeyboardNavigation={
                      controller.gameAnalysis.progress.isAnalyzing ||
                      controller.learnFromMistakes.state.isActive
                    }
                    disableMoveClicking={
                      controller.learnFromMistakes.state.isActive
                    }
                    scrollToTopSignal={desktopMoveListScrollResetSignal}
                    embedded
                    heightClass="h-40"
                  />
                </div>
                <div
                  aria-hidden={desktopLeftPanelTab !== 'select-game'}
                  className={`absolute inset-0 flex min-h-0 flex-col transition-opacity duration-150 ${
                    desktopLeftPanelTab === 'select-game'
                      ? 'visible opacity-100'
                      : 'pointer-events-none invisible opacity-0'
                  }`}
                >
                  <AnalysisGameList
                    currentId={currentId}
                    loadNewWorldChampionshipGame={(newId, setCurrentMove) =>
                      getAndSetTournamentGame(newId, setCurrentMove)
                    }
                    loadNewLichessGame={(id, pgn, setCurrentMove) =>
                      getAndSetLichessGame(id, pgn, setCurrentMove)
                    }
                    loadNewMaiaGame={(id, type, setCurrentMove) =>
                      getAndSetUserGame(id, type, setCurrentMove)
                    }
                    onCustomAnalysis={() => setShowCustomModal(true)}
                    refreshTrigger={refreshTrigger}
                    requestedList={gameListRequest}
                    embedded
                  />
                </div>
              </div>
              <BoardController
                gameTree={controller.gameTree}
                orientation={controller.orientation}
                setOrientation={controller.setOrientation}
                currentNode={controller.currentNode}
                plyCount={controller.plyCount}
                goToNode={controller.goToNode}
                goToNextNode={controller.goToNextNode}
                goToPreviousNode={controller.goToPreviousNode}
                goToRootNode={controller.goToRootNode}
                disableKeyboardNavigation={
                  controller.gameAnalysis.progress.isAnalyzing ||
                  controller.learnFromMistakes.state.isActive
                }
                disableNavigation={controller.learnFromMistakes.state.isActive}
                onNavigate={showDesktopMovesAfterNavigation}
                embedded
              />
            </div>
          </div>
        </motion.div>
        <motion.div
          className="desktop-middle-column-container flex flex-col gap-3"
          variants={itemVariants}
          style={{
            willChange: 'transform, opacity',
            width: desktopBoardSizeCss,
            minWidth: desktopBoardMinSizeCss,
            height: desktopColumnTargetHeightCss,
          }}
        >
          <div className="flex h-full w-full flex-col overflow-visible">
            <div
              className="desktop-board-container relative flex shrink-0"
              style={{
                width: desktopBoardSizeCss,
                minWidth: desktopBoardMinSizeCss,
                height: 'auto',
                minHeight: 0,
              }}
            >
              <div className="flex w-full flex-col gap-1">
                <div
                  ref={desktopBoardHeaderStripRef}
                  className="grid w-full items-center gap-1.5 py-1.5 pr-1"
                  style={{
                    gridTemplateColumns: `${desktopMaiaGutterWidthPx}px minmax(0,1fr) ${desktopEvalGutterWidthPx}px`,
                  }}
                >
                  <div className="pointer-events-none relative flex justify-center">
                    <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-semibold leading-none text-human-2">
                      White Win %
                    </span>
                  </div>
                  <div className="pointer-events-none relative flex min-w-0 items-center justify-center">
                    <div className="absolute left-[12%] top-1/2 -translate-y-1/2">
                      <MaterialBalance
                        fen={controller.currentNode?.fen}
                        color="white"
                        className="whitespace-nowrap"
                        iconClassName="!text-[18px]"
                        textClassName="text-[14px] text-white/90"
                      />
                    </div>
                    <AnalysisArrowLegend
                      labelMode="short"
                      className="gap-x-3 text-[10px]"
                      hidePlayed={humanBarsOnPage}
                    />
                    <div className="absolute right-[12%] top-1/2 -translate-y-1/2">
                      <MaterialBalance
                        fen={controller.currentNode?.fen}
                        color="black"
                        className="whitespace-nowrap"
                        iconClassName="!text-[18px]"
                        textClassName="text-[14px] text-white/90"
                      />
                    </div>
                  </div>
                  <div className="pointer-events-none flex justify-center">
                    <span className="text-[10px] font-semibold leading-none text-engine-2">
                      SF Eval
                    </span>
                  </div>
                </div>
                <div
                  className="grid w-full items-stretch gap-1.5 pr-1"
                  style={{
                    gridTemplateColumns: `${desktopMaiaGutterWidthPx}px minmax(0,1fr) ${desktopEvalGutterWidthPx}px`,
                  }}
                >
                  <div className="pointer-events-none flex justify-center py-1">
                    <AnalysisMaiaWinrateBar
                      hasValue={renderedMaiaWhiteWinBar.hasValue}
                      displayText={renderedMaiaWhiteWinBar.label}
                      labelPositionTop={
                        smoothedMaiaWhiteWinVerticalPositionLabel
                      }
                      disabled={!analysisEnabled}
                      desktopSize={desktopBarChromeSize}
                    />
                  </div>
                  <div
                    ref={boardWheelRef}
                    className="relative flex aspect-square w-full"
                  >
                    <GameBoard
                      game={analyzedGame}
                      availableMoves={
                        controller.learnFromMistakes.state.isActive &&
                        analysisEnabled
                          ? new Map() // Empty moves when puzzle is solved
                          : controller.availableMoves
                      }
                      setCurrentSquare={setCurrentSquare}
                      shapes={(() => {
                        // Two arrows are enough next to the move list.
                        const baseShapes = humanBarsOnPage
                          ? []
                          : [...playedMoveShapes]

                        // Add analysis arrows only when analysis is enabled
                        if (analysisEnabled) {
                          baseShapes.push(...controller.arrows)
                        }

                        // Add mistake arrow during learn mode when analysis is disabled
                        if (
                          controller.learnFromMistakes.state.isActive &&
                          !analysisEnabled
                        ) {
                          const currentInfo =
                            controller.learnFromMistakes.getCurrentInfo()
                          if (currentInfo) {
                            const mistake = currentInfo.mistake
                            baseShapes.push({
                              brush: 'paleGrey',
                              orig: mistake.playedMove.slice(0, 2) as Key,
                              dest: mistake.playedMove.slice(2, 4) as Key,
                              modifiers: { lineWidth: 8 },
                            })
                          }
                        }

                        baseShapes.push(...learnSolutionShapes)

                        // Add hover arrow if present
                        if (hoverArrow) {
                          baseShapes.push(hoverArrow)
                        }

                        return staggerOverlappingArrows(baseShapes)
                      })()}
                      currentNode={controller.currentNode as GameNode}
                      orientation={controller.orientation}
                      onPlayerMakeMove={onPlayerMakeMove}
                      goToNode={controller.goToNode}
                      gameTree={analyzedGame.tree}
                      destinationBadges={destinationBadges}
                      brushes={analysisArrowBrushes as unknown as DrawBrushes}
                    />
                    {promotionFromTo ? (
                      <PromotionOverlay
                        player={currentPlayer}
                        file={promotionFromTo[1].slice(0, 1)}
                        onPlayerSelectPromotion={onPlayerSelectPromotion}
                      />
                    ) : null}
                  </div>
                  <div className="pointer-events-none flex justify-center py-1">
                    <AnalysisStockfishEvalBar
                      percentScale={humanBarsOnPage}
                      hasEval={renderedStockfishEvalBar.hasEval}
                      displayText={renderedStockfishEvalText}
                      labelPositionTop={smoothedEvalVerticalPositionLabel}
                      disabled={!analysisEnabled}
                      variant="desktop"
                      desktopSize={desktopBarChromeSize}
                    />
                  </div>
                </div>
              </div>
            </div>
            <div
              ref={gameGraphOnPage ? undefined : desktopBlunderMeterSectionRef}
              className={
                gameGraphOnPage
                  ? 'flex min-h-0 flex-1 flex-col gap-2 pt-3'
                  : 'shrink-0 pt-3'
              }
            >
              <AnalysisCompactBlunderMeter
                marks={marksOnPage}
                variant="desktop"
                hideMoves={gameGraphOnPage}
                data={compactBlunderMeterData}
                colorSanMapping={controller.colorSanMapping}
                playedMove={
                  controller.currentNode?.mainChild?.move ?? undefined
                }
                maiaHeaderLabel={desktopCompactBlunderMaiaHeaderLabel}
                hover={analysisEnabled ? hover : mockHover}
                makeMove={analysisEnabled ? makeMove : mockMakeMove}
              />
              {gameGraphOnPage ? (
                <div className="min-h-0 flex-1 overflow-hidden rounded-md border border-glass-border bg-glass">
                  {/* It would give the game away while analysis is hidden. */}
                  {analysisEnabled &&
                  !controller.learnFromMistakes.state.isActive ? (
                    <GameGraph
                      bars={humanBars.bars}
                      mainline={humanBars.mainline}
                      ply={humanBars.ply}
                      usual={usualRiskIn5}
                      onSelectPly={selectHumanBarPly}
                      markAt={markAt}
                      engineAt={engineBarAt}
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </motion.div>
        <AnalysisSidebar
          hover={hover}
          makeMove={makeMove}
          controller={controller}
          setHoverArrow={setHoverArrow}
          analysisEnabled={analysisEnabled}
          handleToggleAnalysis={handleToggleAnalysis}
          hideDetailedBlunderMeter={true}
          desktopContentHeightCss={desktopSidebarContentHeightCss}
          tablebase={tablebase}
          overviewShare={
            humanBarsOnPage ? (height < 850 ? 0.6 : 0.56) : undefined
          }
          containerStyle={{
            width: 'clamp(23rem, 27vw, 26rem)',
            minWidth: '23rem',
            flexBasis: 'clamp(23rem, 27vw, 26rem)',
          }}
          footerContent={
            <div
              className="flex h-full min-h-0 flex-col overflow-hidden"
              style={{ height: desktopConfigPanelHeightCss }}
            >
              <ConfigurableScreens
                currentMaiaModel={controller.currentMaiaModel}
                setCurrentMaiaModel={controller.setCurrentMaiaModel}
                showTopMoveBadges={controller.showTopMoveBadges}
                setShowTopMoveBadges={controller.setShowTopMoveBadges}
                stockfishDepth={controller.stockfishDepth}
                setStockfishDepth={controller.setStockfishDepth}
                stockfishEnabled={controller.stockfishEnabled}
                setStockfishEnabled={controller.setStockfishEnabled}
                launchContinue={launchContinue}
                MAIA_MODELS={MAIA_MODELS}
                game={analyzedGame}
                currentNode={controller.currentNode as GameNode}
                onAnalyzeEntireGame={handleAnalyzeEntireGame}
                onLearnFromMistakes={handleLearnFromMistakes}
                isAnalysisInProgress={
                  controller.gameAnalysis.progress.isAnalyzing
                }
                isLearnFromMistakesActive={
                  controller.learnFromMistakes.state.isActive
                }
                autoSave={autoSave}
                learnFromMistakesState={controller.learnFromMistakes.state}
                learnFromMistakesCurrentInfo={controller.learnFromMistakes.getCurrentInfo()}
                onShowSolution={handleShowSolution}
                onNextMistake={handleNextMistake}
                onStopLearnFromMistakes={handleStopLearnFromMistakes}
                onSelectPlayer={handleSelectPlayer}
                lastMoveResult={lastMoveResult}
                showHumanBars={humanBars.available ? showHumanBars : undefined}
                setShowHumanBars={
                  humanBars.available ? setShowHumanBars : undefined
                }
              />
            </div>
          }
          itemVariants={itemVariants}
        />
      </div>
    </motion.div>
  )

  const mobileLayout = (
    <motion.div
      variants={containerVariants}
      initial={false}
      animate="visible"
      exit="exit"
      style={{ willChange: 'transform, opacity' }}
    >
      <div className="flex h-full flex-1 flex-col justify-center gap-1">
        {showGameListMobile ? (
          <div className="flex w-full flex-col items-start justify-start">
            <div className="flex w-full flex-col items-start justify-start overflow-hidden p-3">
              <div className="flex w-full items-center justify-between">
                <div className="flex items-center justify-start gap-1.5">
                  <span className="material-symbols-outlined text-xl">
                    format_list_bulleted
                  </span>
                  <h2 className="text-xl font-semibold">Switch Game</h2>
                </div>
                <button
                  className="flex items-center gap-1 rounded bg-glass-strong px-2 py-1 text-sm duration-200 hover:bg-glass-stronger"
                  onClick={() => setShowGameListMobile(false)}
                >
                  <span className="material-symbols-outlined text-sm">
                    arrow_back
                  </span>
                  <span>Back to Analysis</span>
                </button>
              </div>
              <p className="mt-1 text-sm text-secondary">
                Select a game to analyze
              </p>
            </div>
            <div className="flex h-[calc(100vh-10rem)] w-full flex-col overflow-hidden bg-backdrop/30">
              <AnalysisGameList
                currentId={currentId}
                loadNewWorldChampionshipGame={(newId, setCurrentMove) =>
                  loadGameAndCloseList(
                    getAndSetTournamentGame(newId, setCurrentMove),
                  )
                }
                loadNewLichessGame={(id, pgn, setCurrentMove) =>
                  loadGameAndCloseList(
                    getAndSetLichessGame(id, pgn, setCurrentMove),
                  )
                }
                loadNewMaiaGame={(id, type, setCurrentMove) =>
                  loadGameAndCloseList(
                    getAndSetUserGame(id, type, setCurrentMove),
                  )
                }
                onCustomAnalysis={() => {
                  setShowCustomModal(true)
                  setShowGameListMobile(false)
                }}
                onGameSelected={() => setShowGameListMobile(false)}
                refreshTrigger={refreshTrigger}
                requestedList={gameListRequest}
              />
            </div>
          </div>
        ) : (
          <motion.div
            className="flex w-full flex-col items-start justify-start"
            variants={itemVariants}
            style={{ willChange: 'transform, opacity' }}
          >
            <GameInfo
              title="Analysis"
              icon="bar_chart"
              type="analysis"
              currentMaiaModel={controller.currentMaiaModel}
              setCurrentMaiaModel={controller.setCurrentMaiaModel}
              MAIA_MODELS={MAIA_MODELS}
              onGameListClick={() => setShowGameListMobile(true)}
              showGameListButton={true}
              mobileActions={
                <button
                  type="button"
                  onClick={handleToggleAnalysis}
                  className={`flex items-center gap-1 rounded bg-human-4/30 px-2 py-1 text-xxs text-human-2 duration-200 hover:bg-human-4/50 md:hidden md:text-sm ${
                    analysisEnabled ? 'text-human-2' : 'text-white/80'
                  }`}
                  aria-pressed={analysisEnabled}
                >
                  <span className="material-symbols-outlined text-xxs md:text-sm">
                    {analysisEnabled ? 'visibility_off' : 'visibility'}
                  </span>
                  <span>{analysisEnabled ? 'Hide' : 'Show'}</span>
                </button>
              }
            >
              <NestedGameInfo />
            </GameInfo>
            <div className="flex w-full flex-col items-center px-3">
              <div className="pointer-events-none mb-0.5 grid h-5 w-full max-w-[560px] grid-cols-[30px_minmax(0,1fr)_30px] items-center gap-3">
                <div className="flex justify-center">
                  <span className="translate-y-px whitespace-nowrap text-[8px] font-extrabold leading-none text-human-2">
                    Maia %
                  </span>
                </div>
                <div className="relative flex min-w-0 items-center justify-center">
                  <div className="absolute left-[10%] top-1/2 -translate-y-1/2">
                    <MaterialBalance
                      fen={controller.currentNode?.fen}
                      color="white"
                      className="whitespace-nowrap"
                      iconClassName="!text-[13px]"
                      textClassName="text-[11px] text-primary/80"
                    />
                  </div>
                  <AnalysisArrowLegend
                    labelMode="short"
                    className="translate-y-px justify-center gap-x-3 self-center text-[8px] font-semibold"
                  />
                  <div className="absolute right-[10%] top-1/2 -translate-y-1/2">
                    <MaterialBalance
                      fen={controller.currentNode?.fen}
                      color="black"
                      className="whitespace-nowrap"
                      iconClassName="!text-[13px]"
                      textClassName="text-[11px] text-primary/80"
                    />
                  </div>
                </div>
                <div className="flex justify-center">
                  <span className="translate-y-px whitespace-nowrap text-[8px] font-extrabold leading-none text-engine-2">
                    SF Eval
                  </span>
                </div>
              </div>
              <div className="grid w-full max-w-[560px] grid-cols-[30px_minmax(0,1fr)_30px] items-stretch gap-3">
                <div className="pointer-events-none flex min-h-0 min-w-0 justify-center self-stretch">
                  <AnalysisMaiaWinrateBar
                    hasValue={renderedMaiaWhiteWinBar.hasValue}
                    displayText={
                      renderedMaiaWhiteWinBar.hasValue
                        ? `${Math.round(renderedMaiaWhiteWinBar.percent)}%`
                        : '--'
                    }
                    labelPositionTop={smoothedMaiaWhiteWinVerticalPositionLabel}
                    disabled={!analysisEnabled}
                    variant="mobile"
                  />
                </div>
                <div
                  id="analysis"
                  ref={boardWheelRef}
                  className="relative flex aspect-square w-full"
                >
                  <GameBoard
                    game={analyzedGame}
                    availableMoves={
                      controller.learnFromMistakes.state.isActive &&
                      analysisEnabled
                        ? new Map()
                        : controller.availableMoves
                    }
                    setCurrentSquare={setCurrentSquare}
                    shapes={(() => {
                      const baseShapes = [...playedMoveShapes]

                      if (analysisEnabled) {
                        baseShapes.push(...controller.arrows)
                      }

                      if (
                        controller.learnFromMistakes.state.isActive &&
                        !analysisEnabled
                      ) {
                        const currentInfo =
                          controller.learnFromMistakes.getCurrentInfo()
                        if (currentInfo) {
                          const mistake = currentInfo.mistake
                          baseShapes.push({
                            brush: 'paleGrey',
                            orig: mistake.playedMove.slice(0, 2) as Key,
                            dest: mistake.playedMove.slice(2, 4) as Key,
                            modifiers: { lineWidth: 8 },
                          })
                        }
                      }

                      baseShapes.push(...learnSolutionShapes)

                      if (hoverArrow) {
                        baseShapes.push(hoverArrow)
                      }

                      return staggerOverlappingArrows(baseShapes)
                    })()}
                    currentNode={controller.currentNode as GameNode}
                    orientation={controller.orientation}
                    onPlayerMakeMove={onPlayerMakeMove}
                    goToNode={controller.goToNode}
                    gameTree={analyzedGame.tree}
                    destinationBadges={destinationBadges}
                    brushes={analysisArrowBrushes as unknown as DrawBrushes}
                  />
                  {promotionFromTo ? (
                    <PromotionOverlay
                      player={currentPlayer}
                      file={promotionFromTo[1].slice(0, 1)}
                      onPlayerSelectPromotion={onPlayerSelectPromotion}
                    />
                  ) : null}
                </div>
                <div className="pointer-events-none flex min-h-0 min-w-0 justify-center self-stretch">
                  <AnalysisStockfishEvalBar
                    percentScale={humanBarsOnPage}
                    hasEval={renderedStockfishEvalBar.hasEval}
                    displayText={renderedStockfishEvalText}
                    labelPositionTop={smoothedEvalVerticalPositionLabel}
                    disabled={!analysisEnabled}
                    variant="mobile"
                  />
                </div>
              </div>
              <AnalysisCompactBlunderMeter
                marks={marksOnPage}
                className="mb-1.5 mt-3 w-full max-w-[560px]"
                data={compactBlunderMeterData}
                colorSanMapping={controller.colorSanMapping}
                playedMove={
                  controller.currentNode?.mainChild?.move ?? undefined
                }
                hover={analysisEnabled ? hover : mockHover}
                makeMove={analysisEnabled ? makeMove : mockMakeMove}
              />
            </div>
            <div className="flex w-full flex-col gap-0">
              <div className="w-full !flex-grow-0">
                <BoardController
                  embedded
                  gameTree={controller.gameTree}
                  orientation={controller.orientation}
                  setOrientation={controller.setOrientation}
                  currentNode={controller.currentNode}
                  plyCount={controller.plyCount}
                  goToNode={controller.goToNode}
                  goToNextNode={controller.goToNextNode}
                  goToPreviousNode={controller.goToPreviousNode}
                  goToRootNode={controller.goToRootNode}
                  disableKeyboardNavigation={
                    controller.gameAnalysis.progress.isAnalyzing ||
                    controller.learnFromMistakes.state.isActive
                  }
                  disableNavigation={
                    controller.learnFromMistakes.state.isActive
                  }
                />
              </div>
              <div
                className={`relative bottom-0 overflow-auto overflow-y-hidden ${
                  isTabletUsingMobileStyleLayout
                    ? 'h-12 max-h-12 flex-none'
                    : 'h-48 max-h-48 flex-1'
                }`}
              >
                <MovesContainer
                  game={analyzedGame}
                  termination={analyzedGame.termination}
                  showAnnotations={true}
                  markOf={marksOnPage ? markOfMove : undefined}
                  forceMobileLayout={useMobileStyleAnalysisLayout}
                  disableKeyboardNavigation={
                    controller.gameAnalysis.progress.isAnalyzing ||
                    controller.learnFromMistakes.state.isActive
                  }
                  disableMoveClicking={
                    controller.learnFromMistakes.state.isActive
                  }
                />
              </div>
            </div>
            {showHumanBarPanel ? (
              <div className="w-full border-t border-glass-border bg-glass backdrop-blur-md">
                <HumanBarPanel
                  state={humanBars}
                  onSelectPly={selectHumanBarPly}
                  onHide={() => setShowHumanBars(false)}
                  lockedMessage={humanBarLockedMessage}
                  variant="mobile"
                />
              </div>
            ) : null}
            <div className="flex w-full flex-col overflow-hidden">
              <div className="relative border-t border-glass-border bg-glass backdrop-blur-md">
                <SimplifiedAnalysisOverview
                  highlightProps={{
                    hover:
                      analysisEnabled &&
                      !controller.learnFromMistakes.state.isActive
                        ? hover
                        : mockHover,
                    makeMove:
                      analysisEnabled &&
                      !controller.learnFromMistakes.state.isActive
                        ? makeMove
                        : mockMakeMove,
                    currentMaiaModel: controller.currentMaiaModel,
                    setCurrentMaiaModel: controller.setCurrentMaiaModel,
                    recommendations:
                      analysisEnabled &&
                      !controller.learnFromMistakes.state.isActive
                        ? controller.moveRecommendations
                        : emptyRecommendations,
                    moveEvaluation:
                      analysisEnabled &&
                      !controller.learnFromMistakes.state.isActive
                        ? (controller.moveEvaluation as {
                            maia?: MaiaEvaluation
                            stockfish?: StockfishEvaluation
                          })
                        : {
                            maia: undefined,
                            stockfish: undefined,
                          },
                    colorSanMapping:
                      analysisEnabled &&
                      !controller.learnFromMistakes.state.isActive
                        ? controller.colorSanMapping
                        : {},
                    boardDescription:
                      analysisEnabled &&
                      !controller.learnFromMistakes.state.isActive
                        ? controller.boardDescription
                        : {
                            segments: [
                              {
                                type: 'text',
                                content: controller.learnFromMistakes.state
                                  .isActive
                                  ? 'Analysis is hidden during Learn from Mistakes mode.'
                                  : 'Analysis is disabled. Enable analysis to see detailed move evaluations and recommendations.',
                              },
                            ],
                          },
                    currentNode: controller.currentNode,
                    simplified: true,
                    hideWhiteWinRateSummary: true,
                    hideStockfishEvalSummary: true,
                    stockfishOff:
                      !controller.stockfishEnabled &&
                      !controller.moveEvaluation?.stockfish,
                    tablebase,
                  }}
                  blunderMeterProps={{
                    hover:
                      analysisEnabled &&
                      !controller.learnFromMistakes.state.isActive
                        ? hover
                        : mockHover,
                    makeMove:
                      analysisEnabled &&
                      !controller.learnFromMistakes.state.isActive
                        ? makeMove
                        : mockMakeMove,
                    data:
                      analysisEnabled &&
                      !controller.learnFromMistakes.state.isActive
                        ? compactBlunderMeterData
                        : emptyBlunderMeterData,
                    colorSanMapping:
                      analysisEnabled &&
                      !controller.learnFromMistakes.state.isActive
                        ? controller.colorSanMapping
                        : {},
                    moveEvaluation:
                      analysisEnabled &&
                      !controller.learnFromMistakes.state.isActive
                        ? controller.moveEvaluation
                        : undefined,
                    playerToMove:
                      analysisEnabled &&
                      !controller.learnFromMistakes.state.isActive
                        ? (controller.currentNode?.turn ?? 'w')
                        : 'w',
                  }}
                  analysisEnabled={
                    analysisEnabled &&
                    !controller.learnFromMistakes.state.isActive
                  }
                  hideBlunderMeter={true}
                />
                {(!analysisEnabled ||
                  controller.learnFromMistakes.state.isActive) && (
                  <div className="absolute inset-0 z-10 flex items-center justify-center bg-backdrop/90 backdrop-blur-sm">
                    <div className="rounded border border-glass-border bg-glass p-4 text-center shadow-lg">
                      <span className="material-symbols-outlined mb-1 text-xl text-human-3">
                        lock
                      </span>
                      <p className="text-xs font-medium text-primary">
                        {controller.learnFromMistakes.state.isActive
                          ? 'Learning Mode Active'
                          : 'Analysis Disabled'}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <div className="relative">
                <MovesByRating
                  moves={
                    analysisEnabled &&
                    !controller.learnFromMistakes.state.isActive
                      ? controller.movesByRating
                      : undefined
                  }
                  colorSanMapping={
                    analysisEnabled &&
                    !controller.learnFromMistakes.state.isActive
                      ? controller.colorSanMapping
                      : {}
                  }
                  positionKey={
                    analysisEnabled &&
                    !controller.learnFromMistakes.state.isActive
                      ? controller.currentNode?.fen
                      : undefined
                  }
                  selectedRating={ratingOfModel(controller.currentMaiaModel)}
                />
                {(!analysisEnabled ||
                  controller.learnFromMistakes.state.isActive) && (
                  <div className="absolute inset-0 z-10 flex items-center justify-center bg-backdrop/90 backdrop-blur-sm">
                    <div className="rounded border border-glass-border bg-glass p-4 text-center shadow-lg">
                      <span className="material-symbols-outlined mb-1 text-xl text-human-3">
                        lock
                      </span>
                      <p className="text-xs font-medium text-primary">
                        {controller.learnFromMistakes.state.isActive
                          ? 'Learning Mode Active'
                          : 'Analysis Disabled'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
            <ConfigurableScreens
              currentMaiaModel={controller.currentMaiaModel}
              setCurrentMaiaModel={controller.setCurrentMaiaModel}
              showTopMoveBadges={controller.showTopMoveBadges}
              setShowTopMoveBadges={controller.setShowTopMoveBadges}
              stockfishDepth={controller.stockfishDepth}
              setStockfishDepth={controller.setStockfishDepth}
              stockfishEnabled={controller.stockfishEnabled}
              setStockfishEnabled={controller.setStockfishEnabled}
              launchContinue={launchContinue}
              MAIA_MODELS={MAIA_MODELS}
              game={analyzedGame}
              onAnalyzeEntireGame={handleAnalyzeEntireGame}
              onLearnFromMistakes={handleLearnFromMistakes}
              isAnalysisInProgress={
                controller.gameAnalysis.progress.isAnalyzing
              }
              isLearnFromMistakesActive={
                controller.learnFromMistakes.state.isActive
              }
              autoSave={autoSave}
              currentNode={controller.currentNode as GameNode}
              learnFromMistakesState={controller.learnFromMistakes.state}
              learnFromMistakesCurrentInfo={controller.learnFromMistakes.getCurrentInfo()}
              onShowSolution={handleShowSolution}
              onNextMistake={handleNextMistake}
              onStopLearnFromMistakes={handleStopLearnFromMistakes}
              onSelectPlayer={handleSelectPlayer}
              lastMoveResult={lastMoveResult}
              showHumanBars={humanBars.available ? showHumanBars : undefined}
              setShowHumanBars={
                humanBars.available ? setShowHumanBars : undefined
              }
            />
          </motion.div>
        )}
      </div>
    </motion.div>
  )

  // Helper function to load a game and close the game list
  const loadGameAndCloseList = async (loadFunction: Promise<void>) => {
    await loadFunction
    setShowGameListMobile(false)
  }

  return (
    <>
      <AnalysisHead
        whitePlayer={analyzedGame?.whitePlayer.name}
        blackPlayer={analyzedGame?.blackPlayer.name}
        gameType={analyzedGame?.type}
      />
      <MaiaDownloadPrompt engine={controller.maia} />
      <TreeControllerContext.Provider value={controller}>
        {analyzedGame && (
          <div>
            {useMobileStyleAnalysisLayout ? mobileLayout : desktopLayout}
          </div>
        )}
      </TreeControllerContext.Provider>
      <AnimatePresence>
        {showCustomModal && (
          <CustomAnalysisModal
            onSubmit={handleCustomAnalysis}
            onClose={() => setShowCustomModal(false)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showAnalysisConfigModal && (
          <AnalysisConfigModal
            isOpen={showAnalysisConfigModal}
            onClose={() => setShowAnalysisConfigModal(false)}
            onConfirm={handleAnalysisConfigConfirm}
            initialDepth={controller.gameAnalysis.config.targetDepth}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {controller.gameAnalysis.progress.isAnalyzing && (
          <>
            <AnalysisOverlay
              isActive={controller.gameAnalysis.progress.isAnalyzing}
            />
            <AnalysisNotification
              progress={controller.gameAnalysis.progress}
              onCancel={handleAnalysisCancel}
            />
          </>
        )}
      </AnimatePresence>
    </>
  )
}

// Memoized so that removing the shell, beside it, doesn't render the page
// again.
const MemoizedAnalysisPage = React.memo(AnalysisPage)

export default function AuthenticatedAnalysisPage() {
  const { query } = useRouter()
  const { user } = useContext(AuthContext)

  useEffect(() => {
    // AnalysisPage mounts once the account has loaded; the game's PGN does not
    // depend on it, so start fetching it now.
    const queryId = query.id
    if (!user && Array.isArray(queryId) && queryId[1] === 'lichess') {
      prefetchLichessPgn(queryId[0])
    }
  }, [query.id, user])

  // One shell from the first paint until the game is on screen, while the
  // visitor's session and then the game load.
  const [gameShown, setGameShown] = useState(false)

  return (
    <>
      <AnalysisHead />
      <AuthenticatedWrapper>
        <MemoizedAnalysisPage onGameShown={setGameShown} />
      </AuthenticatedWrapper>
      {!gameShown && <AnalysisShell />}
    </>
  )
}

AuthenticatedAnalysisPage.providers = ANALYSIS_PROVIDERS
