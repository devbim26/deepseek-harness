/**
 * Model-registry service: install lifecycle around one registered serving
 * target. The Service Definition owns the busy-guard and progress events; the
 * registered target fetches catalogs and drives the serving engine. Registered
 * as `ctx.modelRegistry`; Remote namespace `modelRegistry`.
 *
 * @module @deepseek-ai/dsh-model-registry
 */

import type { Context } from '@deepseek-ai/cordis'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {
  ModelRegistryProgress, ModelRegistryTarget, RegistryCatalogView,
} from './types.ts'

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Model-registry capability: catalog and install lifecycle. */
    modelRegistry: ModelRegistryRuntime
  }
}

/** Install request as the Remote wire takes it. */
export interface ModelRegistryIdRequest {
  /** Manifest id of the model to install or remove. */
  readonly id: string
}

/**
 * The model-registry service. Exactly one target is expected in this
 * generation; a second registration is a composition error and fails loud.
 */
export class ModelRegistryRuntime extends TypertRemoteService {
  private targets = new Map<string, ModelRegistryTarget>()
  private installing = new Set<string>()

  /** @param ctx - Host context owning the service lifetime. */
  constructor(ctx: Context) {
    super(ctx, 'modelRegistry', { namespace: 'modelRegistry' })
  }

  /**
   * Register the serving target. Throws when `target.id` is already
   * registered. Disposed with the calling fiber.
   * @param target - the target; its `id` is the registry key.
   * @returns the disposer that unregisters the target.
   */
  registerTarget(target: ModelRegistryTarget): () => void {
    if (this.targets.has(target.id)) {
      throw new Error(`a model-registry target with id "${target.id}" is already registered`)
    }
    const dispose = this.ctx.effect(() => {
      this.targets.set(target.id, target)
      return () => this.targets.delete(target.id)
    }, 'model-registry.registerTarget()')
    return () => void dispose()
  }

  /** The single registered target, or the not-configured failure. */
  private single(): ModelRegistryTarget {
    for (const target of this.targets.values()) return target
    throw new RemoteError(
      'model-registry/not-configured',
      'no model-registry target is registered; mount a provider (e.g. @deepseek-ai/dsh-model-registry-file)',
      {},
    )
  }

  /**
   * Answer the catalog with its empty states.
   * @param signal - cancellation for the manifest and engine reads.
   * @returns the catalog view a panel renders.
   */
  @Remote
  async catalog(signal?: AbortSignal): Promise<RegistryCatalogView> {
    return this.single().catalog(signal)
  }

  /**
   * Install one model to completion. One install per model id at a time;
   * progress ticks ride `model-registry/progress` with the id attached.
   * @param request - the manifest id to install.
   * @param signal - cancellation forwarded to the target.
   */
  @Remote
  async install(request: ModelRegistryIdRequest, signal?: AbortSignal): Promise<void> {
    if (this.installing.has(request.id)) {
      throw new RemoteError(
        'model-registry/busy',
        `model "${request.id}" is already installing`,
        { id: request.id },
      )
    }
    this.installing.add(request.id)
    const sink = (tick: Omit<ModelRegistryProgress, 'id'>): void => {
      this.ctx.emit('model-registry/progress', { id: request.id, ...tick })
    }
    try {
      await this.single().install(request.id, sink, signal)
      sink({ phase: 'done' })
    } catch (error: unknown) {
      sink({ phase: 'failed', error: error instanceof Error ? error.message : String(error) })
      throw error
    } finally {
      this.installing.delete(request.id)
    }
  }

  /**
   * Remove one installed model.
   * @param request - the manifest id to remove.
   * @param signal - cancellation forwarded to the target.
   */
  @Remote
  async remove(request: ModelRegistryIdRequest, signal?: AbortSignal): Promise<void> {
    await this.single().remove(request.id, signal)
  }
}

export default ModelRegistryRuntime
