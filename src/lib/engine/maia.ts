import { MaiaStatus } from 'src/types'

import {
  mirrorMove,
  preprocessMaia3,
  allPossibleMovesMaia3Reversed,
} from './tensor'
import { MaiaModelStorage } from './storage'
import {
  ENGINE_FILES_BASE,
  directEngineFile,
  reportEngineFileFallback,
} from './engineFiles'

/**
 * Holds the logits the Maia worker returns. onnxruntime-web's Tensor was used
 * for this, but importing it put the whole ORT runtime (~480 KB of minified
 * JS) in the bundle every page loads; inference runs in the worker, which
 * loads ORT itself.
 */
class Tensor {
  constructor(
    readonly type: 'float32',
    readonly data: Float32Array,
    readonly dims: readonly number[],
  ) {}
}

interface MaiaOptions {
  model: string
  /** Where to download the model if `model` can't be reached. */
  fallbackModel?: string
  modelVersion: string
  setStatus: (status: MaiaStatus) => void
  setProgress: (progress: number) => void
  setError: (error: string) => void
  /** Downloaded, but the browser wouldn't save it. */
  onStoreFailed?: (
    message: string,
    storage: { quota_mb?: number; usage_mb?: number },
  ) => void
  /** Saved as plain bytes, because the browser refused it as a Blob. */
  onStoredAsBytes?: (message: string) => void
  /** A request to the running model failed. */
  onInferenceFailed?: (message: string) => void
}

interface InferenceOutput {
  logitsMove: Float32Array
  logitsValue: Float32Array
  /** Pooled representation (batch x 512); null if the model lacks `repr`. */
  repr: Float32Array | null
}

/** Raw Maia3 outputs for one position, as used by the human bars. */
export interface Maia3RawOutput {
  /** Softmax of the value logits: [loss, draw, win] for the side to move. */
  value: [number, number, number]
  /** Pooled representation (512 floats); null if the model lacks `repr`. */
  repr: Float32Array | null
  /** Move probabilities by UCI move, when asked for (`policy: true`). */
  policy?: Record<string, number>
}

export const MAIA3_REPR_DIM = 512

interface PendingInference {
  resolve: (value: InferenceOutput) => void
  reject: (error: Error) => void
}

export interface MaiaInferenceOptions {
  /** Higher runs first; equal priorities run in request order. */
  priority?: number
  /** Drops the request if it is aborted before it reaches the worker. */
  signal?: AbortSignal
}

/** Request priorities: the site's own analysis runs at `normal`. */
export const MAIA_PRIORITY = { background: -1, normal: 0 } as const

interface QueuedInference extends PendingInference {
  id: number
  message: Record<string, unknown>
  transfer: Transferable[]
  priority: number
  signal?: AbortSignal
}

const abortError = () => new DOMException('Inference aborted', 'AbortError')

/**
 * maia3_simplified.onnx's size, for the download's progress where the file
 * is sent compressed and so without a length (the site's own copy).
 */
const MAIA_MODEL_BYTES = 45_683_801
// Of public/: the file ONNX Runtime runs on.
const RUNTIME_WASM = 'ort/ort-wasm-simd-threaded.wasm'

/**
 * Starting ONNX Runtime reserves a shared WebAssembly memory of up to 4 GB.
 * On an iPhone, reloading the analysis page can fail that reservation
 * ("no available backend found. ERR: [wasm] RangeError: Out of memory")
 * while the previous page's memory is still held. ONNX Runtime does not try
 * again in the same worker, so Maia starts again in a new one, a little
 * later, before reporting an error.
 */
export const MAIA_RESTART_DELAYS_MS = [1000, 3000, 8000, 15000]
// Also without memory: the runtime's WebAssembly aborting ("Aborted(). Build
// with -sASSERTIONS for more info.") and "failed to allocate a buffer" for
// the model, both seen on Android phones.
const isRuntimeStartFailure = (message: string) =>
  /out of memory|initWasm|Aborted\(|failed to allocate/i.test(message)

/**
 * ONNX Runtime's WebAssembly aborted while running the model. It does not
 * recover in that worker: every later request fails the same way (95 errors
 * in one visit to the analysis page, one for each position shown).
 */
const isRuntimeAbort = (message: string) => /Aborted\(/.test(message)

interface PendingDownload {
  resolve: () => void
  reject: (error: Error) => void
}

class Maia {
  private worker: Worker | null = null
  private downloadListeners = new Set<() => void>()
  private reportedTens = 0
  /** How far the download is, for showing it. */
  public downloadPercent = 0
  public downloadStartedAt = 0
  private options: MaiaOptions
  private storage: MaiaModelStorage
  private pendingInferences: Map<number, PendingInference> = new Map()
  /**
   * Requests wait here and go to the worker one at a time, so a request can
   * jump ahead of lower-priority ones and stale ones can be dropped (the
   * worker would otherwise run every queued request in order).
   */
  private queue: QueuedInference[] = []
  private inFlightId: number | null = null
  private pendingDownload: PendingDownload | null = null
  private downloadPromise: Promise<void> | null = null
  private nextRequestId = 0
  private restarts = 0

  constructor(options: MaiaOptions) {
    this.options = options
    this.storage = new MaiaModelStorage()
    this.initialize(options.model, options.modelVersion)
  }

  private initialize(modelUrl: string, modelVersion: string) {
    if (typeof window === 'undefined' || typeof Worker === 'undefined') {
      return
    }

    this.worker = new Worker(`${ENGINE_FILES_BASE}/maia-worker.js`)

    this.worker.onmessage = (e) => {
      const msg = e.data

      switch (msg.type) {
        case 'status':
          this.options.setStatus(msg.status)
          if (msg.status === 'ready') {
            this.options.setProgress(100)
            this.pendingDownload?.resolve()
            this.pendingDownload = null
            this.downloadPromise = null
          }
          break

        case 'progress': {
          this.downloadPercent = msg.progress
          this.downloadListeners.forEach((listener) => listener())
          const tens = Math.floor(msg.progress / 10) * 10
          if (tens !== this.reportedTens) {
            this.reportedTens = tens
            this.options.setProgress(tens)
          }
          break
        }

        case 'store-failed':
          this.options.onStoreFailed?.(msg.message, msg.storage ?? {})
          break

        case 'stored-as-bytes':
          this.options.onStoredAsBytes?.(msg.message)
          break

        // ONNX Runtime's WebAssembly had to come from the site.
        case 'runtime-file-failed':
          reportEngineFileFallback(RUNTIME_WASM, msg.reason, msg.ms)
          break

        case 'error': {
          if (msg.id !== undefined) {
            const pending = this.pendingInferences.get(msg.id)
            if (pending) {
              pending.reject(new Error(msg.message))
              this.pendingInferences.delete(msg.id)
            }
            this.options.onInferenceFailed?.(msg.message)
            if (isRuntimeAbort(msg.message)) {
              this.runtimeAborted(msg.message, modelUrl, modelVersion)
            } else {
              this.inferenceSettled(msg.id)
            }
          } else if (
            isRuntimeStartFailure(msg.message) &&
            this.restarts < MAIA_RESTART_DELAYS_MS.length
          ) {
            this.restart(modelUrl, modelVersion)
          } else {
            this.options.setError(msg.message)
            this.options.setStatus('error')
            this.pendingDownload?.reject(new Error(msg.message))
            this.pendingDownload = null
            this.downloadPromise = null
          }
          break
        }

        case 'inference-result': {
          const pending = this.pendingInferences.get(msg.id)
          if (pending) {
            pending.resolve({
              logitsMove: new Float32Array(msg.logitsMove),
              logitsValue: new Float32Array(msg.logitsValue),
              repr: msg.repr ? new Float32Array(msg.repr) : null,
            })
            this.pendingInferences.delete(msg.id)
          }
          this.inferenceSettled(msg.id)
          break
        }
      }
    }

    this.worker.onerror = (err) => {
      console.error('Maia worker error:', err)
      const error = new Error(err.message || 'Worker crashed')
      this.options.setError(error.message)
      this.options.setStatus('error')
      this.pendingDownload?.reject(error)
      this.pendingDownload = null
      this.downloadPromise = null
      for (const pending of Array.from(this.pendingInferences.values())) {
        pending.reject(error)
      }
      this.pendingInferences.clear()
      for (const job of this.queue.splice(0)) job.reject(error)
      this.inFlightId = null
    }

    const fallbackUrl = this.options.fallbackModel
    // ONNX Runtime's WebAssembly on the API's host, which the worker tries
    // before the site's copy (see engineFiles.ts).
    const runtimeFile = directEngineFile(RUNTIME_WASM)
    this.worker.postMessage({
      type: 'init',
      modelUrl,
      modelVersion,
      ...(fallbackUrl && fallbackUrl !== modelUrl ? { fallbackUrl } : {}),
      ...(runtimeFile ? { runtimeFile } : {}),
    })
  }

  /**
   * Starts Maia in a new worker after a delay. A download in progress is
   * resolved when the new worker reports that the model is ready (the worker
   * stores the model before starting the runtime).
   */
  private restart(modelUrl: string, modelVersion: string) {
    const delay = MAIA_RESTART_DELAYS_MS[this.restarts++]
    this.worker?.terminate()
    this.worker = null
    this.options.setStatus('loading')
    setTimeout(() => this.initialize(modelUrl, modelVersion), delay)
  }

  /**
   * The runtime aborted while running the model: what is waiting fails with
   * it, and Maia starts again in a new worker, as it does when it cannot
   * start (the pages ask again once it is ready). When that has been tried
   * as often as allowed, Maia reports the error and takes no more requests,
   * rather than failing each one.
   */
  private runtimeAborted(
    message: string,
    modelUrl: string,
    modelVersion: string,
  ) {
    const error = new Error(message)
    for (const pending of Array.from(this.pendingInferences.values())) {
      pending.reject(error)
    }
    this.pendingInferences.clear()
    for (const job of this.queue.splice(0)) job.reject(error)
    this.inFlightId = null
    if (this.restarts < MAIA_RESTART_DELAYS_MS.length) {
      this.restart(modelUrl, modelVersion)
      return
    }
    this.worker?.terminate()
    this.worker = null
    this.options.setError(message)
    this.options.setStatus('error')
  }

  /** How many times Maia has started again for lack of memory. */
  public get restartCount() {
    return this.restarts
  }

  public onDownloadProgress = (listener: () => void) => {
    this.downloadListeners.add(listener)
    return () => {
      this.downloadListeners.delete(listener)
    }
  }

  public async downloadModel() {
    if (!this.worker) throw new Error('Worker not initialized')
    if (this.downloadPromise) {
      return this.downloadPromise
    }

    this.reportedTens = 0
    this.downloadPercent = 0
    this.downloadStartedAt = Date.now()
    this.options.setProgress(0)

    this.downloadPromise = new Promise<void>((resolve, reject) => {
      this.pendingDownload = { resolve, reject }
      this.worker!.postMessage({
        type: 'download',
        expectedBytes: MAIA_MODEL_BYTES,
      })
    })

    return this.downloadPromise
  }

  public async getStorageInfo() {
    return await this.storage.getStorageInfo()
  }

  public async clearStorage() {
    return await this.storage.clearAllStorage()
  }

  private runInference(
    tokens: Float32Array,
    eloSelfs: Float32Array,
    eloOppos: Float32Array,
    batchSize: number,
    options: MaiaInferenceOptions = {},
  ): Promise<InferenceOutput> {
    if (!this.worker) {
      return Promise.reject(new Error('Worker not initialized'))
    }
    const { signal, priority = MAIA_PRIORITY.normal } = options
    if (signal?.aborted) return Promise.reject(abortError())

    const id = this.nextRequestId++

    return new Promise((resolve, reject) => {
      const job: QueuedInference = {
        id,
        // Transfer the ArrayBuffers for a zero-copy send
        message: {
          type: 'inference',
          id,
          tokens: tokens.buffer,
          eloSelfs: eloSelfs.buffer,
          eloOppos: eloOppos.buffer,
          batchSize,
        },
        transfer: [tokens.buffer, eloSelfs.buffer, eloOppos.buffer],
        priority,
        signal,
        resolve,
        reject,
      }
      signal?.addEventListener(
        'abort',
        () => {
          const index = this.queue.indexOf(job)
          if (index >= 0) {
            this.queue.splice(index, 1)
            reject(abortError())
          }
        },
        { once: true },
      )
      this.queue.push(job)
      this.pumpInferences()
    })
  }

  /** Sends the highest-priority queued request when the worker is free. */
  private pumpInferences() {
    if (this.inFlightId !== null || !this.worker) return
    let best = -1
    for (let i = 0; i < this.queue.length; i++) {
      if (best < 0 || this.queue[i].priority > this.queue[best].priority) {
        best = i
      }
    }
    if (best < 0) return
    const [job] = this.queue.splice(best, 1)
    this.pendingInferences.set(job.id, {
      resolve: job.resolve,
      reject: job.reject,
    })
    this.inFlightId = job.id
    this.worker.postMessage(job.message, job.transfer)
  }

  private inferenceSettled(id: number) {
    if (id !== this.inFlightId) return
    this.inFlightId = null
    this.pumpInferences()
  }

  /**
   * Evaluates a chess position using the Maia3 model (off main thread).
   */
  async evaluateMaia3(board: string, eloSelf: number, eloOppo: number) {
    const { boardTokens, legalMoves } = preprocessMaia3(board)

    const { logitsMove, logitsValue } = await this.runInference(
      // a copy: the tokens are transferred to the worker, and preprocessMaia3
      // keeps its result for the next request
      boardTokens.slice(),
      Float32Array.from([eloSelf]),
      Float32Array.from([eloOppo]),
      1,
    )

    const policyTensor = new Tensor('float32', logitsMove, [logitsMove.length])
    const valueTensor = new Tensor('float32', logitsValue, [logitsValue.length])

    return processOutputsMaia3(board, policyTensor, valueTensor, legalMoves)
  }

  /**
   * Evaluates a batch of chess positions using the Maia3 model (off main thread).
   */
  async batchEvaluateMaia3(
    boards: string[],
    eloSelfs: number[],
    eloOppos: number[],
    options?: MaiaInferenceOptions,
  ) {
    const batchSize = boards.length
    const boardInputs: Float32Array[] = []
    const legalMovesArr: Float32Array[] = []

    for (let i = 0; i < batchSize; i++) {
      const { boardTokens, legalMoves } = preprocessMaia3(boards[i])
      boardInputs.push(boardTokens)
      legalMovesArr.push(legalMoves)
    }

    const combinedTokens = new Float32Array(batchSize * 64 * 12)
    for (let i = 0; i < batchSize; i++) {
      combinedTokens.set(boardInputs[i], i * 64 * 12)
    }

    const start = performance.now()
    const { logitsMove, logitsValue } = await this.runInference(
      combinedTokens,
      Float32Array.from(eloSelfs),
      Float32Array.from(eloOppos),
      batchSize,
      options,
    )
    const end = performance.now()

    const results = []
    const moveLogitsPerItem = 4352
    const valueLogitsPerItem = 3

    for (let i = 0; i < batchSize; i++) {
      const moveStart = i * moveLogitsPerItem
      const policyLogits = logitsMove.slice(
        moveStart,
        moveStart + moveLogitsPerItem,
      )
      const policyTensor = new Tensor('float32', policyLogits, [
        moveLogitsPerItem,
      ])

      const valueStart = i * valueLogitsPerItem
      const valueLogitsSlice = logitsValue.slice(
        valueStart,
        valueStart + valueLogitsPerItem,
      )
      const valueTensor = new Tensor('float32', valueLogitsSlice, [
        valueLogitsPerItem,
      ])

      const { policy, value } = processOutputsMaia3(
        boards[i],
        policyTensor,
        valueTensor,
        legalMovesArr[i],
      )

      results.push({ policy, value })
    }

    return { result: results, time: end - start }
  }

  /**
   * Raw Maia3 outputs for a batch of positions: the value probabilities
   * [loss, draw, win] for the side to move and the pooled representation;
   * with `policy: true` also the move probabilities (the human bars' likely
   * moves), otherwise the policy post-processing is skipped.
   */
  async batchEvaluateMaia3Raw(
    boards: string[],
    eloSelfs: number[],
    eloOppos: number[],
    options?: MaiaInferenceOptions & { policy?: boolean },
  ): Promise<Maia3RawOutput[]> {
    const batchSize = boards.length
    if (batchSize === 0) return []

    const combinedTokens = new Float32Array(batchSize * 64 * 12)
    const legal: Float32Array[] = []
    for (let i = 0; i < batchSize; i++) {
      const { boardTokens, legalMoves } = preprocessMaia3(boards[i])
      combinedTokens.set(boardTokens, i * 64 * 12)
      legal.push(legalMoves)
    }

    const { logitsMove, logitsValue, repr } = await this.runInference(
      combinedTokens,
      Float32Array.from(eloSelfs),
      Float32Array.from(eloOppos),
      batchSize,
      options,
    )

    const moveLogitsPerItem = 4352
    const out: Maia3RawOutput[] = []
    for (let i = 0; i < batchSize; i++) {
      const value = logitsValue.subarray(i * 3, i * 3 + 3)
      out.push({
        value: maia3ValueSoftmax(value),
        repr: repr
          ? repr.slice(i * MAIA3_REPR_DIM, (i + 1) * MAIA3_REPR_DIM)
          : null,
        ...(options?.policy
          ? {
              policy: processOutputsMaia3(
                boards[i],
                new Tensor(
                  'float32',
                  logitsMove.slice(
                    i * moveLogitsPerItem,
                    (i + 1) * moveLogitsPerItem,
                  ),
                  [moveLogitsPerItem],
                ),
                new Tensor('float32', value.slice(), [3]),
                legal[i],
              ).policy,
            }
          : {}),
      })
    }
    return out
  }
}

/**
 * Softmax over one position's value logits [loss, draw, win] (side to move),
 * computed in float64.
 */
export function maia3ValueSoftmax(
  logits: ArrayLike<number>,
): [number, number, number] {
  const m = Math.max(logits[0], logits[1], logits[2])
  const e0 = Math.exp(logits[0] - m)
  const e1 = Math.exp(logits[1] - m)
  const e2 = Math.exp(logits[2] - m)
  const sum = e0 + e1 + e2
  return [e0 / sum, e1 / sum, e2 / sum]
}

/**
 * Processes maia3 ONNX outputs. Maia3 outputs LDW (loss/draw/win) logits
 * and uses a 4352-dimensional move space.
 */
function processOutputsMaia3(
  fen: string,
  logits_move: Tensor,
  logits_value: Tensor,
  legalMoves: Float32Array,
) {
  const logits = logits_move.data as Float32Array
  const wdl = logits_value.data as Float32Array

  // Model output channels: index 0 = Loss, 1 = Draw, 2 = Win (for side-to-move)
  const maxWdl = Math.max(wdl[0], wdl[1], wdl[2])
  const expL = Math.exp(wdl[0] - maxWdl)
  const expD = Math.exp(wdl[1] - maxWdl)
  const expW = Math.exp(wdl[2] - maxWdl)
  const sumExp = expL + expD + expW
  let winProb = (expW + 0.5 * expD) / sumExp

  let black_flag = false
  if (fen.split(' ')[1] === 'b') {
    black_flag = true
    winProb = 1 - winProb
  }

  winProb = Math.round(winProb * 10000) / 10000

  const legalMoveIndices = legalMoves
    .map((value, index) => (value > 0 ? index : -1))
    .filter((index) => index !== -1)

  const legalMovesMirrored = []
  for (const moveIndex of legalMoveIndices) {
    let move = allPossibleMovesMaia3Reversed[moveIndex]
    if (black_flag) {
      move = mirrorMove(move)
    }
    legalMovesMirrored.push(move)
  }

  const legalLogits = legalMoveIndices.map((idx) => logits[idx])
  const maxLogit = Math.max(...legalLogits)
  const expLogits = legalLogits.map((logit) => Math.exp(logit - maxLogit))
  const sumExpMoves = expLogits.reduce((a, b) => a + b, 0)
  const probs = expLogits.map((expLogit) => expLogit / sumExpMoves)

  const moveProbs: Record<string, number> = {}
  for (let i = 0; i < legalMoveIndices.length; i++) {
    moveProbs[legalMovesMirrored[i]] = probs[i]
  }

  const sortedMoveProbs = Object.keys(moveProbs)
    .sort((a, b) => moveProbs[b] - moveProbs[a])
    .reduce(
      (acc, key) => {
        acc[key] = moveProbs[key]
        return acc
      },
      {} as Record<string, number>,
    )

  return { policy: sortedMoveProbs, value: winProb }
}

export default Maia
