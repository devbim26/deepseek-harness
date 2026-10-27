/**
 * In-test fake of the Ollama HTTP API (`/api/tags`, `/api/create`,
 * `/api/delete`) shared by the ollama-client and provider suites.
 */

import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

/** One installed-model row as the fake tags endpoint answers it. */
export interface FakeOllamaTag {
  readonly name: string
  readonly digest: string
}

/** Scriptable state the fake engine holds. */
export interface FakeOllamaState {
  tags: { models: FakeOllamaTag[] }
  createRequests: Array<{ model: string; from?: string; modelfile?: string }>
  created: Map<string, string>
  createStatuses: string[]
  failCreate: boolean
}

/** The running fake engine. */
export interface FakeOllama {
  /** Engine base URL (point the provider's `ollamaBaseUrl` here). */
  readonly baseUrl: string
  /** Scriptable state; assertions read `created`/`createRequests`. */
  readonly state: FakeOllamaState
  /** Replace the installed-model listing. */
  setTags(models: readonly FakeOllamaTag[]): void
  /** Close the listener so the engine reads as down. */
  stop(): Promise<void>
  /** Stop and release the port (idempotent; test teardown). */
  close(): Promise<void>
}

/**
 * Start the fake engine on an ephemeral port.
 * @returns the running fake.
 */
export async function startFakeOllama(): Promise<FakeOllama> {
  const state: FakeOllamaState = {
    tags: { models: [] },
    createRequests: [],
    created: new Map(),
    createStatuses: [],
    failCreate: false,
  }
  const listening = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://ollama.local')
    if (url.pathname === '/api/tags') {
      response.writeHead(200, { 'content-type': 'application/json', ollama: '0.6.9' })
      response.end(JSON.stringify(state.tags))
      return
    }
    if (url.pathname === '/api/create' && request.method === 'POST') {
      let body = ''
      request.on('data', (chunk: Buffer) => { body += chunk.toString() })
      request.on('end', () => {
        const parsed = JSON.parse(body) as { model: string; from?: string; modelfile?: string }
        state.createRequests.push(parsed)
        if (state.failCreate) {
          response.writeHead(400, { 'content-type': 'application/x-ndjson' })
          response.end(`${JSON.stringify({ error: 'bad modelfile' })}\n`)
          return
        }
        response.writeHead(200, { 'content-type': 'application/x-ndjson' })
        for (const line of [...state.createStatuses, 'success']) {
          response.write(`${JSON.stringify({ status: line })}\n`)
        }
        state.created.set(parsed.model, 'new')
        response.end()
      })
      return
    }
    if (url.pathname === '/api/delete' && request.method === 'DELETE') {
      state.created.delete(url.searchParams.get('name') ?? '')
      response.writeHead(200).end()
      return
    }
    response.writeHead(404).end()
  })
  await new Promise<void>((resolve) => { listening.listen(0, '127.0.0.1', resolve) })
  const { address, port } = listening.address() as AddressInfo
  let server: Server | undefined = listening
  const stop = async (): Promise<void> => {
    if (server === undefined) return
    const closing = server
    server = undefined
    await new Promise<void>((resolve) => {
      closing.close(() => { resolve() })
      closing.closeAllConnections()
    })
  }
  return {
    baseUrl: `http://${address}:${String(port)}`,
    state,
    setTags(models) {
      state.tags = { models: [...models] }
    },
    stop,
    close: stop,
  }
}
