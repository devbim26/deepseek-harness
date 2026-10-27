/** Runtime lifecycle: single-target dispatch, busy-guard, progress events. */
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import ModelRegistryRuntime from '../src/index.ts'
import type { ModelRegistryProgress, ModelRegistryTarget, RegistryCatalogView } from '../src/types.ts'

afterEach(() => { vi.restoreAllMocks() })

const READY: RegistryCatalogView = {
  status: 'ready',
  stale: false,
  engine: { reachable: true },
  models: [],
}

type FakeTarget = ModelRegistryTarget & {
  catalog: Mock
  install: Mock
  remove: Mock
}

function fakeTarget(overrides: Partial<ModelRegistryTarget> = {}): FakeTarget {
  return {
    id: 'file',
    catalog: vi.fn(async () => READY),
    install: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    ...overrides,
  } as FakeTarget
}

function setup(): { ctx: Context; runtime: ModelRegistryRuntime } {
  const ctx = new Context()
  const runtime = new ModelRegistryRuntime(ctx)
  return { ctx, runtime }
}

describe('ModelRegistryRuntime', () => {
  it('dispatches catalog/install/remove to the single registered target', async () => {
    const { runtime } = setup()
    const target = fakeTarget()
    runtime.registerTarget(target)

    await expect(runtime.catalog()).resolves.toBe(READY)
    await runtime.install({ id: 'qwen3-14b' })
    await runtime.remove({ id: 'qwen3-14b' })

    expect(target.catalog).toHaveBeenCalled()
    expect(target.install).toHaveBeenCalledWith('qwen3-14b', expect.any(Function), undefined)
    expect(target.remove).toHaveBeenCalledWith('qwen3-14b', undefined)
  })

  it('fails loud with not-configured when no target is registered', async () => {
    const { runtime } = setup()
    await expect(runtime.catalog()).rejects.toMatchObject({ code: 'model-registry/not-configured' })
  })

  it('rejects a duplicate target id and unregisters on dispose', async () => {
    const { ctx, runtime } = setup()
    const dispose = runtime.registerTarget(fakeTarget())
    expect(() => runtime.registerTarget(fakeTarget())).toThrow(/already registered/)
    dispose()
    runtime.registerTarget(fakeTarget())
    await ctx.fiber.dispose()
  })

  it('serializes installs per model id and relays progress with the id attached', async () => {
    const { ctx, runtime } = setup()
    const seen: ModelRegistryProgress[] = []
    ctx.on('model-registry/progress', (progress) => { seen.push(progress) })
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const target = fakeTarget({
      install: async (_id, progress) => {
        progress({ phase: 'downloading', receivedBytes: 1, totalBytes: 2 })
        await gate
      },
    })
    runtime.registerTarget(target)

    const first = runtime.install({ id: 'm' })
    await vi.waitFor(() => { expect(seen).toHaveLength(1) })
    await expect(runtime.install({ id: 'm' })).rejects.toMatchObject({ code: 'model-registry/busy' })
    release()
    await first
    expect(seen).toEqual([
      { id: 'm', phase: 'downloading', receivedBytes: 1, totalBytes: 2 },
      { id: 'm', phase: 'done' },
    ])
    await ctx.fiber.dispose()
  })

  it('reports the failure phase and rethrows the install error', async () => {
    const { ctx, runtime } = setup()
    const seen: ModelRegistryProgress[] = []
    ctx.on('model-registry/progress', (progress) => { seen.push(progress) })
    runtime.registerTarget(fakeTarget({
      install: async () => { throw new RemoteError('model-registry/checksum-mismatch', 'corrupt download', { id: 'm' }) },
    }))
    await expect(runtime.install({ id: 'm' })).rejects.toMatchObject({ code: 'model-registry/checksum-mismatch' })
    expect(seen.some(progress => progress.phase === 'failed' && progress.error !== undefined)).toBe(true)
    // busy-guard снят: повторная установка доходит до target
    await expect(runtime.install({ id: 'm' })).rejects.toBeTruthy()
    await ctx.fiber.dispose()
  })
})
