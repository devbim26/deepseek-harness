/**
 * Programmable internal-fileserver mock: one `node:http` server serving the
 * current manifest at `/manifest.json` and GGUF bytes at `/models/<id>.gguf`
 * with single-range support. `disconnect()` aborts in-flight sockets and
 * refuses new ones until `reconnect()`.
 *
 * @module @deepseek-ai/dsh-fileserver-mock
 */

import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'

/** One served model: id, raw GGUF bytes, optional sha256 override. */
export interface FileserverModelSpec {
  readonly id: string
  readonly bytes: Uint8Array
  /** Defaults to the SHA-256 of {@link FileserverModelSpec.bytes}. */
  readonly sha256?: string
}

/** The running mock. */
export interface FileserverMock {
  /** Server base URL (`http://127.0.0.1:<port>`). */
  readonly url: string
  /** `manifest.json` URL to configure the provider with. */
  readonly manifestUrl: string
  /** Replace the manifest's model set (recomputes ggufUrl/sizeBytes/sha256). */
  setManifest(models: readonly FileserverModelSpec[]): void
  /** Serve a raw manifest body verbatim (broken-manifest cases). */
  serveRawManifest(body: string): void
  /** Serve GGUF bytes for one spec (id must be in the manifest set). */
  gguf(spec: FileserverModelSpec): void
  /** Abort in-flight connections and refuse new ones. */
  disconnect(): void
  /** Accept connections again after {@link FileserverMock.disconnect}. */
  reconnect(): void
  /** Stop the server; rejects if the port cannot close. */
  close(): Promise<void>
}

/**
 * Start the mock on an ephemeral port.
 * @returns the running mock.
 */
export async function createFileserverMock(): Promise<FileserverMock> {
  const files = new Map<string, { bytes: Uint8Array; sha256: string }>()
  let manifestBody: string = JSON.stringify({ version: 1, models: [] })
  let accepting = true
  const sockets = new Set<Socket>()
  const server: Server = createServer((request, response) => {
    if (!accepting) {
      response.destroy()
      return
    }
    const url = new URL(request.url ?? '/', 'http://mock.local')
    if (url.pathname === '/manifest.json') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(manifestBody)
      return
    }
    const gguf = /^\/models\/(.+)\.gguf$/.exec(url.pathname)
    if (gguf !== null && request.method === 'GET') {
      const file = files.get(`${gguf[1]}.gguf`)
      if (file === undefined) {
        response.writeHead(404).end()
        return
      }
      const range = /^bytes=(\d+)-$/.exec(request.headers.range ?? '')
      if (range !== null) {
        const start = Number(range[1])
        if (start >= file.bytes.byteLength) {
          response.writeHead(416, { 'content-range': `bytes */${String(file.bytes.byteLength)}` }).end()
          return
        }
        const slice = file.bytes.subarray(start)
        response.writeHead(206, {
          'content-type': 'application/octet-stream',
          'content-length': String(slice.byteLength),
          'content-range': `bytes ${String(start)}-${String(file.bytes.byteLength - 1)}/${String(file.bytes.byteLength)}`,
        })
        response.end(slice)
        return
      }
      response.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-length': String(file.bytes.byteLength),
        'accept-ranges': 'bytes',
      })
      response.end(file.bytes)
      return
    }
    response.writeHead(404).end()
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => { sockets.delete(socket) })
    if (!accepting) socket.destroy()
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  const { address, port } = server.address() as AddressInfo
  const url = `http://${address}:${String(port)}`
  return {
    url,
    manifestUrl: `${url}/manifest.json`,
    setManifest(models) {
      manifestBody = JSON.stringify({
        version: 1,
        models: models.map(spec => ({
          id: spec.id,
          name: spec.id,
          version: '1.0.0',
          ggufUrl: `${url}/models/${spec.id}.gguf`,
          sha256: spec.sha256 ?? createHash('sha256').update(spec.bytes).digest('hex'),
          sizeBytes: spec.bytes.byteLength,
          modelfile: `FROM ./${spec.id}.gguf`,
        })),
      })
    },
    serveRawManifest(body) {
      manifestBody = body
    },
    gguf(spec) {
      files.set(`${spec.id}.gguf`, {
        bytes: spec.bytes,
        sha256: spec.sha256 ?? createHash('sha256').update(spec.bytes).digest('hex'),
      })
    },
    disconnect() {
      accepting = false
      for (const socket of sockets) socket.destroy()
    },
    reconnect() {
      accepting = true
    },
    close() {
      return new Promise<void>((resolve, reject) => {
        server.close(() => { resolve() })
        server.closeAllConnections()
        server.once('error', reject)
      })
    },
  }
}
