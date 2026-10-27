/** llm-pi-ai user-layer sync: route upsert, model add/replace/remove, untouched foreign edits. */
import { describe, expect, it } from 'vitest'
import { OLLAMA_ROUTE, piAiRemoveOps, piAiUpsertOps } from '../src/pi-ai-sync.ts'
import type { RegistryModelEntry } from '@deepseek-ai/dsh-model-registry/types'

const ENTRY: RegistryModelEntry = {
  id: 'qwen3-14b', name: 'Qwen3 14B', version: '1.0.0',
  ggufUrl: 'https://files.corp.local/models/qwen3-14b-q4.gguf',
  sha256: 'a'.repeat(64), sizeBytes: 8, modelfile: 'FROM ./x.gguf',
}

describe('piAiUpsertOps', () => {
  it('creates the ollama route with api/baseURL and the model when absent', () => {
    expect(piAiUpsertOps(undefined, 'http://127.0.0.1:11434', ENTRY)).toEqual([
      { op: 'set', path: ['providers', OLLAMA_ROUTE], value: { api: 'openai-completions', baseURL: 'http://127.0.0.1:11434/v1', displayName: 'Ollama' } },
      { op: 'set', path: ['providers', OLLAMA_ROUTE, 'models'], value: [{ id: 'qwen3-14b', name: 'Qwen3 14B' }] },
    ])
  })

  it('appends the model to an existing user-layer route without touching other fields', () => {
    const user = { providers: { ollama: { api: 'openai-completions', baseURL: 'http://other:11434/v1', models: [{ id: 'm1', name: 'M1' }] } } }
    expect(piAiUpsertOps(user, 'http://127.0.0.1:11434', ENTRY)).toEqual([
      { op: 'set', path: ['providers', OLLAMA_ROUTE, 'models'], value: [{ id: 'm1', name: 'M1' }, { id: 'qwen3-14b', name: 'Qwen3 14B' }] },
    ])
  })

  it('replaces an existing entry of the same id and keeps foreign models', () => {
    const user = { providers: { ollama: { models: [{ id: 'qwen3-14b', name: 'Old' }, { id: 'm1', name: 'M1' }] } } }
    expect(piAiUpsertOps(user, 'http://x:11434', ENTRY)).toEqual([
      { op: 'set', path: ['providers', OLLAMA_ROUTE, 'models'], value: [{ id: 'm1', name: 'M1' }, { id: 'qwen3-14b', name: 'Qwen3 14B' }] },
    ])
  })
})

describe('piAiRemoveOps', () => {
  it('removes only the named model and keeps the route', () => {
    const user = { providers: { ollama: { models: [{ id: 'qwen3-14b' }, { id: 'm1' }] } } }
    expect(piAiRemoveOps(user, 'qwen3-14b')).toEqual([
      { op: 'set', path: ['providers', OLLAMA_ROUTE, 'models'], value: [{ id: 'm1' }] },
    ])
  })

  it('remove on an empty remainder unsets the models array', () => {
    const user = { providers: { ollama: { models: [{ id: 'qwen3-14b' }] } } }
    expect(piAiRemoveOps(user, 'qwen3-14b')).toEqual([
      { op: 'unset', path: ['providers', OLLAMA_ROUTE, 'models'] },
    ])
  })
})
