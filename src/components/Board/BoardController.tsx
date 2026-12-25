import { useWindowSize } from 'src/hooks'
import { GameNode, GameTree } from 'src/types'
import { FlipIcon } from 'src/components/Common/Icons'
import { useCallback, useEffect, useMemo } from 'react'

interface Props {
  orientation: 'white' | 'black'
  setOrientation: (orientation: 'white' | 'black') => void
  currentNode: GameNode | null
  plyCount: number
  goToNode: (node: GameNode) => void
  goToNextNode: () => void
  goToPreviousNode: () => void
  goToRootNode: () => void
  gameTree: GameTree | null
  setCurrentMove?: (move: [string, string] | null) => void
  disableFlip?: boolean
  disablePrevious?: boolean
  disableKeyboardNavigation?: boolean
  disableNavigation?: boolean
  onNavigate?: () => void
  embedded?: boolean
  /** Adds a button that starts a game against Maia from the position shown. */
  onPlayFromHere?: () => void
  /** The position shown can't be played on (the game is over there). */
  disablePlayFromHere?: boolean
}

export const BoardController: React.FC<Props & { embedded?: boolean }> = ({
  orientation,
  setOrientation,
  currentNode,
  plyCount,
  goToNode,
  goToNextNode,
  goToPreviousNode,
  goToRootNode,
  gameTree,
  setCurrentMove,
  disableFlip = false,
  disablePrevious = false,
  disableKeyboardNavigation = false,
  disableNavigation = false,
  onNavigate,
  embedded = false,
  onPlayFromHere,
  disablePlayFromHere = false,
}: Props) => {
  const { width } = useWindowSize()

  const toggleBoardOrientation = useCallback(() => {
    setOrientation(orientation === 'white' ? 'black' : 'white')
  }, [orientation, setOrientation])

  const hasPrevious = useMemo(() => {
    return !!currentNode?.parent
  }, [currentNode])

  const hasNext = useMemo(() => {
    return !!currentNode?.mainChild
  }, [currentNode])

  const getFirst = useCallback(() => {
    goToRootNode()
    setCurrentMove?.(null)
    onNavigate?.()
  }, [goToRootNode, onNavigate, setCurrentMove])

  const getPrevious = useCallback(() => {
    goToPreviousNode()
    setCurrentMove?.(null)
    onNavigate?.()
  }, [goToPreviousNode, onNavigate, setCurrentMove])

  const getNext = useCallback(() => {
    goToNextNode()
    setCurrentMove?.(null)
    onNavigate?.()
  }, [goToNextNode, onNavigate, setCurrentMove])

  const getLast = useCallback(() => {
    if (!currentNode) return

    let lastNode = currentNode
    while (lastNode?.mainChild) {
      lastNode = lastNode.mainChild
    }
    if (lastNode) {
      goToNode(lastNode)
    }

    setCurrentMove?.(null)
    onNavigate?.()
  }, [currentNode, goToNode, onNavigate, setCurrentMove])

  useEffect(() => {
    if (width <= 670 || disableKeyboardNavigation) return

    const onKeyDown = (e: KeyboardEvent) => {
      switch (e.key) {
        case 'Left':
        case 'ArrowLeft':
          if (hasPrevious && !disablePrevious) getPrevious()
          break
        case 'Right':
        case 'ArrowRight':
          if (hasNext) getNext()
          break
        case 'Down':
        case 'ArrowDown':
          if (hasNext) getLast()
          break
        case 'Up':
        case 'ArrowUp':
          if (hasPrevious && !disablePrevious) getFirst()
          break
        case 'f':
          if (!disableFlip) toggleBoardOrientation()
          break
        default:
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    width,
    hasPrevious,
    hasNext,
    getPrevious,
    getNext,
    getFirst,
    getLast,
    toggleBoardOrientation,
    disablePrevious,
    disableKeyboardNavigation,
  ])

  return (
    <div
      className={`flex w-full flex-row items-center gap-[1px] ${
        embedded
          ? 'border-t border-glass-border bg-transparent'
          : 'rounded-md border border-glass-border bg-glass backdrop-blur-md'
      }`}
    >
      <button
        onClick={disableFlip ? undefined : toggleBoardOrientation}
        aria-label="Flip board"
        title="Flip board"
        disabled={disableFlip}
        className="flex h-10 flex-1 items-center justify-center rounded-sm bg-glass text-lg transition duration-200 hover:bg-glass-stronger disabled:bg-black/5 md:h-7 md:text-base"
      >
        {FlipIcon}
      </button>
      <button
        onClick={disableNavigation ? undefined : getFirst}
        aria-label="First move"
        disabled={!hasPrevious || disablePrevious || disableNavigation}
        className="flex h-10 flex-1 items-center justify-center rounded-sm bg-glass text-lg transition duration-200 hover:bg-glass-stronger disabled:bg-black/5 md:h-7 md:text-base"
      >
        &#8249;&#8249;&#8249;
      </button>
      <button
        onClick={disableNavigation ? undefined : getPrevious}
        aria-label="Previous move"
        disabled={!hasPrevious || disablePrevious || disableNavigation}
        className="flex h-10 flex-1 items-center justify-center rounded-sm bg-glass text-lg transition duration-200 hover:bg-glass-stronger disabled:bg-black/5 md:h-7 md:text-base"
      >
        &#8249;
      </button>
      <button
        onClick={disableNavigation ? undefined : getNext}
        aria-label="Next move"
        disabled={!hasNext || disableNavigation}
        className="flex h-10 flex-1 items-center justify-center rounded-sm bg-glass text-lg transition duration-200 hover:bg-glass-stronger disabled:bg-black/5 md:h-7 md:text-base"
      >
        &#8250;
      </button>
      <button
        onClick={disableNavigation ? undefined : getLast}
        aria-label="Last move"
        disabled={!hasNext || disableNavigation}
        className="flex h-10 flex-1 items-center justify-center rounded-sm bg-glass text-lg transition duration-200 hover:bg-glass-stronger disabled:bg-black/5 md:h-7 md:text-base"
      >
        &#8250;&#8250;&#8250;
      </button>
      {onPlayFromHere && (
        <button
          onClick={onPlayFromHere}
          aria-label="Play Maia from this position"
          title="Play Maia from this position"
          disabled={disablePlayFromHere}
          className="flex h-10 flex-1 items-center justify-center rounded-sm bg-human-4/30 text-human-2 transition duration-200 hover:bg-human-4/50 disabled:bg-black/5 disabled:text-white/30 md:h-7"
        >
          <span className="material-symbols-outlined !text-xl md:!text-base">
            swords
          </span>
        </button>
      )}
    </div>
  )
}
