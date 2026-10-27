/** Download engine: full fetch, resume from partial file, checksum and space failures. */
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createFileserverMock, type FileserverModelSpec } from '@deepseek-ai/dsh-fileserver-mock'
import { downloadAndVerify } from '../src/download.ts'

const BYTES = new Uint8Array(512 * 1024).map((_, index) => index % 251)
const SPEC: FileserverModelSpec = { id: 'qwen3-14b', bytes: BYTES }
const SHA = createHash('sha256').update(BYTES).digest('hex')

const mocks: Array<Awaited<ReturnType<typeof createFileserverMock>>> = []
const servers: Array<ReturnType<typeof createServer>> = []
const dirs: string[] = []

afterEach(async () => {
  await Promise.all(mocks.map(async mock => mock.close()))
  await Promise.all(servers.map(server => new Promise<void>((resolve) => {
    server.close(() => { resolve() })
    server.closeAllConnections()
  })))
  await Promise.all(dirs.map(async dir => rm(dir, { recursive: true, force: true })))
  mocks.length = 0
  servers.length = 0
  dirs.length = 0
})

async function setup(): Promise<{ mock: Awaited<ReturnType<typeof createFileserverMock>>; dest: string }> {
  const mock = await createFileserverMock()
  mocks.push(mock)
  mock.setManifest([SPEC])
  mock.gguf(SPEC)
  const dir = await mkdtemp(join(tmpdir(), 'model-registry-'))
  dirs.push(dir)
  return { mock, dest: join(dir, 'qwen3-14b.gguf') }
}

describe('downloadAndVerify', () => {
  it('fetches the whole file, reports progress with speed, and verifies the hash', async () => {
    const { mock, dest } = await setup()
    const ticks: Array<[number, number]> = []
    await downloadAndVerify(
      { url: `${mock.url}/models/qwen3-14b.gguf`, sha256: SHA, sizeBytes: BYTES.byteLength, destination: dest },
      { onProgress: (received, total) => { ticks.push([received, total]) } },
    )
    expect(new Uint8Array(await readFile(dest))).toEqual(BYTES)
    expect(ticks.at(-1)).toEqual([BYTES.byteLength, BYTES.byteLength])
    expect(ticks.length).toBeGreaterThan(1)
  })

  it('resumes from a partial destination when the server honors Range', async () => {
    const { mock, dest } = await setup()
    await writeFile(dest, BYTES.subarray(0, 1024))
    await downloadAndVerify(
      { url: `${mock.url}/models/qwen3-14b.gguf`, sha256: SHA, sizeBytes: BYTES.byteLength, destination: dest },
      { onProgress: () => {} },
    )
    expect(new Uint8Array(await readFile(dest))).toEqual(BYTES)
    expect((await stat(dest)).size).toBe(BYTES.byteLength)
  })

  it('fails with CHECKSUM_MISMATCH and removes the file when the hash differs', async () => {
    const { mock, dest } = await setup()
    await expect(downloadAndVerify(
      { url: `${mock.url}/models/qwen3-14b.gguf`, sha256: '0'.repeat(64), sizeBytes: BYTES.byteLength, destination: dest },
      { onProgress: () => {} },
    )).rejects.toMatchObject({ code: 'CHECKSUM_MISMATCH' })
    await expect(stat(dest)).rejects.toThrow(/ENOENT/)
  })

  it('fails with INSUFFICIENT_SPACE before any request when sizeBytes exceeds available space', async () => {
    const { mock, dest } = await setup()
    const { bsize, bavail } = await statfs(tmpdir())
    const available = bsize * bavail
    await expect(downloadAndVerify(
      { url: `${mock.url}/models/qwen3-14b.gguf`, sha256: SHA, sizeBytes: available + 1, destination: dest },
      { onProgress: () => {} },
    )).rejects.toMatchObject({ code: 'INSUFFICIENT_SPACE' })
  })

  it('fails with DOWNLOAD_FAILED when the fileserver is unreachable', async () => {
    const { dest } = await setup()
    await writeFile(dest, BYTES.subarray(0, 512))
    // Порт 9 (discard) не отвечает — сетевой отказ доставки.
    await expect(downloadAndVerify(
      { url: 'http://127.0.0.1:9/models/qwen3-14b.gguf', sha256: SHA, sizeBytes: BYTES.byteLength, destination: dest },
      { onProgress: () => {} },
    )).rejects.toMatchObject({ code: 'DOWNLOAD_FAILED' })
  })

  it('restarts from zero when the server answers 200 to a Range request', async () => {
    // Локальный обработчик, игнорирующий Range: всегда полные байты с 200.
    const plain = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'application/octet-stream' })
      response.end(BYTES)
    })
    servers.push(plain)
    await new Promise<void>((resolve) => { plain.listen(0, '127.0.0.1', resolve) })
    const { address, port } = plain.address() as AddressInfo
    const dir = await mkdtemp(join(tmpdir(), 'model-registry-'))
    dirs.push(dir)
    const dest = join(dir, 'qwen3-14b.gguf')
    await writeFile(dest, BYTES.subarray(0, 512))
    await downloadAndVerify(
      { url: `http://${address}:${String(port)}/models/qwen3-14b.gguf`, sha256: SHA, sizeBytes: BYTES.byteLength, destination: dest },
      { onProgress: () => {} },
    )
    expect(new Uint8Array(await readFile(dest))).toEqual(BYTES)
  })
})
