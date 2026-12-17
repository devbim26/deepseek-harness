/** Real-Ollama round trip: install and remove one model. Skips without DSH_MODEL_REGISTRY_E2E=1. */
import { mkdtemp, rm } from 'node:fs/promises'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createFileserverMock } from '@deepseek-ai/dsh-fileserver-mock'
import ModelRegistryRuntime from '@deepseek-ai/dsh-model-registry'
import { mountSettings } from './settings-mount.ts'
import { OllamaClient } from '../src/ollama.ts'
import { apply, Config } from '../src/index.ts'

const E2E = process.env.DSH_MODEL_REGISTRY_E2E === '1'
const BASE = process.env.DSH_OLLAMA_URL ?? 'http://127.0.0.1:11434'

describe.skipIf(!E2E)('model-registry-file e2e (real ollama)', () => {
  let ctx: Context
  let fileserver: Awaited<ReturnType<typeof createFileserverMock>>
  let workdir: string

  beforeEach(async () => {
    ctx = new Context()
    fileserver = await createFileserverMock()
    workdir = await mkdtemp(join(tmpdir(), 'registry-e2e-'))
    // Мини-GGUF: реальный ollama не примет произвольные байты, поэтому e2e
    // берёт настоящий GGUF из DSH_MODEL_REGISTRY_E2E_GGUF, раскладывает его на
    // мок-файлсервер и прогоняет полный цикл скачивание → create → remove.
  })

  afterEach(async () => {
    await ctx.fiber.dispose()
    await fileserver.close()
    await rm(workdir, { recursive: true, force: true })
  })

  it('installs and removes a model through a real engine', async () => {
    const ggufPath = process.env.DSH_MODEL_REGISTRY_E2E_GGUF
    const id = process.env.DSH_MODEL_REGISTRY_E2E_ID ?? 'dsh-e2e-model'
    expect(ggufPath, 'DSH_MODEL_REGISTRY_E2E_GGUF must name a real GGUF file').toBeTruthy()
    const bytes = new Uint8Array(await readFile(ggufPath as string))
    fileserver.setManifest([{ id, bytes }])
    fileserver.gguf({ id, bytes })
    await mountSettings(ctx)
    await ctx.plugin(ModelRegistryRuntime)
    apply(ctx, Config({ manifestUrl: fileserver.manifestUrl, ollamaBaseUrl: BASE, manifestCacheMs: 60_000 }) )
    await ctx.modelRegistry.install({ id })
    const tags = await new OllamaClient({ baseUrl: BASE }).tags()
    expect(tags.models.has(id)).toBe(true)
    await ctx.modelRegistry.remove({ id })
    const after = await new OllamaClient({ baseUrl: BASE }).tags()
    expect(after.models.has(id)).toBe(false)
  })
})
