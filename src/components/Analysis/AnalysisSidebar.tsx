import {
  Highlight,
  BlunderMeter,
  MovesByRating,
  ratingOfModel,
  SimplifiedAnalysisOverview,
  SimplifiedBlunderMeter,
} from 'src/components/Analysis'
import { motion } from 'framer-motion'
import type { DrawShape } from 'chessground/draw'
import {
  Dispatch,
  SetStateAction,
  useCallback,
  useContext,
  useMemo,
} from 'react'
import type { ComponentProps, CSSProperties, ReactNode } from 'react'
import { useAnalysisController } from 'src/hooks/useAnalysisController'
import type { MaiaEvaluation, StockfishEvaluation } from 'src/types'
import type { TablebaseResult } from 'src/lib/tablebase'
import { WindowSizeContext } from 'src/contexts'

// Tailwind's xl breakpoint, where the sidebar switches layouts.
const XL_BREAKPOINT_PX = 1280
type HighlightBoardDescription = ComponentProps<
  typeof Highlight
>['boardDescription']

interface Props {
  hover: (move?: string) => void
  makeMove: (move: string) => void
  setHoverArrow: Dispatch<SetStateAction<DrawShape | null>>
  analysisEnabled: boolean
  controller: ReturnType<typeof useAnalysisController>
  handleToggleAnalysis: () => void
  hideDetailedBlunderMeter?: boolean
  containerStyle?: CSSProperties
  footerContent?: ReactNode
  desktopContentHeightCss?: string
  /** The tablebase's result for the current position (see useTablebase). */
  tablebase?: TablebaseResult | null
  /** The moves' share of the wide layout's height; the rating chart takes the rest. */
  overviewShare?: number
  /** Adds "Play Maia from here" to the panel's header. */
  onPlayFromHere?: () => void
  /** The position shown can't be played on (the game is over there). */
  disablePlayFromHere?: boolean
  itemVariants?: {
    hidden: {
      opacity: number
      y: number
    }
    visible: {
      opacity: number
      y: number
      transition: {
        duration: number
        ease: number[]
        type: string
      }
    }
    exit: {
      opacity: number
      y: number
      transition: {
        duration: number
        ease: number[]
        type: string
      }
    }
  }
}

export const AnalysisSidebar: React.FC<Props> = ({
  hover,
  makeMove,
  controller,
  analysisEnabled,
  handleToggleAnalysis,
  hideDetailedBlunderMeter = false,
  containerStyle,
  footerContent,
  desktopContentHeightCss = '85vh',
  tablebase = null,
  overviewShare = 0.5,
  onPlayFromHere,
  disablePlayFromHere = false,
  itemVariants,
}) => {
  // The sidebar has a layout for xl screens and one below, and CSS shows
  // one. Once the window's width is known only that one is rendered: the
  // hidden one re-rendered its panel, blunder meter and moves-by-rating
  // chart on every engine update too.
  const { width } = useContext(WindowSizeContext)
  const renderWide = width === 0 || width >= XL_BREAKPOINT_PX
  const renderNarrow = width === 0 || width < XL_BREAKPOINT_PX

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

  const mockHover = useCallback(() => void 0, [])
  const mockMakeMove = useCallback(() => void 0, [])

  const highlightMoveEvaluation = analysisEnabled
    ? (controller.moveEvaluation as {
        maia?: MaiaEvaluation
        stockfish?: StockfishEvaluation
      })
    : {
        maia: undefined,
        stockfish: undefined,
      }

  const highlightBoardDescription: HighlightBoardDescription = analysisEnabled
    ? controller.boardDescription
    : {
        segments: [
          {
            type: 'text',
            content:
              'Analysis is disabled. Enable analysis to see detailed move evaluations and recommendations.',
          },
        ],
      }

  const highlightProps: ComponentProps<typeof Highlight> = {
    hover: analysisEnabled ? hover : mockHover,
    makeMove: analysisEnabled ? makeMove : mockMakeMove,
    currentMaiaModel: controller.currentMaiaModel,
    setCurrentMaiaModel: controller.setCurrentMaiaModel,
    recommendations: analysisEnabled
      ? controller.moveRecommendations
      : emptyRecommendations,
    moveEvaluation: highlightMoveEvaluation,
    colorSanMapping: analysisEnabled ? controller.colorSanMapping : {},
    boardDescription: highlightBoardDescription,
    currentNode: controller.currentNode ?? undefined,
    simplified: false,
    hideStockfishEvalSummary: hideDetailedBlunderMeter,
    hideWhiteWinRateSummary: hideDetailedBlunderMeter,
    // Off, unless this position already has Stockfish's analysis (saved, or
    // from "Analyze entire game", which runs it anyway).
    stockfishOff:
      !controller.stockfishEnabled && !highlightMoveEvaluation?.stockfish,
    tablebase: analysisEnabled ? tablebase : null,
  }

  const simplifiedBlunderMeterProps: ComponentProps<
    typeof SimplifiedBlunderMeter
  > = {
    hover: analysisEnabled ? hover : mockHover,
    makeMove: analysisEnabled ? makeMove : mockMakeMove,
    data: analysisEnabled ? controller.blunderMeter : emptyBlunderMeterData,
    colorSanMapping: analysisEnabled ? controller.colorSanMapping : {},
    moveEvaluation: analysisEnabled ? controller.moveEvaluation : undefined,
    playerToMove: analysisEnabled ? (controller.currentNode?.turn ?? 'w') : 'w',
  }

  const blunderMeterProps: ComponentProps<typeof BlunderMeter> = {
    ...simplifiedBlunderMeterProps,
  }

  const movesByRatingProps = {
    moves: analysisEnabled ? controller.movesByRating : undefined,
    colorSanMapping: analysisEnabled ? controller.colorSanMapping : {},
    positionKey: analysisEnabled ? controller.currentNode?.fen : undefined,
    selectedRating: ratingOfModel(controller.currentMaiaModel),
  }

  const renderHeader = (
    variant: 'desktop' | 'mobile',
    extraClasses?: string,
  ) => {
    const containerClasses = [
      'flex h-10 min-h-10 items-center justify-between border-b border-glass-border bg-transparent text-white/90',
      variant === 'desktop' ? 'px-4' : 'px-3',
      variant === 'mobile' ? 'backdrop-blur-md' : '',
      extraClasses ?? '',
    ]
      .filter(Boolean)
      .join(' ')

    const buttonBase =
      variant === 'desktop'
        ? 'flex items-center gap-1 rounded-md border border-glass-border bg-glass px-2 py-1 text-xs transition-colors hover:bg-glass-stronger'
        : 'flex items-center gap-1 rounded-md border border-glass-border bg-glass px-2 py-1 text-xs transition-colors'

    const visibilityButtonClass = `${buttonBase} ${
      analysisEnabled ? 'text-white' : 'text-white/80'
    }`

    return (
      <div className={containerClasses}>
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-xl text-white/80">
            analytics
          </span>
          <h3
            className={
              variant === 'desktop'
                ? 'font-semibold text-white'
                : 'text-sm font-semibold text-white'
            }
          >
            Analysis
          </h3>
        </div>
        <div className="flex items-center gap-2">
          {onPlayFromHere && (
            <button
              type="button"
              onClick={onPlayFromHere}
              disabled={disablePlayFromHere}
              title="Start a game against Maia from the position on the board"
              className="flex items-center gap-1 rounded-md border border-human-4/40 bg-human-4/30 px-2 py-1 text-xs text-human-2 transition-colors hover:bg-human-4/50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-human-4/30"
            >
              <span className="material-symbols-outlined !text-xs">swords</span>
              <span>Play Maia from here</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleToggleAnalysis}
            className={visibilityButtonClass}
            aria-pressed={analysisEnabled}
          >
            <span className="material-symbols-outlined !text-xs text-white/80">
              {analysisEnabled ? 'visibility_off' : 'visibility'}
            </span>
            <span className="text-white/90">
              {analysisEnabled ? 'Hide' : 'Show'}
            </span>
          </button>
        </div>
      </div>
    )
  }

  const renderDisabledOverlay = (
    message: string,
    options: { offsetTop?: boolean } = {},
  ) => {
    const offsetClasses = options.offsetTop
      ? 'bottom-0 left-0 right-0 top-10'
      : 'inset-0'

    return (
      <div
        className={`pointer-events-none absolute z-10 flex items-center justify-center overflow-hidden rounded-md border border-glass-border bg-backdrop/90 backdrop-blur-md ${offsetClasses}`}
      >
        <div className="rounded-md border border-glass-border bg-gradient-to-br from-white/10 to-white/5 p-4 text-center">
          <span className="material-symbols-outlined mb-2 text-3xl text-white/80">
            lock
          </span>
          <p className="font-medium tracking-wide text-white">
            Analysis Disabled
          </p>
          <p className="text-xs text-secondary">{message}</p>
        </div>
      </div>
    )
  }

  // The two rows split the height by a fixed share (overviewShare in the wide
  // layout; 40% and 30% of the column, as in tailwind.css, in the narrow
  // one). In a short window that left the top one less than its move lists
  // and description need, so it keeps 17.5rem (three lines of description)
  // for as long as the chart below keeps 10rem. Past that, the panel scrolls.
  const rowsHeightCss = `(${desktopContentHeightCss} - 0.75rem)`
  const withOverviewFloor = (shareHeightCss: string) =>
    `min(max(${shareHeightCss}, 17.5rem), ${rowsHeightCss} - 10rem)`
  const overviewHeightCss = withOverviewFloor(
    `${rowsHeightCss} * ${overviewShare}`,
  )
  const narrowOverviewHeightCss = withOverviewFloor('(85vh - 1.5rem) * 0.4')

  const detailedLayout = (
    <>
      {renderWide && (
        <div className="hidden xl:flex xl:h-full xl:flex-col xl:gap-3">
          <div
            className="desktop-analysis-big-row-1-container relative flex gap-3"
            style={{ height: `calc(${overviewHeightCss})` }}
          >
            <div className="flex h-full w-full flex-col overflow-hidden rounded-md border border-glass-border bg-glass-strong backdrop-blur-md">
              {renderHeader('desktop')}
              <div className="red-scrollbar flex min-h-0 w-full flex-1 overflow-y-auto">
                <SimplifiedAnalysisOverview
                  highlightProps={{ ...highlightProps, simplified: true }}
                  blunderMeterProps={simplifiedBlunderMeterProps}
                  analysisEnabled={analysisEnabled}
                  hideBlunderMeter={hideDetailedBlunderMeter}
                />
              </div>
            </div>
            {!analysisEnabled &&
              renderDisabledOverlay('Enable analysis to see move evaluations', {
                offsetTop: true,
              })}
          </div>

          <div
            className="desktop-analysis-big-row-2-container relative flex flex-row gap-3"
            style={{
              height: `calc(${rowsHeightCss} - ${overviewHeightCss})`,
            }}
          >
            <div className="relative flex h-full w-full flex-col overflow-hidden rounded-md border border-glass-border bg-glass backdrop-blur-md">
              <MovesByRating {...movesByRatingProps} />
            </div>
            {!hideDetailedBlunderMeter && (
              <BlunderMeter {...blunderMeterProps} />
            )}
            {!analysisEnabled &&
              renderDisabledOverlay(
                'Enable analysis to see position evaluation',
              )}
          </div>
        </div>
      )}

      {renderNarrow && (
        <div className="flex h-full flex-col gap-3 xl:hidden">
          <div
            className="desktop-analysis-small-row-1-container relative flex overflow-hidden rounded-md border border-glass-border bg-glass-strong pt-10 backdrop-blur-md"
            style={{ height: `calc(${narrowOverviewHeightCss})` }}
          >
            {renderHeader('mobile', 'absolute left-0 top-0 z-10 w-full')}
            <div className="red-scrollbar flex h-full w-full overflow-y-auto">
              <SimplifiedAnalysisOverview
                highlightProps={{ ...highlightProps, simplified: true }}
                blunderMeterProps={simplifiedBlunderMeterProps}
                analysisEnabled={analysisEnabled}
                hideBlunderMeter={hideDetailedBlunderMeter}
              />
            </div>
            {!analysisEnabled &&
              renderDisabledOverlay('Enable analysis to see move evaluations', {
                offsetTop: true,
              })}
          </div>

          <div
            className="desktop-analysis-small-row-2-container relative flex w-full"
            style={{
              height: `min((85vh - 1.5rem) * 0.3, ${rowsHeightCss} - ${narrowOverviewHeightCss})`,
            }}
          >
            <div className="relative flex h-full w-full flex-col overflow-hidden rounded-md border border-glass-border bg-glass backdrop-blur-md">
              <MovesByRating {...movesByRatingProps} />
              {!analysisEnabled &&
                renderDisabledOverlay(
                  'Enable analysis to see move evaluations',
                )}
            </div>
          </div>
        </div>
      )}
    </>
  )

  return (
    <motion.div
      id="analysis"
      variants={itemVariants ?? {}}
      className="desktop-right-column-container flex flex-col gap-3"
      style={{ willChange: 'transform, opacity', ...containerStyle }}
    >
      <div className="min-h-0 flex-1">{detailedLayout}</div>
      {footerContent ? <div className="shrink-0">{footerContent}</div> : null}
    </motion.div>
  )
}
