import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/router'

import Link from 'src/components/Common/Link'

import { GameRow } from './boardParts'
import { LiveBoard, sortBoards } from './feed'
import { useLiveRound, useRoundOnce } from './useLiveFeed'

/** Where the list opens: under its button, kept inside the window. */
interface Spot {
  top: number
  left: number
  width: number
}

/**
 * The round's games as a list over the page, each kept up as it is played
 * (the round comes down the page's stream while the list is open, and only
 * then).
 */
const GamesList: React.FC<{
  eventId: string
  roundId: string
  gameId: string
  spot: Spot
  onClose: () => void
}> = ({ eventId, roundId, gameId, spot, onClose }) => {
  const { round } = useLiveRound(eventId, roundId)
  const boards = sortBoards(round?.boards ?? [], 'board')
  const box = useRef<HTMLDivElement>(null)
  const count = boards.length
  // The game on the page is in sight when the list opens.
  useLayoutEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('[aria-current]')
    if (el && box.current)
      box.current.scrollTop = el.offsetTop - box.current.clientHeight / 2
  }, [count])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close the list of games"
        onClick={onClose}
        className="absolute inset-0 cursor-default"
      />
      <div
        ref={box}
        role="dialog"
        aria-label="The round's games"
        className="absolute overflow-y-auto rounded-lg border border-white/15 bg-[#1d1a20] p-1.5 shadow-2xl"
        style={{
          top: spot.top,
          left: spot.left,
          width: spot.width,
          maxHeight: `calc(100vh - ${spot.top + 12}px)`,
        }}
      >
        {boards.map((b) => (
          <GameRow
            key={b.game_id}
            board={b}
            href={`/live/${eventId}/${b.game_id}`}
            current={b.game_id === gameId}
            onClick={onClose}
          />
        ))}
        {count === 0 ? (
          <p className="px-2 py-3 text-sm text-secondary">
            Fetching the games...
          </p>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}

const BUTTON =
  'flex h-7 items-center gap-0.5 rounded-md px-2 text-xs transition-colors'

/**
 * From a game to the round's others: the board before, the next board
 * (Shift and an arrow key too), and a list of all of them.
 */
export const GameNav: React.FC<{
  eventId: string
  roundId: string | null
  gameId: string
  className?: string
}> = ({ eventId, roundId, gameId, className = '' }) => {
  const router = useRouter()
  const boards = useRoundOnce(eventId, roundId)
  const [spot, setSpot] = useState<Spot | null>(null)
  const button = useRef<HTMLButtonElement>(null)

  const at = boards.findIndex((b) => b.game_id === gameId)
  const before = at > 0 ? boards[at - 1] : undefined
  const after = at >= 0 ? boards[at + 1] : undefined
  const beforeId = before?.game_id
  const afterId = after?.game_id
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return
      const to =
        e.shiftKey && e.key === 'ArrowLeft'
          ? beforeId
          : e.shiftKey && e.key === 'ArrowRight'
            ? afterId
            : null
      if (!to) return
      e.preventDefault()
      void router.push(`/live/${eventId}/${to}`)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [beforeId, afterId, eventId, router])
  // Another game, by whatever way: the list is put away.
  useEffect(() => setSpot(null), [gameId])

  if (!roundId || boards.length < 2) return null
  const open = () => {
    const rect = button.current?.getBoundingClientRect()
    if (!rect) return
    const width = Math.min(416, window.innerWidth - 16)
    setSpot({
      top: rect.bottom + 6,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      width,
    })
  }
  const step = (to: LiveBoard | undefined, next: boolean) => {
    const icon = (
      <span className="material-symbols-outlined !text-[11px]">
        {next ? 'arrow_forward_ios' : 'arrow_back_ios'}
      </span>
    )
    const label = to ? `Board ${to.board ?? ''}` : ''
    return to ? (
      <Link
        href={`/live/${eventId}/${to.game_id}`}
        title={`${next ? 'The next board' : 'The board before'} (Shift and ${next ? 'right' : 'left'} arrow)`}
        className={`${BUTTON} text-secondary hover:bg-white/10 hover:text-primary`}
      >
        {next ? null : icon}
        {label}
        {next ? icon : null}
      </Link>
    ) : (
      <span />
    )
  }
  return (
    <div
      className={`grid grid-cols-[1fr_auto_1fr] items-center gap-1 ${className}`}
    >
      <span className="flex justify-start">{step(before, false)}</span>
      <button
        ref={button}
        type="button"
        onClick={() => (spot ? setSpot(null) : open())}
        aria-expanded={!!spot}
        className={`${BUTTON} bg-white/[0.07] text-primary hover:bg-white/15`}
      >
        All games
        <span className="material-symbols-outlined !text-base">
          expand_more
        </span>
      </button>
      <span className="flex justify-end">{step(after, true)}</span>
      {spot ? (
        <GamesList
          eventId={eventId}
          roundId={roundId}
          gameId={gameId}
          spot={spot}
          onClose={() => setSpot(null)}
        />
      ) : null}
    </div>
  )
}
