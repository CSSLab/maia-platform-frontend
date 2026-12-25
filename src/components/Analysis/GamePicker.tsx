import { memo, useEffect, useRef, useState } from 'react'

import { AnalysisGameList } from 'src/components/Analysis/AnalysisGameList'
import { AnalysisGameListName } from 'src/constants/analysis'

interface Props {
  open: boolean
  onClose: () => void
  /** Opens the box for pasting a PGN or FEN. */
  onCustomAnalysis: () => void
  currentId: string[] | null
  refreshTrigger?: number
  requestedList?: { list: AnalysisGameListName; nonce: number } | null
}

/**
 * The analysis page's game picker: a dialog (the whole screen on phones)
 * listing the games that can be opened. It is mounted when first opened and
 * then kept, hidden, so the lists and the page they were on are still there
 * the next time. Memoized, with stable props from the page: the page
 * re-renders on every engine update.
 */
export const GamePicker = memo(function GamePicker({
  open,
  onClose,
  onCustomAnalysis,
  currentId,
  refreshTrigger,
  requestedList,
}: Props) {
  const [everOpened, setEverOpened] = useState(open)
  if (open && !everOpened) setEverOpened(true)

  const panelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusedBefore = document.activeElement as HTMLElement | null
    panelRef.current?.focus()
    return () => {
      document.body.style.overflow = originalOverflow
      focusedBefore?.focus?.()
    }
  }, [open])

  if (!everOpened) return null

  return (
    // The close button and Escape close it too.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div
      className={`fixed inset-0 z-50 items-center justify-center md:p-6 ${open ? 'flex' : 'hidden'}`}
      onClick={onClose}
      onKeyDown={(event) => {
        // Keys pressed in the dialog stay in it: the page behind steps
        // through the game on the arrow keys and flips the board on "f".
        event.stopPropagation()
        if (event.key === 'Escape') onClose()
      }}
    >
      <div className="absolute inset-0 bg-backdrop/80 backdrop-blur-md" />
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Choose a game"
        tabIndex={-1}
        className="relative z-10 flex h-full w-full flex-col overflow-hidden bg-glass outline-none backdrop-blur-xl md:h-[min(44rem,85vh)] md:max-w-3xl md:rounded-md md:border md:border-glass-border"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-glass-border px-3 py-3 min-[360px]:px-4">
          <span className="material-symbols-outlined !hidden !text-xl text-white/80 min-[400px]:!inline">
            format_list_bulleted
          </span>
          <h2 className="whitespace-nowrap text-base font-semibold text-white/95 md:text-lg">
            Choose a game
          </h2>
          <div className="ml-auto flex items-center gap-1 min-[360px]:gap-2">
            <button
              type="button"
              onClick={onCustomAnalysis}
              className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md bg-human-4/30 px-3 text-sm text-human-2 transition-colors hover:bg-human-4/50"
            >
              <span className="material-symbols-outlined !hidden !text-base min-[360px]:!inline">
                content_paste
              </span>
              {/* Shorter on a narrow phone, where the row has no room. */}
              <span className="min-[400px]:hidden">Paste PGN/FEN</span>
              <span className="hidden min-[400px]:inline">
                Paste a PGN or FEN
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              title="Close"
              className="flex h-9 w-9 items-center justify-center rounded-md text-white/70 transition-colors hover:bg-white/10 hover:text-white"
            >
              <span className="material-symbols-outlined">close</span>
            </button>
          </div>
        </div>
        <AnalysisGameList
          currentId={currentId}
          active={open}
          onGameSelected={onClose}
          refreshTrigger={refreshTrigger}
          requestedList={requestedList}
        />
      </div>
    </div>
  )
})
