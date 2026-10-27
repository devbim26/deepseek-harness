/**
 * Fileserver + Ollama provider for `ctx.modelRegistry`. Reads manifest v1 from
 * an internal fileserver (settings namespace `model-registry`), installs GGUF
 * files into a local Ollama over HTTP, and mirrors installed models into the
 * `llm-pi-ai` user layer so the model picker lists them.
 *
 * @module @deepseek-ai/dsh-model-registry-file
 */

import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rm } from 'node:fs/promises'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { RemoteError, type RemoteErrorDetailsMap } from '@deepseek-ai/dsh-typert-protocol'
import type { SettingsDescriptor, SettingsProvider } from '@deepseek-ai/dsh-settings'
import type {
  ModelRegistryTarget, RegistryCatalogView, RegistryModelEntry, RegistryModelView,
} from '@deepseek-ai/dsh-model-registry/types'
import type {} from '@deepseek-ai/dsh-model-registry'
import { parseManifest } from './manifest.ts'
import { downloadAndVerify, DownloadError } from './download.ts'
import { OllamaClient, OllamaError } from './ollama.ts'
import type { OllamaTags } from './ollama.ts'
import { piAiRemoveOps, piAiUpsertOps } from './pi-ai-sync.ts'
import type { PiAiPathOp } from './pi-ai-sync.ts'

/** Settings namespace this provider owns. */
const NS = 'model-registry'

/** The settings namespace the install mirror writes through. */
const PI_AI_NS = 'llm-pi-ai'

/** Default local Ollama endpoint. */
export const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434'

/** Default manifest cache lifetime. */
const DEFAULT_MANIFEST_CACHE_MS = 300_000

/** Plugin name for loader diagnostics. */
export const name = 'model-registry-file'

/** The capability seam this provider registers into. */
export const inject = ['modelRegistry']

/** Plugin config; the composition base of the settings namespace. */
export interface Config {
  /** Internal fileserver manifest URL; empty leaves the panel unconfigured. */
  manifestUrl?: string
  /** Ollama HTTP base URL. */
  ollamaBaseUrl?: string
  /** Manifest cache lifetime in milliseconds. */
  manifestCacheMs?: number
}

export const Config: z<Config> = z.object({
  manifestUrl: z.string().default(''),
  ollamaBaseUrl: z.string().default(DEFAULT_OLLAMA_BASE_URL),
  manifestCacheMs: z.number().default(DEFAULT_MANIFEST_CACHE_MS),
})

/** Apply: mount the settings section and register the serving target. */
export function apply(ctx: Context, config: Config): void {
  let current: Config = config
  ctx.inject(['settings'], (settingsCtx) => {
    settingsCtx.settings.installSection(ctx, NS, Config, config, {
      setSource: (source) => { current = source() },
      onChange: () => { cache = undefined },
    })
  })
  let cache: { at: number; models: readonly RegistryModelEntry[] } | undefined
  const client = (): OllamaClient => new OllamaClient({ baseUrl: current.ollamaBaseUrl ?? DEFAULT_OLLAMA_BASE_URL })

  /** Fresh manifest read for install decisions (the catalog path owns the cache). */
  const manifestNow = async (signal?: AbortSignal): Promise<readonly RegistryModelEntry[]> => {
    let response: Response
    try {
      response = await fetch(current.manifestUrl ?? '', signal === undefined ? {} : { signal })
    } catch (error: unknown) {
      throw remote('model-registry/manifest-invalid', `the fileserver is unreachable: ${reasonOf(error)}`, { reason: `fileserver unreachable: ${reasonOf(error)}` })
    }
    if (!response.ok) {
      throw remote('model-registry/manifest-invalid', `the manifest answered ${String(response.status)}`, { reason: `manifest answered ${String(response.status)}` })
    }
    const parsed = parseManifest(await response.json())
    if (parsed.ok === false) {
      throw remote('model-registry/manifest-invalid', `the fileserver manifest is invalid: ${parsed.reason}`, { reason: parsed.reason })
    }
    return parsed.models
  }

  const target: ModelRegistryTarget = {
    id: 'file',
    async catalog(signal): Promise<RegistryCatalogView> {
      let engineDownReason = 'ollama is not reachable'
      const tags = await client().tags(signal).then(
        result => result,
        (error: unknown) => { engineDownReason = reasonOf(error); return undefined },
      )
      const engine = tags === undefined
        ? { reachable: false as const, reason: engineDownReason }
        : { reachable: true as const, ...tags.version === undefined ? {} : { version: tags.version } }
      const url = current.manifestUrl ?? ''
      if (url.length === 0) {
        return { status: 'unconfigured', reason: 'set the internal fileserver manifest URL in Settings → Model catalog' }
      }
      let entries: readonly RegistryModelEntry[]
      if (cache !== undefined && Date.now() - cache.at < (current.manifestCacheMs ?? DEFAULT_MANIFEST_CACHE_MS)) {
        entries = cache.models
      } else {
        let response: Response
        try {
          response = await fetch(url, signal === undefined ? {} : { signal })
        } catch (error: unknown) {
          if (cache === undefined) {
            return { status: 'invalid', reason: `fileserver unreachable: ${reasonOf(error)}` }
          }
          return { status: 'offline', engine, models: views(cache.models, tags) }
        }
        if (!response.ok) {
          if (cache === undefined) {
            return { status: 'invalid', reason: `manifest answered ${String(response.status)}` }
          }
          return { status: 'offline', engine, models: views(cache.models, tags) }
        }
        const parsed = parseManifest(await response.json())
        if (parsed.ok === false) return { status: 'invalid', reason: parsed.reason }
        cache = { at: Date.now(), models: parsed.models }
        entries = parsed.models
      }
      return { status: 'ready', stale: false, engine, models: views(entries, tags) }
    },
    async install(id, progress, signal) {
      const entries = await manifestNow(signal)
      const entry = entries.find(candidate => candidate.id === id)
      if (entry === undefined) throw remote('model-registry/unknown-model', `no model "${id}" in the catalog`, { id })
      const dest = join(tmpdir(), `dsh-model-registry-${id}.gguf`)
      try {
        await downloadAndVerify(
          {
            url: entry.ggufUrl,
            sha256: entry.sha256,
            sizeBytes: entry.sizeBytes,
            destination: dest,
            ...signal === undefined ? {} : { signal },
          },
          { onProgress: (received, total, bps) => { progress({ phase: 'downloading', receivedBytes: received, totalBytes: total, bytesPerSecond: bps }) } },
        )
      } catch (error: unknown) {
        throw mapDownload(error, id)
      }
      progress({ phase: 'verifying' })
      progress({ phase: 'registering' })
      try {
        await client().create(id, dest, entry.modelfile, signal)
      } catch (error: unknown) {
        throw mapOllama(error)
      }
      await rm(dest, { force: true })
      await syncPiAi(ctx, current.ollamaBaseUrl ?? DEFAULT_OLLAMA_BASE_URL, entry)
    },
    async remove(id, signal) {
      try {
        await client().remove(id, signal)
      } catch (error: unknown) {
        throw mapOllama(error)
      }
      await syncPiAiRemove(ctx, id)
    },
  }
  ctx.effect(() => ctx.modelRegistry.registerTarget(target), 'model-registry-file: serving target')
}

/** Join manifest entries with installed state into wire views. */
function views(entries: readonly RegistryModelEntry[], tags: OllamaTags | undefined): readonly RegistryModelView[] {
  if (tags === undefined) return entries.map(entry => ({ ...viewOf(entry), installed: false }))
  return entries.map((entry) => {
    const digest = tags.models.get(entry.id)
    return {
      ...viewOf(entry),
      installed: digest !== undefined,
      ...digest === undefined ? {} : { installedVersion: digest },
    }
  })
}

/** Wire-view fields that do not depend on installed state. */
function viewOf(entry: RegistryModelEntry): Omit<RegistryModelView, 'installed' | 'installedVersion'> {
  return {
    id: entry.id,
    name: entry.name,
    version: entry.version,
    sizeBytes: entry.sizeBytes,
    ...entry.description === undefined ? {} : { description: entry.description },
    ...entry.minRamGb === undefined ? {} : { minRamGb: entry.minRamGb },
  }
}

/** Human-readable message of any thrown value. */
function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Throw one RemoteError of the seam's taxonomy (constructor-argument alias). */
function remote<C extends keyof RemoteErrorDetailsMap & `model-registry/${string}`>(
  code: C,
  message: string,
  details: RemoteErrorDetailsMap[C],
): never {
  throw new RemoteError(code, message, details)
}

/** Map one DownloadError onto the Remote taxonomy. */
function mapDownload(error: unknown, id: string): never {
  if (error instanceof DownloadError) {
    if (error.code === 'CHECKSUM_MISMATCH') {
      return remote('model-registry/checksum-mismatch', `model "${id}": the downloaded file is corrupt (sha256 mismatch)`, { id })
    }
    if (error.code === 'INSUFFICIENT_SPACE' && error.sizes !== undefined) {
      return remote('model-registry/insufficient-space', `model "${id}": not enough free space — ${error.message}`, error.sizes)
    }
    return remote('model-registry/download-failed', `model "${id}": ${error.message}`, { reason: error.message })
  }
  return remote('model-registry/download-failed', `model "${id}": download failed`, { reason: reasonOf(error) })
}

/** Map one OllamaError onto the Remote taxonomy. */
function mapOllama(error: unknown): never {
  if (error instanceof OllamaError) {
    if (error.code === 'UNREACHABLE') {
      return remote('model-registry/engine-unreachable', `ollama is not reachable: ${error.message}`, { reason: error.message })
    }
    return remote('model-registry/engine-failed', error.message, { reason: error.message, ...error.detail === undefined ? {} : { detail: error.detail } })
  }
  return remote('model-registry/engine-failed', reasonOf(error), { reason: reasonOf(error) })
}

/** The settings service when the composition mounts one, else the loud failure. */
function settingsOf(ctx: Context): SettingsProvider {
  const settings = ctx.get('settings')
  if (settings === undefined) {
    return remote('model-registry/settings-absent', 'the settings service is not mounted in this composition; install/remove needs it to mirror the llm-pi-ai user layer', {})
  }
  return settings
}

/** The llm-pi-ai descriptor when the namespace is registered, else the loud failure. */
function describePiAi(ctx: Context): SettingsDescriptor {
  const descriptor = settingsOf(ctx).describe().find(found => found.ns === PI_AI_NS)
  if (descriptor === undefined) {
    return remote('model-registry/settings-absent', `the "${PI_AI_NS}" settings namespace is not registered; mount dsh-llm-pi-ai for the model-picker mirror`, {})
  }
  return descriptor
}

/** Apply the mirror ops with one conflict retry (a concurrent writer moved the revision). */
async function mutatePiAi(ctx: Context, ops: readonly PiAiPathOp[], expectedRevision: number | undefined): Promise<void> {
  const settings = settingsOf(ctx)
  try {
    await settings.mutate(PI_AI_NS, ops, expectedRevision)
  } catch (error: unknown) {
    if (!isSettingsConflict(error)) throw error
    const retry = describePiAi(ctx)
    await settings.mutate(PI_AI_NS, ops, retry.revision)
  }
}

/** Structural check: the settings package's conflict class may load twice under tsx. */
function isSettingsConflict(error: unknown): boolean {
  return error instanceof Error && (error as { code?: unknown }).code === 'SETTINGS_CONFLICT'
}

/** Read the llm-pi-ai user layer and apply the install sync ops. */
async function syncPiAi(ctx: Context, ollamaBaseUrl: string, entry: RegistryModelEntry): Promise<void> {
  const descriptor = describePiAi(ctx)
  await mutatePiAi(ctx, piAiUpsertOps(descriptor.user, ollamaBaseUrl, entry), descriptor.revision)
}

/** Read the llm-pi-ai user layer and apply the removal sync ops. */
async function syncPiAiRemove(ctx: Context, id: string): Promise<void> {
  const descriptor = describePiAi(ctx)
  await mutatePiAi(ctx, piAiRemoveOps(descriptor.user, id), descriptor.revision)
}
