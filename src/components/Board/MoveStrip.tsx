import { Fragment, useContext, useEffect, useMemo, useRef } from 'react'

import { GameNode } from 'src/types'
import { TreeControllerContext } from 'src/contexts'

const Chevron = ({ direction }: { direction: 'left' | 'right' | 'end' }) => (
  <svg
    viewBox="0 0 24 24"
    className="h-[18px] w-[18px]"
    // Over the site's own rule for svg, which fills them.
    style={{ fill: 'none' }}
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    {direction === 'left' ? (
      <path d="M15 5l-7 7 7 7" />
    ) : direction === 'right' ? (
      <path d="M9 5l7 7-7 7" />
    ) : (
      <path d="M6 5l7 7-7 7M18 5v14" />
    )}
  </svg>
)

const stepButton =
  'flex h-10 w-11 shrink-0 touch-manipulation items-center justify-center text-white/70 transition-colors active:bg-white/10 disabled:text-white/20'

interface Props {
  /** Said in the row before the first move, in place of the moves. */
  placeholder?: string
  /** Leads the row with a button that turns the board around. */
  flip?: boolean
  /**
   * The position the row begins at: the moves up to it are left out, and
   * stepping back stops there (a drill's opening, which is given).
   */
  from?: GameNode | null
}

/**
 * A phone's game in one row: the moves on a line that scrolls sideways and
 * follows the game, between the buttons that step back and forward through
 * them. Looking at an earlier position, a third button goes back to the
 * latest one.
 */
export const MoveStrip: React.FC<Props> = ({
  placeholder,
  flip,
  from,
}: Props) => {
  const {
    gameTree,
    currentNode,
    goToNode,
    goToNextNode,
    goToPreviousNode,
    orientation,
    setOrientation,
  } = useContext(TreeControllerContext)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const currentRef = useRef<HTMLButtonElement>(null)

  // currentNode: the tree is changed in place, so a new move shows as a new
  // current node rather than a new tree.
  const moves = useMemo(
    () => {
      const line = gameTree?.getMainLine().slice(1) ?? []
      return from ? line.slice(line.indexOf(from) + 1) : line
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gameTree, currentNode, from],
  )
  const last = moves[moves.length - 1] as GameNode | undefined
  const behind = !!last && currentNode !== last

  // Keeps the move being looked at in view. (Not scrollIntoView: it scrolls
  // the page too.)
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const move = currentRef.current
    if (!move) {
      scroller.scrollTo({ left: 0 })
      return
    }
    const moveRect = move.getBoundingClientRect()
    const scrollerRect = scroller.getBoundingClientRect()
    const margin = 28
    if (moveRect.right > scrollerRect.right - margin) {
      scroller.scrollBy({
        left: moveRect.right - scrollerRect.right + margin,
        behavior: 'smooth',
      })
    } else if (moveRect.left < scrollerRect.left + margin) {
      scroller.scrollBy({
        left: moveRect.left - scrollerRect.left - margin,
        behavior: 'smooth',
      })
    }
  }, [currentNode, moves.length])

  return (
    <div className="flex h-10 w-full items-stretch">
      {flip ? (
        <button
          aria-label="Flip the board"
          onClick={() =>
            setOrientation(orientation === 'white' ? 'black' : 'white')
          }
          className={`${stepButton} border-r border-glass-border`}
        >
          <span className="material-symbols-outlined !text-[20px] !leading-none">
            swap_vert
          </span>
        </button>
      ) : null}
      <button
        aria-label="Previous move"
        onClick={goToPreviousNode}
        disabled={!currentNode?.parent || currentNode === from}
        className={stepButton}
      >
        <Chevron direction="left" />
      </button>
      <div
        ref={scrollerRef}
        className="no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto border-x border-glass-border px-2"
      >
        {moves.length === 0 ? (
          <span className="truncate text-xs text-white/45">{placeholder}</span>
        ) : null}
        {moves.map((node, index) => {
          const isCurrent = node === currentNode
          // node.turn is the side to move after the move.
          const byWhite = node.turn === 'b'
          return (
            <Fragment key={index}>
              {byWhite || index === 0 ? (
                <span className="shrink-0 pl-2 pr-0.5 text-xs tabular-nums text-white/35">
                  {node.moveNumber}
                  {byWhite ? '.' : '...'}
                </span>
              ) : null}
              <button
                ref={isCurrent ? currentRef : null}
                onClick={() => goToNode(node)}
                className={`shrink-0 touch-manipulation rounded px-1.5 py-1 text-sm leading-tight transition-colors ${
                  isCurrent
                    ? 'bg-white/15 font-semibold text-white'
                    : 'text-white/70'
                }`}
              >
                {node.san}
              </button>
            </Fragment>
          )
        })}
      </div>
      {behind ? (
        <button
          aria-label="Latest move"
          onClick={() => last && goToNode(last)}
          className={`${stepButton} !w-10 !text-human-3`}
        >
          <Chevron direction="end" />
        </button>
      ) : null}
      <button
        aria-label="Next move"
        onClick={goToNextNode}
        disabled={!currentNode?.mainChild}
        className={stepButton}
      >
        <Chevron direction="right" />
      </button>
    </div>
  )
}
