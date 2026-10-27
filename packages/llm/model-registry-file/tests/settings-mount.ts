/**
 * Real-settings mounting for provider suites: an in-memory `SettingsProvider`
 * (the pattern `dsh-settings`' own tests use) plus the minimal `llm-pi-ai`
 * namespace registration the mirror writes through. In production the
 * namespace's schema belongs to `dsh-llm-pi-ai`; here `providers` is opaque.
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { SettingsProvider, type SettingsNamespace } from '@deepseek-ai/dsh-settings'

/** In-memory settings storage. */
class MemorySettings extends SettingsProvider {
  doc: Record<string, unknown>

  constructor(ctx: ConstructorParameters<typeof SettingsProvider>[0]) {
    super(ctx)
    this.doc = {}
  }

  get writable(): boolean {
    return true
  }

  protected load(): Promise<Record<string, unknown>> {
    return Promise.resolve(structuredClone(this.doc))
  }

  protected persist(ns: SettingsNamespace, section: Record<string, unknown>): Promise<void> {
    this.doc[ns] = structuredClone(section)
    return Promise.resolve()
  }
}

/** The minimal llm-pi-ai face the mirror needs: an opaque providers object. */
const PiAiSchema: z<{ providers?: unknown }> = z.object({
  providers: z.any(),
})

/**
 * Mount `ctx.settings` with empty storage and register the `llm-pi-ai`
 * namespace the provider mirrors into.
 * @param ctx - the context the provider plugin will mount on.
 */
export async function mountSettings(ctx: Context): Promise<void> {
  await ctx.plugin(MemorySettings)
  ctx.settings.register('llm-pi-ai', PiAiSchema, { base: {} })
}
