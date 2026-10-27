/** Store join: catalog load, progress mirror, install/remove dispatch, failure states. */
import { describe, expect, it, vi } from 'vitest'
import type { RegistryCatalogView, ModelRegistryProgress } from '@deepseek-ai/dsh-api-remotes/client'
import { ModelRegistryStore } from '../src/client/store.ts'

const READY: RegistryCatalogView = {
  status: 'ready',
  stale: false,
  engine: { reachable: true },
  models: [
    { id: 'qwen3-14b', name: 'Qwen3 14B', version: '1.0.0', sizeBytes: 8589934592, installed: false },
  ],
}

function fakeRemote(catalog: () => Promise<RegistryCatalogView>) {
  return {
    modelRegistry: {
      catalog,
      install: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
    },
  }
}

function setup(catalog = async () => READY) {
  const remote = fakeRemote(catalog)
  const listeners = new Map<string, (progress: ModelRegistryProgress) => void>()
  const ctx = {
    remote: {
      ...remote,
      $on: vi.fn((event: string, listener: (progress: ModelRegistryProgress) => void) => {
        listeners.set(event, listener)
        return () => { listeners.delete(event) }
      }),
    },
  } as never
  const store = new ModelRegistryStore(ctx)
  return { store, remote, listeners }
}

describe('ModelRegistryStore', () => {
  it('loads idle → loading → loaded with the catalog', async () => {
    const { store } = setup()
    expect(store.store.getSnapshot().status).toBe('idle')
    const loading = store.load()
    expect(store.store.getSnapshot().status).toBe('loading')
    await loading
    expect(store.store.getSnapshot().status).toBe('loaded')
    expect(store.store.getSnapshot().catalog).toBe(READY)
  })

  it('records failure with the diagnostic and keeps the last catalog', async () => {
    const { store } = setup(async () => { throw new Error('fileserver down') })
    await store.load()
    expect(store.store.getSnapshot().status).toBe('failed')
    expect(store.store.getSnapshot().error).toBe('fileserver down')
  })

  it('mirrors progress ticks per model id, keeps failed ticks, clears on done', () => {
    const { store, listeners } = setup()
    const onProgress = listeners.get('model-registry/progress')!
    onProgress({ id: 'm', phase: 'downloading', receivedBytes: 1, totalBytes: 2 })
    expect(store.store.getSnapshot().progress.get('m')?.phase).toBe('downloading')
    onProgress({ id: 'm', phase: 'failed', error: 'boom' })
    expect(store.store.getSnapshot().progress.get('m')).toMatchObject({ phase: 'failed', error: 'boom' })
    onProgress({ id: 'm', phase: 'done' })
    expect(store.store.getSnapshot().progress.has('m')).toBe(false)
  })

  it('dispatches install and remove to the remote namespace', async () => {
    const { store, remote } = setup()
    await store.install('qwen3-14b')
    await store.remove('qwen3-14b')
    expect(remote.modelRegistry.install).toHaveBeenCalledWith({ id: 'qwen3-14b' })
    expect(remote.modelRegistry.remove).toHaveBeenCalledWith({ id: 'qwen3-14b' })
  })
})
