import {
  trackMaiaEngineFailed,
  trackMaiaEngineReady,
  trackMaiaInferenceFailed,
  trackMaiaModelLost,
  trackMaiaModelProtected,
  trackMaiaModelStoreFailed,
  trackMaiaModelStoredAsBytes,
} from 'src/lib/analytics'
import {
  protectMaiaModel,
  takeLostMaiaModelAge,
} from 'src/lib/engine/maiaDownloadPrompt'
import { API_HOST } from 'src/api/utils'
import Maia from '../lib/engine/maia'
import { MaiaStatus, MaiaEngine } from 'src/types'
import React, {
  ReactNode,
  useState,
  useMemo,
  useCallback,
  useEffect,
  useRef,
} from 'react'
import toast from 'react-hot-toast'

const MAIA_LOADING_TOAST_DELAY_MS = 800

/**
 * The Maia file's version. '3.1': same weights as '3', plus the pooled
 * `repr` output used by the human bars; bumped so cached copies of the old
 * file are refreshed. Human-bar requests carry it, and the server refuses
 * inputs from a Maia file its bars were not trained on.
 */
export const MAIA_MODEL_VERSION =
  process.env.NEXT_PUBLIC_MAIA_MODEL_VERSION ?? '3.1'

/** The site's own copy of the Maia file (public/maia3). */
const SITE_MODEL_URL = '/maia3/maia3_simplified.onnx'

/**
 * Where browsers download the Maia file (45.7 MB, once each). In production,
 * from the API's host, which holds the same file under its version and sits
 * behind Cloudflare's cache: from the site itself, on Vercel, the downloads
 * were about 40 GB a day, more than the plan's whole transfer allowance.
 * Elsewhere (next dev), the site's copy, which is also the fallback when the
 * host can't be reached or doesn't have this version. A saved model is kept
 * whichever of them it came from.
 */
const MAIA_MODEL_URL =
  process.env.NEXT_PUBLIC_MAIA_MODEL_URL ??
  (process.env.NODE_ENV === 'production'
    ? `${API_HOST}/models/maia3-${MAIA_MODEL_VERSION}.onnx.bin`
    : SITE_MODEL_URL)

export const MaiaEngineContext = React.createContext<MaiaEngine>({
  maia: undefined,
  status: 'loading',
  progress: 0,
  downloadModel: async () => {
    throw new Error('poorly provided MaiaEngineContext, missing downloadModel')
  },
  downloadFailed: false,
})

const MAX_INFERENCE_FAILURES_REPORTED = 5

export const MaiaEngineContextProvider: React.FC<{ children: ReactNode }> = ({
  children,
}: {
  children: ReactNode
}) => {
  const [status, setStatus] = useState<MaiaStatus>('loading')
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [downloadFailed, setDownloadFailed] = useState(false)
  const toastId = useRef<string | null>(null)
  const loadingToastTimerRef = useRef<number | null>(null)

  const storeFailed = useRef(false)
  const inferenceFailures = useRef(0)

  const maia = useMemo(() => {
    const model: Maia = new Maia({
      model: MAIA_MODEL_URL,
      fallbackModel: SITE_MODEL_URL,
      modelVersion: MAIA_MODEL_VERSION,
      setStatus: setStatus,
      setProgress: setProgress,
      setError: setError,
      onStoreFailed: (message, storage) => {
        storeFailed.current = true
        trackMaiaModelStoreFailed(message, storage)
      },
      onStoredAsBytes: trackMaiaModelStoredAsBytes,
      // The first few of a page: a runtime that has stopped working fails
      // every request until Maia has started again.
      onInferenceFailed: (message) => {
        inferenceFailures.current += 1
        if (inferenceFailures.current > MAX_INFERENCE_FAILURES_REPORTED) return
        trackMaiaInferenceFailed(
          message,
          window.location.pathname.split('/')[1] || 'home',
          model.restartCount,
        )
      },
    })
    return model
  }, [])

  const downloadModel = useCallback(async () => {
    try {
      setDownloadFailed(false)
      setStatus('downloading')
      await maia.downloadModel()
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download model')
      setDownloadFailed(true)
      setStatus('error')
      return false
    }
  }, [maia])

  const getStorageInfo = useCallback(async () => {
    return await maia.getStorageInfo()
  }, [maia])

  const clearStorage = useCallback(async () => {
    return await maia.clearStorage()
  }, [maia])

  // The download should only ever happen once: ask the browser to keep the
  // model, and report it if the browser has lost one it had.
  useEffect(() => {
    if (status === 'ready' && !storeFailed.current) {
      protectMaiaModel().then((granted) => {
        if (granted !== null) trackMaiaModelProtected(granted)
      })
    } else if (status === 'no-cache') {
      const days = takeLostMaiaModelAge()
      if (days !== null) trackMaiaModelLost(days)
    }
  }, [status])

  // How Maia's start went, once a page (a download doesn't count as a start).
  const startedAt = useRef(Date.now())
  const startReported = useRef(false)
  useEffect(() => {
    if (status === 'no-cache' || status === 'downloading') {
      startReported.current = true
    }
    if (startReported.current || (status !== 'ready' && status !== 'error')) {
      return
    }
    startReported.current = true
    const page = window.location.pathname.split('/')[1] || 'home'
    const seconds = (Date.now() - startedAt.current) / 1000
    if (status === 'ready') {
      trackMaiaEngineReady(seconds, page, maia.restartCount)
    } else {
      trackMaiaEngineFailed(error ?? '', seconds, page, maia.restartCount)
    }
  }, [status, error, maia])

  // Toast notifications for Maia model status
  useEffect(() => {
    return () => {
      if (
        loadingToastTimerRef.current !== null &&
        typeof window !== 'undefined'
      ) {
        window.clearTimeout(loadingToastTimerRef.current)
        loadingToastTimerRef.current = null
      }
      if (toastId.current) {
        toast.dismiss(toastId.current)
        toastId.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (status === 'loading') {
      if (
        typeof window === 'undefined' ||
        toastId.current ||
        loadingToastTimerRef.current !== null
      ) {
        return
      }

      loadingToastTimerRef.current = window.setTimeout(() => {
        loadingToastTimerRef.current = null
        if (!toastId.current) {
          toastId.current = toast.loading('Loading Maia...')
        }
      }, MAIA_LOADING_TOAST_DELAY_MS)
      return
    }

    if (
      loadingToastTimerRef.current !== null &&
      typeof window !== 'undefined'
    ) {
      window.clearTimeout(loadingToastTimerRef.current)
      loadingToastTimerRef.current = null
    }

    if (status === 'no-cache' || status === 'downloading') {
      if (toastId.current) {
        toast.dismiss(toastId.current)
        toastId.current = null
      }
      return
    }

    if (status === 'ready') {
      // Only show success if a loading toast was visible.
      if (toastId.current) {
        toast.success('Loaded Maia! Analysis is ready', {
          id: toastId.current,
        })
        toastId.current = null
      }
    } else if (status === 'error') {
      const message = error
        ? `Failed to load Maia model: ${error}`
        : 'Failed to load Maia model'
      if (toastId.current) {
        toast.error(message, {
          id: toastId.current,
        })
        toastId.current = null
      } else {
        toast.error(message)
      }
    }
  }, [status, error])

  return (
    <MaiaEngineContext.Provider
      value={{
        maia,
        status,
        progress,
        downloadModel,
        downloadFailed,
      }}
    >
      {children}
    </MaiaEngineContext.Provider>
  )
}
