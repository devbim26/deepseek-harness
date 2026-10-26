/**
 * Manifest v1 parsing for the fileserver model catalog. The manifest crosses
 * the file boundary, so every field is validated here before any install
 * touches the network or the serving engine.
 *
 * @module @deepseek-ai/dsh-model-registry-file/manifest
 */

import type { RegistryModelEntry } from '@deepseek-ai/dsh-model-registry/types'

/** The only manifest version this build reads. */
export const MANIFEST_VERSION = 1

/** Parse outcome: either the entries in manifest order, or one loud reason. */
export type ManifestParse =
  | { readonly ok: true; readonly models: readonly RegistryModelEntry[] }
  | { readonly ok: false; readonly reason: string }

/** @param raw - the decoded JSON document from `manifest.json`. */
export function parseManifest(raw: unknown): ManifestParse {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, reason: 'the manifest is not a JSON object' }
  }
  const doc = raw as { version?: unknown; models?: unknown }
  if (doc.version !== MANIFEST_VERSION) {
    return {
      ok: false,
      reason: `unsupported manifest version ${JSON.stringify(doc.version)};`
        + ` supported version is ${String(MANIFEST_VERSION)}`,
    }
  }
  if (!Array.isArray(doc.models) || doc.models.length === 0) {
    return { ok: false, reason: 'the manifest carries no "models" array with at least one model' }
  }
  const models: RegistryModelEntry[] = []
  const seen = new Set<string>()
  for (const [index, entry] of (doc.models as readonly unknown[]).entries()) {
    const parsed = parseEntry(entry, index)
    if (parsed.ok === false) return parsed
    if (seen.has(parsed.value.id)) {
      return { ok: false, reason: `duplicate model id "${parsed.value.id}"` }
    }
    seen.add(parsed.value.id)
    models.push(parsed.value)
  }
  return { ok: true, models }
}

/** Validate one entry or refuse it with its position in the manifest. */
function parseEntry(raw: unknown, index: number): { ok: true; value: RegistryModelEntry } | { ok: false; reason: string } {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, reason: `models[${String(index)}] is not an object` }
  }
  const e = raw as Record<string, unknown>
  const id = nonEmptyString(e.id)
  if (id === undefined) return { ok: false, reason: `models[${String(index)}].id must be a non-empty string` }
  const name = nonEmptyString(e.name)
  if (name === undefined) return { ok: false, reason: `models[${String(index)}].name must be a non-empty string` }
  const version = nonEmptyString(e.version)
  if (version === undefined) return { ok: false, reason: `models[${String(index)}].version must be a non-empty string` }
  const ggufUrl = nonEmptyString(e.ggufUrl)
  if (ggufUrl === undefined || !/^https?:\/\//.test(ggufUrl)) {
    return { ok: false, reason: `models[${String(index)}].ggufUrl must be an http(s) URL` }
  }
  const sha256 = nonEmptyString(e.sha256)
  if (sha256 === undefined || !/^[0-9a-f]{64}$/.test(sha256)) {
    return { ok: false, reason: `models[${String(index)}].sha256 must be 64 lowercase hex characters` }
  }
  if (typeof e.sizeBytes !== 'number' || !Number.isSafeInteger(e.sizeBytes) || e.sizeBytes <= 0) {
    return { ok: false, reason: `models[${String(index)}].sizeBytes must be a positive integer` }
  }
  const modelfile = nonEmptyString(e.modelfile)
  if (modelfile === undefined) return { ok: false, reason: `models[${String(index)}].modelfile must be a non-empty string` }
  if (e.minRamGb !== undefined && (typeof e.minRamGb !== 'number' || !(e.minRamGb > 0))) {
    return { ok: false, reason: `models[${String(index)}].minRamGb must be a positive number when present` }
  }
  const description = nonEmptyString(e.description)
  return {
    ok: true,
    value: {
      id,
      name,
      version,
      ggufUrl,
      sha256,
      sizeBytes: e.sizeBytes,
      modelfile,
      ...description === undefined ? {} : { description },
      ...e.minRamGb === undefined ? {} : { minRamGb: e.minRamGb },
    },
  }
}

/** A non-empty string field, or undefined. */
function nonEmptyString(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.length > 0 ? raw : undefined
}
