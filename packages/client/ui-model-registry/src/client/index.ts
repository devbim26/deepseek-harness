/**
 * Model-catalog settings plugin, browser half: registers the «Model catalog»
 * section and keeps it fresh on forwarded progress events.
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: pulls the shell's SlotMap merge (the 'settings.section' entry).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: pulls the SlotRegistry service merge (ctx.slots).
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: pulls the ctx.remote merge and the forwarded-event key face.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import { RegistrySection } from './RegistrySection.tsx'
import type { RegistrySectionInjected } from './RegistrySection.tsx'
import { ModelRegistryStore } from './store.ts'
import { en, zh, type RegistryKey } from './locales.ts'

export type { RegistrySectionInjected, RegistrySectionProps } from './RegistrySection.tsx'
export type { RegistryKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The Model-catalog settings section copy. */
    'settings.modelRegistry': RegistryKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'settings.modelRegistry'

/**
 * Required services (cordis fiber inject). The target slot is declared by
 * ui-settings' apply; registration depends on the slot through `slots.inject`.
 */
export const inject = ['slots', 'locale', 'remote', 'remote.modelRegistry']

/**
 * Register the Model-catalog section and its progress mirror.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-model-registry: copy dictionaries')
  const controller = new ModelRegistryStore(ctx)
  ctx.effect(() => () => { controller.dispose() }, 'ui-model-registry: progress mirror')
  const t = ctx.locale.bind(NS) as RegistrySectionInjected['t']
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'model-catalog',
    order: 11,
    label: () => t('nav'),
    inject: (): RegistrySectionInjected => ({
      controller,
      hooks: { snapshot: controller.store },
      t,
    }),
  }, RegistrySection))
}
