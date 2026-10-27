/** Self-check: manifest serving, full and ranged GGUF reads, connection failures. */
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import { createFileserverMock, type FileserverModelSpec } from '../src/index.ts'

const fixture: FileserverModelSpec = { id: 'qwen3-14b', bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) }
const fixtures: FileserverModelSpec[] = [fixture]

const mocks: Array<Awaited<ReturnType<typeof createFileserverMock>>> = []

afterEach(async () => {
  await Promise.all(mocks.map(mock => mock.close()))
  mocks.length = 0
})

async function spawn(models: FileserverModelSpec[] = fixtures) {
  const mock = await createFileserverMock()
  mocks.push(mock)
  mock.setManifest(models)
  for (const model of models) mock.gguf(model)
  return mock
}

describe('createFileserverMock', () => {
  it('serves a v1 manifest with gguf URLs, sizes, and sha256 of the bytes', async () => {
    const mock = await spawn()
    const response = await fetch(mock.manifestUrl)
    expect(response.status).toBe(200)
    const manifest = await response.json() as { version: number; models: unknown[] }
    expect(manifest.version).toBe(1)
    expect(manifest.models[0]).toMatchObject({
      id: 'qwen3-14b',
      sizeBytes: 8,
      sha256: createHash('sha256').update(fixture.bytes).digest('hex'),
    })
  })

  it('serves full GGUF bytes and honors a single Range request with 206', async () => {
    const mock = await spawn()
    const url = new URL(`/models/${fixture.id}.gguf`, mock.url).href
    const full = await fetch(url)
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(fixture.bytes)
    const partial = await fetch(url, { headers: { range: 'bytes=2-' } })
    expect(partial.status).toBe(206)
    expect(new Uint8Array(await partial.arrayBuffer())).toEqual(fixture.bytes.subarray(2))
  })

  it('refuses connections while disconnected and recovers after reconnect', async () => {
    const mock = await spawn()
    const url = new URL(`/models/${fixture.id}.gguf`, mock.url).href
    mock.disconnect()
    await expect(fetch(url)).rejects.toThrow()
    mock.reconnect()
    expect((await fetch(url)).status).toBe(200)
  })

  it('serves a raw manifest body verbatim for broken-manifest cases', async () => {
    const mock = await spawn()
    mock.serveRawManifest('{ "version": 2 }')
    const response = await fetch(mock.manifestUrl)
    expect(await response.text()).toBe('{ "version": 2 }')
  })
})
