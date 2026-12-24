import Link from 'src/components/Common/Link'
import { motion } from 'framer-motion'
import { useState, useEffect, useRef, useSyncExternalStore } from 'react'
import { MAIA_DOWNLOAD_MB } from 'src/constants/common'
import {
  trackDownloadModelModalShown,
  trackDownloadPromptLeft,
} from 'src/lib/analytics'
import {
  downloadTimeLeft,
  startMaiaDownload,
} from 'src/lib/engine/maiaDownloadPrompt'
import type Maia from 'src/lib/engine/maia'

/** Bar with the size done and the time left, while the model downloads. */
export const MaiaDownloadProgress: React.FC<{ maia?: Maia }> = ({ maia }) => {
  const percent = useSyncExternalStore(
    (listener) => maia?.onDownloadProgress(listener) ?? (() => undefined),
    () => maia?.downloadPercent ?? 0,
    () => 0,
  )
  const elapsed = maia ? (Date.now() - maia.downloadStartedAt) / 1000 : 0
  const timeLeft = downloadTimeLeft(percent, elapsed)
  return (
    <div className="relative flex h-8 w-full items-center overflow-hidden rounded-md border border-glass-border bg-glass px-3 md:h-10">
      <p className="z-10 text-xs text-white/90 md:text-sm">
        {percent > 0
          ? `${Math.round((MAIA_DOWNLOAD_MB * percent) / 100)} of ${MAIA_DOWNLOAD_MB}MB${timeLeft ? `, ${timeLeft}` : ''}`
          : 'Starting download...'}
      </p>
      <div
        className={`absolute left-0 top-0 z-0 h-full rounded-l-md bg-human-4 transition-all duration-500 ease-out ${
          percent === 0 ? 'animate-pulse' : ''
        }`}
        style={{ width: `${percent > 0 ? percent : 12}%` }}
      />
    </div>
  )
}

interface Props {
  maia?: Maia
  progress: number
  download: () => Promise<boolean>
  /** A download that started before this prompt appeared. */
  downloading?: boolean
}

export const DownloadModelModal: React.FC<Props> = ({
  maia,
  progress,
  download,
  downloading = false,
}: Props) => {
  const [startedDownload, setStartedDownload] = useState(false)
  const isDownloading = startedDownload || downloading
  const hasTrackedModalShown = useRef(false)

  useEffect(() => {
    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    // Track modal shown event once
    if (!hasTrackedModalShown.current) {
      const currentPage =
        typeof window !== 'undefined' ? window.location.pathname : 'unknown'
      trackDownloadModelModalShown('page_load', currentPage)
      hasTrackedModalShown.current = true
    }

    return () => {
      document.body.style.overflow = originalOverflow
    }
  }, [])

  const handleDownload = async () => {
    if (isDownloading || progress >= 100) return
    setStartedDownload(true)
    await startMaiaDownload(download, 'wall')
    setStartedDownload(false)
  }
  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center px-4 md:px-0"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.1 }}
      data-testid="download-modal"
      onTouchMove={(e) => e.preventDefault()}
    >
      <div className="pointer-events-auto absolute inset-0 bg-backdrop/90" />

      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 75% 60% at center top, rgba(239, 68, 68, 0.08) 0%, transparent 60%)',
        }}
      />
      <motion.div
        className="relative z-10 w-full md:max-w-[min(750px,50vw)]"
        initial={{ y: 10, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 10, opacity: 0 }}
        transition={{ duration: 0.2 }}
      >
        {/* What it is and why, then the two ways on. On a phone the buttons
            are full width and a thumb tall, the download first. */}
        <div className="relative flex w-full flex-col gap-3 rounded-lg border border-glass-border bg-glass p-5 text-left backdrop-blur-md md:gap-4 md:p-8">
          <h1 className="text-xl font-bold text-primary md:text-2xl">
            Download <span className="whitespace-nowrap">Maia-3</span> to
            continue
          </h1>

          <p className="text-sm leading-relaxed text-white/80 md:text-base">
            Maia runs on your device, so this page needs a one-time{' '}
            {MAIA_DOWNLOAD_MB} MB download. It is kept for your next visits.
          </p>

          {isDownloading || progress > 0 ? (
            <MaiaDownloadProgress maia={maia} />
          ) : null}

          <div className="mt-2 flex w-full flex-col gap-2 md:mt-4 md:flex-row-reverse">
            <button
              type="button"
              disabled={isDownloading || progress >= 100}
              className={`flex h-11 touch-manipulation select-none items-center justify-center gap-2 whitespace-nowrap rounded-md px-5 text-sm font-semibold text-white transition-colors duration-200 md:h-10 ${
                isDownloading || progress >= 100
                  ? 'cursor-not-allowed border border-human-4/30 bg-human-4/50'
                  : 'cursor-pointer bg-human-4 hover:bg-human-3 active:bg-human-4/80'
              }`}
              onClick={handleDownload}
            >
              {isDownloading ? (
                <span className="material-symbols-outlined animate-spin !text-lg">
                  progress_activity
                </span>
              ) : null}
              {isDownloading
                ? 'Downloading...'
                : `Download (${MAIA_DOWNLOAD_MB} MB)`}
            </button>

            <Link
              href="/"
              onClick={() =>
                trackDownloadPromptLeft(
                  window.location.pathname,
                  isDownloading,
                  progress,
                )
              }
              className="flex h-11 touch-manipulation select-none items-center justify-center rounded-md border border-glass-border bg-glass px-5 text-sm font-medium text-white/80 transition-colors duration-200 hover:bg-glass-strong md:h-10"
            >
              Return home
            </Link>
          </div>
        </div>
      </motion.div>
    </motion.div>
  )
}
