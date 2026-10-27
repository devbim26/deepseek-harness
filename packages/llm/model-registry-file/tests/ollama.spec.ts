/** Ollama HTTP client against an in-test fake of /api/tags, /api/create, /api/delete. */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { OllamaClient } from '../src/ollama.ts'

const servers: Server[] = []

afterEach(async () => {
  await Promise.all(servers.map(server => new Promise<void>((resolve) => {
    server.close(() => { resolve() })
    server.closeAllConnections()
  })))
  servers.length = 0
})

interface FakeState {
  tags: { models: Array<{ name: string; digest: string }> }
  createRequests: Array<{ model: string; from?: string; modelfile?: string }>
  created: Map<string, string>
  createStatuses: string[]
  failCreate: boolean
}

async function fakeOllama(state: FakeState): Promise<OllamaClient> {
  const server = createServer((request, response) => {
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
  servers.push(server)
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  const { address, port } = server.address() as AddressInfo
  return new OllamaClient({ baseUrl: `http://${address}:${String(port)}` })
}

describe('OllamaClient', () => {
  it('lists installed models with their digests and the reported version', async () => {
    const state: FakeState = { tags: { models: [{ name: 'qwen3:latest', digest: 'd1' }] }, created: new Map(), createRequests: [], createStatuses: [], failCreate: false }
    const client = await fakeOllama(state)
    const listing = await client.tags()
    expect(listing.version).toBe('0.6.9')
    expect([...listing.models.entries()]).toEqual([['qwen3', 'd1']])
  })

  it('creates a model from a gguf path plus modelfile, streaming statuses to success', async () => {
    const state: FakeState = {
      tags: { models: [] }, createRequests: [], created: new Map(),
      createStatuses: ['pulling manifest', 'writing layer'], failCreate: false,
    }
    const client = await fakeOllama(state)
    await client.create('qwen3-14b', 'C:/tmp/qwen3-14b.gguf', 'FROM ./qwen3-14b.gguf')
    expect(state.createRequests).toEqual([
      { model: 'qwen3-14b', from: 'C:/tmp/qwen3-14b.gguf', modelfile: 'FROM ./qwen3-14b.gguf' },
    ])
    expect([...state.created.keys()]).toEqual(['qwen3-14b'])
  })

  it('fails FAILED with the last error line when create rejects', async () => {
    const state: FakeState = {
      tags: { models: [] }, createRequests: [], created: new Map(),
      createStatuses: [], failCreate: true,
    }
    const client = await fakeOllama(state)
    await expect(client.create('m', 'p', 'FROM ./x')).rejects.toMatchObject({
      code: 'FAILED',
      detail: 'bad modelfile',
    })
  })

  it('reports UNREACHABLE when the engine is down', async () => {
    const client = new OllamaClient({ baseUrl: 'http://127.0.0.1:1' })
    await expect(client.tags()).rejects.toMatchObject({ code: 'UNREACHABLE' })
  })

  it('removes a model by name', async () => {
    const state: FakeState = {
      tags: { models: [] }, createRequests: [], created: new Map([['m', 'd']]),
      createStatuses: [], failCreate: false,
    }
    const client = await fakeOllama(state)
    await client.remove('m')
    expect(state.created.has('m')).toBe(false)
  })
})
