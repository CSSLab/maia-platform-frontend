/* eslint-disable jsx-a11y/no-static-element-interactions */
/* eslint-disable jsx-a11y/click-events-have-key-events */
import { GameNode, Termination, BaseGame } from 'src/types'
import { TreeControllerContext, WindowSizeContext } from 'src/contexts'
import { MoveClassificationIcon } from 'src/components/Common/MoveIcons'
import type { MoveMark } from 'src/lib/humanBar'
import React, { useContext, useMemo, Fragment, useEffect, useRef } from 'react'

interface Props {
  game: BaseGame
  highlightIndices?: number[]
  termination?: Termination
  terminationNote?: string
  showAnnotations?: boolean
  showVariations?: boolean
  disableKeyboardNavigation?: boolean
  disableMoveClicking?: boolean
  startFromNode?: GameNode
  restrictNavigationBefore?: GameNode
  forceMobileLayout?: boolean
  scrollToTopSignal?: number
  /**
   * Main-line moves' marks from the human bars (practical LOG §91): a mark,
   * null for none, undefined to show the site's own classification.
   */
  markOf?: (node: GameNode) => MoveMark | null | undefined
}

const getMoveClassification = (node: GameNode | null) => {
  if (!node) {
    return {
      blunder: false,
      inaccuracy: false,
      excellent: false,
      bestMove: false,
    }
  }

  return {
    blunder: node.blunder,
    inaccuracy: node.inaccuracy,
    excellent: node.excellentMove,
    bestMove: node.bestMove,
  }
}

export const MovesContainer: React.FC<
  Props & { embedded?: boolean; heightClass?: string }
> = (props) => {
  const {
    game,
    termination,
    terminationNote,
    highlightIndices,
    showAnnotations = true,
    showVariations = true,
    disableKeyboardNavigation = false,
    disableMoveClicking = false,
    startFromNode,
    restrictNavigationBefore,
    forceMobileLayout,
    scrollToTopSignal,
    markOf,
    embedded = true,
    heightClass = 'h-48',
  } = props as Props & { embedded?: boolean; heightClass?: string }
  const { isMobile: viewportIsMobile } = useContext(WindowSizeContext)
  const isMobile = forceMobileLayout ?? viewportIsMobile
  const containerRef = useRef<HTMLDivElement>(null)
  const currentMoveRef = useRef<HTMLDivElement>(null)

  const shouldShowIndicators = (node: GameNode | null) => {
    if (!node || !showAnnotations) return false

    const moveNumber = node.moveNumber
    const turn = node.turn
    const plyFromStart = (moveNumber - 1) * 2 + (turn === 'b' ? 1 : 0)

    return plyFromStart >= 6
  }

  const controller = useContext(TreeControllerContext)

  const mainLineNodes = useMemo(() => {
    const fullMainLine =
      controller.gameTree?.getMainLine() ?? game.tree?.getMainLine() ?? []

    if (startFromNode) {
      // Find the index of the start node in the full main line
      const startIndex = fullMainLine.findIndex(
        (node) => node.fen === startFromNode.fen,
      )

      if (startIndex !== -1) {
        // Return the main line starting from the specified node
        const customMainLine = fullMainLine.slice(startIndex)
        return customMainLine
      } else {
        // If start node not found in main line, build from start node
        const customMainLine = [startFromNode]
        let current = startFromNode.mainChild
        while (current) {
          customMainLine.push(current)
          current = current.mainChild
        }
        return customMainLine
      }
    }

    return fullMainLine
  }, [game, controller.gameTree, controller.currentNode, startFromNode])

  useEffect(() => {
    if (disableKeyboardNavigation) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!controller.currentNode) return

      switch (event.key) {
        case 'ArrowRight':
          event.preventDefault()
          if (controller.currentNode.mainChild) {
            controller.goToNode(controller.currentNode.mainChild)
          }
          break
        case 'ArrowLeft':
          event.preventDefault()
          if (!controller.currentNode?.parent) return
          // Treat restrictNavigationBefore as the earliest allowed node
          if (
            restrictNavigationBefore &&
            controller.currentNode.fen === restrictNavigationBefore.fen
          ) {
            // Already at the boundary; do not go earlier
            return
          }
          controller.goToNode(controller.currentNode.parent)
          break
        default:
          break
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    controller.currentNode,
    controller.goToNode,
    disableKeyboardNavigation,
    restrictNavigationBefore,
  ])

  useEffect(() => {
    const move = currentMoveRef.current
    const container = containerRef.current
    if (!move || !container) return

    // scrollIntoView walks every scrollable ancestor up to the document body,
    // so it can shift the whole page if the moves panel sits near a viewport
    // edge. Scroll the moves panel directly instead, leaving everything above
    // it alone.
    const moveRect = move.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()

    let topDelta = 0
    if (moveRect.top < containerRect.top) {
      topDelta = moveRect.top - containerRect.top
    } else if (moveRect.bottom > containerRect.bottom) {
      topDelta = moveRect.bottom - containerRect.bottom
    }

    let leftDelta = 0
    if (moveRect.left < containerRect.left) {
      leftDelta = moveRect.left - containerRect.left
    } else if (moveRect.right > containerRect.right) {
      leftDelta = moveRect.right - containerRect.right
    }

    if (topDelta !== 0 || leftDelta !== 0) {
      container.scrollTo({
        top: container.scrollTop + topDelta,
        left: container.scrollLeft + leftDelta,
        behavior: 'smooth',
      })
    }
  }, [controller.currentNode])

  // A finished game's result is the list's last line, under its last move.
  // Keeping the last move in view (above) left the result below the fold: a
  // draw by repetition ended the game with nothing on screen saying so. On
  // the last move of a finished game the list goes to its end instead, and
  // stays there when the panel under it grows (the buttons and questions
  // that follow a game) and the list gets shorter.
  const atEnd =
    !isMobile &&
    !!termination &&
    !!controller.currentNode &&
    controller.currentNode === mainLineNodes[mainLineNodes.length - 1]
  useEffect(() => {
    const container = containerRef.current
    if (!atEnd || !container) return
    const toEnd = (behavior: ScrollBehavior) =>
      container.scrollTo?.({ top: container.scrollHeight, behavior })
    toEnd('smooth')
    if (typeof ResizeObserver === 'undefined') return
    let first = true
    const observer = new ResizeObserver(() => {
      // It reports once as it starts; that one is the scroll above.
      if (first) first = false
      else toEnd('auto')
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [atEnd])

  useEffect(() => {
    if (!containerRef.current || scrollToTopSignal === undefined) return

    containerRef.current.scrollTo({
      top: 0,
      left: 0,
    })
  }, [scrollToTopSignal])

  const moves = useMemo(() => {
    // When using startFromNode, we want to show moves AFTER that node
    // When using default behavior, we want to skip the root node (slice(1))
    const nodes = startFromNode
      ? mainLineNodes.slice(1)
      : mainLineNodes.slice(1)

    const rows: (GameNode | null)[][] = []

    const firstNode = nodes[0]

    if (firstNode && firstNode.turn === 'w') {
      rows.push([null, firstNode])
      for (let i = 1; i < nodes.length; i += 2) {
        rows.push([nodes[i], nodes[i + 1]].filter(Boolean))
      }
    } else {
      return nodes.reduce((rows: (GameNode | null)[][], node, index) => {
        index % 2 === 0 ? rows.push([node]) : rows[rows.length - 1].push(node)
        return rows
      }, [])
    }

    return rows
  }, [mainLineNodes, startFromNode])

  const highlightSet = useMemo(
    () => new Set(highlightIndices ?? []),
    [highlightIndices],
  )

  interface MovePair {
    moveNumber: number
    whiteMove: GameNode | null
    blackMove: GameNode | null
  }

  const mobileMovePairs = useMemo(() => {
    if (!isMobile) return []

    // Use the same logic as the moves calculation for consistency
    const nodes = startFromNode
      ? mainLineNodes.slice(1)
      : mainLineNodes.slice(1)
    const pairs: MovePair[] = []
    let currentPair: MovePair | null = null

    nodes.forEach((node) => {
      if (!currentPair) {
        currentPair = {
          moveNumber: node.moveNumber,
          whiteMove: null,
          blackMove: null,
        }
      } else {
        if (currentPair.moveNumber !== node.moveNumber) {
          pairs.push(currentPair)
          currentPair = {
            moveNumber: node.moveNumber,
            whiteMove: null,
            blackMove: null,
          }
        }
      }

      if (node.turn === 'b') {
        currentPair.whiteMove = node
      } else {
        currentPair.blackMove = node
      }
    })

    if (currentPair) {
      pairs.push(currentPair)
    }

    return pairs
  }, [mainLineNodes, isMobile])

  if (isMobile) {
    return (
      <div
        ref={containerRef}
        className="red-scrollbar w-full overflow-x-auto px-2"
      >
        <div className="flex flex-row items-center gap-1">
          {mobileMovePairs.map((pair, pairIndex) => (
            <React.Fragment key={pairIndex}>
              <div className="flex min-w-fit items-center rounded px-1 py-1 text-xs text-white/70">
                {pair.moveNumber}.{!pair.whiteMove ? '..' : ''}
              </div>
              {pair.whiteMove && (
                <div
                  ref={
                    controller.currentNode === pair.whiteMove
                      ? currentMoveRef
                      : null
                  }
                  onClick={() => {
                    if (!disableMoveClicking) {
                      controller.goToNode(pair.whiteMove as GameNode)
                    }
                  }}
                  className={`flex min-w-fit cursor-pointer flex-row items-center rounded-md px-2 py-1 text-sm ${
                    controller.currentNode === pair.whiteMove
                      ? 'bg-white/10'
                      : 'hover:bg-white/10'
                  } ${highlightSet.has(pairIndex * 2 + 1) ? 'bg-white/15' : ''}`}
                >
                  <span
                    style={{
                      color: showAnnotations
                        ? pair.whiteMove.color || 'inherit'
                        : 'inherit',
                    }}
                  >
                    {pair.whiteMove.san ?? pair.whiteMove.move}
                  </span>
                  {shouldShowIndicators(pair.whiteMove) && (
                    <MoveClassificationIcon
                      classification={getMoveClassification(pair.whiteMove)}
                      mark={
                        pair.whiteMove ? markOf?.(pair.whiteMove) : undefined
                      }
                      size="medium"
                      onClick={() => {
                        if (pair.whiteMove?.parent) {
                          controller.goToNode(pair.whiteMove.parent)
                        }
                      }}
                    />
                  )}
                </div>
              )}
              {pair.blackMove && (
                <div
                  ref={
                    controller.currentNode === pair.blackMove
                      ? currentMoveRef
                      : null
                  }
                  onClick={() => {
                    if (!disableMoveClicking) {
                      controller.goToNode(pair.blackMove as GameNode)
                    }
                  }}
                  className={`flex min-w-fit cursor-pointer flex-row items-center rounded-md px-2 py-1 text-sm ${
                    controller.currentNode === pair.blackMove
                      ? 'bg-white/10'
                      : 'hover:bg-white/10'
                  } ${highlightSet.has(pairIndex * 2 + 2) ? 'bg-white/15' : ''}`}
                >
                  <span
                    style={{
                      color: showAnnotations
                        ? pair.blackMove.color || 'inherit'
                        : 'inherit',
                    }}
                  >
                    {pair.blackMove.san ?? pair.blackMove.move}
                  </span>
                  {shouldShowIndicators(pair.blackMove) && (
                    <MoveClassificationIcon
                      classification={getMoveClassification(pair.blackMove)}
                      mark={
                        pair.blackMove ? markOf?.(pair.blackMove) : undefined
                      }
                      size="medium"
                      onClick={() => {
                        if (pair.blackMove?.parent) {
                          controller.goToNode(pair.blackMove.parent)
                        }
                      }}
                    />
                  )}
                </div>
              )}
            </React.Fragment>
          ))}
          {termination && (
            <div
              className="min-w-fit cursor-pointer border-b border-t border-glass-border bg-glass px-4 py-1 text-sm text-white/90"
              onClick={() => {
                if (!disableMoveClicking) {
                  controller.goToNode(mainLineNodes[mainLineNodes.length - 1])
                }
              }}
            >
              {termination.result}
              {', '}
              {termination.winner !== 'none'
                ? `${termination.winner} wins`
                : 'draw'}
            </div>
          )}
          {terminationNote && (
            <div className="min-w-fit border-b border-t border-glass-border bg-glass px-3 py-1 text-xs text-white/70">
              {terminationNote}
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className={`red-scrollbar grid ${heightClass} w-full max-w-full auto-rows-min grid-cols-[2.5rem_1fr_1fr_1fr_1fr] overflow-y-auto overflow-x-hidden whitespace-nowrap text-white/90 md:h-full ${
        embedded ? 'bg-transparent' : 'bg-transparent'
      }`}
    >
      {moves.map(([whiteNode, blackNode], index) => {
        return (
          <>
            <span className="flex h-7 items-center justify-center bg-glass-strong text-sm text-white/70">
              {(whiteNode || blackNode)?.moveNumber}
            </span>
            <div
              ref={controller.currentNode === whiteNode ? currentMoveRef : null}
              onClick={() => {
                if (whiteNode && !disableMoveClicking) {
                  controller.goToNode(whiteNode)
                }
              }}
              data-index={index * 2 + 1}
              className={`col-span-2 flex h-7 min-w-0 flex-1 cursor-pointer flex-row items-center justify-between px-2 text-sm hover:bg-glass-stronger ${controller.currentNode === whiteNode && 'bg-glass-strong'} ${highlightSet.has(index * 2 + 1) && 'bg-glass-strong'}`}
            >
              <span
                style={{
                  color: showAnnotations
                    ? whiteNode?.color || 'inherit'
                    : 'inherit',
                }}
                className="truncate"
              >
                {whiteNode?.san ?? whiteNode?.move}
              </span>
              {shouldShowIndicators(whiteNode) && (
                <MoveClassificationIcon
                  classification={getMoveClassification(whiteNode)}
                  mark={whiteNode ? markOf?.(whiteNode) : undefined}
                  size="medium"
                  onClick={() => {
                    if (whiteNode?.parent) {
                      controller.goToNode(whiteNode.parent)
                    }
                  }}
                />
              )}
            </div>
            {showVariations && whiteNode?.getVariations().length ? (
              <FirstVariation
                color="white"
                node={whiteNode}
                currentNode={controller.currentNode}
                goToNode={controller.goToNode}
                showAnnotations={showAnnotations}
                disableMoveClicking={disableMoveClicking}
              />
            ) : null}
            <div
              ref={controller.currentNode === blackNode ? currentMoveRef : null}
              onClick={() => {
                if (blackNode && !disableMoveClicking) {
                  controller.goToNode(blackNode)
                }
              }}
              data-index={index * 2 + 2}
              className={`col-span-2 flex h-7 min-w-0 flex-1 cursor-pointer flex-row items-center justify-between px-2 text-sm hover:bg-glass-stronger ${controller.currentNode === blackNode && 'bg-glass-strong'} ${highlightSet.has(index * 2 + 2) && 'bg-glass-strong'}`}
            >
              <span
                style={{
                  color: showAnnotations
                    ? blackNode?.color || 'inherit'
                    : 'inherit',
                }}
                className="truncate"
              >
                {blackNode?.san ?? blackNode?.move}
              </span>
              {shouldShowIndicators(blackNode) && (
                <MoveClassificationIcon
                  classification={getMoveClassification(blackNode)}
                  mark={blackNode ? markOf?.(blackNode) : undefined}
                  size="medium"
                  onClick={() => {
                    if (blackNode?.parent) {
                      controller.goToNode(blackNode.parent)
                    }
                  }}
                />
              )}
            </div>
            {showVariations && blackNode?.getVariations().length ? (
              <FirstVariation
                color="black"
                node={blackNode}
                currentNode={controller.currentNode}
                goToNode={controller.goToNode}
                showAnnotations={showAnnotations}
                disableMoveClicking={disableMoveClicking}
              />
            ) : null}
          </>
        )
      })}
      {termination && !isMobile && (
        <div
          className="col-span-5 cursor-pointer border-b border-t border-glass-border bg-white/[0.09] p-5 text-center text-base font-semibold text-white backdrop-blur-md"
          onClick={() => {
            if (!disableMoveClicking) {
              controller.goToNode(mainLineNodes[mainLineNodes.length - 1])
            }
          }}
        >
          {termination.result}
          {', '}
          {termination.winner !== 'none'
            ? `${termination.winner} wins`
            : 'draw'}
        </div>
      )}
      {terminationNote && !isMobile && (
        <div className="col-span-5 border-b border-glass-border bg-glass px-2 py-1 text-center text-xs text-white/70">
          {terminationNote}
        </div>
      )}
    </div>
  )
}

function FirstVariation({
  node,
  color,
  currentNode,
  goToNode,
  showAnnotations,
  disableMoveClicking = false,
}: {
  node: GameNode
  color: 'white' | 'black'
  currentNode: GameNode | undefined
  goToNode: (node: GameNode) => void
  showAnnotations: boolean
  disableMoveClicking?: boolean
}) {
  return (
    <>
      {color === 'white' ? <div className="col-span-2"></div> : null}
      <div className="col-span-5 py-1">
        <ul className="root list-none pl-6">
          {node.getVariations().map((n) => (
            <VariationTree
              key={n.move}
              node={n}
              currentNode={currentNode}
              goToNode={goToNode}
              level={0}
              showAnnotations={showAnnotations}
              disableMoveClicking={disableMoveClicking}
            />
          ))}
        </ul>
      </div>
      {color === 'white' ? <div className="col-span-3"></div> : null}
    </>
  )
}

function VariationTree({
  node,
  currentNode,
  goToNode,
  level,
  showAnnotations,
  disableMoveClicking = false,
}: {
  node: GameNode
  currentNode: GameNode | undefined
  goToNode: (node: GameNode) => void
  level: number
  showAnnotations: boolean
  disableMoveClicking?: boolean
}) {
  const variations = node.getVariations()

  const shouldShowVariationIndicators = (node: GameNode) => {
    if (!showAnnotations) return false
    const moveNumber = node.moveNumber
    const turn = node.turn
    const plyFromStart = (moveNumber - 1) * 2 + (turn === 'b' ? 1 : 0)
    return plyFromStart >= 6
  }
  return (
    <li className={`tree-li ${level === 0 ? 'no-tree-connector' : ''}`}>
      <span
        onClick={() => {
          if (!disableMoveClicking) {
            goToNode(node)
          }
        }}
        className={`cursor-pointer px-0.5 text-xs ${
          currentNode?.fen === node?.fen
            ? 'rounded bg-human-4/20 text-primary'
            : 'text-secondary'
        }`}
        style={{ color: showAnnotations ? node.color || 'inherit' : 'inherit' }}
      >
        {node.moveNumber}. {node.turn === 'w' ? '...' : ''}
        <span>{node.san}</span>
        <span className="inline-flex items-center">
          {shouldShowVariationIndicators(node) && (
            <MoveClassificationIcon
              classification={getMoveClassification(node)}
              size="small"
              className="ml-0.5"
              onClick={() => {
                if (node.parent) {
                  goToNode(node.parent)
                }
              }}
            />
          )}
        </span>
      </span>
      {variations.length === 1 ? (
        <span className="inline">
          <InlineChain
            node={node}
            currentNode={currentNode}
            goToNode={goToNode}
            level={level}
            showAnnotations={showAnnotations}
            disableMoveClicking={disableMoveClicking}
          />
        </span>
      ) : variations.length > 1 ? (
        <ul className="tree-ul list-none">
          {variations.map((child) => (
            <VariationTree
              key={child.move}
              node={child}
              currentNode={currentNode}
              goToNode={goToNode}
              level={level + 1}
              showAnnotations={showAnnotations}
              disableMoveClicking={disableMoveClicking}
            />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

function InlineChain({
  node,
  currentNode,
  goToNode,
  level,
  showAnnotations,
  disableMoveClicking = false,
}: {
  node: GameNode
  currentNode: GameNode | undefined
  goToNode: (node: GameNode) => void
  level: number
  showAnnotations: boolean
  disableMoveClicking?: boolean
}) {
  const chain: GameNode[] = []
  let current = node

  const shouldShowInlineIndicators = (node: GameNode) => {
    if (!showAnnotations) return false
    const moveNumber = node.moveNumber
    const turn = node.turn
    const plyFromStart = (moveNumber - 1) * 2 + (turn === 'b' ? 1 : 0)
    return plyFromStart >= 6
  }

  while (current.getVariations().length === 1) {
    const child = current.getVariations()[0]
    chain.push(child)
    current = child
  }

  return (
    <>
      <span className="inline whitespace-normal break-words">
        {chain.map((child) => (
          <Fragment key={child.move}>
            <span
              onClick={() => {
                if (!disableMoveClicking) {
                  goToNode(child)
                }
              }}
              className={`cursor-pointer px-0.5 text-xs ${
                currentNode?.fen === child?.fen
                  ? 'rounded bg-human-4/50 text-primary'
                  : 'text-secondary'
              }`}
              style={{
                color: showAnnotations ? child.color || 'inherit' : 'inherit',
              }}
            >
              {child.moveNumber}. {child.turn === 'w' ? '...' : ''}
              <span>{child.san}</span>
              <span className="inline-flex items-center">
                {shouldShowInlineIndicators(child) && (
                  <MoveClassificationIcon
                    classification={getMoveClassification(child)}
                    size="small"
                    className="ml-0.5"
                    onClick={() => {
                      if (child.parent) {
                        goToNode(child.parent)
                      }
                    }}
                  />
                )}
              </span>
            </span>
          </Fragment>
        ))}
      </span>
      {current.getVariations().length > 1 && (
        <ul className="tree-ul list-none">
          {current.getVariations().map((child) => (
            <VariationTree
              key={child.move}
              node={child}
              currentNode={currentNode}
              goToNode={goToNode}
              level={level + 1}
              showAnnotations={showAnnotations}
              disableMoveClicking={disableMoveClicking}
            />
          ))}
        </ul>
      )}
    </>
  )
}
