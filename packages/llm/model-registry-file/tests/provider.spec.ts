/** Provider behavior: catalog states, install lifecycle, settings mirror, removal. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createFileserverMock } from '@deepseek-ai/dsh-fileserver-mock'
import ModelRegistryRuntime from '@deepseek-ai/dsh-model-registry'
import { startFakeOllama, type FakeOllama } from './fake-ollama.ts'
import { mountSettings } from './settings-mount.ts'
import { apply, Config } from '../src/index.ts'

const BYTES = new Uint8Array(4096).map((_, i) => i % 7)

let ctx: Context
let fileserver: Awaited<ReturnType<typeof createFileserverMock>>
let ollama: FakeOllama
let workdir: string

beforeEach(async () => {
  ctx = new Context()
  fileserver = await createFileserverMock()
  fileserver.setManifest([{ id: 'qwen3-14b', bytes: BYTES }])
  fileserver.gguf({ id: 'qwen3-14b', bytes: BYTES })
  ollama = await startFakeOllama()
  workdir = await mkdtemp(join(tmpdir(), 'registry-'))
  await mountSettings(ctx)
  await ctx.plugin(ModelRegistryRuntime)
  apply(ctx, Config({
    manifestUrl: fileserver.manifestUrl,
    ollamaBaseUrl: ollama.baseUrl,
    manifestCacheMs: 60_000,
  }))
})

afterEach(async () => {
  await ctx.fiber.dispose()
  await fileserver.close()
  await ollama.close()
  await rm(workdir, { recursive: true, force: true })
})

function registry(): ModelRegistryRuntime {
  return ctx.modelRegistry
}

/** The raw user layer of the llm-pi-ai namespace, as the mirror wrote it. */
function readPiAiUserSection(): { providers?: { ollama?: { models?: Array<{ id: string; name?: string }> } } } | undefined {
  return ctx.settings.describe().find(descriptor => descriptor.ns === 'llm-pi-ai')?.user as ReturnType<typeof readPiAiUserSection>
}

describe('model-registry-file provider', () => {
  it('serves a ready catalog joining manifest with installed state', async () => {
    ollama.setTags([{ name: 'qwen3-14b:latest', digest: 'd1' }])
    const catalog = await registry().catalog()
    expect(catalog).toMatchObject({
      status: 'ready',
      stale: false,
      engine: { reachable: true },
    })
    if (catalog.status === 'ready') {
      expect(catalog.models[0]).toMatchObject({ id: 'qwen3-14b', installed: true, installedVersion: 'd1' })
    }
  })

  it('marks models uninstalled and names the reason when the engine is down', async () => {
    await ollama.stop()
    const catalog = await registry().catalog()
    expect(catalog.status).toBe('ready')
    if (catalog.status === 'ready') {
      expect(catalog.engine).toMatchObject({ reachable: false })
      expect(catalog.models[0]).toMatchObject({ id: 'qwen3-14b', installed: false })
    }
  })

  it('answers unconfigured with an actionable reason when manifestUrl is empty', async () => {
    const bare = new Context()
    try {
      await mountSettings(bare)
      await bare.plugin(ModelRegistryRuntime)
      apply(bare, Config({ manifestUrl: '', ollamaBaseUrl: ollama.baseUrl, manifestCacheMs: 60_000 }) )
      const catalog = await bare.modelRegistry.catalog()
      expect(catalog).toMatchObject({ status: 'unconfigured' })
    } finally {
      await bare.fiber.dispose()
    }
  })

  it('answers offline with the cached catalog when the fileserver is unreachable', async () => {
    const bare = new Context()
    try {
      await mountSettings(bare)
      await bare.plugin(ModelRegistryRuntime)
      apply(bare, Config({ manifestUrl: fileserver.manifestUrl, ollamaBaseUrl: ollama.baseUrl, manifestCacheMs: 0 }) )
      await bare.modelRegistry.catalog()  // прогрев кэша (TTL 0 — каждый вызов идёт в сеть)
      fileserver.disconnect()
      const catalog = await bare.modelRegistry.catalog()
      expect(catalog).toMatchObject({ status: 'offline' })
      if (catalog.status === 'offline') expect(catalog.models).toHaveLength(1)
    } finally {
      fileserver.reconnect()
      await bare.fiber.dispose()
    }
  })

  it('answers invalid with the parse reason for a broken manifest', async () => {
    fileserver.serveRawManifest('{ "version": 2 }')
    const catalog = await registry().catalog()
    expect(catalog).toMatchObject({ status: 'invalid' })
    if (catalog.status === 'invalid') {
      expect(catalog.reason).toContain('version')
    }
  })

  it('installs: downloads, verifies, creates in ollama, mirrors into llm-pi-ai user layer', async () => {
    const progress: unknown[] = []
    ctx.on('model-registry/progress', (tick) => { progress.push(tick) })
    await registry().install({ id: 'qwen3-14b' })
    expect(ollama.state.created.get('qwen3-14b')).toBeDefined()
    const section = readPiAiUserSection()
    expect(section?.providers?.ollama).toMatchObject({
      api: 'openai-completions',
      baseURL: `${ollama.baseUrl}/v1`,
    })
    expect(section?.providers?.ollama?.models).toEqual([{ id: 'qwen3-14b', name: 'qwen3-14b' }])
    expect(progress.some(tick => (tick as { phase: string }).phase === 'done')).toBe(true)
  })

  it('install fails CHECKSUM_MISMATCH when the fileserver serves wrong bytes', async () => {
    // manifest всё ещё описывает старый sha256 — портим байты после setManifest.
    fileserver.gguf({ id: 'qwen3-14b', bytes: new Uint8Array([9, 9, 9]) })
    await expect(registry().install({ id: 'qwen3-14b' })).rejects.toMatchObject({
      code: 'model-registry/checksum-mismatch',
    })
  })

  it('install fails ENGINE_UNREACHABLE with a live reason when ollama is down', async () => {
    await ollama.stop()
    await expect(registry().install({ id: 'qwen3-14b' })).rejects.toMatchObject({
      code: 'model-registry/engine-unreachable',
    })
  })

  it('install fails settings-absent when the composition mounts no settings service', async () => {
    const bare = new Context()
    try {
      await bare.plugin(ModelRegistryRuntime)
      apply(bare, Config({ manifestUrl: fileserver.manifestUrl, ollamaBaseUrl: ollama.baseUrl, manifestCacheMs: 60_000 }) )
      await expect(bare.modelRegistry.install({ id: 'qwen3-14b' })).rejects.toMatchObject({
        code: 'model-registry/settings-absent',
      })
    } finally {
      await bare.fiber.dispose()
    }
  })

  it('removes the model from ollama and from the llm-pi-ai user layer', async () => {
    await registry().install({ id: 'qwen3-14b' })
    await registry().remove({ id: 'qwen3-14b' })
    expect(ollama.state.created.has('qwen3-14b')).toBe(false)
    const section = readPiAiUserSection()
    expect(section?.providers?.ollama?.models).toBeUndefined()
  })
})
