/*
 * public/maia-worker.js, run here with stand-ins for what a worker has
 * (IndexedDB, fetch, ONNX Runtime): which saved model it accepts, and where
 * it downloads the model from.
 */
import fs from 'node:fs'
import path from 'node:path'

const SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'public', 'maia-worker.js'),
  'utf8',
)

const SITE_URL = '/maia3/maia3_simplified.onnx'
const HOST_URL = 'https://dock2.csslab.ca/models/maia3-3.1.onnx.bin'
const MODEL_KEY = 'maia-rapid-model'

type Posted = { type: string; status?: string; message?: string }
type Saved = { id: string; url?: string; version?: string; data: unknown }

class FakeBlob {
  constructor(readonly parts: ArrayBuffer[]) {}
  async arrayBuffer() {
    return this.parts[0]
  }
}

/** As much of IndexedDB as the worker uses, over a Map. */
const fakeIndexedDB = (records: Map<string, Saved>) => {
  const request = <T>(result: () => T) => {
    const req: { result?: T; onsuccess?: () => void } = {}
    queueMicrotask(() => {
      req.result = result()
      req.onsuccess?.()
    })
    return req
  }
  const db = {
    objectStoreNames: { contains: () => true },
    transaction: () => {
      const tx: { oncomplete?: () => void; objectStore?: unknown } = {}
      const done = () => queueMicrotask(() => tx.oncomplete?.())
      tx.objectStore = () => ({
        get: (key: string) => request(() => records.get(key)),
        put: (record: Saved) => {
          records.set(record.id, record)
          done()
          return {}
        },
        delete: (key: string) => {
          records.delete(key)
          done()
          return {}
        },
      })
      return tx
    },
  }
  return { open: () => request(() => db) }
}

const fileAnswer = (bytes: Uint8Array) => ({
  ok: true,
  status: 200,
  headers: { get: () => null },
  arrayBuffer: async () => bytes.buffer,
})

/** An answer whose download breaks off after its first bytes. */
const brokenAnswer = () => ({
  ok: true,
  status: 200,
  headers: { get: () => '4' },
  body: {
    getReader: () => {
      let reads = 0
      return {
        read: async () => {
          if (reads++ === 0) return { done: false, value: new Uint8Array(2) }
          throw new TypeError('network error')
        },
      }
    },
  },
})

const startWorker = (records: Map<string, Saved>, fetchMock: jest.Mock) => {
  const posted: Posted[] = []
  const self: {
    location: { href: string }
    onmessage?: (e: { data: unknown }) => Promise<void>
  } = { location: { href: 'https://www.maiachess.com/v/abc/maia-worker.js' } }
  const ort = {
    env: { wasm: {} },
    InferenceSession: {
      create: jest.fn(async () => ({ release: () => undefined })),
    },
  }
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function(
    'self',
    'importScripts',
    'ort',
    'indexedDB',
    'fetch',
    'postMessage',
    'WebAssembly',
    'Blob',
    SOURCE,
  )(
    self,
    () => undefined,
    ort,
    fakeIndexedDB(records),
    fetchMock,
    (message: Posted) => posted.push(message),
    { Memory: function Memory() {} },
    FakeBlob,
  )
  const send = (data: unknown) => self.onmessage!({ data })
  const statuses = () =>
    posted.filter((m) => m.type === 'status').map((m) => m.status)
  const errors = () =>
    posted.filter((m) => m.type === 'error').map((m) => m.message)
  return { send, statuses, errors, ort }
}

const saved = (over: Partial<Saved> = {}): Map<string, Saved> =>
  new Map([
    [
      MODEL_KEY,
      {
        id: MODEL_KEY,
        url: SITE_URL,
        version: '3.1',
        data: new Uint8Array([1, 2, 3]).buffer,
        ...over,
      },
    ],
  ])

describe('the Maia worker', () => {
  it('uses a saved model of the right version, wherever it came from', async () => {
    // Saved from the site's own copy; the page now names the API's host.
    const records = saved()
    const fetchMock = jest.fn()
    const worker = startWorker(records, fetchMock)

    await worker.send({
      type: 'init',
      modelUrl: HOST_URL,
      fallbackUrl: SITE_URL,
      modelVersion: '3.1',
    })

    expect(worker.statuses()).toEqual(['loading', 'ready'])
    expect(fetchMock).not.toHaveBeenCalled()
    expect(records.get(MODEL_KEY)?.url).toBe(SITE_URL)
  })

  it.each([['3'], [undefined]])(
    'discards a saved model of version %s',
    async (version) => {
      const records = saved({ url: HOST_URL, version })
      const worker = startWorker(records, jest.fn())

      await worker.send({
        type: 'init',
        modelUrl: HOST_URL,
        modelVersion: '3.1',
      })

      expect(worker.statuses()).toEqual(['loading', 'no-cache'])
      expect(records.has(MODEL_KEY)).toBe(false)
    },
  )

  const download = async (fetchMock: jest.Mock, fallbackUrl?: string) => {
    const records = new Map<string, Saved>()
    const worker = startWorker(records, fetchMock)
    await worker.send({
      type: 'init',
      modelUrl: HOST_URL,
      fallbackUrl,
      modelVersion: '3.1',
    })
    await worker.send({ type: 'download', expectedBytes: 3 })
    return { worker, records, urls: fetchMock.mock.calls.map(([url]) => url) }
  }

  it("downloads the model from the page's URL and saves it", async () => {
    const fetchMock: jest.Mock = jest.fn(async () =>
      fileAnswer(new Uint8Array([7, 8, 9])),
    )
    const { worker, records, urls } = await download(fetchMock, SITE_URL)

    expect(urls).toEqual([HOST_URL])
    expect(fetchMock.mock.calls[0][1]).toEqual({ cache: 'no-cache' })
    expect(worker.statuses()).toEqual([
      'loading',
      'no-cache',
      'downloading',
      'ready',
    ])
    const record = records.get(MODEL_KEY)
    expect(record?.url).toBe(HOST_URL)
    expect(record?.version).toBe('3.1')
    expect(worker.errors()).toEqual([])
  })

  it.each([
    ['is not there', async () => ({ ok: false, status: 404 })],
    [
      'cannot be reached',
      async () => {
        throw new TypeError('Failed to fetch')
      },
    ],
    ['breaks off', async () => brokenAnswer()],
  ])("downloads the site's copy when the host's %s", async (_, first) => {
    const fetchMock = jest
      .fn()
      .mockImplementationOnce(first)
      .mockImplementation(async () => fileAnswer(new Uint8Array([7, 8, 9])))
    const { worker, records, urls } = await download(fetchMock, SITE_URL)

    expect(urls).toEqual([HOST_URL, SITE_URL])
    expect(worker.statuses().slice(-1)).toEqual(['ready'])
    expect(worker.errors()).toEqual([])
    // Saved under the URL it came from.
    expect(records.get(MODEL_KEY)?.url).toBe(SITE_URL)
  })

  it('reports the failure when there is nowhere else to ask', async () => {
    const notFound = () => jest.fn(async () => ({ ok: false, status: 404 }))
    const alone = await download(notFound())
    expect(alone.urls).toEqual([HOST_URL])
    expect(alone.worker.errors()).toEqual(['Failed to fetch model'])
    expect(alone.records.size).toBe(0)

    const both = await download(notFound(), SITE_URL)
    expect(both.urls).toEqual([HOST_URL, SITE_URL])
    expect(both.worker.errors()).toEqual(['Failed to fetch model'])
    expect(both.worker.statuses()).not.toContain('ready')
  })
})
