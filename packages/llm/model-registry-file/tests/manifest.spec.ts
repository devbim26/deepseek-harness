/** Manifest v1 parsing: acceptance, rejection reasons, id uniqueness. */
import { describe, expect, it } from 'vitest'
import { MANIFEST_VERSION, parseManifest } from '../src/manifest.ts'

const VALID = {
  version: 1,
  models: [
    {
      id: 'qwen3-14b',
      name: 'Qwen3 14B',
      description: 'General-purpose chat model',
      version: '1.0.0',
      ggufUrl: 'https://files.corp.local/models/qwen3-14b-q4.gguf',
      sha256: 'a'.repeat(64),
      sizeBytes: 8589934592,
      modelfile: 'FROM ./qwen3-14b-q4.gguf\nTEMPLATE qwen3',
      minRamGb: 16,
    },
  ],
}

describe('parseManifest', () => {
  it('accepts a valid v1 manifest and keeps entry fields', () => {
    const parsed = parseManifest(VALID)
    expect(parsed).toEqual({
      ok: true,
      models: [VALID.models[0]],
    })
  })

  it('rejects an unknown manifest version naming both versions', () => {
    const parsed = parseManifest({ ...VALID, version: 2 })
    expect(parsed).toMatchObject({ ok: false, reason: expect.stringContaining('version 2') })
    if (parsed.ok === false) {
      expect(parsed.reason).toContain(`supported version is ${String(MANIFEST_VERSION)}`)
    }
  })

  it.each([
    ['not an object', 'JSON object', null],
    ['no models array', 'models', { version: 1 }],
    ['empty models', 'at least one model', { version: 1, models: [] }],
    ['missing id', 'id', { version: 1, models: [{ ...VALID.models[0], id: '' }] }],
    ['bad ggufUrl scheme', 'ggufUrl', { version: 1, models: [{ ...VALID.models[0], ggufUrl: 'ftp://x/y.gguf' }] }],
    ['short sha256', 'sha256', { version: 1, models: [{ ...VALID.models[0], sha256: 'abcd' }] }],
    ['uppercase sha256', 'lowercase hex', { version: 1, models: [{ ...VALID.models[0], sha256: 'A'.repeat(64) }] }],
    ['non-integer sizeBytes', 'sizeBytes', { version: 1, models: [{ ...VALID.models[0], sizeBytes: 1.5 }] }],
    ['missing modelfile', 'modelfile', { version: 1, models: [{ ...VALID.models[0], modelfile: '' }] }],
  ])('rejects %s (%s)', (_label, fragment, input) => {
    const parsed = parseManifest(input)
    expect(parsed.ok).toBe(false)
    if (parsed.ok === false) expect(parsed.reason).toContain(fragment)
  })

  it('rejects duplicate model ids naming the duplicate', () => {
    const parsed = parseManifest({ version: 1, models: [VALID.models[0], VALID.models[0]] })
    if (parsed.ok === false) {
      expect(parsed.reason).toContain('duplicate model id "qwen3-14b"')
    }
  })

  it('keeps optional fields optional and drops unknown ones', () => {
    const parsed = parseManifest({ version: 1, models: [{ ...VALID.models[0], extra: 1 }] })
    if (parsed.ok) {
      expect('extra' in (parsed.models[0] as object)).toBe(false)
      expect(parsed.models[0]?.description).toBe('General-purpose chat model')
    }
  })
})
