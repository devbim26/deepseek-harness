# Учёт расходов проверок NW — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Цель:** считать токены и деньги по каждому шагу прогона панели «Автоматизированные проверки» (north-waterfront.dev-bim.com) и записывать их в манифест прогона `run-*.json`.

**Архитектура:** новый модуль `spend.js` в плагине `dsh-plugin-checks` читает сессионный лог шага (`session.v4.jsonl.zstd`, декодинг встроенным `node:zlib`), агрегирует `usage` событий `assistant/message` по моделям, оценивает по прайс-таблице из конфига плагина; раннер вызывает учёт после каждого шага и считает `run.totals` в конце прогона. CLI `spend.mjs` дозаписывает учёт в существующие манифесты.

**Технологии:** plain JS (ESM) + JSDoc, `node:test`, `node:zlib` (zstd, Node ≥ 24). Внешних зависимостей не добавляем.

**Спека:** `docs/superpowers/specs/2026-12-10-nw-checks-spend-tracking-design.md`

## Global Constraints

- Проект плагина: `C:\Users\Lenovo\Desktop\проект SOFT_2\normy_dsh_skills\plugin\dsh-plugin-checks` — все пути задач относительно него. Коммиты — в его git-репозиторий (проверить `git status` в первой задаче; если не git — сообщить и работать без коммитов).
- Хост-часть плагина — корневые `*.js` (plain JS ESM, JSDoc на русском); `tsc`/`tsdown` собирают только `src/client` (React). Новый код — `spend.js` в корень, стиль как у `runner.js`.
- Тесты: `node --test tests/*.test.js`.
- Учёт — следящая фича: `attachStepSpend` никогда не бросает исключений наружу и не роняет прогон.
- Цены — только из конфига (`pricing` в cordis.yml), никаких зашитых таблиц в коде.
- Деплой: сайт живой, перезапуск — только после сборки и переустановки профиля; бэкап `runs/` перед бэкфиллом.

---

### Task 1: `spend.js` — чтение лога сессии и оценка токенов

**Files:**
- Create: `spend.js`
- Test: `tests/spend.test.js`

**Interfaces:**
- Produces:
  - `readSessionUsage(sessionsHome: string, sessionId: string) => Promise<{ llmCalls: number, models: Record<string, { inputTokens: number, outputTokens: number, cacheReadTokens: number }> } | null>`
  - `priceUsage(usage: { llmCalls, models }, pricing: Record<string, { input: number, output: number, cacheRead: number }>) => { usd: number|null, currency: 'USD', models: string[], pricingStatus: 'priced'|'unpriced' }`

- [ ] **Step 1: Проверить окружение (git, node zstd)**

```bash
cd "C:/Users/Lenovo/Desktop/проект SOFT_2/normy_dsh_skills/plugin/dsh-plugin-checks"
git status --short | head -5
node -e "import('node:zlib').then(z => console.log('zstd:', typeof z.zstdDecompress))"
```

Ожидание: git-репозиторий чист или с понятными изменениями; `zstd: function`. Если `undefined` — Node без zstd, стоп: сообщить пользователю (нужен Node ≥ 24).

- [ ] **Step 2: Написать падающий тест**

`tests/spend.test.js`:

```js
/**
 * Учёт расходов: чтение usage из сессионного лога и оценка по прайсу.
 */
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { zstdCompress } from 'node:zlib'

import { readSessionUsage, priceUsage } from '../spend.js'

const zstdCompressAsync = promisify(zstdCompress)

/**
 * Записать фиктивный сессионный лог в дерево sessions.
 *
 * @param {string} sessionsHome корень sessions (обычно <DSH_HOME>/sessions).
 * @param {string} sessionId идентификатор сессии (имя каталога).
 * @param {object[]} events события; отбираются assistant/message с data.usage.
 * @returns {Promise<string>} путь к файлу лога.
 */
async function writeSessionLog(sessionsHome, sessionId, events) {
  const dir = join(sessionsHome, '--C-workspace--', sessionId)
  await mkdir(dir, { recursive: true })
  const logPath = join(dir, 'session.v4.jsonl.zstd')
  const jsonl = events.map((event) => JSON.stringify(event)).join('\n') + '\n'
  await writeFile(logPath, await zstdCompressAsync(Buffer.from(jsonl, 'utf8')))
  return logPath
}

/** Событие assistant/message с usage и моделью. */
function assistantEvent({ provider = 'openrouter', model = 'deepseek/deepseek-chat-v3.2', input = 100, output = 10, cacheRead = 0 }) {
  return {
    type: 'assistant/message',
    data: {
      usage: { inputTokens: input, outputTokens: output, totalTokens: input + output, cacheReadTokens: cacheRead },
      message: { role: 'assistant', source: { kind: 'model', provider, model }, content: [] },
    },
  }
}

test('readSessionUsage суммирует usage по моделям', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-spend-'))
  await writeSessionLog(home, 'session-a1', [
    { type: 'session', version: 4 },
    assistantEvent({ input: 100, output: 10 }),
    assistantEvent({ input: 200, output: 20, cacheRead: 50 }),
    { type: 'tool/call', data: {} },
    assistantEvent({ provider: 'zai-coding-cn', model: 'glm-5.3', input: 7, output: 3 }),
  ])
  const usage = await readSessionUsage(home, 'session-a1')
  assert.equal(usage.llmCalls, 3)
  assert.deepEqual(usage.models['openrouter/deepseek/deepseek-chat-v3.2'], { inputTokens: 300, outputTokens: 30, cacheReadTokens: 50 })
  assert.deepEqual(usage.models['zai-coding-cn/glm-5.3'], { inputTokens: 7, outputTokens: 3, cacheReadTokens: 0 })
})

test('readSessionUsage: нет сессии — null', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-spend-'))
  assert.equal(await readSessionUsage(home, 'session-nope'), null)
})

test('readSessionUsage: битый файл — null', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-spend-'))
  const dir = join(home, '--C-ws--', 'session-bad')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'session.v4.jsonl.zstd'), Buffer.from([1, 2, 3]))
  assert.equal(await readSessionUsage(home, 'session-bad'), null)
})

test('priceUsage: все модели оценены', () => {
  const usage = { llmCalls: 2, models: { 'openrouter/m': { inputTokens: 1_000_000, outputTokens: 100_000, cacheReadTokens: 200_000 } } }
  const cost = priceUsage(usage, { 'openrouter/m': { input: 3, output: 15, cacheRead: 0.3 } })
  // (1_000_000 - 200_000)*3/1M + 200_000*0.3/1M + 100_000*15/1M = 2.4 + 0.06 + 1.5
  assert.equal(cost.usd, 3.96)
  assert.equal(cost.currency, 'USD')
  assert.equal(cost.pricingStatus, 'priced')
  assert.deepEqual(cost.models, ['openrouter/m'])
})

test('priceUsage: модель без цены — unpriced, usd null', () => {
  const usage = { llmCalls: 1, models: { 'zai-coding-cn/glm-5.3': { inputTokens: 7, outputTokens: 3, cacheReadTokens: 0 } } }
  const cost = priceUsage(usage, {})
  assert.equal(cost.usd, null)
  assert.equal(cost.pricingStatus, 'unpriced')
})

test('priceUsage: часть моделей оценена — сумма по оценённым, статус unpriced', () => {
  const usage = { llmCalls: 2, models: {
    'openrouter/m': { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0 },
    'zai-coding-cn/glm-5.3': { inputTokens: 7, outputTokens: 3, cacheReadTokens: 0 },
  } }
  const cost = priceUsage(usage, { 'openrouter/m': { input: 3, output: 15, cacheRead: 0.3 } })
  assert.equal(cost.usd, 3)
  assert.equal(cost.pricingStatus, 'unpriced')
})
```

- [ ] **Step 3: Запустить тест, убедиться в падении**

```bash
cd "C:/Users/Lenovo/Desktop/проект SOFT_2/normy_dsh_skills/plugin/dsh-plugin-checks"
node --test tests/spend.test.js
```

Ожидание: FAIL `Cannot find module '../spend.js'`.

- [ ] **Step 4: Реализовать `spend.js`**

`spend.js`:

```js
/**
 * Учёт расходов прогонов «Автоматизированных проверок».
 *
 * Токены шага читаются из сессионного лога хоста
 * (<sessionsHome>/<workspace>/<sessionId>/session.v4.jsonl.zstd): события
 * assistant/message несут data.usage и модель в message.source. Деньги
 * считаются по прайс-таблице из конфига плагина (pricing в cordis.yml):
 * { "<provider>/<model>": { input, output, cacheRead } } в $/1M токенов.
 * inputTokens включают прочитанный кэш, поэтому промежуточные токены
 * оцениваются как (inputTokens - cacheReadTokens) * input + cacheReadTokens * cacheRead.
 */
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { zstdDecompress } from 'node:zlib'

const zstdDecompressAsync = promisify(zstdDecompress)

/** Имя файла сессионного лога внутри каталога сессии. */
const SESSION_LOG = 'session.v4.jsonl.zstd'

/**
 * Прочитать потребление токенов сессии, сгруппированное по моделям.
 *
 * Каталог сессии ищется сканом <sessionsHome>/*/<sessionId> — от схемы
 * кодирования cwd в имени каталога workspace учёт не зависит.
 *
 * @param {string} sessionsHome корень сессий хоста (<DSH_HOME>/sessions).
 * @param {string} sessionId идентификатор сессии (имя её каталога).
 * @returns {Promise<{llmCalls: number, models: Record<string, {inputTokens: number, outputTokens: number, cacheReadTokens: number}>}|null>}
 *   агрегат; null, когда лог не найден или не читается.
 */
export async function readSessionUsage(sessionsHome, sessionId) {
  let workspaces
  try {
    workspaces = await readdir(sessionsHome, { withFileTypes: true })
  } catch {
    return null
  }
  for (const workspace of workspaces) {
    if (!workspace.isDirectory()) continue
    let raw
    try {
      raw = await readFile(join(sessionsHome, workspace.name, sessionId, SESSION_LOG))
    } catch {
      continue
    }
    let text
    try {
      text = (await zstdDecompressAsync(raw)).toString('utf8')
    } catch {
      return null
    }
    return parseUsage(text)
  }
  return null
}

/**
 * Суммировать usage событий assistant/message по моделям.
 *
 * @param {string} text содержимое лога (JSONL).
 * @returns {{llmCalls: number, models: Record<string, {inputTokens: number, outputTokens: number, cacheReadTokens: number}>}}
 */
function parseUsage(text) {
  const models = {}
  let llmCalls = 0
  for (const line of text.split('\n')) {
    if (!line.includes('"assistant/message"')) continue
    let event
    try {
      event = JSON.parse(line)
    } catch {
      continue
    }
    if (event?.type !== 'assistant/message') continue
    const usage = event.data?.usage
    if (!usage) continue
    const source = event.data?.message?.source ?? {}
    const key = `${source.provider ?? '?'}/${source.model ?? '?'}`
    const entry = models[key] ??= { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }
    entry.inputTokens += usage.inputTokens ?? 0
    entry.outputTokens += usage.outputTokens ?? 0
    entry.cacheReadTokens += usage.cacheReadTokens ?? 0
    llmCalls += 1
  }
  return { llmCalls, models }
}

/**
 * Оценить потребление по прайс-таблице.
 *
 * @param {{llmCalls: number, models: Record<string, {inputTokens: number, outputTokens: number, cacheReadTokens: number}>}} usage агрегат readSessionUsage.
 * @param {Record<string, {input: number, output: number, cacheRead: number}>} pricing цены в $/1M токенов.
 * @returns {{usd: number|null, currency: 'USD', models: string[], pricingStatus: 'priced'|'unpriced'}}
 *   usd null — ни одна модель не оценена; unpriced — есть модели без цены.
 */
export function priceUsage(usage, pricing) {
  const models = Object.keys(usage.models)
  const missing = models.filter((model) => pricing[model] === undefined)
  let usd = 0
  for (const [model, entry] of Object.entries(usage.models)) {
    const price = pricing[model]
    if (!price) continue
    const uncached = Math.max(0, entry.inputTokens - entry.cacheReadTokens)
    usd += uncached * price.input / 1e6
      + entry.cacheReadTokens * price.cacheRead / 1e6
      + entry.outputTokens * price.output / 1e6
  }
  return {
    usd: missing.length === models.length ? null : Math.round(usd * 1e6) / 1e6,
    currency: 'USD',
    models,
    pricingStatus: missing.length === 0 ? 'priced' : 'unpriced',
  }
}
```

- [ ] **Step 5: Запустить тест, убедиться в прохождении**

```bash
node --test tests/spend.test.js
```

Ожидание: PASS, 5 тестов.

- [ ] **Step 6: Коммит**

```bash
git add spend.js tests/spend.test.js
git commit -m "feat(checks): чтение usage из сессионного лога и оценка по прайсу"
```

---

### Task 2: `spend.js` — запись учёта в шаг и итоги прогона

**Files:**
- Modify: `spend.js` (добавить `attachStepSpend`, `attachRunTotals`)
- Test: `tests/spend.test.js`

**Interfaces:**
- Consumes: `readSessionUsage`, `priceUsage` из Task 1.
- Produces:
  - `attachStepSpend(step: object, options: { sessionsHome: string, pricing: object, logger?: { warn: Function } }) => Promise<void>` — мутирует `step.usage`/`step.cost`, не бросает.
  - `attachRunTotals(run: object) => void` — мутирует `run.totals`.

- [ ] **Step 1: Добавить падающие тесты**

В конец `tests/spend.test.js` (импорты пополнить: `attachStepSpend, attachRunTotals` из `../spend.js`):

```js
test('attachStepSpend: usage и cost шага из лога сессии', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-spend-'))
  await writeSessionLog(home, 'session-1', [assistantEvent({ input: 2_000_000, output: 100_000, cacheRead: 1_000_000 })])
  const step = { agentName: 'лючки', sessionId: 'session-1' }
  await attachStepSpend(step, {
    sessionsHome: home,
    pricing: { 'openrouter/deepseek/deepseek-chat-v3.2': { input: 0.28, output: 0.42, cacheRead: 0.028 } },
    logger: { warn: () => undefined },
  })
  assert.deepEqual(step.usage, { llmCalls: 1, inputTokens: 2_000_000, outputTokens: 100_000, cacheReadTokens: 1_000_000 })
  // 1M*0.28/1M + 1M*0.028/1M + 100k*0.42/1M = 0.28 + 0.028 + 0.042
  assert.equal(step.cost.usd, 0.35)
  assert.equal(step.cost.pricingStatus, 'priced')
})

test('attachStepSpend: шаг без сессии помечается no-usage, исключения нет', async () => {
  const step = { agentName: 'лючки' }
  await attachStepSpend(step, { sessionsHome: join(tmpdir(), 'dsh-spend-nothing'), pricing: {}, logger: { warn: () => undefined } })
  assert.equal(step.usage, undefined)
  assert.equal(step.cost.pricingStatus, 'no-usage')
  assert.equal(step.cost.usd, null)
})

test('attachRunTotals: суммы шагов и счётчик неоценённых', () => {
  const run = {
    steps: [
      { usage: { llmCalls: 2, inputTokens: 100, outputTokens: 10, cacheReadTokens: 0 }, cost: { usd: 0.5, pricingStatus: 'priced' } },
      { usage: { llmCalls: 1, inputTokens: 50, outputTokens: 5, cacheReadTokens: 0 }, cost: { usd: null, pricingStatus: 'unpriced' } },
      { cost: { usd: null, pricingStatus: 'no-usage' } },
    ],
  }
  attachRunTotals(run)
  assert.deepEqual(run.totals.usage, { llmCalls: 3, inputTokens: 150, outputTokens: 15, cacheReadTokens: 0 })
  assert.equal(run.totals.costUsd, 0.5)
  assert.equal(run.totals.unpricedSteps, 2)
})

test('attachRunTotals: ни одного оценённого шага — costUsd null', () => {
  const run = { steps: [{ cost: { usd: null, pricingStatus: 'unpriced' } }] }
  attachRunTotals(run)
  assert.equal(run.totals.costUsd, null)
})
```

- [ ] **Step 2: Запустить, убедиться в падении**

```bash
node --test tests/spend.test.js
```

Ожидание: FAIL `attachStepSpend is not exported`.

- [ ] **Step 3: Дописать реализацию в `spend.js`**

```js
/**
 * Записать учёт расходов в шаг прогона.
 *
 * Следящая операция: любые сбои (нет сессии, битый лог, ошибки чтения)
 * превращаются в пометку no-usage, исключение наружу не выходит — учёт
 * не должен ронять прогон.
 *
 * @param {object} step шаг прогона (мутируется: usage, cost).
 * @param {object} options настройки учёта.
 * @param {string} options.sessionsHome корень сессий хоста.
 * @param {Record<string, {input: number, output: number, cacheRead: number}>} options.pricing прайс-таблица.
 * @param {{warn: (message: string) => void}} [options.logger] журнал хоста.
 * @returns {Promise<void>} fulfilled после записи полей шага.
 */
export async function attachStepSpend(step, { sessionsHome, pricing, logger }) {
  const noUsage = () => {
    step.cost = { usd: null, currency: 'USD', models: [], pricingStatus: 'no-usage' }
  }
  try {
    if (typeof step.sessionId !== 'string' || step.sessionId === '') {
      noUsage()
      return
    }
    const usage = await readSessionUsage(sessionsHome, step.sessionId)
    if (usage === null || usage.llmCalls === 0) {
      noUsage()
      return
    }
    step.usage = flattenUsage(usage)
    step.cost = priceUsage(usage, pricing)
  } catch (error) {
    logger?.warn?.(`checks: учёт расходов шага «${step.agentName ?? ''}» не удался: ${error instanceof Error ? error.message : String(error)}`)
    noUsage()
  }
}

/**
 * Сложить потребление всех моделей шага в одну запись.
 *
 * @param {{llmCalls: number, models: Record<string, {inputTokens: number, outputTokens: number, cacheReadTokens: number}>}} usage агрегат readSessionUsage.
 * @returns {{llmCalls: number, inputTokens: number, outputTokens: number, cacheReadTokens: number}}
 */
function flattenUsage(usage) {
  const flat = { llmCalls: usage.llmCalls, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }
  for (const entry of Object.values(usage.models)) {
    flat.inputTokens += entry.inputTokens
    flat.outputTokens += entry.outputTokens
    flat.cacheReadTokens += entry.cacheReadTokens
  }
  return flat
}

/**
 * Записать итоги учёта в прогон.
 *
 * @param {object} run запись прогона (мутируется: totals).
 * @returns {void}
 */
export function attachRunTotals(run) {
  const usage = { llmCalls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }
  let costUsd = 0
  let pricedSteps = 0
  let unpricedSteps = 0
  for (const step of run.steps ?? []) {
    if (step.usage) {
      usage.llmCalls += step.usage.llmCalls
      usage.inputTokens += step.usage.inputTokens
      usage.outputTokens += step.usage.outputTokens
      usage.cacheReadTokens += step.usage.cacheReadTokens
    }
    if (step.cost?.pricingStatus === 'priced') {
      costUsd += step.cost.usd
      pricedSteps += 1
    } else if (step.cost) {
      unpricedSteps += 1
    }
  }
  run.totals = {
    usage,
    costUsd: pricedSteps === 0 ? null : Math.round(costUsd * 1e6) / 1e6,
    unpricedSteps,
  }
}
```

- [ ] **Step 4: Запустить, убедиться в прохождении**

```bash
node --test tests/spend.test.js
```

Ожидание: PASS, 9 тестов.

- [ ] **Step 5: Коммит**

```bash
git add spend.js tests/spend.test.js
git commit -m "feat(checks): запись учёта расходов в шаг и итоги прогона"
```

---

### Task 3: Подключение к раннеру и конфигу плагина

**Files:**
- Modify: `runner.js` (конструктор + `execute`)
- Modify: `index.js` (`ALLOWED_CONFIG_KEYS`, `validateConfig`, `apply`)
- Test: `tests/runner.test.js`

**Interfaces:**
- Consumes: `attachStepSpend`, `attachRunTotals` из Task 2.
- Produces: опции конструктора `CheckRunner`: `sessionsHome: string`, `pricing: Record<string, {input, output, cacheRead}>` — используются в Task 4 CLI косвенно (через те же функции spend.js).

- [ ] **Step 1: Добавить падающий тест в `tests/runner.test.js`**

В начало файла добавить импорты:

```js
import { promisify } from 'node:util'
import { zstdCompress } from 'node:zlib'

const zstdCompressAsync = promisify(zstdCompress)
```

В конец файла:

```js
test('прогон: в запись попадают usage, cost шага и totals', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-checks-'))
  const reportsRoot = join(root, 'reports')
  await mkdir(reportsRoot, { recursive: true })
  const host = fakeHost({ reportsRoot })
  // Поддельный лог сессии первого шага: fakeHost называет сессию session-1.
  const sessionDir = join(root, 'sessions', '--C-ws--', 'session-1')
  await mkdir(sessionDir, { recursive: true })
  const event = {
    type: 'assistant/message',
    data: {
      usage: { inputTokens: 2_000_000, outputTokens: 100_000, totalTokens: 2_100_000, cacheReadTokens: 0 },
      message: { role: 'assistant', source: { kind: 'model', provider: 'openrouter', model: 'deepseek/deepseek-chat-v3.2' }, content: [] },
    },
  }
  await writeFile(
    join(sessionDir, 'session.v4.jsonl.zstd'),
    await zstdCompressAsync(Buffer.from(JSON.stringify(event) + '\n', 'utf8')),
  )
  const sent = []
  const runner = new CheckRunner(host.ctx, {
    store: new RunsStore(join(root, 'checks')),
    checksRoot: join(root, 'checks'),
    reportsRoot,
    botToken: 'token',
    sessionsHome: join(root, 'sessions'),
    pricing: { 'openrouter/deepseek/deepseek-chat-v3.2': { input: 0.28, output: 0.42, cacheRead: 0.028 } },
    telegram: { async sendDocument(params) { sent.push(params); return { messageId: 1 } } },
  })
  const run = await runner.start({
    task: 'начинай', quarter: '7', house: '7.3', chatId: '@test',
    agents: [{ id: 'custom/agent-6', name: 'лючки', isOrchestrator: false }],
  })
  await runner.queue
  const stored = await runner.store.get(run.id)
  assert.equal(stored.steps[0].usage.inputTokens, 2_000_000)
  assert.equal(stored.steps[0].cost.usd, 0.602) // 2M*0.28/1M + 100k*0.42/1M = 0.56 + 0.042
  assert.equal(stored.steps[0].cost.pricingStatus, 'priced')
  assert.equal(stored.totals.costUsd, 0.602)
  assert.equal(stored.totals.unpricedSteps, 0)
})

test('прогон: упавший шаг тоже получает пометку учёта и не роняет прогон', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-checks-'))
  const reportsRoot = join(root, 'reports')
  await mkdir(reportsRoot, { recursive: true })
  const host = fakeHost({ reportsRoot, waitReason: 'input-required' })
  const runner = new CheckRunner(host.ctx, {
    store: new RunsStore(join(root, 'checks')),
    checksRoot: join(root, 'checks'),
    reportsRoot,
    botToken: '',
    sessionsHome: join(root, 'sessions-empty'),
    pricing: {},
    telegram: { async sendDocument() { return { messageId: 1 } } },
  })
  const run = await runner.start({
    task: 'начинай', quarter: '7', house: '7.3',
    agents: [{ id: 'custom/agent-6', name: 'лючки', isOrchestrator: false }],
  })
  await runner.queue
  const stored = await runner.store.get(run.id)
  assert.equal(stored.steps[0].status, 'failed')
  assert.equal(stored.steps[0].cost.pricingStatus, 'no-usage')
  assert.equal(stored.status, 'done')
})
```

Внимание: `runner.start` ставит прогон в `runner.queue` — дождаться `await runner.queue` перед чтением записи (как в существующих тестах файла).

- [ ] **Step 2: Запустить, убедиться в падении**

```bash
node --test tests/runner.test.js
```

Ожидание: FAIL — `stored.steps[0].cost` undefined.

- [ ] **Step 3: Подключить учёт в `runner.js`**

В `runner.js`:

1) Импорт после прочих:

```js
import { attachRunTotals, attachStepSpend } from './spend.js'
```

2) Конструктор — JSDoc опций дополнить:

```js
 * @param {string} [options.sessionsHome] корень сессий хоста (<DSH_HOME>/sessions); без него учёт помечает шаги no-usage.
 * @param {Record<string, {input: number, output: number, cacheRead: number}>} [options.pricing] прайс-таблица $/1M токенов.
```

и деструктуризацию:

```js
  constructor(ctx, {
    store, checksRoot, reportsRoot, botToken, stepTimeoutMs, pollIntervalMs,
    telegramAttempts, telegramDelayMs, telegram, sessionsHome, pricing,
  }) {
```

после `this.telegram = ...` добавить:

```js
    /** Настройки учёта расходов шагов. */
    this.spend = { sessionsHome: sessionsHome ?? '', pricing: pricing ?? {}, logger: ctx.logger }
```

3) `execute(run)`: в цикле после `catch`-блока (перед `await this.store.save(run)`), и итоги перед финальным сохранением:

```js
    for (const step of run.steps) {
      try {
        await this.runStep(run, step)
      } catch (error) {
        step.status = STEP_STATUS.failed
        step.error = error instanceof Error ? error.message : String(error)
        this.ctx.logger.warn(`checks: шаг ${step.agentName} упал: ${step.error}`)
        await this.notifyFailure(run, step)
      }
      // Учёт расходов — после шага любым исходом; сам не роняет прогон.
      await attachStepSpend(step, this.spend)
      await this.store.save(run)
    }
    run.status = STEP_STATUS.done
    attachRunTotals(run)
    await this.store.save(run)
```

- [ ] **Step 4: Конфиг в `index.js`**

1) `ALLOWED_CONFIG_KEYS` — добавить `'pricing'` в список.

2) В `validateConfig` после проверки `telegramDelayMs` добавить:

```js
  if ('pricing' in config) {
    const pricing = config.pricing
    if (typeof pricing !== 'object' || pricing === null || Array.isArray(pricing)) {
      violations.push('pricing должен быть объектом "<provider>/<model>": { input, output, cacheRead }')
    } else {
      for (const [model, price] of Object.entries(pricing)) {
        for (const field of ['input', 'output', 'cacheRead']) {
          if (typeof price?.[field] !== 'number' || !Number.isFinite(price[field]) || price[field] < 0) {
            violations.push(`pricing["${model}"].${field} должен быть неотрицательным числом ($/1M токенов)`)
          }
        }
      }
    }
  }
```

3) В `apply` — импорты `join`/`homedir` и передача в раннер:

```js
import { homedir } from 'node:os'
import { join } from 'node:path'
```

```js
  const dshHome = process.env.DSH_HOME ?? join(homedir(), '.dsh')
  const runner = new CheckRunner(ctx, {
    store: new RunsStore(checksRoot),
    checksRoot,
    reportsRoot,
    botToken,
    stepTimeoutMs: config.stepTimeoutMs,
    pollIntervalMs: config.pollIntervalMs,
    telegramAttempts: config.telegramAttempts,
    telegramDelayMs: config.telegramDelayMs,
    sessionsHome: join(dshHome, 'sessions'),
    pricing: config.pricing,
  })
```

- [ ] **Step 5: Прогнать все тесты плагина**

```bash
npm test
```

Ожидание: PASS всех файлов (`node --test tests/*.test.js`).

- [ ] **Step 6: Коммит**

```bash
git add runner.js index.js tests/runner.test.js
git commit -m "feat(checks): учёт расходов шагов в раннере и прайс в конфиге"
```

---

### Task 4: CLI бэкфилла и упаковка

**Files:**
- Create: `spend.mjs`
- Modify: `package.json` (version, `files`)
- Modify: `README.md` (раздел про учёт)
- Modify: `cordis.patch.yml` (пример `pricing` в комментарии)
- Test: `tests/spend-cli.test.mjs` → нет, CLI покрывается ручным прогоном в Task 5; юнит-функции уже покрыты. (Тест CLI — Step 2 ниже, ручной на фикстуре.)

**Interfaces:**
- Consumes: `attachStepSpend`, `attachRunTotals` из Task 2.

- [ ] **Step 1: Написать `spend.mjs`**

```js
#!/usr/bin/env node
// Дозапись учёта расходов в существующие манифесты прогонов панели
// «Автоматизированные проверки».
//
//   node spend.mjs [путь-к-pricing.json]
//
// pricing.json — та же таблица, что в конфиге плагина:
//   { "<provider>/<model>": { "input": 3.0, "output": 15.0, "cacheRead": 0.3 } }
// Без аргумента пишутся только токены (cost.usd = null, unpriced).
//
// ЗАПУСКАТЬ ПРИ ОСТАНОВЛЕННОМ САЙТЕ: журнал прогонов сериализует запись
// только внутри процесса, конкурентная запись из CLI и сайта недопустима.
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { attachRunTotals, attachStepSpend } from './spend.js'

const pricingPath = process.argv[2]
const pricing = pricingPath
  ? JSON.parse(await readFile(pricingPath, 'utf8'))
  : {}
const checksRoot = process.env.NW_CHECKS_DIR ?? join(homedir(), 'north-waterfront', 'checks')
const sessionsHome = join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'sessions')
const logger = { warn: (message) => console.error(message) }

const names = (await readdir(join(checksRoot, 'runs'))).filter((name) => name.endsWith('.json'))
let touched = 0
for (const name of names) {
  const path = join(checksRoot, 'runs', name)
  const run = JSON.parse(await readFile(path, 'utf8'))
  let changed = false
  for (const step of run.steps ?? []) {
    if (typeof step.sessionId !== 'string' || step.sessionId === '') continue
    if (step.cost?.pricingStatus === 'priced') continue
    await attachStepSpend(step, { sessionsHome, pricing, logger })
    changed = true
  }
  if (!changed) continue
  attachRunTotals(run)
  await writeFile(path, `${JSON.stringify(run, null, 2)}\n`, 'utf8')
  touched += 1
  const cost = run.totals.costUsd === null ? 'без цены' : `$${run.totals.costUsd}`
  console.log(`${run.id}: ${run.totals.usage.llmCalls} вызовов, ${cost}, неоценённых шагов: ${run.totals.unpricedSteps}`)
}
console.log(`Готово: обновлено ${touched} из ${names.length} прогонов.`)
```

- [ ] **Step 2: Ручная проверка CLI на фикстуре**

```bash
cd "C:/Users/Lenovo/Desktop/проект SOFT_2/normy_dsh_skills/plugin/dsh-plugin-checks"
node -e "
const { mkdtempSync, mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { zstdCompressSync } = require('node:zlib');
const home = process.env.TMP_SPEND_HOME;
mkdirSync(join(home, 'checks', 'runs'), { recursive: true });
const ev = { type: 'assistant/message', data: { usage: { inputTokens: 1000, outputTokens: 100, totalTokens: 1100, cacheReadTokens: 0 }, message: { role: 'assistant', source: { provider: 'openrouter', model: 'm' }, content: [] } } };
mkdirSync(join(home, 'sessions', '--C-ws--', 'session-x'), { recursive: true });
writeFileSync(join(home, 'sessions', '--C-ws--', 'session-x', 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(JSON.stringify(ev) + '\n')));
writeFileSync(join(home, 'checks', 'runs', 'run-t1.json'), JSON.stringify({ id: 'run-t1', createdAt: 'x', status: 'done', steps: [{ agentName: 'a', sessionId: 'session-x', status: 'done' }] }, null, 2));
console.log('fixture:', home);
"
# (перед этим: set TMP_SPEND_HOME=<временная папка>; в git-bash: export TMP_SPEND_HOME=$(mktemp -d))
export TMP_SPEND_HOME=$(mktemp -d) && echo '{"openrouter/m":{"input":1,"output":2,"cacheRead":0.1}}' > "$TMP_SPEND_HOME/pricing.json"
NW_CHECKS_DIR="$TMP_SPEND_HOME/checks" DSH_HOME="$TMP_SPEND_HOME" node spend.mjs "$TMP_SPEND_HOME/pricing.json"
cat "$TMP_SPEND_HOME/checks/runs/run-t1.json"
```

Ожидание: `run-t1: 1 вызовов, $0.0012, неоценённых шагов: 0`; в JSON — `usage`, `cost.usd: 0.0012`, `totals`.

- [ ] **Step 3: Упаковка — `package.json`, README, cordis.patch.yml**

`package.json`:
- `"version": "0.4.2"` → `"0.4.3"`;
- в `"files"` добавить `"spend.js"` и `"spend.mjs"`.

`README.md` — новый короткий раздел (после описания конфигурации):

```markdown
## Учёт расходов

После каждого шага прогона плагин читает лог его сессии и записывает в
манифест `runs/run-*.json` потребление токенов (`step.usage`) и стоимость
(`step.cost`), а в конце прогона — итоги (`run.totals`). Цены задаются
полем `pricing` конфигурации плагина: `{ "<provider>/<model>": { input,
output, cacheRead } }` в $/1M токенов; модели без цены (подписочные планы)
получают `pricingStatus: "unpriced"` — токены пишутся, сумма нет.

Бэкфилл существующих прогонов (при остановленном сайте):

    node node_modules/dsh-plugin-checks/spend.mjs [pricing.json]
```

`cordis.patch.yml` — в комментарий-шапку добавить строку про `pricing`, и в
`config:` (закомментированным примером):

```yaml
#   pricing — прайс-таблица для учёта расходов шагов, $/1M токенов:
#     { "<provider>/<model>": { input, output, cacheRead } }
```

- [ ] **Step 4: Прогнать тесты и dry-run упаковки**

```bash
npm test && npm run pack:check
```

Ожидание: тесты PASS; в списке файлов пакета есть `spend.js` и `spend.mjs`.

- [ ] **Step 5: Коммит**

```bash
git add spend.mjs package.json README.md cordis.patch.yml
git commit -m "feat(checks): CLI бэкфилла учёта расходов, версия 0.4.3"
```

---

### Task 5: Деплой на сайт и бэкфилл

**Files:**
- Modify (вне репо плагина): `~/.dsh-north-waterfront/profiles/web/package.json`
- Modify (вне репо плагина): `~/.dsh-north-waterfront/profiles/web/cordis.patch.yml`

- [ ] **Step 1: Собрать пакет**

```bash
cd "C:/Users/Lenovo/Desktop/проект SOFT_2/normy_dsh_skills/plugin/dsh-plugin-checks"
npm pack
```

Ожидание: `dsh-plugin-checks-0.4.3.tgz`.

- [ ] **Step 2: Переустановить в профиль сайта**

```bash
cd ~/.dsh-north-waterfront/profiles/web
# package.json: "dsh-plugin-checks": "file:.../dsh-plugin-checks-0.4.3.tgz"
pnpm install
```

Ожидание: `node_modules/dsh-plugin-checks/package.json` содержит `"version": "0.4.3"` и файл `spend.js` на месте.

- [ ] **Step 3: Прайс-таблица в конфиг профиля**

В `~/.dsh-north-waterfront/profiles/web/cordis.patch.yml` в строку `checks` → `config` добавить (цены OpenRouter на 2026-12, уточнить по
https://openrouter.ai/models перед бэкфиллом):

```yaml
        pricing:
          openrouter/anthropic/claude-sonnet-5.5: { input: 3.0, output: 15.0, cacheRead: 0.3 }
          openrouter/deepseek/deepseek-chat-v3.2: { input: 0.28, output: 0.42, cacheRead: 0.028 }
```

Проверка слоя: `pnpm dsh --profile web --dump-config | grep -A5 pricing` (из каталога профиля с DSH_HOME) — таблица видна в дампе; невалидный `pricing` должен ронять загрузку с понятной ошибкой (проверить на заведомо битом значении в копии конфига).

- [ ] **Step 4: Бэкап и бэкфилл**

```bash
cp -r /c/Users/Lenovo/north-waterfront/checks/runs /c/Users/Lenovo/north-waterfront/checks/runs.bak-20261210
cd ~/.dsh-north-waterfront/profiles/web
DSH_HOME=~/.dsh-north-waterfront NW_CHECKS_DIR=/c/Users/Lenovo/north-waterfront/checks \
  node node_modules/dsh-plugin-checks/spend.mjs <путь-к-pricing.json>
```

Ожидание: построчный отчёт по прогонам; в конце «обновлено N из 110».

- [ ] **Step 5: Перезапуск сайта и приёмка**

Перезапустить `dsh-web-north-waterfront.cmd`. Проверить:
1. Сайт открывается, панель проверок работает (список прогонов отдаётся — `runs` не побиты).
2. В одном из обновлённых манифестов `totals.costUsd` сходится с ручным пересчётом токенов × цена.
3. (Опционально) запустить мелкий прогон и увидеть `usage`/`cost` в его манифесте сразу после шага.

- [ ] **Step 6: Отчёт пользователю**

Средняя стоимость проверки по бэкфиллу: сумма `totals.costUsd` / число оценённых шагов; список моделей без цены — предложить дописать в таблицу или оставить `unpriced`.

---

## Self-Review

- Покрытие спеки: readSessionUsage/priceUsage/attachStepSpend/attachRunTotals (T1, T2), хук в раннере и `run.totals` (T3), прайс в cordis.yml и валидация (T3), CLI и `files` пакета (T4), выкатка 0.4.3 + переустановка + бэкфилл 110 манифестов + перезапуск (T5). Ошибки → `no-usage`/`unpriced` (T2, T3). Все разделы спеки покрыты.
- Отклонение от спеки, принятое сознательно: хук учёта — в `execute()` после шага (покрывает и упавшие шаги), а не в `finally` внутри `runStep` — то же покрытие, проще код.
- Плейсхолдеров нет; имена функций согласованы между задачами (`readSessionUsage`, `priceUsage`, `attachStepSpend`, `attachRunTotals`, `flattenUsage`).
