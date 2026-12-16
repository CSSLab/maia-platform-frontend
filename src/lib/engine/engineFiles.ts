import { API_HOST } from 'src/api/utils'
import { capture } from 'src/lib/posthogClient'

/**
 * Where the engines' files in public/ (Stockfish, ONNX Runtime and the Maia
 * worker) are fetched from: a folder named after their contents, which
 * browsers keep for a year (see next.config.js). Without the version (in
 * tests), straight from public/.
 */
const version = process.env.NEXT_PUBLIC_ENGINE_FILES_VERSION

export const ENGINE_FILES_BASE = version ? `/v/${version}` : ''

/**
 * The engines' two large files, from the API's host instead of the site's.
 *
 * ONNX Runtime's WebAssembly (11.8 MB, 2.8 MB as sent) and Stockfish's net
 * (1.2 MB) are downloaded by every new visitor: 9 GB a day in December 2026,
 * two fifths of what the site's host sent, and it bills by the byte once its
 * allowance is used. The API's host has the same files (its nginx image
 * fetches them from this repository) and bills nothing.
 *
 * A file's name there carries the first 12 characters of its SHA-256, so a
 * new version of a file here is a name the host doesn't have yet (a 404) and
 * never the wrong bytes; and the bytes are checked against the whole hash
 * before use, so the site only runs what it was built with. Whatever goes
 * wrong, the file is fetched from the site as before.
 *
 * NEXT_PUBLIC_ENGINE_FILES_HOST, if set, is asked instead of the API's host
 * (the address of its folder of files); "site" there puts every visit back
 * on the site's own copies.
 */
export type DirectEngineFile = { url: string; sha256: string }

const builtHashes = (): Record<string, string> => {
  try {
    return JSON.parse(process.env.NEXT_PUBLIC_ENGINE_FILE_HASHES ?? '{}')
  } catch {
    return {}
  }
}

/**
 * Where the API's host has `path` (of public/, e.g.
 * "stockfish/nn-61e7af4bb97d.nnue"): on the live site, for a file whose hash
 * the build recorded. Null otherwise.
 */
export const directEngineFile = (
  path: string,
  env: string | undefined = process.env.NODE_ENV,
  hashes: Record<string, string> = builtHashes(),
  host: string = process.env.NEXT_PUBLIC_ENGINE_FILES_HOST ||
    `${API_HOST}/engine`,
): DirectEngineFile | null => {
  const sha256 = hashes[path]
  if (env !== 'production' || !sha256 || host === 'site') return null
  const name = (path.split('/').pop() as string).replace(/\.[^.]+$/, '')
  return {
    url: `${host.replace(/\/$/, '')}/${name}.${sha256.slice(0, 12)}.bin`,
    sha256,
  }
}

/** How long the API's host has to start answering before the site is asked. */
export const ENGINE_FILE_ANSWER_MS = 8000

const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')

/** Why a file didn't come from the API's host, in a word. */
const reasonFor = (error: unknown) =>
  error instanceof Error && /^(http_\d+|hash|timeout)$/.test(error.message)
    ? error.message
    : 'network'

/** The file's bytes from the API's host. Throws if they can't be had. */
export const fetchDirectEngineFile = async (
  file: DirectEngineFile,
): Promise<ArrayBuffer> => {
  const controller = new AbortController()
  // For the answer to start, not for the download: a slow connection that
  // is getting the file keeps getting it.
  const timer = setTimeout(() => controller.abort(), ENGINE_FILE_ANSWER_MS)
  let response: Response
  try {
    response = await fetch(file.url, { signal: controller.signal })
  } catch (error) {
    throw controller.signal.aborted ? new Error('timeout') : error
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) throw new Error(`http_${response.status}`)
  const bytes = await response.arrayBuffer()
  if (hex(await crypto.subtle.digest('SHA-256', bytes)) !== file.sha256) {
    throw new Error('hash')
  }
  return bytes
}

/**
 * Tracked when a file had to come from the site: `reason` is "timeout",
 * "network" (the request couldn't be made), "http_404" and the like, or
 * "hash".
 */
export const reportEngineFileFallback = (
  file: string,
  reason: string,
  ms: number,
) => {
  try {
    capture('engine_file_direct_failed', { file, reason, ms })
  } catch {
    // Tracking never costs the visitor their engine.
  }
}

/**
 * `path`'s bytes: from the API's host where it has the file, else (and if
 * that fails) from the site, with `fromSite`.
 */
export const fetchEngineFile = async (
  path: string,
  fromSite: () => Promise<ArrayBuffer>,
  direct: DirectEngineFile | null = directEngineFile(path),
): Promise<ArrayBuffer> => {
  if (!direct) return fromSite()
  const started = Date.now()
  try {
    return await fetchDirectEngineFile(direct)
  } catch (error) {
    reportEngineFileFallback(path, reasonFor(error), Date.now() - started)
    return fromSite()
  }
}
