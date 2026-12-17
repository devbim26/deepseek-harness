/**
 * In-memory settings service for provider suites: implements the
 * SettingsForms describe/mutate surface the provider uses to mirror installed
 * models into the `llm-pi-ai` user layer.
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import type { SettingsDescriptor, SettingsPathOp } from '@deepseek-ai/dsh-settings'

/** Apply one path-addressed edit to an in-memory section. */
function applyOp(section: Record<string, unknown>, op: SettingsPathOp): void {
  const keys = [...op.path]
  if (keys.length === 0) {
    if (op.op === 'set' && op.value !== null && typeof op.value === 'object' && !Array.isArray(op.value)) {
      for (const key of Object.keys(section)) delete section[key]
      Object.assign(section, structuredClone(op.value))
    }
    return
  }
  let node: Record<string, unknown> = section
  for (const key of keys.slice(0, -1)) {
    const next = node[key]
    if (next === null || typeof next !== 'object' || Array.isArray(next)) {
      if (op.op !== 'set') return
      const created: Record<string, unknown> = {}
      node[key] = created
      node = created
    } else {
      node = next as Record<string, unknown>
    }
  }
  const last = keys[keys.length - 1] as string
  if (op.op === 'set') node[last] = structuredClone(op.value)
  else delete node[last]
}

/** In-memory settings storage with the fields provider suites read. */
export class MemorySettings extends Service {
  private readonly sections = new Map<string, Record<string, unknown>>([['llm-pi-ai', {}]])
  private revision = 0

  constructor(ctx: Context) {
    super(ctx, 'settings')
  }

  get writable(): boolean {
    return true
  }

  describe(): SettingsDescriptor[] {
    return [...this.sections].map(([ns, user]) => ({
      ns, autoGenerate: true, schema: {}, value: user, user, revision: this.revision, applies: 'live',
    }) as unknown as SettingsDescriptor)
  }

  async mutate(ns: string, ops: readonly SettingsPathOp[], expectedRevision?: number): Promise<void> {
    const section = this.sections.get(ns)
    if (section === undefined) throw new Error(`unknown settings namespace ${ns}`)
    if (expectedRevision !== undefined && expectedRevision !== this.revision) {
      const error = new Error('settings changed since read') as Error & { code: string }
      error.code = 'SETTINGS_CONFLICT'
      throw error
    }
    for (const op of ops) applyOp(section, op)
    this.revision += 1
  }
}

/**
 * Mount the in-memory settings service.
 * @param ctx - the context the provider plugin will mount on.
 */
export async function mountSettings(ctx: Context): Promise<void> {
  await ctx.plugin(MemorySettings)
}
