/**
 * Streaming GGUF download with HTTP-Range resume, running SHA-256, and a
 * pre-flight free-space check. Failures carry a stable `code` the provider
 * maps onto Remote errors.
 *
 * @module @deepseek-ai/dsh-model-registry-file/download
 */

import { createHash } from 'node:crypto'
import { open, rm, stat, statfs } from 'node:fs/promises'
import { dirname } from 'node:path'

/** Progress callback: cumulative received, declared total, smoothed speed. */
export interface DownloadEvents {
  onProgress(receivedBytes: number, totalBytes: number, bytesPerSecond: number): void
}

/** One download request. */
export interface DownloadRequest {
  readonly url: string
  readonly sha256: string
  readonly sizeBytes: number
  readonly destination: string
  readonly signal?: AbortSignal
  readonly fetchImpl?: typeof fetch
}

/** One download failure taxonomy; sizes ride INSUFFICIENT_SPACE for the Remote mapping. */
export type DownloadErrorCode = 'INSUFFICIENT_SPACE' | 'CHECKSUM_MISMATCH' | 'DOWNLOAD_FAILED'

/** Transfer/free-space pair an INSUFFICIENT_SPACE failure carries. */
export interface InsufficientSpaceSizes {
  readonly requiredBytes: number
  readonly availableBytes: number
}

/** Typed download failure; `code` is the stable taxonomy. */
export class DownloadError extends Error {
  /** One of INSUFFICIENT_SPACE | CHECKSUM_MISMATCH | DOWNLOAD_FAILED. */
  readonly code: DownloadErrorCode
  /** Declared transfer size and observed free space; present for INSUFFICIENT_SPACE. */
  readonly sizes?: InsufficientSpaceSizes

  /**
   * @param code - the stable failure taxonomy member.
   * @param message - human diagnostic.
   * @param sizes - transfer and free-space bytes for INSUFFICIENT_SPACE.
   * @param options - standard Error options (`cause` survives in-process).
   */
  constructor(
    code: DownloadErrorCode,
    message: string,
    sizes?: InsufficientSpaceSizes,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.code = code
    if (sizes !== undefined) this.sizes = sizes
  }
}

/**
 * Download `url` to `destination` and verify its SHA-256.
 * @param request - the transfer; `sizeBytes` is the manifest-declared size.
 * @param events - progress ticks during the body transfer.
 */
export async function downloadAndVerify(request: DownloadRequest, events: DownloadEvents): Promise<void> {
  const doFetch = request.fetchImpl ?? fetch
  const { bsize, bavail } = await statfs(dirname(request.destination))
  const available = bsize * bavail
  if (available < request.sizeBytes) {
    throw new DownloadError(
      'INSUFFICIENT_SPACE',
      `destination has ${String(available)} bytes free; the download needs ${String(request.sizeBytes)}`,
      { requiredBytes: request.sizeBytes, availableBytes: available },
    )
  }
  let resumeFrom = 0
  try {
    const existing = await stat(request.destination)
    if (existing.size > 0 && existing.size < request.sizeBytes) resumeFrom = existing.size
  } catch {
    // No partial file: a fresh download starts at zero. stat's ENOENT is the
    // expected first-run path; anything else surfaces in the fetch below.
  }
  let response: Response
  try {
    response = await doFetch(request.url, {
      headers: resumeFrom > 0 ? { range: `bytes=${String(resumeFrom)}-` } : {},
      ...request.signal === undefined ? {} : { signal: request.signal },
    })
  } catch (error: unknown) {
    throw new DownloadError('DOWNLOAD_FAILED', `could not reach ${request.url}`, undefined, { cause: error })
  }
  if (!response.ok) {
    throw new DownloadError('DOWNLOAD_FAILED', `${request.url} answered ${String(response.status)}`)
  }
  // A server that ignored Range answers 200 with the whole body: restart at zero.
  const resumed = response.status === 206
  if (!resumed) resumeFrom = 0
  const hash = createHash('sha256')
  const handle = await open(request.destination, resumed ? 'r+' : 'w')
  try {
    if (resumed) await hashPrefix(handle, resumeFrom, hash)
    // autoClose stays off: the finally block owns the handle's lifetime.
    const write = handle.createWriteStream({ start: resumeFrom, autoClose: false })
    let received = resumeFrom
    const startedAt = Date.now()
    const reader = response.body?.getReader()
    if (reader === undefined) throw new DownloadError('DOWNLOAD_FAILED', 'the fileserver sent no body')
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (request.signal?.aborted) throw new DownloadError('DOWNLOAD_FAILED', 'download aborted by caller')
      hash.update(value)
      received += value.byteLength
      write.write(value)
      const elapsedSeconds = Math.max((Date.now() - startedAt) / 1000, 0.001)
      events.onProgress(received, request.sizeBytes, Math.round((received - resumeFrom) / elapsedSeconds))
    }
    await new Promise<void>((resolve, reject) => {
      write.end((error: Error | null | undefined) => {
        if (error == null) resolve()
        else reject(error)
      })
    })
    // The finished stream still pins the shared handle; release it so the
    // finally block's handle.close() cannot wait on it forever.
    write.destroy()
    const digest = hash.digest('hex')
    if (digest !== request.sha256) {
      throw new DownloadError(
        'CHECKSUM_MISMATCH',
        `sha256 mismatch: expected ${request.sha256}, got ${digest}`,
      )
    }
  } catch (error: unknown) {
    await rm(request.destination, { force: true }).catch(() => {
      // Best-effort cleanup of a failed transfer; the temp dir sweep owns the rest.
    })
    throw error
  } finally {
    await handle.close()
  }
}

/** Feed the already-on-disk resume prefix into the running hash. */
function hashPrefix(handle: Awaited<ReturnType<typeof open>>, bytes: number, hash: ReturnType<typeof createHash>): Promise<void> {
  return new Promise((resolve, reject) => {
    const read = handle.createReadStream({ start: 0, end: bytes - 1, autoClose: false })
    read.on('data', (chunk) => { hash.update(chunk) })
    read.on('error', reject)
    read.on('end', () => { resolve() })
  })
}
