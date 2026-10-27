/**
 * Pure user-layer sync into the `llm-pi-ai` settings namespace: one op list
 * per lifecycle event. The registry never rewrites a route the user already
 * configured; it only creates the canonical ollama route when absent and
 * maintains its own entries in the models array.
 *
 * @module @deepseek-ai/dsh-model-registry-file/pi-ai-sync
 */

import type { RegistryModelEntry } from '@deepseek-ai/dsh-model-registry/types'

/** The route key installed models serve through. */
export const OLLAMA_ROUTE = 'ollama'

/** One settings path operation, shaped exactly as `ctx.settings.mutate` takes them. */
export type PiAiPathOp =
  | { readonly op: 'set'; readonly path: readonly string[]; readonly value: unknown }
  | { readonly op: 'unset'; readonly path: readonly string[] }

/** User-layer shape of the llm-pi-ai namespace (only the fields this sync touches). */
interface PiAiUserSection {
  providers?: { ollama?: { models?: Array<{ id: string; name?: string }> } }
}

/** The current user-layer models list of the ollama route, detached. */
function currentModels(userSection: unknown): Array<{ id: string; name?: string }> {
  const user = userSection as PiAiUserSection | undefined
  return (user?.providers?.[OLLAMA_ROUTE]?.models ?? []).slice()
}

/**
 * Ops that install one entry into the user layer.
 * @param userSection - the raw user layer (may be undefined).
 * @param ollamaBaseUrl - engine base URL for the route this sync may create.
 * @param entry - the manifest entry becoming selectable.
 */
export function piAiUpsertOps(
  userSection: unknown,
  ollamaBaseUrl: string,
  entry: RegistryModelEntry,
): PiAiPathOp[] {
  const user = userSection as PiAiUserSection | undefined
  const route = user?.providers?.[OLLAMA_ROUTE]
  const ops: PiAiPathOp[] = []
  if (route === undefined) {
    ops.push({
      op: 'set',
      path: ['providers', OLLAMA_ROUTE],
      value: {
        api: 'openai-completions',
        baseURL: `${ollamaBaseUrl.replace(/\/+$/, '')}/v1`,
        displayName: 'Ollama',
      },
    })
  }
  const models = [
    ...currentModels(userSection).filter(model => model.id !== entry.id),
    { id: entry.id, name: entry.name },
  ]
  ops.push({ op: 'set', path: ['providers', OLLAMA_ROUTE, 'models'], value: models })
  return ops
}

/**
 * Ops that remove one entry from the user layer; the route itself stays.
 * @param userSection - the raw user layer.
 * @param id - manifest id being removed.
 */
export function piAiRemoveOps(userSection: unknown, id: string): PiAiPathOp[] {
  const remainder = currentModels(userSection).filter(model => model.id !== id)
  if (remainder.length === 0) {
    return [{ op: 'unset', path: ['providers', OLLAMA_ROUTE, 'models'] }]
  }
  return [{ op: 'set', path: ['providers', OLLAMA_ROUTE, 'models'], value: remainder }]
}
