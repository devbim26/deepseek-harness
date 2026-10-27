// @vitest-environment jsdom
/** Section render: ready catalog cards, states, actions, progress bar. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { RegistrySection } from '../src/client/RegistrySection.tsx'
import { ModelRegistryStore } from '../src/client/store.ts'
import type { RegistryCatalogView } from '@deepseek-ai/dsh-api-remotes/client'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const READY: RegistryCatalogView = {
  status: 'ready',
  stale: false,
  engine: { reachable: true },
  models: [
    { id: 'qwen3-14b', name: 'Qwen3 14B', description: 'Chat', version: '1.0.0', sizeBytes: 8589934592, minRamGb: 16, installed: false },
  ],
}

function remoteFace(catalog: RegistryCatalogView | Error = READY) {
  return {
    modelRegistry: {
      catalog: vi.fn(async () => {
        if (catalog instanceof Error) throw catalog
        return { ok: true as const, value: catalog }
      }),
      install: vi.fn(async () => ({ ok: true as const, value: undefined })),
      remove: vi.fn(async () => ({ ok: true as const, value: undefined })),
    },
    $on: vi.fn(() => () => {}),
  }
}

function renderSection(catalog: RegistryCatalogView | Error = READY) {
  const remote = remoteFace(catalog)
  const ctx = { remote } as never
  const controller = new ModelRegistryStore(ctx)
  const t = (key: keyof typeof en): string => en[key]
  // В проде рендерер биндит useSnapshot из hooks.snapshot; в прямом рендере
  // связывание даёт bindSnapshotSelector из тест-рантайма (как в ui-settings-models).
  const useSnapshot = bindSnapshotSelector(controller.store)
  const view = render(
    <RegistrySection controller={controller} useSnapshot={useSnapshot} t={t} />,
  )
  return { view, controller, remote }
}

describe('RegistrySection', () => {
  it('renders one card per catalog model with size and RAM floor', async () => {
    renderSection()
    await waitFor(() => { expect(screen.getByText('Qwen3 14B')).toBeTruthy() })
    expect(screen.getByText(`Version 1.0.0 · 8 GiB · ${en.minRam.replace('{ram}', '16')}`)).toBeTruthy()
    expect(screen.getByRole('button', { name: en.download })).toBeTruthy()
  })

  it('renders the unconfigured state copy when the Host answers unconfigured', async () => {
    renderSection({ status: 'unconfigured', reason: 'no manifest URL' })
    await waitFor(() => { expect(screen.getByText(en.unconfigured)).toBeTruthy() })
  })

  it('renders the engine-down banner when ollama is unreachable', async () => {
    renderSection({ status: 'ready', stale: false, engine: { reachable: false, reason: 'ECONNREFUSED' }, models: [] })
    await waitFor(() => { expect(screen.getByText(en.engineReason.replace('{reason}', 'ECONNREFUSED'))).toBeTruthy() })
  })

  it('renders the failed posture with Retry after a failed tick', async () => {
    const { controller } = renderSection()
    await waitFor(() => { expect(screen.getByRole('button', { name: en.download })).toBeTruthy() })
    controller.onProgress({ id: 'qwen3-14b', phase: 'failed', error: 'sha256 mismatch' })
    await waitFor(() => {
      expect(screen.getByText(en.failed.replace('{error}', 'sha256 mismatch'))).toBeTruthy()
      expect(screen.getByRole('button', { name: en.retry })).toBeTruthy()
    })
  })

  it('dispatches install on Download and shows the in-flight state from progress ticks', async () => {
    const { controller, remote } = renderSection()
    await waitFor(() => { expect(screen.getByRole('button', { name: en.download })).toBeTruthy() })
    fireEvent.click(screen.getByRole('button', { name: en.download }))
    expect(remote.modelRegistry.install).toHaveBeenCalledWith({ id: 'qwen3-14b' })
    controller.onProgress({ id: 'qwen3-14b', phase: 'downloading', receivedBytes: 4294967296, totalBytes: 8589934592, bytesPerSecond: 1 })
    await waitFor(() => { expect(screen.getByText(/Downloading… 50%/u)).toBeTruthy() })
  })

  it('asks for confirmation before Delete', async () => {
    renderSection({
      status: 'ready', stale: false, engine: { reachable: true },
      models: [{ id: 'm', name: 'M', version: '1', sizeBytes: 1, installed: true }],
    })
    await waitFor(() => { expect(screen.getByRole('button', { name: en.remove })).toBeTruthy() })
    fireEvent.click(screen.getByRole('button', { name: en.remove }))
    expect(screen.getByText(en.confirmRemove.replace('{model}', 'M'))).toBeTruthy()
  })
})
