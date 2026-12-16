jest.mock('src/lib/posthogClient', () => ({ capture: jest.fn() }))

import { createHash, webcrypto } from 'node:crypto'

import { capture } from 'src/lib/posthogClient'

import {
  ENGINE_FILE_ANSWER_MS,
  directEngineFile,
  fetchEngineFile,
} from './engineFiles'

type EngineFiles = typeof import('./engineFiles')

const baseFor = () => {
  let base = ''
  jest.isolateModules(() => {
    base = jest.requireActual<EngineFiles>('./engineFiles').ENGINE_FILES_BASE
  })
  return base
}

describe('ENGINE_FILES_BASE', () => {
  const saved = process.env.NEXT_PUBLIC_ENGINE_FILES_VERSION
  afterEach(() => {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_ENGINE_FILES_VERSION
    else process.env.NEXT_PUBLIC_ENGINE_FILES_VERSION = saved
  })

  it('names the version of the files', () => {
    process.env.NEXT_PUBLIC_ENGINE_FILES_VERSION = 'abc123'
    expect(baseFor()).toBe('/v/abc123')
  })

  it('is public/ itself without one', () => {
    delete process.env.NEXT_PUBLIC_ENGINE_FILES_VERSION
    expect(baseFor()).toBe('')
  })
})

const NET = 'stockfish/nn-61e7af4bb97d.nnue'
const BYTES = new Uint8Array([9, 8, 7, 6])
const SHA256 = createHash('sha256').update(BYTES).digest('hex')

describe('directEngineFile', () => {
  it("is the file's name and the start of its hash, on the API's host", () => {
    expect(directEngineFile(NET, 'production', { [NET]: SHA256 })).toEqual({
      url: `https://dock2.csslab.ca/engine/nn-61e7af4bb97d.${SHA256.slice(0, 12)}.bin`,
      sha256: SHA256,
    })
    expect(
      directEngineFile('ort/ort-wasm-simd-threaded.wasm', 'production', {
        'ort/ort-wasm-simd-threaded.wasm': SHA256,
      })?.url,
    ).toBe(
      `https://dock2.csslab.ca/engine/ort-wasm-simd-threaded.${SHA256.slice(0, 12)}.bin`,
    )
  })

  it('is on another host, or nowhere, when the environment says so', () => {
    const hashes = { [NET]: SHA256 }
    expect(
      directEngineFile(NET, 'production', hashes, 'http://localhost:3212/e/')
        ?.url,
    ).toBe(`http://localhost:3212/e/nn-61e7af4bb97d.${SHA256.slice(0, 12)}.bin`)
    expect(directEngineFile(NET, 'production', hashes, 'site')).toBeNull()
  })

  it('is nothing off the live site, or for a file the build has no hash of', () => {
    expect(directEngineFile(NET, 'development', { [NET]: SHA256 })).toBeNull()
    expect(directEngineFile(NET, 'test', { [NET]: SHA256 })).toBeNull()
    expect(directEngineFile(NET, 'production', {})).toBeNull()
    // As the tests run: no hashes, not production.
    expect(directEngineFile(NET)).toBeNull()
  })
})

describe('fetchEngineFile', () => {
  const realFetch = global.fetch
  const realCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
  const direct = {
    url: 'https://api.example/engine/net.abc.bin',
    sha256: SHA256,
  }
  const SITE = new Uint8Array([1]).buffer
  const fromSite = jest.fn(async () => SITE)
  let fetchMock: jest.Mock

  beforeAll(() => {
    Object.defineProperty(globalThis, 'crypto', {
      value: webcrypto,
      configurable: true,
    })
  })
  afterAll(() => {
    if (realCrypto) Object.defineProperty(globalThis, 'crypto', realCrypto)
  })
  beforeEach(() => {
    fetchMock = jest.fn()
    global.fetch = fetchMock as unknown as typeof fetch
    fromSite.mockClear()
    ;(capture as jest.Mock).mockClear()
  })
  afterEach(() => {
    global.fetch = realFetch
    jest.useRealTimers()
  })

  const answer = (status: number, bytes: Uint8Array) => ({
    ok: status >= 200 && status < 300,
    status,
    arrayBuffer: async () => bytes.buffer,
  })
  const reasons = () =>
    (capture as jest.Mock).mock.calls.map(([event, props]) => [
      event,
      props.file,
      props.reason,
    ])

  it("takes the API's host's file when it is the file the site was built with", async () => {
    fetchMock.mockResolvedValue(answer(200, BYTES))

    const bytes = await fetchEngineFile(NET, fromSite, direct)

    expect(new Uint8Array(bytes)).toEqual(BYTES)
    expect(fetchMock.mock.calls[0][0]).toBe(direct.url)
    expect(fromSite).not.toHaveBeenCalled()
    expect(capture).not.toHaveBeenCalled()
  })

  it.each([
    [
      'other bytes',
      () => Promise.resolve(answer(200, new Uint8Array([1, 2]))),
      'hash',
    ],
    [
      'no such file',
      () => Promise.resolve(answer(404, new Uint8Array())),
      'http_404',
    ],
    [
      'no answer',
      () => Promise.reject(new TypeError('Failed to fetch')),
      'network',
    ],
  ])(
    "takes the site's after %s, and says why",
    async (_what, respond, reason) => {
      fetchMock.mockImplementation(respond)

      await expect(fetchEngineFile(NET, fromSite, direct)).resolves.toBe(SITE)

      expect(fromSite).toHaveBeenCalledTimes(1)
      expect(reasons()).toEqual([['engine_file_direct_failed', NET, reason]])
    },
  )

  it("takes the site's when the API's host doesn't start answering", async () => {
    jest.useFakeTimers()
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          )
        }),
    )

    const fetched = fetchEngineFile(NET, fromSite, direct)
    await jest.advanceTimersByTimeAsync(ENGINE_FILE_ANSWER_MS)

    await expect(fetched).resolves.toBe(SITE)
    expect(reasons()).toEqual([['engine_file_direct_failed', NET, 'timeout']])
  })

  it("asks only the site where the API's host has no such file", async () => {
    await expect(fetchEngineFile(NET, fromSite, null)).resolves.toBe(SITE)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(capture).not.toHaveBeenCalled()
  })
})
