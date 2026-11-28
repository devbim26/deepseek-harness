/**
 * Поведенческие тесты `tz_search` через штатный конвейер инструментов
 * (`executeToolFixture`): схема, нормализация запроса, поиск по каждому полю,
 * лимит и счётчик усечения, подпись ревизии, пометка согласования и отказы
 * загрузки реестра. Реестр — учебные фикстуры рядом; поведение реального
 * демо-файла фиксирует приёмка (задача 4 плана).
 */
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import * as NativeToolExecutor from '@deepseek-ai/dsh-tool-executor-native'
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import * as tool from '../src/index.ts'

const testToolSignal = new AbortController().signal

const FIXTURES = join(import.meta.dirname, 'fixtures')

async function setup(registryPath: string): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolExecutor)
  await ctx.plugin(tool, { registryPath })
  return ctx
}

let callCounter = 0

function callTz(ctx: Context, args: unknown) {
  return executeToolFixture(ctx, {
    signal: testToolSignal,
    callId: ToolCallId(`tz-call-${++callCounter}`),
    name: 'tz_search',
    arguments: args,
  })
}

function text(result: { content: { type: string; text?: string }[] }): string {
  return result.content.filter(block => block.type === 'text').map(block => block.text).join('')
}

/** Successful-call guard: narrows the fixture result for value assertions. */
function expectSuccess(result: { isError: boolean }): void {
  expect(result.isError).toBe(false)
  if (result.isError) throw new Error('expected tz_search success')
}

describe('dsh-tool-tz', () => {
  it('registers a `tz_search` tool with a required query parameter', async () => {
    const ctx = await setup(join(FIXTURES, 'revisions', 'main', 'registry.json'))
    const schema = ctx.tools.schemas().find(s => s.name === 'tz_search')
    expect(schema).toBeDefined()
    const parameters = schema!.parameters as { properties?: Record<string, { type?: string }>; required?: string[] }
    expect(parameters.properties?.query?.type).toBe('string')
    expect(parameters.required).toEqual(['query'])
  })

  it('returns the revision signature from the sibling manifest', async () => {
    const ctx = await setup(join(FIXTURES, 'revisions', 'main', 'registry.json'))
    const result = await callTz(ctx, { query: 'коэффициент' })
    expectSuccess(result)
    expect(result.value).toMatchObject({ revision: { rev: 1, name: 'ТЗ учебное', date: '01.01.2026' } })
  })

  it('matches a wording (short) and a title case-insensitively', async () => {
    const ctx = await setup(join(FIXTURES, 'revisions', 'main', 'registry.json'))
    const result = await callTz(ctx, { query: 'Коэффициент' })
    expectSuccess(result)
    expect(result.value).toMatchObject({
      total: 2,
      records: [
        {
          id: 'ТЗ1-0001',
          partName: 'Раздел 1 «Общие данные»',
          section: '1.5',
          page: 6,
          short: 'Коэффициент полезной площади жилого дома не ниже нормы',
        },
        { id: 'ТЗ1-0007' },
      ],
    })
  })

  it('ignores ё, dash kind, quote kind, and whitespace in the query', async () => {
    const ctx = await setup(join(FIXTURES, 'revisions', 'main', 'registry.json'))
    const byYo = await callTz(ctx, { query: 'елки' })
    expect(byYo.value).toMatchObject({ records: [{ id: 'ТЗ1-0002' }] })
    const byDash = await callTz(ctx, { query: 'помещения-общие' })
    expect(byDash.value).toMatchObject({ records: [{ id: 'ТЗ1-0002' }] })
    const byQuote = await callTz(ctx, { query: '«жилой»' })
    expect(byQuote.value).toMatchObject({ records: [{ id: 'ТЗ1-0003' }] })
    const bySpaces = await callTz(ctx, { query: '  коэффициент   полезной  ' })
    expect(bySpaces.value).toMatchObject({ records: [{ id: 'ТЗ1-0001' }] })
  })

  it('matches an identifier (id) and a section number', async () => {
    const ctx = await setup(join(FIXTURES, 'revisions', 'main', 'registry.json'))
    const byId = await callTz(ctx, { query: '0003' })
    expect(byId.value).toMatchObject({ records: [{ id: 'ТЗ1-0003' }] })
    const bySection = await callTz(ctx, { query: '2.4' })
    expect(bySection.value).toMatchObject({ records: [{ id: 'ТЗ1-0004' }] })
  })

  it('carries the approval flag of each record', async () => {
    const ctx = await setup(join(FIXTURES, 'revisions', 'main', 'registry.json'))
    const result = await callTz(ctx, { query: '2.' })
    expectSuccess(result)
    expect(text(result)).toContain('Согласовано: да')
    expect(text(result)).toContain('Согласовано: нет')
  })

  it('reports a zero-match query plainly', async () => {
    const ctx = await setup(join(FIXTURES, 'revisions', 'main', 'registry.json'))
    const result = await callTz(ctx, { query: 'несуществующее-слово' })
    expectSuccess(result)
    expect(result.value).toMatchObject({ total: 0, records: [] })
    expect(text(result)).toContain('ничего не найдено')
  })

  it('marks the quote as verbatim in the rendered text', async () => {
    const ctx = await setup(join(FIXTURES, 'revisions', 'main', 'registry.json'))
    const result = await callTz(ctx, { query: '0003' })
    expect(text(result)).toContain('Цитата (дословно): «')
  })

  it('caps the page at 20 records and reports the truncation counter', async () => {
    const ctx = await setup(join(FIXTURES, 'revisions', 'truncate', 'registry.json'))
    const result = await callTz(ctx, { query: 'тестовое' })
    expectSuccess(result)
    expect(result.value).toMatchObject({ total: 25 })
    expect(text(result)).toContain('Найдено 25, показаны первые 20, уточните запрос')
    // The rendered page stops at the cap: the 20th record is present, the 21st is not.
    expect(text(result)).toContain('ТЗ1-0020')
    expect(text(result)).not.toContain('ТЗ1-0021')
  })

  it('caches the loaded registry for the process lifetime', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-tool-tz-'))
    try {
      await cp(FIXTURES, dir, { recursive: true })
      const ctx = await setup(join(dir, 'revisions', 'main', 'registry.json'))
      const first = await callTz(ctx, { query: 'коэффициент' })
      expect(first.value).toMatchObject({ total: 2 })
      await rm(join(dir, 'revisions', 'main', 'registry.json'))
      await rm(join(dir, 'tz-revisions.json'))
      const second = await callTz(ctx, { query: 'коэффициент' })
      expect(second.value).toMatchObject({ total: 2 })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('rejects an empty query as an argument error', async () => {
    const ctx = await setup(join(FIXTURES, 'revisions', 'main', 'registry.json'))
    const result = await callTz(ctx, { query: '   ' })
    expect(result.isError).toBe(true)
    expect(result.error?.info?.name).toBe('ToolArgsError')
    expect(text(result)).toContain('непустой')
  })

  it('fails with TZ_REGISTRY_UNREADABLE naming the path when the file is missing', async () => {
    const missing = join(FIXTURES, 'нет-такого-файла.json')
    const ctx = await setup(missing)
    const result = await callTz(ctx, { query: 'коэффициент' })
    expect(result.isError).toBe(true)
    expect(result.error?.info?.code).toBe('TZ_REGISTRY_UNREADABLE')
    expect(text(result)).toContain(missing)
  })

  it('fails with TZ_REGISTRY_UNREADABLE when the file is not JSON', async () => {
    const ctx = await setup(join(FIXTURES, 'revisions', 'broken', 'registry.json'))
    const result = await callTz(ctx, { query: 'коэффициент' })
    expect(result.isError).toBe(true)
    expect(result.error?.info?.code).toBe('TZ_REGISTRY_UNREADABLE')
    expect(text(result)).toContain('не читается как JSON')
  })

  it('fails with TZ_REVISION_MISMATCH naming the record id when the rev is outside the manifest', async () => {
    const ctx = await setup(join(FIXTURES, 'revisions', 'mismatch', 'registry.json'))
    const result = await callTz(ctx, { query: 'коэффициент' })
    expect(result.isError).toBe(true)
    expect(result.error?.info?.code).toBe('TZ_REVISION_MISMATCH')
    expect(text(result)).toContain('ТЗ1-0001')
  })
})
