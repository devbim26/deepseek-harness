/**
 * Model-catalog settings section: catalog cards with download/remove actions
 * and a live progress row per installing model. Copy arrives through the
 * injected translate; states render the Host's answers (unconfigured, offline,
 * invalid, engine-down, failed) instead of an empty list.
 */

import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { InjectFace } from '@deepseek-ai/dsh-client-ui-slots'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ModelRegistryProgress, RegistryCatalogView, RegistryModelView } from '@deepseek-ai/dsh-api-remotes/client'
import type { ModelRegistryStore } from './store.ts'
import type { RegistryKey } from './locales.ts'
import styles from './RegistrySection.module.css'

/** Injected dependencies of {@link RegistrySection} (slot `inject`). */
export interface RegistrySectionInjected {
  /** The page store (loaded on mount, refreshed on terminal progress ticks). */
  controller: ModelRegistryStore
  hooks: {
    /** Page snapshot bound by the UI renderer as useSnapshot. */
    snapshot: ModelRegistryStore['store']
  }
  /** Section copy. */
  t: (key: RegistryKey) => string
}

/**
 * Props delivered by the slot outlet: the inject face spread flat, with the
 * renderer-bound `useSnapshot` selector hook in place of `hooks.snapshot`.
 */
export type RegistrySectionProps = Partial<InjectFace<RegistrySectionInjected>>

type RegistrySectionFace = InjectFace<RegistrySectionInjected>

/** Interpolate one `{token}` template. */
function copy(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, token: string) => values[token] ?? `{${token}}`)
}

/** Format bytes as whole GiB with one decimal. */
function gib(bytes: number): string {
  return (bytes / 1024 ** 3).toFixed(1).replace(/\.0$/, '')
}

/** Human transfer rate with the locale-owned unit: KiB/s or MiB/s. */
function rate(bytesPerSecond: number, t: RegistrySectionInjected['t']): string {
  return bytesPerSecond >= 1024 ** 2
    ? `${(bytesPerSecond / 1024 ** 2).toFixed(1)} ${t('unitMiB')}`
    : `${Math.max(1, Math.round(bytesPerSecond / 1024))} ${t('unitKiB')}`
}

/**
 * Render the section (guard first, hooks only in the loaded subtree).
 * @param props - slot-delivered injected dependencies.
 * @returns the section, or null while the shell has not injected yet.
 */
export function RegistrySection(props: RegistrySectionProps): ReactNode {
  const { controller, useSnapshot, t } = props
  if (controller === undefined || useSnapshot === undefined || t === undefined) return null
  return <Loaded controller={controller} useSnapshot={useSnapshot} t={t} />
}

interface LoadedProps {
  controller: ModelRegistryStore
  useSnapshot: RegistrySectionFace['useSnapshot']
  t: RegistrySectionInjected['t']
}

/** Hooked subtree: owns the confirmation-dialog state. */
function Loaded({ controller, useSnapshot, t }: LoadedProps): ReactNode {
  const state = useSnapshot(snapshot => snapshot)
  const [confirming, setConfirming] = useState<RegistryModelView | undefined>(undefined)
  useEffect(() => {
    if (state.status === 'idle') void controller.load()
  }, [state.status, controller])

  if (state.status === 'failed') {
    return <p className={styles.state}>{t('loadFailed')}{state.error === undefined ? '' : `: ${state.error}`}</p>
  }
  if (state.catalog === undefined || state.status === 'loading') {
    return <p className={styles.state}>{t('loading')}</p>
  }
  const catalog: RegistryCatalogView = state.catalog
  // Only ready/offline answers carry the engine fact; unconfigured/invalid do not.
  const engine = catalog.status === 'ready' || catalog.status === 'offline' ? catalog.engine : undefined
  const models = catalog.status === 'ready' || catalog.status === 'offline' ? catalog.models : []
  const engineDownReason = engine !== undefined && !engine.reachable ? engine.reason : undefined
  const offline = catalog.status === 'offline'
  return (
    <section className={styles.section} aria-label={t('title')}>
      <p className={styles.intro}>{t('intro')}</p>
      {catalog.status === 'unconfigured' && <p className={styles.state}>{t('unconfigured')}</p>}
      {catalog.status === 'invalid' && <p className={styles.state}>{`${t('invalid')}: ${catalog.reason}`}</p>}
      {offline && <p className={styles.state}>{t('offline')}</p>}
      {catalog.status === 'ready' && catalog.stale && <p className={styles.state}>{t('stale')}</p>}
      {engineDownReason !== undefined && (
        <p className={styles.stateError}>{copy(t('engineReason'), { reason: engineDownReason })}</p>
      )}
      {catalog.status !== 'unconfigured' && models.length === 0 && <p className={styles.state}>{t('empty')}</p>}
      <ul className={styles.cards}>
        {models.map(model => (
          <ModelCard
            key={model.id}
            model={model}
            t={t}
            tick={state.progress.get(model.id)}
            actionsDisabled={engineDownReason !== undefined || offline}
            onDownload={() => { void controller.install(model.id) }}
            onRemove={() => { setConfirming(model) }}
          />
        ))}
      </ul>
      <Modal
        open={confirming !== undefined}
        onClose={() => { setConfirming(undefined) }}
        title={confirming === undefined ? '' : copy(t('confirmRemove'), { model: confirming.name })}
        closeLabel={t('cancel')}
        footer={confirming === undefined ? null : (
          <>
            <Button variant="primary" onClick={() => {
              void controller.remove(confirming.id)
              setConfirming(undefined)
            }}>{t('remove')}</Button>
            <Button variant="outline" onClick={() => { setConfirming(undefined) }}>{t('cancel')}</Button>
          </>
        )}
      >
        {confirming === undefined ? null : <p>{copy(t('confirmRemoveDescription'), { model: confirming.name })}</p>}
      </Modal>
    </section>
  )
}

/** One catalog card. */
function ModelCard(
  { model, t, tick, actionsDisabled, onDownload, onRemove }: {
    model: RegistryModelView
    t: RegistrySectionInjected['t']
    tick: ModelRegistryProgress | undefined
    actionsDisabled: boolean
    onDownload: () => void
    onRemove: () => void
  },
): ReactNode {
  const failed = tick?.phase === 'failed'
  const percent = tick !== undefined && tick.phase === 'downloading' && tick.totalBytes !== undefined && tick.receivedBytes !== undefined
    ? Math.floor((tick.receivedBytes / tick.totalBytes) * 100)
    : undefined
  return (
    <li className={styles.card}>
      <div className={styles.cardHead}>
        <span className={styles.name}>{model.name}</span>
        <span className={styles.badge}>{model.installed ? t('installed') : t('available')}</span>
      </div>
      {model.description !== undefined && <p className={styles.description}>{model.description}</p>}
      <p className={styles.facts}>
        {copy(t('version'), { version: model.version })}
        {' · '}
        {copy(t('sizeGiB'), { size: gib(model.sizeBytes) })}
        {model.minRamGb === undefined ? '' : ` · ${copy(t('minRam'), { ram: String(model.minRamGb) })}`}
      </p>
      {percent !== undefined && (
        <div
          className={styles.progress}
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={copy(t('downloading'), { percent: String(percent) })}
        >
          <div className={styles.progressFill} style={{ width: `${String(percent)}%` }} />
          <span className={styles.progressLabel}>
            {copy(t('downloading'), { percent: String(percent) })}
            {tick?.bytesPerSecond === undefined ? '' : copy(t('speed'), { speed: rate(tick.bytesPerSecond, t) })}
          </span>
        </div>
      )}
      {failed && tick.error !== undefined && <p className={styles.stateError}>{copy(t('failed'), { error: tick.error })}</p>}
      <div className={styles.actions}>
        {model.installed
          ? <Button variant="outline" onClick={onRemove} disabled={actionsDisabled}>{t('remove')}</Button>
          : failed
            ? <Button variant="primary" onClick={onDownload}>{t('retry')}</Button>
            : <Button variant="primary" onClick={onDownload} disabled={actionsDisabled || tick !== undefined}>{t('download')}</Button>}
      </div>
    </li>
  )
}
