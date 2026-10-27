/**
 * Model-catalog store: one snapshot joining the catalog view with live
 * per-model install progress. The Host stays the single fact source — every
 * mutation writes through the wire and the page re-renders from the next
 * catalog or progress tick. A failed install keeps its tick (error + retry
 * posture); `done` clears it and reloads the catalog.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { ModelRegistryProgress, RegistryCatalogView } from '@deepseek-ai/dsh-api-remotes/client'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'

/** Page state the section renders; immer drafts mutate the plain fields. */
export interface ModelRegistryState {
  status: 'idle' | 'loading' | 'loaded' | 'failed'
  catalog?: RegistryCatalogView
  error?: string
  /** Swapped wholesale (never drafted): the store engine loads no MapSet plugin. */
  readonly progress: ReadonlyMap<string, ModelRegistryProgress>
}

/**
 * Load and mirror the model catalog.
 * @param ctx - client root context carrying the remote namespace.
 */
export class ModelRegistryStore {
  readonly store: SnapshotStore<ModelRegistryState>
  private readonly unsubscribe: () => void

  /** @param ctx - client root context; the constructor starts the progress mirror. */
  constructor(private readonly ctx: ClientContext) {
    this.store = createSnapshotStore<ModelRegistryState>({ status: 'idle', progress: new Map() })
    this.unsubscribe = ctx.remote.$on('model-registry/progress', (progress) => { this.onProgress(progress) })
  }

  /** Stop the progress mirror; the owning plugin's effect disposer calls this. */
  dispose(): void {
    this.unsubscribe()
  }

  /** Load (or reload) the catalog from the Host. */
  async load(): Promise<void> {
    this.store.update((draft) => { draft.status = 'loading' })
    try {
      const result = await this.ctx.remote.modelRegistry.catalog()
      if (result.ok) {
        this.store.update((draft) => {
          draft.status = 'loaded'
          draft.catalog = result.value
        })
      } else {
        this.store.update((draft) => {
          draft.status = 'failed'
          draft.error = result.error.message
        })
      }
    } catch (error: unknown) {
      this.store.update((draft) => {
        draft.status = 'failed'
        draft.error = error instanceof Error ? error.message : String(error)
      })
    }
  }

  /** Start one install; progress arrives through {@link ModelRegistryStore.onProgress}. */
  async install(id: string): Promise<void> {
    this.replaceProgress(withoutId(this.store.getSnapshot().progress, id))
    await this.ctx.remote.modelRegistry.install({ id })
  }

  /** Remove one installed model; the reload picks up the new installed flags. */
  async remove(id: string): Promise<void> {
    await this.ctx.remote.modelRegistry.remove({ id })
    void this.load()
  }

  /** Apply one forwarded progress tick. */
  onProgress(progress: ModelRegistryProgress): void {
    if (progress.phase === 'done') {
      this.replaceProgress(withoutId(this.store.getSnapshot().progress, progress.id))
      void this.load()
      return
    }
    this.replaceProgress(new Map(this.store.getSnapshot().progress).set(progress.id, progress))
  }

  /**
   * Swap the progress map wholesale. Immer's draft does not carry the MapSet
   * plugin, so the map never passes through a draft; the plain fields do.
   */
  private replaceProgress(progress: ReadonlyMap<string, ModelRegistryProgress>): void {
    this.store.set({ ...this.store.getSnapshot(), progress })
  }
}

/** A fresh map without one model id. */
function withoutId(progress: ReadonlyMap<string, ModelRegistryProgress>, id: string): ReadonlyMap<string, ModelRegistryProgress> {
  const next = new Map(progress)
  next.delete(id)
  return next
}
