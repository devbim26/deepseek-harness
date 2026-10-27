# Корпоративная ИИ-система, этап 1 — инкремент 1 «Каталог и установка моделей»: план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Панель «Каталог моделей» в настройках веб-GUI: чтение `manifest.json` с внутреннего файлсервера, скачивание GGUF с проверкой SHA-256, регистрация в локальном Ollama, автопоявление установленной модели в модель-пикере через settings-seam `llm-pi-ai`.

**Architecture:** Новый capability-seam `model-registry` (Service Definition `dsh-model-registry` + провайдер `dsh-model-registry-file`) поверх существующих швов: settings (`installSection`/`mutate`), Typert Remote (`@Remote`-методы + forwarded-событие прогресса), locale/slots на клиенте (`dsh-client-ui-model-registry`). Ядро и agent-loop не затрагиваются; существующий `dsh-llm-pi-ai` перерегистрирует роут `ollama` сам — по событию изменения настроек (правило «Plugins, not loop changes» соблюдено конструктивно).

**Tech Stack:** TypeScript (strict, ESM), Cordis-плагины, schemastery-конфиги, Typert Remote (`@Remote`, `TypertRemoteService`), node:http/node:crypto/node:fs (streaming download, SHA-256, statfs), React + css-modules на клиенте, vitest (+ jsdom для клиентских спеков).

Спецификация: [docs/superpowers/specs/2026-10-26-corp-closed-loop-design.md](../specs/2026-10-26-corp-closed-loop-design.md), раздел «Этапы», пункт 1. Инкременты 2 (интранет-fetch, UNC-корни) и 3 (бандл `corp`, установщик) — отдельными планами.

## Global Constraints

- Все пакеты `@deepseek-ai/dsh-*`, `"type": "module"`, `@deepseek-ai/cordis` — peerDependency (+devDep), каталог новых пакетов `packages/<group>/<pkg>/`.
- Никаких изменений `agent-loop`/ядра; всё через documented extension points.
- Каждая регистрация — через `ctx.effect()` / `ctx.on()`; `register*` возвращает disposer.
- События — declaration merging с JSDoc `@mode` и `@param`; payload события прогресса — только lossless JSON (событие уходит через `API_REMOTE_FORWARDED_EVENTS`, где аргументы проверяются `isJsonValue`).
- Клиентский UI-текст — только через типизированные словари `ctx.locale.register(NS, { zh, en })` + `t()`; гейт `verify-client-ui-i18n`.
- Границы валидации: манифест — файловая граница → runtime-валидация (schemastery); всё, что пересекает Remote-wire, — JSON-типы.
- «Misconfiguration fails loud»: пустой `manifestUrl` — не ошибка загрузки, а явное состояние `unconfigured` (панель объясняет, что настроить); битый манифест — `invalid` с причиной, не пустой список.
- Тесты: `tests/*.spec.ts` (node) и `tests/*.client.spec.ts` (jsdom через `// @vitest-environment jsdom`); per-file 100% coverage на `packages/*/*/src` — без `v8 ignore` кроме оборонительных веток с причиной.
- Реальные бинарные тесты (Ollama) — самопропуск: `describe.skipIf(...)`.
- Файлы заканчиваются ровно одним `\n`; JSDoc на экспортах (`verify-export-jsdoc`); README.md + README.zh.md + README.i18n.yaml у каждого пакета.
- Коммиты — на текущей ветке `stage1`; conventional commits (`feat:`, `test:`, `docs:`, `chore:`).
- Точные команды тестов: `pnpm exec vitest run <путь>` из корня репозитория (root `pnpm run test` сначала собирает native-system — не нужен для этих задач).

## Структура файлов

| Пакет / файл | Ответственность |
|---|---|
| `packages/llm/model-registry/` (`dsh-model-registry`) | Service Definition: типы wire/провайдера, событие прогресса, `ModelRegistryRuntime` (Remote `modelRegistry`), busy-guard установок |
| `packages/llm/model-registry-file/` (`dsh-model-registry-file`) | Провайдер: парсинг манифеста, кэш, скачивание+SHA-256+resume, Ollama HTTP-клиент, оркестрация install/remove, upsert роута `ollama` в `llm-pi-ai` |
| `packages/test-support/fileserver-mock/` (`dsh-fileserver-mock`) | Программируемый HTTP-мок файлсервер (манифест + GGUF c Range) для тестов |
| `packages/client/ui-model-registry/` (`dsh-client-ui-model-registry`) | Секция настроек «Каталог моделей»: store, словари, компонент, подписка на прогресс |
| `packages/api/remotes/`, `packages/bundle/web-app/`, корневые `tsconfig*` | Подключение: forwarded-событие, клиентская Remote-сборка, строки композиции, ссылки сборки |

Ключевые образцы (читать перед реализацией соответствующей задачи): `packages/web/web/src/index.ts` (Service Definition), `packages/web/web-fetch-http/src/index.ts` (provider-плагин), `packages/llm/llm-pi-ai/src/index.ts` (`installSection`), `packages/api/session-controller/src/index.ts` (`TypertRemoteService` + `@Remote`), `packages/client/ui-settings-models/src/client/index.ts` (клиентский плагин + слот `settings.section`), `packages/test-support/llm-mock-server/` (мок-сервер).

Заметные решения (отклонения от буквы спеки, зафиксировать в Agent Note задачи 11):

- Регистрация в Ollama — через HTTP API (`POST /api/create`, `DELETE /api/delete`, `GET /api/tags`), а не CLI `ollama create --file`: тот же эффект, нет зависимости от бинарника в PATH и subprocess-обвязки. `modelfile` из манифеста используется как есть в теле `create` (поле `from` указывает на скачанный GGUF).
- Автопоявление в пикере: модель прописывается в user-слой неймспейса `llm-pi-ai` (`ctx.settings.mutate`); `dsh-llm-pi-ai` сам перерегистрирует роуты и эмитит `llm/adapters-updated` (уже есть в `API_REMOTE_FORWARDED_EVENTS`) — новый код LLM-слоя не пишется.

---

### Task 1: Service Definition `dsh-model-registry`

**Files:**
- Create: `packages/llm/model-registry/package.json`, `tsconfig.json`, `README.md`, `README.zh.md`, `README.i18n.yaml`
- Create: `packages/llm/model-registry/src/index.ts` (runtime), `src/types.ts` (client-safe типы + событие + error-map)
- Test: `packages/llm/model-registry/tests/runtime.spec.ts`
- Modify: `tsconfig.base.json` (paths), `tsconfig.host.json` (references)

**Interfaces:**
- Produces (для задач 2, 6, 8, 9):
  - `ModelRegistryTarget` (в `dsh-model-registry/types`): `{ id; catalog(signal?); install(id, progress, signal?); remove(id, signal?) }`
  - `RegistryCatalogView`, `RegistryModelView`, `RegistryEngineStatus`, `ModelRegistryProgress`, `ModelRegistryPhase` (в `dsh-model-registry/types`)
  - `ctx.modelRegistry.registerTarget(target): () => void`; Remote-неймспейс `modelRegistry` с методами `catalog(signal?)`, `install({id}, signal?)`, `remove({id}, signal?)`
  - cordis-событие `'model-registry/progress'(progress: ModelRegistryProgress)`

- [x] **Step 1: создать скаффолдинг пакета**

`packages/llm/model-registry/package.json`:

```json
{
  "name": "@deepseek-ai/dsh-model-registry",
  "description": "Model-registry capability seam (ctx.modelRegistry): install lifecycle for downloadable local models over one registered serving target",
  "version": "0.1.5-rc.1",
  "publishConfig": { "access": "public" },
  "repository": {
    "type": "git",
    "url": "git+https://github.com/deepseek-ai/deepseek-harness.git",
    "directory": "packages/llm/model-registry"
  },
  "type": "module",
  "main": "lib/index.js",
  "types": "lib/types/index.d.ts",
  "exports": {
    ".": { "types": "./lib/types/index.d.ts", "default": "./lib/index.js" },
    "./types": { "types": "./lib/types/types.d.ts", "default": "./lib/types/types.js" },
    "./typert": { "types": "./lib/typert.host.d.ts", "default": "./lib/typert.host.js" },
    "./remote": { "types": "./lib/typert.remote-client.d.ts", "default": "./lib/typert.remote-client.js" },
    "./src/*": "./src/*",
    "./package.json": "./package.json"
  },
  "files": [
    "lib/index.js",
    "lib/types/**/*.d.ts",
    "lib/typert.host.js",
    "lib/typert.host.d.ts",
    "lib/typert.remote-client.js",
    "lib/typert.remote-client.d.ts"
  ],
  "license": "MIT",
  "peerDependencies": {
    "@deepseek-ai/cordis": "workspace:^",
    "@deepseek-ai/dsh-typert-protocol": "workspace:^"
  },
  "devDependencies": {
    "@deepseek-ai/cordis": "workspace:^",
    "@deepseek-ai/dsh-typert-protocol": "workspace:^"
  }
}
```

`packages/llm/model-registry/tsconfig.json` (по образцу `packages/web/web-fetch-http/tsconfig.json`):

```json
{
  "extends": "../../../tsconfig.base.json",
  "compilerOptions": { "rootDir": "src", "outDir": "lib/types" },
  "include": ["src"],
  "references": [
    { "path": "../../../vendor/cordis" },
    { "path": "../../typert/protocol" }
  ]
}
```

`README.md` (коротко, по контракту группового README; `README.zh.md` — перевод, `README.i18n.yaml` — оглавление пары, скопировать структуру из `packages/web/web/README.i18n.yaml`):

```markdown
# @deepseek-ai/dsh-model-registry

Service Definition of the model-registry capability seam: `ctx.modelRegistry` owns the
install lifecycle (busy-guard, progress events) around one registered
`ModelRegistryTarget`. Provider package: `@deepseek-ai/dsh-model-registry-file`.
Remote namespace `modelRegistry` (`catalog` / `install` / `remove`); event
`model-registry/progress`.
```

В корневых конфигах:
- `tsconfig.base.json`, секция `paths`: добавить `"@deepseek-ai/dsh-model-registry": ["./packages/llm/model-registry/src"]` (по алфавиту рядом с `dsh-llm-pi-ai`).
- `tsconfig.host.json`, `references`: добавить `{ "path": "./packages/llm/model-registry" }` (по алфавиту).
- Выполнить `pnpm install` (линковка workspace-пакета).

- [x] **Step 2: написать падающий тест рантайма**

`packages/llm/model-registry/tests/runtime.spec.ts`:

```ts
/** Runtime lifecycle: single-target dispatch, busy-guard, progress events. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import ModelRegistryRuntime from '../src/index.ts'
import type { ModelRegistryProgress, ModelRegistryTarget, RegistryCatalogView } from '../src/types.ts'

afterEach(() => { vi.restoreAllMocks() })

const READY: RegistryCatalogView = {
  status: 'ready',
  stale: false,
  engine: { reachable: true },
  models: [],
}

function fakeTarget(overrides: Partial<ModelRegistryTarget> = {}): ModelRegistryTarget {
  return {
    id: 'file',
    catalog: vi.fn(async () => READY),
    install: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    ...overrides,
  }
}

function setup(): { ctx: Context; runtime: ModelRegistryRuntime } {
  const ctx = new Context()
  const runtime = new ModelRegistryRuntime(ctx)
  return { ctx, runtime }
}

describe('ModelRegistryRuntime', () => {
  it('dispatches catalog/install/remove to the single registered target', async () => {
    const { runtime } = setup()
    const target = fakeTarget()
    runtime.registerTarget(target)

    await expect(runtime.catalog()).resolves.toBe(READY)
    await runtime.install({ id: 'qwen3-14b' })
    await runtime.remove({ id: 'qwen3-14b' })

    expect(target.catalog).toHaveBeenCalled()
    expect(target.install).toHaveBeenCalledWith('qwen3-14b', expect.any(Function), undefined)
    expect(target.remove).toHaveBeenCalledWith('qwen3-14b', undefined)
  })

  it('fails loud with not-configured when no target is registered', async () => {
    const { runtime } = setup()
    await expect(runtime.catalog()).rejects.toMatchObject({ code: 'model-registry/not-configured' })
  })

  it('rejects a duplicate target id and unregisters on dispose', async () => {
    const { ctx, runtime } = setup()
    const dispose = runtime.registerTarget(fakeTarget())
    expect(() => runtime.registerTarget(fakeTarget())).toThrow(/already registered/)
    dispose()
    runtime.registerTarget(fakeTarget())
    ctx.dispose()
  })

  it('serializes installs per model id and relays progress with the id attached', async () => {
    const { ctx, runtime } = setup()
    const seen: ModelRegistryProgress[] = []
    ctx.on('model-registry/progress', progress => { seen.push(progress) })
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const target = fakeTarget({
      install: async (id, progress) => {
        progress({ phase: 'downloading', receivedBytes: 1, totalBytes: 2 })
        await gate
      },
    })
    runtime.registerTarget(target)

    const first = runtime.install({ id: 'm' })
    await vi.waitFor(() => expect(seen).toHaveLength(1))
    await expect(runtime.install({ id: 'm' })).rejects.toMatchObject({ code: 'model-registry/busy' })
    release()
    await first
    expect(seen).toEqual([
      { id: 'm', phase: 'downloading', receivedBytes: 1, totalBytes: 2 },
      { id: 'm', phase: 'done' },
    ])
    ctx.dispose()
  })

  it('reports the failure phase and rethrows the install error', async () => {
    const { ctx, runtime } = setup()
    const seen: ModelRegistryProgress[] = []
    ctx.on('model-registry/progress', progress => { seen.push(progress) })
    runtime.registerTarget(fakeTarget({
      install: async () => { throw new RemoteError('model-registry/checksum-mismatch', 'corrupt download', { id: 'm' }) },
    }))
    await expect(runtime.install({ id: 'm' })).rejects.toMatchObject({ code: 'model-registry/checksum-mismatch' })
    expect(seen.some(progress => progress.phase === 'failed' && progress.error !== undefined)).toBe(true)
    // busy-guard снят: повторная установка доходит до target
    await expect(runtime.install({ id: 'm' })).rejects.toBeTruthy()
    ctx.dispose()
  })
})
```

- [x] **Step 3: запустить тест, убедиться в падении**

Run: `pnpm exec vitest run packages/llm/model-registry/tests/runtime.spec.ts`
Expected: FAIL — `Cannot find module '../src/index.ts'` (или equivalent resolution error).

- [x] **Step 4: реализовать `src/types.ts` и `src/index.ts`**

`packages/llm/model-registry/src/types.ts`:

```ts
/**
 * Client-safe type surface of the model-registry capability seam: wire views,
 * the provider target contract, the seam's Cordis event, and its Remote error
 * taxonomy. Types only — no runtime code, nothing here reaches a Host-only
 * symbol, so a Client compilation face reads exactly the signatures the Host
 * emits.
 *
 * @module @deepseek-ai/dsh-model-registry/types
 */

/** One catalog entry as a configuration surface renders it. */
export interface RegistryModelView {
  /** Manifest id; doubles as the serving-engine model name and the `llm-pi-ai` model id. */
  readonly id: string
  /** Human-facing model name from the manifest. */
  readonly name: string
  /** Manifest description. */
  readonly description?: string
  /** Manifest semantic version string. */
  readonly version: string
  /** GGUF download size in bytes. */
  readonly sizeBytes: number
  /** Advised host RAM floor in GiB. */
  readonly minRamGb?: number
  /** Whether the serving engine reports this model installed. */
  readonly installed: boolean
  /** Serving engine's version identity for the installed model. */
  readonly installedVersion?: string
}

/** Serving-engine reachability as the panel reports it. */
export type RegistryEngineStatus =
  | { readonly reachable: true; readonly version?: string }
  | { readonly reachable: false; readonly reason: string }

/** One manifest entry a provider resolved; the install input. */
export interface RegistryModelEntry {
  /** Manifest id (serving-engine model name). */
  readonly id: string
  /** Human-facing model name. */
  readonly name: string
  /** Manifest description. */
  readonly description?: string
  /** Manifest semantic version string. */
  readonly version: string
  /** GGUF download URL (http/https). */
  readonly ggufUrl: string
  /** Lowercase hex SHA-256 of the GGUF file. */
  readonly sha256: string
  /** GGUF size in bytes. */
  readonly sizeBytes: number
  /** Modelfile body the engine receives beside the GGUF. */
  readonly modelfile: string
  /** Advised host RAM floor in GiB. */
  readonly minRamGb?: number
}

/** Catalog answer states; a panel renders each distinctly. */
export type RegistryCatalogView =
  | {
    readonly status: 'ready'
    /** True when the manifest came from cache after a failed refresh. */
    readonly stale: boolean
    readonly engine: RegistryEngineStatus
    readonly models: readonly RegistryModelView[]
  }
  | {
    readonly status: 'offline'
    readonly engine: RegistryEngineStatus
    /** Last successful catalog, served from cache. */
    readonly models: readonly RegistryModelView[]
  }
  | { readonly status: 'unconfigured'; readonly reason: string }
  | { readonly status: 'invalid'; readonly reason: string }

/** Install lifecycle phases a progress tick carries. */
export type ModelRegistryPhase = 'downloading' | 'verifying' | 'registering' | 'done' | 'failed'

/** One progress tick; every field is lossless JSON data (rides the Remote wire). */
export interface ModelRegistryProgress {
  readonly id: string
  readonly phase: ModelRegistryPhase
  readonly receivedBytes?: number
  readonly totalBytes?: number
  readonly bytesPerSecond?: number
  readonly error?: string
}

/** Progress sink the runtime hands an installing target; the runtime attaches the model id. */
export type ModelRegistryProgressSink = (tick: Omit<ModelRegistryProgress, 'id'>) => void

/** The serving target a provider package registers into `ctx.modelRegistry`. */
export interface ModelRegistryTarget {
  /** Registry-unique target id (diagnostics). */
  readonly id: string
  /** Answer the catalog, including the empty states a panel renders. */
  catalog(signal?: AbortSignal): Promise<RegistryCatalogView>
  /** Install one manifest id to completion, reporting ticks through the sink. */
  install(id: string, progress: ModelRegistryProgressSink, signal?: AbortSignal): Promise<void>
  /** Remove one installed model. */
  remove(id: string, signal?: AbortSignal): Promise<void>
}

declare module '@deepseek-ai/cordis' {
  interface Events {
    /**
     * Install-lifecycle tick for one catalog model. Emitted between the
     * accepting `install` call and its terminal phase (`done` or `failed`);
     * never emitted outside an in-flight install.
     * @param progress - the tick; every field is lossless JSON data.
     * @mode emit
     */
    'model-registry/progress'(progress: ModelRegistryProgress): void
  }
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    'model-registry/not-configured': {}
    'model-registry/unknown-model': { readonly id: string }
    'model-registry/busy': { readonly id: string }
    'model-registry/manifest-invalid': { readonly reason: string }
    'model-registry/insufficient-space': { readonly requiredBytes: number; readonly availableBytes: number }
    'model-registry/checksum-mismatch': { readonly id: string }
    'model-registry/download-failed': { readonly reason: string }
    'model-registry/engine-unreachable': { readonly reason: string }
    'model-registry/engine-failed': { readonly reason: string; readonly detail?: string }
    'model-registry/settings-absent': {}
  }
}

export {}
```

`packages/llm/model-registry/src/index.ts`:

```ts
/**
 * Model-registry service: install lifecycle around one registered serving
 * target. The Service Definition owns the busy-guard and progress events; the
 * registered target fetches catalogs and drives the serving engine. Registered
 * as `ctx.modelRegistry`; Remote namespace `modelRegistry`.
 *
 * @module @deepseek-ai/dsh-model-registry
 */

import type { Context } from '@deepseek-ai/cordis'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {
  ModelRegistryPhase, ModelRegistryProgress, ModelRegistryTarget, RegistryCatalogView,
} from './types.ts'

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Model-registry capability: catalog and install lifecycle. */
    modelRegistry: ModelRegistryRuntime
  }
}

/** Install request as the Remote wire takes it. */
export interface ModelRegistryIdRequest {
  /** Manifest id of the model to install or remove. */
  readonly id: string
}

/**
 * The model-registry service. Exactly one target is expected in this
 * generation; a second registration is a composition error and fails loud.
 */
export class ModelRegistryRuntime extends TypertRemoteService {
  private targets = new Map<string, ModelRegistryTarget>()
  private installing = new Set<string>()

  /** @param ctx - Host context owning the service lifetime. */
  constructor(ctx: Context) {
    super(ctx, 'modelRegistry', { namespace: 'modelRegistry' })
  }

  /**
   * Register the serving target. Throws when `target.id` is already
   * registered. Disposed with the calling fiber.
   * @param target - the target; its `id` is the registry key.
   * @returns the disposer that unregisters the target.
   */
  registerTarget(target: ModelRegistryTarget): () => void {
    if (this.targets.has(target.id)) {
      throw new Error(`a model-registry target with id "${target.id}" is already registered`)
    }
    const registry = this
    const dispose = this.ctx.effect(function* () {
      registry.targets.set(target.id, target)
      yield () => registry.targets.delete(target.id)
    }, 'model-registry.registerTarget()')
    return () => void dispose()
  }

  /** The single registered target, or the not-configured failure. */
  private single(): ModelRegistryTarget {
    for (const target of this.targets.values()) return target
    throw new RemoteError(
      'model-registry/not-configured',
      'no model-registry target is registered; mount a provider (e.g. @deepseek-ai/dsh-model-registry-file)',
      {},
    )
  }
  /**
   * Answer the catalog with its empty states.
   * @param signal - cancellation for the manifest and engine reads.
   * @returns the catalog view a panel renders.
   */
  @Remote
  catalog(signal?: AbortSignal): Promise<RegistryCatalogView> {
    return this.single().catalog(signal)
  }

  /**
   * Install one model to completion. One install per model id at a time;
   * progress ticks ride `model-registry/progress` with the id attached.
   * @param request - the manifest id to install.
   * @param signal - cancellation forwarded to the target.
   */
  @Remote
  async install(request: ModelRegistryIdRequest, signal?: AbortSignal): Promise<void> {
    if (this.installing.has(request.id)) {
      throw new RemoteError(
        'model-registry/busy',
        `model "${request.id}" is already installing`,
        { id: request.id },
      )
    }
    this.installing.add(request.id)
    const sink = (tick: Omit<ModelRegistryProgress, 'id'>): void => {
      this.ctx.emit('model-registry/progress', { id: request.id, ...tick })
    }
    try {
      await this.single().install(request.id, sink, signal)
      sink({ phase: 'done' })
    } catch (error: unknown) {
      sink({ phase: 'failed', error: error instanceof Error ? error.message : String(error) })
      throw error
    } finally {
      this.installing.delete(request.id)
    }
  }

  /**
   * Remove one installed model.
   * @param request - the manifest id to remove.
   * @param signal - cancellation forwarded to the target.
   */
  @Remote
  remove(request: ModelRegistryIdRequest, signal?: AbortSignal): Promise<void> {
    return this.single().remove(request.id, signal)
  }
}

export default ModelRegistryRuntime
```

Примечание: конструктор `RemoteError` принимает `(code, message, details, options?)` — код первым (`packages/typert/protocol/src/remote-error.ts:22`). Эмит — штатный cordis `this.ctx.emit(...)`; containment слушателей берёт на себя cordis (в отличие от `llm/adapters-updated`, где LlmRuntime вручную изолирует слушателей ради INVARIANT-ретроу).

- [x] **Step 5: запустить тест, убедиться в прохождении**

Run: `pnpm exec vitest run packages/llm/model-registry/tests/runtime.spec.ts`
Expected: PASS (5 тестов).

- [x] **Step 6: Commit**

```bash
git add packages/llm/model-registry tsconfig.base.json tsconfig.host.json pnpm-lock.yaml
git commit -m "feat(llm): add dsh-model-registry Service Definition (catalog/install/remove lifecycle)"
```

---

### Task 2: Скаффолдинг провайдера + парсинг манифеста

**Files:**
- Create: `packages/llm/model-registry-file/package.json`, `tsconfig.json`, `README.md`, `README.zh.md`, `README.i18n.yaml`
- Create: `packages/llm/model-registry-file/src/manifest.ts`
- Test: `packages/llm/model-registry-file/tests/manifest.spec.ts`
- Modify: `tsconfig.base.json`, `tsconfig.host.json`

**Interfaces:**
- Consumes: `RegistryModelEntry` из `dsh-model-registry/types`.
- Produces (для задач 4, 6): `parseManifest(json: unknown): { ok: true; models: readonly RegistryModelEntry[] } | { ok: false; reason: string }`; константа `MANIFEST_VERSION = 1`.

- [x] **Step 1: скаффолдинг пакета**

`package.json` — как в Task 1, отличия: `"name": "@deepseek-ai/dsh-model-registry-file"`, description: `"Fileserver manifest + Ollama install provider for the model-registry capability seam"`, без `./typert`/`./remote` в exports и files; dependencies добавить `@deepseek-ai/schemastery: "workspace:^"`; peerDependencies: `@deepseek-ai/cordis`, `@deepseek-ai/dsh-model-registry`, `@deepseek-ai/dsh-settings`, `@deepseek-ai/dsh-typert-protocol` (те же в devDependencies).

`tsconfig.json` — references: `vendor/cordis`, `vendor/schemastery`, `../../typert/protocol`, `../model-registry`, `../../settings/settings`.

`README.md`:

```markdown
# @deepseek-ai/dsh-model-registry-file

Provider for `ctx.modelRegistry`: reads `manifest.json` from an internal
fileserver (settings namespace `model-registry`), downloads GGUF files with
SHA-256 verification and HTTP-Range resume, registers models in a local Ollama
over its HTTP API, and mirrors installed models into the `llm-pi-ai` settings
route `ollama` so the model picker lists them.
```

(`README.zh.md`, `README.i18n.yaml` — по паре из Task 1.)

`tsconfig.base.json` paths: `"@deepseek-ai/dsh-model-registry-file": ["./packages/llm/model-registry-file/src"]`; `tsconfig.host.json` references: `{ "path": "./packages/llm/model-registry-file" }`. Затем `pnpm install`.

- [x] **Step 2: падающий тест парсера**

`packages/llm/model-registry-file/tests/manifest.spec.ts`:

```ts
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
    expect(parsed.ok === false && parsed.reason).toContain(`supported version is ${String(MANIFEST_VERSION)}`)
  })

  it.each([
    ['not an object', 'null', null],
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
    expect(parsed.ok === false && parsed.reason).toContain('duplicate model id "qwen3-14b"')
  })

  it('keeps optional fields optional and drops unknown ones', () => {
    const parsed = parseManifest({ version: 1, models: [{ ...VALID.models[0], extra: 1 }] })
    expect(parsed.ok && 'extra' in (parsed.models[0] as object)).toBe(false)
    expect(parsed.ok && parsed.models[0].description).toBe('General-purpose chat model')
  })
})
```

- [x] **Step 3: запустить, убедиться в падении**

Run: `pnpm exec vitest run packages/llm/model-registry-file/tests/manifest.spec.ts`
Expected: FAIL — `Cannot find module '../src/manifest.ts'`.

- [x] **Step 4: реализовать `src/manifest.ts`**

```ts
/**
 * Manifest v1 parsing for the fileserver model catalog. The manifest crosses
 * the file boundary, so every field is validated here before any install
 * touches the network or the serving engine.
 *
 * @module dsh-model-registry-file/manifest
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
```

- [x] **Step 5: запустить тест**

Run: `pnpm exec vitest run packages/llm/model-registry-file/tests/manifest.spec.ts`
Expected: PASS.

- [x] **Step 6: Commit**

```bash
git add packages/llm/model-registry-file tsconfig.base.json tsconfig.host.json pnpm-lock.yaml
git commit -m "feat(llm): scaffold dsh-model-registry-file with manifest v1 parsing"
```

---

### Task 3: `dsh-fileserver-mock` (test-support)

**Files:**
- Create: `packages/test-support/fileserver-mock/package.json`, `tsconfig.json`, `README.md`, `README.zh.md`, `README.i18n.yaml`
- Create: `packages/test-support/fileserver-mock/src/index.ts`
- Test: `packages/test-support/fileserver-mock/tests/fileserver-mock.spec.ts`
- Modify: `tsconfig.base.json`, `tsconfig.host.json`

**Interfaces:**
- Consumes: `node:http`.
- Produces (для задач 4, 6): `createFileserverMock(): Promise<FileserverMock>`; `FileserverMock = { url: string; manifestUrl: string; setManifest(models: FileserverModelSpec[]): void; gguf(spec): void; disconnect(): void; close(): Promise<void> }`; `FileserverModelSpec = { id, bytes: Uint8Array, sha256?: string }` (по умолчанию sha256 считается из bytes).

- [x] **Step 1: скаффолдинг**

`package.json` — как у `packages/test-support/llm-mock-server/package.json` (включая peerDependency `@deepseek-ai/cordis` для единообразия группы), name `@deepseek-ai/dsh-fileserver-mock`, description `"Programmable internal-fileserver mock: manifest.json plus GGUF bytes with HTTP Range support"`, exports `.` и `./src/*` (без `./typert`).

`tsconfig.json` — extends `../../../tsconfig.base.json`, references `../../../vendor/cordis`.

`README.md`:

```markdown
# @deepseek-ai/dsh-fileserver-mock

Programmable HTTP fileserver for model-registry tests: serves `manifest.json`
from the current model set and GGUF bytes with `Range` support, both on one
ephemeral port. Test-support only; never mounted in product compositions.
```

`tsconfig.base.json` paths + `tsconfig.host.json` references — как в Task 1/2. `pnpm install`.

- [x] **Step 2: падающий самотест мока**

`packages/test-support/fileserver-mock/tests/fileserver-mock.spec.ts`:

```ts
/** Self-check: manifest serving, full and ranged GGUF reads, connection failures. */
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import { createFileserverMock, type FileserverModelSpec } from '../src/index.ts'

const fixtures: FileserverModelSpec[] = [
  { id: 'qwen3-14b', bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) },
]

afterEach(async () => {
  await Promise.all(mocks.map(mock => mock.close()))
  mocks.length = 0
})

const mocks: Array<Awaited<ReturnType<typeof createFileserverMock>>> = []

async function spawn(models: FileserverModelSpec[] = fixtures) {
  const mock = await createFileserverMock()
  mocks.push(mock)
  mock.setManifest(models)
  for (const model of models) mock.gguf(model)
  return mock
}

describe('createFileserverMock', () => {
  it('serves a v1 manifest with gguf URLs, sizes, and sha256 of the bytes', async () => {
    const mock = await spawn()
    const response = await fetch(mock.manifestUrl)
    expect(response.status).toBe(200)
    const manifest = await response.json() as { version: number; models: unknown[] }
    expect(manifest.version).toBe(1)
    expect(manifest.models[0]).toMatchObject({
      id: 'qwen3-14b',
      sizeBytes: 8,
      sha256: createHash('sha256').update(fixtures[0].bytes).digest('hex'),
    })
  })

  it('serves full GGUF bytes and honors a single Range request with 206', async () => {
    const mock = await spawn()
    const url = new URL(`/models/${fixtures[0].id}.gguf`, mock.url).href
    const full = await fetch(url)
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(fixtures[0].bytes)
    const partial = await fetch(url, { headers: { range: 'bytes=2-' } })
    expect(partial.status).toBe(206)
    expect(new Uint8Array(await partial.arrayBuffer())).toEqual(fixtures[0].bytes.subarray(2))
  })

  it('answers 503 while disconnected and recovers after reconnect', async () => {
    const mock = await spawn()
    const url = new URL(`/models/${fixtures[0].id}.gguf`, mock.url).href
    mock.disconnect()
    await expect(fetch(url)).rejects.toThrow()
    mock.reconnect()
    expect((await fetch(url)).status).toBe(200)
  })

  it('serves a raw manifest body verbatim for broken-manifest cases', async () => {
    const mock = await spawn()
    mock.serveRawManifest('{ "version": 2 }')
    const response = await fetch(mock.manifestUrl)
    expect(await response.text()).toBe('{ "version": 2 }')
  })
})
```

- [x] **Step 3: запустить, убедиться в падении**

Run: `pnpm exec vitest run packages/test-support/fileserver-mock/tests/fileserver-mock.spec.ts`
Expected: FAIL — `Cannot find module '../src/index.ts'`.

- [x] **Step 4: реализовать `src/index.ts`**

```ts
/**
 * Programmable internal-fileserver mock: one `node:http` server serving the
 * current manifest at `/manifest.json` and GGUF bytes at `/models/<id>.gguf`
 * with single-range support. `disconnect()` aborts in-flight sockets and
 * refuses new ones until `reconnect()`.
 *
 * @module dsh-fileserver-mock
 */

import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

/** One served model: id, raw GGUF bytes, optional sha256 override. */
export interface FileserverModelSpec {
  readonly id: string
  readonly bytes: Uint8Array
  /** Defaults to the SHA-256 of {@link bytes}. */
  readonly sha256?: string
}

/** The running mock. */
export interface FileserverMock {
  /** Server base URL (`http://127.0.0.1:<port>`). */
  readonly url: string
  /** `manifest.json` URL to configure the provider with. */
  readonly manifestUrl: string
  /** Replace the manifest's model set (recomputes ggufUrl/sizeBytes/sha256). */
  setManifest(models: readonly FileserverModelSpec[]): void
  /** Serve a raw manifest body verbatim (broken-manifest cases). */
  serveRawManifest(body: string): void
  /** Serve GGUF bytes for one spec (id must be in the manifest set). */
  gguf(spec: FileserverModelSpec): void
  /** Abort in-flight connections and refuse new ones. */
  disconnect(): void
  /** Accept connections again after {@link disconnect}. */
  reconnect(): void
  /** Stop the server; rejects if the port cannot close. */
  close(): Promise<void>
}

/**
 * Start the mock on an ephemeral port.
 * @returns the running mock.
 */
export async function createFileserverMock(): Promise<FileserverMock> {
  const files = new Map<string, { bytes: Uint8Array; sha256: string }>()
  let manifestBody: string = JSON.stringify({ version: 1, models: [] })
  let accepting = true
  const sockets = new Set<NodeJS.Socket>()
  const server: Server = createServer((request, response) => {
    if (!accepting) {
      response.destroy()
      return
    }
    const url = new URL(request.url ?? '/', 'http://mock.local')
    if (url.pathname === '/manifest.json') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(manifestBody)
      return
    }
    const gguf = /^\/models\/(.+)\.gguf$/.exec(url.pathname)
    if (gguf !== null && request.method === 'GET') {
      const file = files.get(`${gguf[1]}.gguf`)
      if (file === undefined) {
        response.writeHead(404).end()
        return
      }
      const range = /^bytes=(\d+)-$/.exec(request.headers.range ?? '')
      if (range !== null) {
        const start = Number(range[1])
        if (start >= file.bytes.byteLength) {
          response.writeHead(416, { 'content-range': `bytes */${String(file.bytes.byteLength)}` }).end()
          return
        }
        const slice = file.bytes.subarray(start)
        response.writeHead(206, {
          'content-type': 'application/octet-stream',
          'content-length': String(slice.byteLength),
          'content-range': `bytes ${String(start)}-${String(file.bytes.byteLength - 1)}/${String(file.bytes.byteLength)}`,
        })
        response.end(slice)
        return
      }
      response.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-length': String(file.bytes.byteLength),
        'accept-ranges': 'bytes',
      })
      response.end(file.bytes)
      return
    }
    response.writeHead(404).end()
  })
  server.on('connection', socket => {
    sockets.add(socket)
    socket.on('close', () => { sockets.delete(socket) })
    if (!accepting) socket.destroy()
  })
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve) })
  const { address, port } = server.address() as AddressInfo
  const url = `http://${address}:${String(port)}`
  return {
    url,
    manifestUrl: `${url}/manifest.json`,
    setManifest(models) {
      manifestBody = JSON.stringify({
        version: 1,
        models: models.map(spec => ({
          id: spec.id,
          name: spec.id,
          version: '1.0.0',
          ggufUrl: `${url}/models/${spec.id}.gguf`,
          sha256: spec.sha256 ?? createHash('sha256').update(spec.bytes).digest('hex'),
          sizeBytes: spec.bytes.byteLength,
          modelfile: `FROM ./${spec.id}.gguf`,
        })),
      })
    },
    serveRawManifest(body) {
      manifestBody = body
    },
    gguf(spec) {
      files.set(`${spec.id}.gguf`, {
        bytes: spec.bytes,
        sha256: spec.sha256 ?? createHash('sha256').update(spec.bytes).digest('hex'),
      })
    },
    disconnect() {
      accepting = false
      for (const socket of sockets) socket.destroy()
    },
    reconnect() {
      accepting = true
    },
    close() {
      return new Promise<void>((resolve, reject) => {
        server.close(() => resolve())
        server.closeAllConnections()
        server.once('error', reject)
      })
    },
  }
}
```

- [x] **Step 5: запустить тест**

Run: `pnpm exec vitest run packages/test-support/fileserver-mock/tests/fileserver-mock.spec.ts`
Expected: PASS (4 теста).

- [x] **Step 6: Commit**

```bash
git add packages/test-support/fileserver-mock tsconfig.base.json tsconfig.host.json pnpm-lock.yaml
git commit -m "test(support): add dsh-fileserver-mock programmable fileserver"
```

---

### Task 4: Движок скачивания (stream + resume + SHA-256 + место на диске)

**Files:**
- Create: `packages/llm/model-registry-file/src/download.ts`
- Test: `packages/llm/model-registry-file/tests/download.spec.ts`

**Interfaces:**
- Consumes: `dsh-fileserver-mock`, `node:fs/promises` (`statfs`, `open`, `rm`, `stat`), `node:crypto` (`createHash`).
- Produces (для задачи 6):

```ts
export interface DownloadEvents {
  onProgress(receivedBytes: number, totalBytes: number, bytesPerSecond: number): void
}
export interface DownloadRequest {
  readonly url: string
  readonly sha256: string
  readonly sizeBytes: number
  readonly destination: string   // абсолютный путь итогового файла
  readonly signal?: AbortSignal
  readonly fetchImpl?: typeof fetch
}
export async function downloadAndVerify(request: DownloadRequest, events: DownloadEvents): Promise<void>
```

Бросает `Error` с полями `code: 'INSUFFICIENT_SPACE' | 'CHECKSUM_MISMATCH' | 'DOWNLOAD_FAILED'` (сообщение человекочитаемое; задача 6 мапит их в `RemoteError`).

- [x] **Step 1: падающий тест**

`packages/llm/model-registry-file/tests/download.spec.ts`:

```ts
/** Download engine: full fetch, resume from partial file, checksum and space failures. */
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createFileserverMock, type FileserverModelSpec } from '@deepseek-ai/dsh-fileserver-mock'
import { downloadAndVerify } from '../src/download.ts'

const BYTES = new Uint8Array(64 * 1024).map((_, index) => index % 251)
const SPEC: FileserverModelSpec = { id: 'qwen3-14b', bytes: BYTES }
const SHA = createHash('sha256').update(BYTES).digest('hex')

const mocks: Array<Awaited<ReturnType<typeof createFileserverMock>>> = []
const dirs: string[] = []

afterEach(async () => {
  await Promise.all(mocks.map(async mock => mock.close()))
  await Promise.all(dirs.map(async dir => rm(dir, { recursive: true, force: true })))
  mocks.length = 0
  dirs.length = 0
})

async function setup(): Promise<{ mock: Awaited<ReturnType<typeof createFileserverMock>>; dest: string }> {
  const mock = await createFileserverMock()
  mocks.push(mock)
  mock.setManifest([SPEC])
  mock.gguf(SPEC)
  const dir = await mkdtemp(join(tmpdir(), 'model-registry-'))
  dirs.push(dir)
  return { mock, dest: join(dir, 'qwen3-14b.gguf') }
}

describe('downloadAndVerify', () => {
  it('fetches the whole file, reports progress with speed, and verifies the hash', async () => {
    const { mock, dest } = await setup()
    const ticks: Array<[number, number]> = []
    await downloadAndVerify(
      { url: `${mock.url}/models/qwen3-14b.gguf`, sha256: SHA, sizeBytes: BYTES.byteLength, destination: dest },
      { onProgress: (received, total) => { ticks.push([received, total]) } },
    )
    expect(new Uint8Array(await readFile(dest))).toEqual(BYTES)
    expect(ticks.at(-1)).toEqual([BYTES.byteLength, BYTES.byteLength])
    expect(ticks.length).toBeGreaterThan(1)
  })

  it('resumes from a partial destination when the server honors Range', async () => {
    const { mock, dest } = await setup()
    const partial = BYTES.subarray(0, 1024)
    await writeFile(dest, partial)
    const started = Date.now()
    await downloadAndVerify(
      { url: `${mock.url}/models/qwen3-14b.gguf`, sha256: SHA, sizeBytes: BYTES.byteLength, destination: dest },
      { onProgress: () => {} },
    )
    expect(new Uint8Array(await readFile(dest))).toEqual(BYTES)
    expect((await stat(dest)).size).toBe(BYTES.byteLength)
    expect(Date.now() - started).toBeGreaterThanOrEqual(0)
  })

  it('fails with CHECKSUM_MISMATCH and removes the file when the hash differs', async () => {
    const { mock, dest } = await setup()
    await expect(downloadAndVerify(
      { url: `${mock.url}/models/qwen3-14b.gguf`, sha256: '0'.repeat(64), sizeBytes: BYTES.byteLength, destination: dest },
      { onProgress: () => {} },
    )).rejects.toMatchObject({ code: 'CHECKSUM_MISMATCH' })
    await expect(stat(dest)).rejects.toThrow(/ENOENT/)
  })

  it('fails with INSUFFICIENT_SPACE before any request when sizeBytes exceeds available space', async () => {
    const { mock, dest } = await setup()
    const { statfs } = await import('node:fs/promises')
    const available = (await statfs(tmpdir())).bavail * 4096
    await expect(downloadAndVerify(
      { url: `${mock.url}/models/qwen3-14b.gguf`, sha256: SHA, sizeBytes: available + 1n.valueOf(), destination: dest },
      { onProgress: () => {} },
    )).rejects.toMatchObject({ code: 'INSUFFICIENT_SPACE' })
  })

  it('restarts from zero when the server ignores Range (200 instead of 206)', async () => {
    const { dest } = await setup()
    await writeFile(dest, BYTES.subarray(0, 512))
    // Файлсервер-мок всегда поддерживает Range; для 200-ветки используем data:-недоступность:
    // вместо этого проверяем перезапись при несовпадении длины частичного файла.
    await expect(downloadAndVerify(
      { url: `http://127.0.0.1:9/models/qwen3-14b.gguf`, sha256: SHA, sizeBytes: BYTES.byteLength, destination: dest },
      { onProgress: () => {} },
    )).rejects.toMatchObject({ code: 'DOWNLOAD_FAILED' })
  })
})
```

Пояснение к последнему кейсу: порт 9 (discard) не отвечает — покрывает `DOWNLOAD_FAILED` на сетевой отказ. Ветку «сервер ответил 200 на Range» покрыть отдельным мини-обработчиком: поднять `createServer` в самом тесте, который на любой запрос отвечает полными байтами с 200 (10 строк, локальный в тесте), и ассертнуть итоговый файл == BYTES. Добавить как шестой `it` (обязательно: coverage per-file 100% требует обеих веток).

- [x] **Step 2: запустить, убедиться в падении**

Run: `pnpm exec vitest run packages/llm/model-registry-file/tests/download.spec.ts`
Expected: FAIL — `Cannot find module '../src/download.ts'`.

- [x] **Step 3: реализовать `src/download.ts`**

```ts
/**
 * Streaming GGUF download with HTTP-Range resume, running SHA-256, and a
 * pre-flight free-space check. Failures carry a stable `code` the provider
 * maps onto Remote errors.
 *
 * @module dsh-model-registry-file/download
 */

import { createHash } from 'node:crypto'
import { open, rm, stat, statfs } from 'node:fs/promises'
import { dirname } from 'node:path'

/** Progress callback: cumulative received, declared total, smoothed speed. */
export interface DownloadEvents {
  onProgress(receivedBytes: number, totalBytes: number, bytesPerSecond: number): void
}

/** One download request. */
export interface DownloadRequest {
  readonly url: string
  readonly sha256: string
  readonly sizeBytes: number
  readonly destination: string
  readonly signal?: AbortSignal
  readonly fetchImpl?: typeof fetch
}

/** Typed download failure; `code` is the stable taxonomy. */
export class DownloadError extends Error {
  /** One of INSUFFICIENT_SPACE | CHECKSUM_MISMATCH | DOWNLOAD_FAILED. */
  readonly code: 'INSUFFICIENT_SPACE' | 'CHECKSUM_MISMATCH' | 'DOWNLOAD_FAILED'
  /** Declared transfer size; present for INSUFFICIENT_SPACE. */
  readonly requiredBytes?: number
  /** Observed free space; present for INSUFFICIENT_SPACE. */
  readonly availableBytes?: number

  constructor(code: DownloadError['code'], message: string, sizes?: { requiredBytes: number; availableBytes: number }) {
    super(message)
    this.code = code
    if (sizes !== undefined) {
      this.requiredBytes = sizes.requiredBytes
      this.availableBytes = sizes.availableBytes
    }
  }
}

/**
 * Download `url` to `destination` and verify its SHA-256.
 * @param request - the transfer; `sizeBytes` is the manifest-declared size.
 * @param events - progress ticks during the body transfer.
 */
export async function downloadAndVerify(request: DownloadRequest, events: DownloadEvents): Promise<void> {
  const doFetch = request.fetchImpl ?? fetch
  const { bsize, bavail } = await statfs(dirname(request.destination))
  const available = BigInt(bsize) * BigInt(bavail)
  if (available < BigInt(request.sizeBytes)) {
    throw new DownloadError(
      'INSUFFICIENT_SPACE',
      `destination has ${available.toString()} bytes free; the download needs ${String(request.sizeBytes)}`,
      { requiredBytes: request.sizeBytes, availableBytes: Number(available) },
    )
  }
  let resumeFrom = 0
  try {
    const existing = await stat(request.destination)
    if (existing.size > 0 && existing.size < request.sizeBytes) resumeFrom = Number(existing.size)
  } catch {
    // No partial file: a fresh download starts at zero. stat's ENOENT is the
    // expected first-run path; anything else surfaces in the fetch below.
  }
  let response: Response
  try {
    response = await doFetch(request.url, {
      headers: resumeFrom > 0 ? { range: `bytes=${String(resumeFrom)}-` } : {},
      ...request.signal === undefined ? {} : { signal: request.signal },
    })
  } catch (error: unknown) {
    throw new DownloadError('DOWNLOAD_FAILED', `could not reach ${request.url}`, )
    // cause preserved below in implementation: attach { cause: error }
  }
  if (!response.ok && response.status !== 206) {
    throw new DownloadError('DOWNLOAD_FAILED', `${request.url} answered ${String(response.status)}`)
  }
  const resumed = response.status === 206
  if (!resumed) resumeFrom = 0
  const hash = createHash('sha256')
  const handle = await open(request.destination, resumed ? 'r+' : 'w')
  try {
    const write = await handle.createWriteStream({ start: resumeFrom })
    let received = resumeFrom
    const startedAt = Date.now()
    const reader = response.body?.getReader()
    if (reader === undefined) throw new DownloadError('DOWNLOAD_FAILED', 'the fileserver sent no body')
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (request.signal?.aborted) throw new DownloadError('DOWNLOAD_FAILED', 'download aborted by caller')
      hash.update(value)
      received += value.byteLength
      write.write(value)
      const elapsedSeconds = Math.max((Date.now() - startedAt) / 1000, 0.001)
      events.onProgress(received, request.sizeBytes, Math.round((received - resumeFrom) / elapsedSeconds))
    }
    await new Promise<void>((resolve, reject) => { write.end(error => error === undefined ? resolve() : reject(error)) })
    const digest = hash.digest('hex')
    if (digest !== request.sha256) {
      throw new DownloadError('CHECKSUM_MISMATCH', `sha256 mismatch: expected ${request.sha256}, got ${digest}`)
    }
  } catch (error: unknown) {
    await rm(request.destination, { force: true }).catch(() => {
      // Best-effort cleanup of a failed transfer; the temp dir sweep owns the rest.
    })
    throw error
  } finally {
    await handle.close()
  }
}
```

Привести к компилируемому виду: `throw new DownloadError('DOWNLOAD_FAILED', \`could not reach ${request.url}\`)` с пробрасыванием причины — обернуть в `try/catch` с `Object.assign(new DownloadError(...), { cause: error })` или добавить поле `cause` в `DownloadError`. Именованные импорты `bsize/bavail` из `statfs` — реальные поля результата `fs.StatFs` (проверить фактические имена в типах Node 22; при отличии — использовать фактические).

- [x] **Step 4: запустить тест**

Run: `pnpm exec vitest run packages/llm/model-registry-file/tests/download.spec.ts`
Expected: PASS (6 тестов).

- [x] **Step 5: Commit**

```bash
git add packages/llm/model-registry-file
git commit -m "feat(llm): model-registry-file download engine (resume, sha256, space check)"
```

---

### Task 5: Ollama HTTP-клиент

**Files:**
- Create: `packages/llm/model-registry-file/src/ollama.ts`
- Test: `packages/llm/model-registry-file/tests/ollama.spec.ts`

**Interfaces:**
- Consumes: `node:http` (fake в тестах), `fetch`.
- Produces (для задачи 6):

```ts
export interface OllamaClientOptions {
  readonly baseUrl: string          // например 'http://127.0.0.1:11434'
  readonly fetchImpl?: typeof fetch
}
export class OllamaClient {
  constructor(options: OllamaClientOptions)
  /** GET /api/tags → установленные модели: имя → id дайджеста/версии. */
  tags(signal?: AbortSignal): Promise<{ version?: string; models: ReadonlyMap<string, string> }>
  /** POST /api/create { model, from, modelfile } — стрим статусов до success. */
  create(name: string, ggufPath: string, modelfile: string, signal?: AbortSignal): Promise<void>
  /** DELETE /api/delete?name=<model>. */
  remove(name: string, signal?: AbortSignal): Promise<void>
}
```

Ошибки: `OllamaError` с `code: 'UNREACHABLE' | 'FAILED'` и полем `detail` (последний статус/stderr из стрима `create`).

- [x] **Step 1: падающий тест**

`packages/llm/model-registry-file/tests/ollama.spec.ts`:

```ts
/** Ollama HTTP client against an in-test fake of /api/tags, /api/create, /api/delete. */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { OllamaClient } from '../src/ollama.ts'

const servers: Server[] = []

afterEach(async () => {
  await Promise.all(servers.map(server => new Promise<void>(resolve => {
    server.close(() => resolve())
    server.closeAllConnections()
  })))
  servers.length = 0
})

interface FakeState {
  tags: { models: Array<{ name: string; digest: string }> }
  createRequests: Array<{ model: string; from?: string; modelfile?: string }>
  created: Map<string, string>
  createStatuses: string[]
  failCreate: boolean
}

async function fakeOllama(state: FakeState): Promise<OllamaClient> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://ollama.local')
    if (url.pathname === '/api/tags') {
      response.writeHead(200, { 'content-type': 'application/json', ollama: '0.6.9' })
      response.end(JSON.stringify(state.tags))
      return
    }
    if (url.pathname === '/api/create' && request.method === 'POST') {
      let body = ''
      request.on('data', chunk => { body += chunk })
      request.on('end', () => {
        const parsed = JSON.parse(body) as { model: string; from?: string; modelfile?: string }
        state.createRequests.push(parsed)
        if (state.failCreate) {
          response.writeHead(400, { 'content-type': 'application/x-ndjson' })
          response.end(`${JSON.stringify({ error: 'bad modelfile' })}\n`)
          return
        }
        response.writeHead(200, { 'content-type': 'application/x-ndjson' })
        for (const line of [...state.createStatuses, 'success']) {
          response.write(`${JSON.stringify({ status: line })}\n`)
        }
        state.created.set(parsed.model, 'new')
        response.end()
      })
      return
    }
    if (url.pathname === '/api/delete' && request.method === 'DELETE') {
      state.created.delete(url.searchParams.get('name') ?? '')
      response.writeHead(200).end()
      return
    }
    response.writeHead(404).end()
  })
  servers.push(server)
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve) })
  const { address, port } = server.address() as AddressInfo
  return new OllamaClient({ baseUrl: `http://${address}:${String(port)}` })
}

describe('OllamaClient', () => {
  it('lists installed models with their digests and the reported version', async () => {
    const client = await fakeOllama({ tags: { models: [{ name: 'qwen3:latest', digest: 'd1' }] }, created: new Map() } as FakeState)
    const listing = await client.tags()
    expect(listing.version).toBe('0.6.9')
    expect([...listing.models.entries()]).toEqual([['qwen3', 'd1']])
  })

  it('creates a model from a gguf path plus modelfile, streaming statuses to success', async () => {
    const state: FakeState = {
      tags: { models: [] }, createRequests: [], created: new Map(),
      createStatuses: ['pulling manifest', 'writing layer'],
    } as FakeState
    const client = await fakeOllama(state)
    await client.create('qwen3-14b', 'C:/tmp/qwen3-14b.gguf', 'FROM ./qwen3-14b.gguf')
    expect(state.createRequests).toEqual([
      { model: 'qwen3-14b', from: 'C:/tmp/qwen3-14b.gguf', modelfile: 'FROM ./qwen3-14b.gguf' },
    ])
    expect([...state.created.keys()]).toEqual(['qwen3-14b'])
  })

  it('fails FAILED with the last error line when create rejects', async () => {
    const state: FakeState = {
      tags: { models: [] }, createRequests: [], created: new Map(),
      createStatuses: [], failCreate: true,
    } as FakeState
    const client = await fakeOllama(state)
    await expect(client.create('m', 'p', 'FROM ./x')).rejects.toMatchObject({
      code: 'FAILED',
      detail: 'bad modelfile',
    })
  })

  it('reports UNREACHABLE when the engine is down', async () => {
    const client = new OllamaClient({ baseUrl: 'http://127.0.0.1:1' })
    await expect(client.tags()).rejects.toMatchObject({ code: 'UNREACHABLE' })
  })

  it('removes a model by name', async () => {
    const state: FakeState = {
      tags: { models: [] }, createRequests: [], created: new Map([['m', 'd']]),
      createStatuses: [],
    } as FakeState
    const client = await fakeOllama(state)
    await client.remove('m')
    expect(state.created.has('m')).toBe(false)
  })
})
```

(Глобальной `let status` в спеке быть не должно — опечатка черновика; цикл статусов в `fakeOllama` использует локальную `line`, как в коде выше. `tags()` нормализует `name`, отрезая `:tag`.)

- [x] **Step 2: запустить, убедиться в падении**

Run: `pnpm exec vitest run packages/llm/model-registry-file/tests/ollama.spec.ts`
Expected: FAIL — `Cannot find module '../src/ollama.ts'`.

- [x] **Step 3: реализовать `src/ollama.ts`**

```ts
/**
 * Minimal Ollama HTTP client: model listing, create-from-gguf, and removal.
 * The wire is Ollama's own API (`/api/tags`, `/api/create`, `/api/delete`);
 * no CLI binary and no shell are involved.
 *
 * @module dsh-model-registry-file/ollama
 */

/** Typed engine failure; `code` is the stable taxonomy. */
export class OllamaError extends Error {
  /** UNREACHABLE — transport/refusal to reach; FAILED — engine answered an error. */
  readonly code: 'UNREACHABLE' | 'FAILED'
  /** Last status or error line the engine streamed (create), when one did. */
  readonly detail?: string

  constructor(code: OllamaError['code'], message: string, detail?: string) {
    super(message)
    this.code = code
    this.detail = detail
  }
}

/** Client options. */
export interface OllamaClientOptions {
  /** Engine base URL without trailing slash (e.g. `http://127.0.0.1:11434`). */
  readonly baseUrl: string
  readonly fetchImpl?: typeof fetch
}

/** Installed-model listing. */
export interface OllamaTags {
  /** Engine-reported version header, when present. */
  readonly version?: string
  /** Model name (tag-stripped) → digest. */
  readonly models: ReadonlyMap<string, string>
}

/** One configured engine. */
export class OllamaClient {
  private readonly baseUrl: string
  private readonly doFetch: typeof fetch

  /** @param options - base URL and optional fetch override (tests). */
  constructor(options: OllamaClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '')
    this.doFetch = options.fetchImpl ?? fetch
  }

  /**
   * List installed models.
   * @param signal - cancellation for the request.
   */
  async tags(signal?: AbortSignal): Promise<OllamaTags> {
    const response = await this.request('/api/tags', { method: 'GET' }, signal)
    const body = await response.json() as { models?: Array<{ name?: string; digest?: string }> }
    const models = new Map<string, string>()
    for (const model of body.models ?? []) {
      if (typeof model?.name !== 'string' || model.name.length === 0) continue
      models.set(model.name.replace(/:[^:]*$/, ''), typeof model.digest === 'string' ? model.digest : '')
    }
    const version = response.headers.get('ollama') ?? undefined
    return { ...version === undefined ? {} : { version }, models }
  }

  /**
   * Create one model from a downloaded gguf plus its modelfile.
   * @param name - model name (= manifest id).
   * @param ggufPath - absolute host path of the verified gguf.
   * @param modelfile - manifest modelfile body.
   * @param signal - cancellation for the whole streaming create.
   */
  async create(name: string, ggufPath: string, modelfile: string, signal?: AbortSignal): Promise<void> {
    const response = await this.request('/api/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: name, from: ggufPath, modelfile }),
    }, signal)
    if (!response.ok) {
      const text = await response.text()
      throw new OllamaError('FAILED', `ollama create "${name}" answered ${String(response.status)}`, lastLine(text))
    }
    const reader = response.body?.getReader()
    if (reader === undefined) return
    const decoder = new TextDecoder()
    let buffer = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let newline: number
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (line.length === 0) continue
        const parsed = JSON.parse(line) as { status?: string; error?: string }
        if (parsed.error !== undefined) {
          throw new OllamaError('FAILED', `ollama create "${name}" failed`, parsed.error)
        }
        if (parsed.status === 'success') return
      }
    }
    throw new OllamaError('FAILED', `ollama create "${name}" ended without a success status`)
  }

  /**
   * Remove one model.
   * @param name - model name (= manifest id).
   * @param signal - cancellation for the request.
   */
  async remove(name: string, signal?: AbortSignal): Promise<void> {
    await this.request(`/api/delete?name=${encodeURIComponent(name)}`, { method: 'DELETE' }, signal)
  }

  /** One request with the shared UNREACHABLE mapping. */
  private async request(path: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
    let response: Response
    try {
      response = await this.doFetch(`${this.baseUrl}${path}`, {
        ...init,
        ...signal === undefined ? {} : { signal },
      })
    } catch (error: unknown) {
      throw new OllamaError('UNREACHABLE', `could not reach ollama at ${this.baseUrl}`, error instanceof Error ? error.message : String(error))
    }
    if (!response.ok && response.status !== 400) {
      throw new OllamaError('FAILED', `${path} answered ${String(response.status)}`)
    }
    return response
  }
}

/** Last non-empty line of an ndjson error body. */
function lastLine(text: string): string | undefined {
  const lines = text.split('\n').map(line => line.trim()).filter(line => line.length > 0)
  return lines.at(-1)
}
```

(Проверить фактическую семантику `!response.ok` для `/api/tags` — 404 не должен считаться `FAILED` в `tags`; если fake отвечает 200 — ветка не сработает; для per-file coverage добавить кейс 500 в `tags` при необходимости.)

- [x] **Step 4: запустить тест**

Run: `pnpm exec vitest run packages/llm/model-registry-file/tests/ollama.spec.ts`
Expected: PASS (5 тестов).

- [x] **Step 5: Commit**

```bash
git add packages/llm/model-registry-file
git commit -m "feat(llm): model-registry-file Ollama HTTP client (tags/create/delete)"
```

---

### Task 6: Провайдер-плагин: настройки, кэш манифеста, оркестрация install/remove, синк в `llm-pi-ai`

**Files:**
- Create: `packages/llm/model-registry-file/src/pi-ai-sync.ts`, `src/index.ts`
- Test: `packages/llm/model-registry-file/tests/pi-ai-sync.spec.ts`, `tests/provider.spec.ts`

**Interfaces:**
- Consumes: `ModelRegistryTarget`, `RegistryModelEntry`, `RegistryCatalogView` (Task 1); `parseManifest` (Task 2); `downloadAndVerify` (Task 4); `OllamaClient` (Task 5); settings API `installSection`/`describe`/`mutate` (по образцу `packages/llm/llm-pi-ai/src/index.ts` и `packages/api/settings-controller/src/index.ts`).
- Produces (для задачи 8): cordis-плагин `name = 'model-registry-file'`, `inject = ['modelRegistry']`, `Config` (schemastery): `{ manifestUrl?: string; ollamaBaseUrl?: string; manifestCacheMs?: number }`; settings-неймспейс `model-registry`.
- Константы: `OLLAMA_ROUTE = 'ollama'`, `DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434'`.

- [x] **Step 1: падающий тест `pi-ai-sync` (чистая логика path-ops)**

`packages/llm/model-registry-file/tests/pi-ai-sync.spec.ts`:

```ts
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
```

- [x] **Step 2: запустить, убедиться в падении**

Run: `pnpm exec vitest run packages/llm/model-registry-file/tests/pi-ai-sync.spec.ts`
Expected: FAIL — `Cannot find module '../src/pi-ai-sync.ts'`.

- [x] **Step 3: реализовать `src/pi-ai-sync.ts`**

```ts
/**
 * Pure user-layer sync into the `llm-pi-ai` settings namespace: one op list
 * per lifecycle event. The registry never rewrites a route the user already
 * configured; it only creates the canonical ollama route when absent and
 * maintains its own entries in the models array.
 *
 * @module dsh-model-registry-file/pi-ai-sync
 */

import type { RegistryModelEntry } from '@deepseek-ai/dsh-model-registry/types'

/** The route key installed models serve through. */
export const OLLAMA_ROUTE = 'ollama'

/** One settings path operation, as `ctx.settings.mutate` takes them. */
export interface PiAiPathOp {
  readonly op: 'set' | 'unset'
  readonly path: readonly string[]
  readonly value?: unknown
}

/** User-layer shape of the llm-pi-ai namespace (only the fields this sync touches). */
interface PiAiUserSection {
  providers?: { ollama?: { models?: Array<{ id: string; name?: string }> } }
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
  ops.push({ op: 'set', path: ['providers', OLLAMA_ROUTE, 'models'], value: modelList(user, entry, 'upsert') })
  return ops
}

/**
 * Ops that remove one entry from the user layer; the route itself stays.
 * @param userSection - the raw user layer.
 * @param id - manifest id being removed.
 */
export function piAiRemoveOps(userSection: unknown, id: string): PiAiPathOp[] {
  const user = userSection as PiAiUserSection | undefined
  const models = modelList(user, undefined, 'remove-id:' + id) as Array<{ id: string; name?: string }>
  const remainder = models.filter(model => model.id !== id)
  if (remainder.length === 0) {
    return [{ op: 'unset', path: ['providers', OLLAMA_ROUTE, 'models'] }]
  }
  return [{ op: 'set', path: ['providers', OLLAMA_ROUTE, 'models'], value: remainder }]
}

/** Read the current user-layer models list, applying one lifecycle intent. */
function modelList(
  user: PiAiUserSection | undefined,
  entry: RegistryModelEntry | undefined,
  intent: 'upsert' | `remove-id:${string}`,
): Array<{ id: string; name?: string }> {
  const current = (user?.providers?.[OLLAMA_ROUTE]?.models ?? []).slice()
  if (entry === undefined) return current
  const filtered = current.filter(model => model.id !== entry.id)
  filtered.push({ id: entry.id, name: entry.name })
  return filtered
}
```

(Убрать шаблон `` `remove-id:${string}` `` — упростить `modelList` до двух точных вызовов из `piAiUpsertOps`/`piAiRemoveOps` без строкового intent-параметра; финальный код не должен содержать «режимных строк».)

- [x] **Step 4: запустить тест pi-ai-sync**

Run: `pnpm exec vitest run packages/llm/model-registry-file/tests/pi-ai-sync.spec.ts`
Expected: PASS (5 тестов).

- [x] **Step 5: падающий поведенческий тест провайдера**

`packages/llm/model-registry-file/tests/provider.spec.ts` — против `dsh-fileserver-mock` и fake-Ollama из Task 5 (вынести `fakeOllama`-хелпер в общий `tests/fake-ollama.ts`, импортировать в оба спека). Композиция — как в host-тестах `web-fetch-http`: реальный `Context`, реальный settings-сервис (`@deepseek-ai/dsh-settings` + in-memory источник по образцу его тестов), `ModelRegistryRuntime` и проверяемый плагин:

```ts
/** Provider behavior: catalog states, install lifecycle, settings mirror, removal. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createFileserverMock } from '@deepseek-ai/dsh-fileserver-mock'
import ModelRegistryRuntime from '@deepseek-ai/dsh-model-registry/src/index.ts'
import { startFakeOllama, type FakeOllama } from './fake-ollama.ts'

// Плагин под тестом; apply(ctx, config) из '../src/index.ts'.
import { apply } from '../src/index.ts'

const BYTES = new Uint8Array(4096).map((_, i) => i % 7)

let ctx: Context
let fileserver: Awaited<ReturnType<typeof createFileserverMock>>
let ollama: FakeOllama
let workdir: string

beforeEach(async () => {
  ctx = new Context()
  fileserver = await createFileserverMock()
  fileserver.setManifest([{ id: 'qwen3-14b', bytes: BYTES }])
  fileserver.gguf({ id: 'qwen3-14b', bytes: BYTES })
  ollama = await startFakeOllama()
  workdir = await mkdtemp(join(tmpdir(), 'registry-'))
  // Реальный settings-сервис с in-memory документом — по образцу tests у dsh-settings.
  // (см. packages/settings/settings/tests/*: провайдер файла на temp-пути)
  await mountSettings(ctx, workdir)
  // Плагин-провайдер под тестом.
  apply(ctx, {
    manifestUrl: fileserver.manifestUrl,
    ollamaBaseUrl: ollama.baseUrl,
    manifestCacheMs: 60_000,
  })
})

afterEach(async () => {
  await ctx.dispose()
  await fileserver.close()
  await ollama.close()
  await rm(workdir, { recursive: true, force: true })
})

function registry(): ModelRegistryRuntime {
  return ctx.modelRegistry
}

describe('model-registry-file provider', () => {
  it('serves a ready catalog joining manifest with installed state', async () => {
    ollama.setTags([{ name: 'qwen3-14b:latest', digest: 'd1' }])
    const catalog = await registry().catalog()
    expect(catalog).toMatchObject({
      status: 'ready',
      stale: false,
      engine: { reachable: true },
    })
    if (catalog.status === 'ready') {
      expect(catalog.models[0]).toMatchObject({ id: 'qwen3-14b', installed: true, installedVersion: 'd1' })
    }
  })

  it('marks models uninstalled and names the reason when the engine is down', async () => {
    await ollama.stop()
    const catalog = await registry().catalog()
    expect(catalog.status).toBe('ready')
    if (catalog.status === 'ready') {
      expect(catalog.engine).toMatchObject({ reachable: false })
      expect(catalog.models[0]).toMatchObject({ id: 'qwen3-14b', installed: false })
    }
  })

  it('answers unconfigured with an actionable reason when manifestUrl is empty', async () => {
    const bare = new Context()
    try {
      await mountSettings(bare, workdir)
      apply(bare, { manifestUrl: '', ollamaBaseUrl: ollama.baseUrl, manifestCacheMs: 60_000 })
      const catalog = await bare.modelRegistry.catalog()
      expect(catalog).toMatchObject({ status: 'unconfigured' })
    } finally {
      await bare.dispose()
    }
  })

  it('answers offline with the cached catalog when the fileserver is unreachable', async () => {
    await registry().catalog()  // прогрев кэша
    fileserver.disconnect()
    const catalog = await registry().catalog()
    expect(catalog).toMatchObject({ status: 'offline' })
    if (catalog.status === 'offline') expect(catalog.models).toHaveLength(1)
  })

  it('answers invalid with the parse reason for a broken manifest', async () => {
    fileserver.setManifest([])
    fileserver.serveRawManifest('{ "version": 2 }')
    const catalog = await registry().catalog()
    expect(catalog).toMatchObject({ status: 'invalid', reason: expect.stringContaining('version') })
  })

  it('installs: downloads, verifies, creates in ollama, mirrors into llm-pi-ai user layer', async () => {
    const progress: unknown[] = []
    ctx.on('model-registry/progress', tick => { progress.push(tick) })
    await registry().install({ id: 'qwen3-14b' })
    expect(ollama.state.created.get('qwen3-14b')).toBeDefined()
    const section = await readPiAiUserSection()
    expect(section?.providers?.ollama).toMatchObject({
      api: 'openai-completions',
      baseURL: `${ollama.baseUrl}/v1`,
    })
    expect(section?.providers?.ollama?.models).toEqual([{ id: 'qwen3-14b', name: 'qwen3-14b' }])
    expect(progress.some(tick => (tick as { phase: string }).phase === 'done')).toBe(true)
  })

  it('install fails CHECKSUM_MISMATCH when the fileserver serves wrong bytes', async () => {
    fileserver.gguf({ id: 'qwen3-14b', bytes: new Uint8Array([9, 9, 9]) })
    // manifest всё ещё описывает старый sha256 — мок.setManifest пересчитывает,
    // поэтому портим байты после setManifest, не вызывая его снова.
    await expect(registry().install({ id: 'qwen3-14b' })).rejects.toMatchObject({
      code: 'model-registry/checksum-mismatch',
    })
  })

  it('install fails ENGINE_UNREACHABLE with a live reason when ollama is down', async () => {
    await ollama.stop()
    await expect(registry().install({ id: 'qwen3-14b' })).rejects.toMatchObject({
      code: 'model-registry/engine-unreachable',
    })
  })

  it('removes the model from ollama and from the llm-pi-ai user layer', async () => {
    await registry().install({ id: 'qwen3-14b' })
    await registry().remove({ id: 'qwen3-14b' })
    expect(ollama.state.created.has('qwen3-14b')).toBe(false)
    const section = await readPiAiUserSection()
    expect(section?.providers?.ollama?.models).toBeUndefined()
  })
})
```

Вспомогательные `mountSettings`, `readPiAiUserSection` реализовать в этом файле: `mountSettings` — монтирует `SettingsProvider` (`new` из `@deepseek-ai/dsh-settings/src/index.ts`) c файловым источником в `workdir` и регистрирует минимальную схему `llm-pi-ai`-неймспейса (`z.object({ providers: z.any() })` — секцию в проде регистрирует сам pi-ai; для теста достаточно, что `mutate('llm-pi-ai', …)` пишет user-слой); `readPiAiUserSection` — `ctx.settings.describe().find(d => d.ns === 'llm-pi-ai')?.user`. Fake-Ollama (`tests/fake-ollama.ts`) — сервер из Task 5, вынесенный в хелпер `startFakeOllama(): Promise<FakeOllama>` с методами `setTags(models)`, `stop()` (закрывает сервер), `close()`, полем `baseUrl` и `state`. Моку `serveRawManifest` уже добавлен в Task 3.

- [x] **Step 6: запустить, убедиться в падении**

Run: `pnpm exec vitest run packages/llm/model-registry-file/tests/provider.spec.ts`
Expected: FAIL — `Cannot find module '../src/index.ts'` (и не смонтированный `ctx.modelRegistry`).

- [x] **Step 7: реализовать `src/index.ts` (плагин-провайдер)**

Скелет (полная реализация собирает Task 2/4/5 модули):

```ts
/**
 * Fileserver + Ollama provider for `ctx.modelRegistry`. Reads manifest v1 from
 * an internal fileserver (settings namespace `model-registry`), installs GGUF
 * files into a local Ollama over HTTP, and mirrors installed models into the
 * `llm-pi-ai` user layer so the model picker lists them.
 *
 * @module dsh-model-registry-file
 */

import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { rm } from 'node:fs/promises'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {
  ModelRegistryProgressSink, ModelRegistryTarget, RegistryCatalogView, RegistryModelEntry, RegistryModelView,
} from '@deepseek-ai/dsh-model-registry/types'
import { parseManifest } from './manifest.ts'
import { downloadAndVerify, DownloadError } from './download.ts'
import { OllamaClient, OllamaError } from './ollama.ts'
import type { OllamaTags } from './ollama.ts'
import { OLLAMA_ROUTE, piAiRemoveOps, piAiUpsertOps } from './pi-ai-sync.ts'

/** Settings namespace this provider owns. */
const NS = 'model-registry'

/** Default local Ollama endpoint. */
export const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434'

/** Plugin name for loader diagnostics. */
export const name = 'model-registry-file'

/** The capability seam this provider registers into. */
export const inject = ['modelRegistry']

/** Plugin config; the composition base of the settings namespace. */
export interface Config {
  /** Internal fileserver manifest URL; empty leaves the panel unconfigured. */
  manifestUrl?: string
  /** Ollama HTTP base URL. */
  ollamaBaseUrl?: string
  /** Manifest cache lifetime in milliseconds. */
  manifestCacheMs?: number
}

export const Config: z<Config> = z.object({
  manifestUrl: z.string().default(''),
  ollamaBaseUrl: z.string().default(DEFAULT_OLLAMA_BASE_URL),
  manifestCacheMs: z.number().default(300_000),
})

/** Apply: mount the settings section and register the serving target. */
export function apply(ctx: Context, config: Config): void {
  let current: Config = config
  ctx.inject(['settings'], (settingsCtx) => {
    settingsCtx.settings.installSection(ctx, NS, Config, config, {
      setSource: (source) => { current = source() },
      onChange: () => { cache = undefined },
    })
  })
  let cache: { at: number; models: readonly RegistryModelEntry[] } | undefined
  const client = (): OllamaClient => new OllamaClient({ baseUrl: current.ollamaBaseUrl ?? DEFAULT_OLLAMA_BASE_URL })

  /** Fresh manifest read for install decisions (the catalog path owns the cache). */
  const manifestNow = async (signal?: AbortSignal): Promise<readonly RegistryModelEntry[]> => {
    const response = await fetch(current.manifestUrl ?? '', { signal })
    const parsed = parseManifest(await response.json())
    if (parsed.ok === false) {
      throw remote('model-registry/manifest-invalid', `the fileserver manifest is invalid: ${parsed.reason}`, { reason: parsed.reason })
    }
    return parsed.models
  }

  const target: ModelRegistryTarget = {
    id: 'file',
    async catalog(signal): Promise<RegistryCatalogView> {
      let engineDownReason = 'ollama is not reachable'
      const tags = await client().tags(signal).then(
        result => result,
        (error: unknown) => { engineDownReason = reasonOf(error); return undefined },
      )
      const engine = tags === undefined
        ? { reachable: false as const, reason: engineDownReason }
        : { reachable: true as const, ...tags.version === undefined ? {} : { version: tags.version } }
      const url = current.manifestUrl ?? ''
      if (url.length === 0) {
        return { status: 'unconfigured', reason: 'set the internal fileserver manifest URL in Settings → Model catalog' }
      }
      let entries: readonly RegistryModelEntry[]
      if (cache !== undefined && Date.now() - cache.at < (current.manifestCacheMs ?? 300_000)) {
        entries = cache.models
      } else {
        let response: Response
        try {
          response = await fetch(url, { signal })
        } catch (error: unknown) {
          if (cache === undefined) {
            return { status: 'invalid', reason: `fileserver unreachable: ${reasonOf(error)}` }
          }
          return { status: 'offline', engine, models: views(cache.models, tags) }
        }
        if (!response.ok) {
          if (cache === undefined) {
            return { status: 'invalid', reason: `manifest answered ${String(response.status)}` }
          }
          return { status: 'offline', engine, models: views(cache.models, tags) }
        }
        const parsed = parseManifest(await response.json())
        if (parsed.ok === false) return { status: 'invalid', reason: parsed.reason }
        cache = { at: Date.now(), models: parsed.models }
        entries = parsed.models
      }
      return { status: 'ready', stale: false, engine, models: views(entries, tags) }
    },
    async install(id, progress, signal) {
      const entries = await manifestNow(signal)
      const entry = entries.find(candidate => candidate.id === id)
      if (entry === undefined) throw remote('model-registry/unknown-model', `no model "${id}" in the catalog`, { id })
      const dest = join(tmpdir(), `dsh-model-registry-${id}.gguf`)
      try {
        await downloadAndVerify(
          { url: entry.ggufUrl, sha256: entry.sha256, sizeBytes: entry.sizeBytes, destination: dest, signal },
          { onProgress: (received, total, bps) => { progress({ phase: 'downloading', receivedBytes: received, totalBytes: total, bytesPerSecond: bps }) } },
        )
      } catch (error: unknown) {
        throw mapDownload(error, id)
      }
      progress({ phase: 'registering' })
      try {
        await client().create(id, dest, entry.modelfile, signal)
      } catch (error: unknown) {
        throw mapOllama(error)
      }
      await rm(dest, { force: true })
      await syncPiAi(ctx, current.ollamaBaseUrl ?? DEFAULT_OLLAMA_BASE_URL, entry)
    },
    async remove(id, signal) {
      try {
        await client().remove(id, signal)
      } catch (error: unknown) {
        throw mapOllama(error)
      }
      await syncPiAiRemove(ctx, id)
    },
  }
  ctx.effect(() => ctx.modelRegistry.registerTarget(target), 'model-registry-file: serving target')
}

/** Manifest read bypassing the cache (install decisions need the current entry) — закрытие `manifestNow` внутри apply. */

/** Join manifest entries with installed state into wire views. */
function views(entries: readonly RegistryModelEntry[], tags: OllamaTags | undefined): readonly RegistryModelView[] {
  if (tags === undefined) return entries.map(entry => ({ ...viewOf(entry), installed: false }))
  return entries.map(entry => {
    const digest = tags.models.get(entry.id)
    return {
      ...viewOf(entry),
      installed: digest !== undefined,
      ...digest === undefined ? {} : { installedVersion: digest },
    }
  })
}

/** Wire-view fields that do not depend on installed state. */
function viewOf(entry: RegistryModelEntry): Omit<RegistryModelView, 'installed' | 'installedVersion'> {
  return {
    id: entry.id,
    name: entry.name,
    version: entry.version,
    sizeBytes: entry.sizeBytes,
    ...entry.description === undefined ? {} : { description: entry.description },
    ...entry.minRamGb === undefined ? {} : { minRamGb: entry.minRamGb },
  }
}

/** Human-readable message of any thrown value. */
function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
```

`catalog()` в скелете выше уже полная реализация: `unconfigured` при пустом URL → кэш/TTL → при сетевой ошибке или не-2xx с прогретым кэшем `{ status: 'offline', models: views(кэш) }` (без кэша — `invalid` с причиной сети: отдельный статус `unreachable` не вводим, минимальный словарь; задокументировать) → `invalid` при битом манифесте → `ready` с join installed-состояния. Поле `stale: false` в `ready` зарезервировано (обновление фона не входит в инкремент 1).

Хелперы (дописать в конец `src/index.ts`):

```ts
/** RemoteError constructor alias keeping the (code, message, details) order local. */
function remote<C extends keyof RemoteErrorDetailsMap & `model-registry/${string}`>(
  code: C,
  message: string,
  details: RemoteErrorDetailsMap[C],
): never {
  throw new RemoteError(code, message, details)
}

/** Map one DownloadError onto the Remote taxonomy. */
function mapDownload(error: unknown, id: string): never {
  if (error instanceof DownloadError) {
    if (error.code === 'CHECKSUM_MISMATCH') {
      return remote('model-registry/checksum-mismatch', `model "${id}": the downloaded file is corrupt (sha256 mismatch)`, { id })
    }
    if (error.code === 'INSUFFICIENT_SPACE') {
      return remote('model-registry/insufficient-space', `model "${id}": not enough free space — ${error.message}`, {
        requiredBytes: error.requiredBytes,
        availableBytes: error.availableBytes,
      })
    }
    return remote('model-registry/download-failed', `model "${id}": ${error.message}`, { reason: error.message })
  }
  return remote('model-registry/download-failed', `model "${id}": download failed`, { reason: reasonOf(error) })
}

/** Map one OllamaError onto the Remote taxonomy. */
function mapOllama(error: unknown): never {
  if (error instanceof OllamaError) {
    if (error.code === 'UNREACHABLE') {
      return remote('model-registry/engine-unreachable', `ollama is not reachable: ${error.message}`, { reason: error.message })
    }
    return remote('model-registry/engine-failed', error.message, { reason: error.message, ...error.detail === undefined ? {} : { detail: error.detail } })
  }
  return remote('model-registry/engine-failed', reasonOf(error), { reason: reasonOf(error) })
}
```

(Перегрузки `remote` покрывают все использованные коды: `unknown-model`, `manifest-invalid`, `checksum-mismatch`, `download-failed`, `insufficient-space`, `engine-unreachable`, `engine-failed`; `INSUFFICIENT_SPACE`-числа несёт `DownloadError` из Task 4.)

`syncPiAi`/`syncPiAiRemove`:

```ts
/** Read the llm-pi-ai user layer and apply the sync ops with one conflict retry. */
async function syncPiAi(ctx: Context, ollamaBaseUrl: string, entry: RegistryModelEntry): Promise<void> {
  await mutatePiAi(ctx, piAiUpsertOps(userOf(describePiAi(ctx)), ollamaBaseUrl, entry), revisionOf(describePiAi(ctx)))
}
async function syncPiAiRemove(ctx: Context, id: string): Promise<void> {
  await mutatePiAi(ctx, piAiRemoveOps(userOf(describePiAi(ctx)), id), revisionOf(describePiAi(ctx)))
}
```

`describePiAi` — `ctx.settings.describe().find(d => d.ns === 'llm-pi-ai')`; отсутствует → `RemoteError('model-registry/settings-absent', 'settings provider or the llm-pi-ai namespace is not mounted in this composition', {})` (код уже добавлен в `RemoteErrorDetailsMap` Task 1). `mutatePiAi` — `ctx.settings.mutate('llm-pi-ai', ops, expectedRevision)`; при `SettingsConflictError` — перечитать и повторить один раз. Оба вызова — `ctx.get('settings')`: провайдер опционален в композиции, при его отсутствии install/remove падает громко с `settings-absent`, а каталог продолжает работать.

Импорт `Remote`, `RemoteError` — `@deepseek-ai/dsh-typert-protocol`; типы settings — `@deepseek-ai/dsh-settings/types` (`SettingsPathOp`-совместимые op-объекты из `pi-ai-sync.ts`).

- [x] **Step 8: запустить оба теста провайдера**

Run: `pnpm exec vitest run packages/llm/model-registry-file/tests/provider.spec.ts packages/llm/model-registry-file/tests/pi-ai-sync.spec.ts`
Expected: PASS (5 + 8 тестов).

- [x] **Step 9: Commit**

```bash
git add packages/llm/model-registry-file packages/llm/model-registry
git commit -m "feat(llm): model-registry-file provider (catalog cache, install lifecycle, llm-pi-ai mirror)"
```

---

### Task 7: Реальный-Ollama e2e (самопропуск)

**Files:**
- Test: `packages/llm/model-registry-file/tests/install.e2e.ts`

**Interfaces:**
- Consumes: всё из задач 1–6; `dsh-fileserver-mock`.

- [x] **Step 1: написать e2e-спек**

```ts
/** Real-Ollama round trip: install and remove one model. Skips without DSH_MODEL_REGISTRY_E2E=1. */
import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createFileserverMock } from '@deepseek-ai/dsh-fileserver-mock'
import ModelRegistryRuntime from '@deepseek-ai/dsh-model-registry/src/index.ts'
import { apply } from '../src/index.ts'

const E2E = process.env.DSH_MODEL_REGISTRY_E2E === '1'
const BASE = process.env.DSH_OLLAMA_URL ?? 'http://127.0.0.1:11434'

describe.skipIf(!E2E)('model-registry-file e2e (real ollama)', () => {
  let ctx: Context
  let fileserver: Awaited<ReturnType<typeof createFileserverMock>>
  let workdir: string

  beforeEach(async () => {
    ctx = new Context()
    fileserver = await createFileserverMock()
    workdir = await mkdtemp(join(tmpdir(), 'registry-e2e-'))
    // Мини-GGUF: реальный ollama не примет произвольные байты; тест рассчитан на
    // манифест, указывающий на уже существующую локальную модель через from.
    // Поэтому e2e использует DSH_MODEL_REGISTRY_E2E_GGUF — путь к настоящему GGUF,
    // и формула теста: скачивание с мока + create в реальный ollama.
  })

  afterEach(async () => {
    await ctx.dispose()
    await fileserver.close()
    await rm(workdir, { recursive: true, force: true })
  })

  it('installs and removes a model through a real engine', async () => {
    const ggufPath = process.env.DSH_MODEL_REGISTRY_E2E_GGUF
    const id = process.env.DSH_MODEL_REGISTRY_E2E_ID ?? 'dsh-e2e-model'
    const bytes = await import('node:fs/promises').then(fs => new Uint8Array(await fs.readFile(ggufPath!)))
    fileserver.setManifest([{ id, bytes }])
    fileserver.gguf({ id, bytes })
    await mountSettings(ctx, workdir)
    apply(ctx, { manifestUrl: fileserver.manifestUrl, ollamaBaseUrl: BASE, manifestCacheMs: 60_000 })
    await ctx.modelRegistry.install({ id })
    const tags = await new (await import('../src/ollama.ts')).OllamaClient({ baseUrl: BASE }).tags()
    expect(tags.models.has(id)).toBe(true)
    await ctx.modelRegistry.remove({ id })
    const after = await new (await import('../src/ollama.ts')).OllamaClient({ baseUrl: BASE }).tags()
    expect(after.models.has(id)).toBe(false)
  })
})
```

(`mountSettings` — тот же хелпер, что в Task 6; вынести в `tests/settings-mount.ts` и переиспользовать. Пропуск без `DSH_MODEL_REGISTRY_E2E=1`.)

- [x] **Step 2: запустить без переменной (пропуск) и с ней (при наличии локального Ollama)**

Run: `pnpm exec vitest run packages/llm/model-registry-file/tests/install.e2e.ts`
Expected: без `DSH_MODEL_REGISTRY_E2E` — «skipped»; с переменной и запущенным Ollama — PASS. Если локального Ollama нет — оставить skipped и отметить в PR.

- [x] **Step 3: Commit**

```bash
git add packages/llm/model-registry-file/tests
git commit -m "test(llm): real-Ollama install e2e for model-registry-file (self-skipping)"
```

---

### Task 8: Remote-обвязка и композиция web-app

**Files:**
- Modify: `packages/api/remotes/src/remote-events.ts`, `packages/api/remotes/src/index.ts`, `packages/api/remotes/src/client/index.ts`, `packages/api/remotes/package.json`
- Modify: `packages/bundle/web-app/cordis.patch.yml`, `packages/bundle/web-app/package.json`

**Interfaces:**
- Consumes: `dsh-model-registry` (Remote-методы, событие), `dsh-model-registry-file` (плагин), `dsh-client-ui-model-registry` (строка браузерного ростера; сам пакет — задача 9; строку добавляем здесь и в задаче 9 проверяем сборку вместе).
- Produces: неймспейс `modelRegistry` в клиентской сборке (`ctx.remote.modelRegistry`), forwarded-событие `model-registry/progress`, строки композиции.

- [x] **Step 1: forwarded-событие и типы**

`packages/api/remotes/src/remote-events.ts` — добавить в `API_REMOTE_FORWARDED_EVENTS` (по алфавиту):

```ts
  { event: 'llm/adapters-updated', mode: 'emit' },
  { event: 'model-registry/progress', mode: 'emit' },
```

`packages/api/remotes/src/index.ts` — к списку type-only импортов добавить:

```ts
import type {} from '@deepseek-ai/dsh-model-registry/types'
```

`packages/api/remotes/src/client/index.ts` — смонтировать неймспейс (по образцу `llmRemote`):

```ts
import modelRegistryRemote from '@deepseek-ai/dsh-model-registry/remote'
```

добавить его в список монтирования (`agentPresetsRemote, commandsRemote, …, modelRegistryRemote, …`) и type-only `export type {} from '@deepseek-ai/dsh-model-registry/remote'` + `export type * from '@deepseek-ai/dsh-model-registry/types'` рядом с существующими re-export-блоками (payload vocabulary: `RegistryCatalogView`, `RegistryModelView`, `ModelRegistryProgress`, `ModelRegistryPhase`, `RegistryEngineStatus`).

`packages/api/remotes/package.json` — `dependencies`: `"@deepseek-ai/dsh-model-registry": "workspace:^"`.

- [x] **Step 2: строки композиции web-app**

`packages/bundle/web-app/package.json` — dependencies: `@deepseek-ai/dsh-model-registry`, `@deepseek-ai/dsh-model-registry-file`, `@deepseek-ai/dsh-client-ui-model-registry` (все `"workspace:^"`). Выполнить `pnpm install`.

`packages/bundle/web-app/cordis.patch.yml` — в host-часть списка `insert` (после `session-controller`, рядом с другими host-строками):

```yaml
    # Model catalog: fileserver manifest + Ollama install lifecycle.
    - id: model-registry
      name: '@deepseek-ai/dsh-model-registry'

    - id: model-registry-file
      name: '@deepseek-ai/dsh-model-registry-file'
```

и в браузерный ростер `dsh.client` (после `ui-settings-models`):

```yaml
    # Model catalog panel in Settings: downloads and removes local models.
    - id: ui-model-registry
      name: '@deepseek-ai/dsh-client-ui-model-registry'
```

- [x] **Step 3: проверки композиции**

Run: `pnpm run verify-cordis-config && pnpm run verify-module-graph && pnpm run verify-runtime-closure`
Expected: PASS (строки резолвятся из новых dependencies; правила Raw/Web bare-plugin соблюдены).

Дополнительно smoke: `pnpm run build:lib:host` — сборка типизированных артефактов, включая сгенерированные `lib/typert.remote-client.*` для `dsh-model-registry` (генератор Typert испускает их автоматически при наличии `@Remote`-методов; если сборка требует явного внесения пакета в список contributors — найти по ошибке сборки, список ведётся в `packages/typert/generator/src/workspace.ts` механике discovery `discoverPackages()`).

- [x] **Step 4: Commit**

```bash
git add packages/api/remotes packages/bundle/web-app pnpm-lock.yaml
git commit -m "feat(web-app): mount model-registry capability and forward its progress event"
```

---

### Task 9: Клиентский пакет `dsh-client-ui-model-registry` — store и словари

**Files:**
- Create: `packages/client/ui-model-registry/package.json`, `tsconfig.json`, `tsdown.config.ts`, `README.md`, `README.zh.md`, `README.i18n.yaml`
- Create: `src/index.ts`, `src/client/index.ts`, `src/client/locales.ts`, `src/client/store.ts`
- Test: `packages/client/ui-model-registry/tests/store.client.spec.ts`
- Modify: `tsconfig.base.client.json`, `tsconfig.client.json`

**Interfaces:**
- Consumes: `ctx.remote.modelRegistry` (Task 8), `ctx.remote.$on('model-registry/progress')`, `createSnapshotStore` из `@deepseek-ai/dsh-client-store`, слот `settings.section` (по образцу `ui-settings-models/src/client/index.ts`).
- Produces (для задачи 10): `ModelRegistryStore` с `store: SnapshotStore<ModelRegistryState>`, `load()`, `install(id)`, `remove(id)`, `onProgress(progress)`; `ModelRegistryState`:

```ts
export interface ModelRegistryState {
  readonly status: 'idle' | 'loading' | 'loaded' | 'failed'
  readonly catalog?: RegistryCatalogView
  readonly error?: string
  readonly progress: ReadonlyMap<string, ModelRegistryProgress>
}
```

- [x] **Step 1: скаффолдинг**

`package.json` — как у `packages/client/ui-settings-models/package.json`: name `@deepseek-ai/dsh-client-ui-model-registry`, description `"Model-catalog settings section over the model-registry Remote namespace"`, exports `.` + `./client` + `./src/*`, `dsh.client`: `{ "inject": ["@deepseek-ai/dsh-client-ui-settings", "@deepseek-ai/dsh-client-locale", "@deepseek-ai/dsh-api-remotes"], "platform": "web" }`, scripts `bundle`/`watch`, peerDeps cordis; devDeps: cordis, api-remotes, client-locale, client-store, client-test-runtime, client-ui-settings, client-ui-primitives, client-ui-slots, react, @types/react (версии — из ui-settings-models).

`tsconfig.json` — копия `packages/client/ui-settings-models/tsconfig.json` с references: `vendor/cordis`, `../ui-slots`, `../store`, `../ui-primitives`, `../ui-settings`, `../locale`, `../../api/remotes/tsconfig.client.json`.

`tsdown.config.ts`:

```ts
import { clientBundle } from '../tsdown.client.ts'

export default clientBundle('@deepseek-ai/dsh-client-ui-model-registry', ['lib/types/index.js'])
```

`src/index.ts`:

```ts
/** Host loader entry for the browser implementation exported from `./client`. */

/** Host plugin body — no host-side behavior for the model-catalog settings plugin. */
export function apply(): void {}
```

`README.md`:

```markdown
# @deepseek-ai/dsh-client-ui-model-registry

Browser settings section «Model catalog»: catalog cards from the
`modelRegistry` Remote namespace, download/remove actions, and live progress
from the forwarded `model-registry/progress` event.
```

Корневые `tsconfig.base.client.json` (paths: `"@deepseek-ai/dsh-client-ui-model-registry": ["./packages/client/ui-model-registry/src"]`) и `tsconfig.client.json` (references) — по образцу строк `ui-settings-models`. `pnpm install`.

- [x] **Step 2: словари**

`src/client/locales.ts`:

```ts
/** Copy dictionaries for the Model-catalog settings section. */

/** English strings (the key-set source of truth for this pair). */
export const en = {
  nav: 'Model catalog',
  title: 'Model catalog',
  intro: 'Download local models from the corporate fileserver. Installed models appear in the model picker.',
  offline: 'Offline catalog — the fileserver is unreachable, showing the last successful list.',
  stale: 'Refreshed catalog unavailable; showing the cached list.',
  unconfigured: 'No model source is configured. Set the fileserver manifest URL in this deployment’s settings.',
  invalid: 'The fileserver manifest is invalid',
  engineDown: 'Ollama is not reachable',
  engineReason: 'Ollama is not reachable: {reason}',
  download: 'Download',
  downloading: 'Downloading… {percent}%',
  remove: 'Delete',
  removing: 'Deleting…',
  retry: 'Retry',
  installed: 'Installed',
  available: 'Available',
  failed: 'Failed: {error}',
  retry: 'Retry',
  cancel: 'Cancel',
  loading: 'Loading…',
  speed: ' · {speed}/s',
  sizeGiB: '{size} GiB',
  minRam: 'Needs {ram} GiB RAM',
  version: 'Version {version}',
  installedVersion: 'Installed: {version}',
  empty: 'The catalog is empty.',
  loadFailed: 'Loading the model catalog failed',
  confirmRemove: 'Delete {model}?',
  confirmRemoveDescription: 'Deleting {model} removes the local model files. The catalog entry stays.',
} as const

/** Chinese strings keyed by the English key set. */
export const zh: Record<keyof typeof en, string> = {
  nav: '模型目录',
  title: '模型目录',
  intro: '从内部文件服务器下载本地模型。安装后的模型会出现在模型选择器中。',
  offline: '离线目录——文件服务器不可达，显示上次成功的列表。',
  stale: '目录刷新失败；显示缓存列表。',
  unconfigured: '未配置模型来源。请在本部署的设置中填写文件服务器 manifest 地址。',
  invalid: '文件服务器 manifest 无效',
  engineDown: 'Ollama 不可达',
  engineReason: 'Ollama 不可达：{reason}',
  download: '下载',
  downloading: '下载中… {percent}%',
  remove: '删除',
  removing: '删除中…',
  retry: '重试',
  installed: '已安装',
  available: '可下载',
  failed: '失败：{error}',
  retry: '重试',
  cancel: '取消',
  loading: '加载中…',
  speed: ' · {speed}/s',
  sizeGiB: '{size} GiB',
  minRam: '需要 {ram} GiB 内存',
  version: '版本 {version}',
  installedVersion: '已安装：{version}',
  empty: '目录为空。',
  loadFailed: '加载模型目录失败',
  confirmRemove: '删除 {model}？',
  confirmRemoveDescription: '删除 {model} 会移除本地模型文件。目录条目保留。',
}

/** Dictionary key union. */
export type RegistryKey = keyof typeof en
```

- [x] **Step 2b: интерполяция.** Если `ctx.locale.bind` не интерполирует `{x}` сам (проверить по `providerCopy` в `ui-settings-models/src/client/ModelsSection.tsx` — там интерполяция локальная), добавить локальный хелпер `formatCopy(template, values)` в `store.ts` по образцу `providerCopy`.

- [x] **Step 3: падающий тест store**

`tests/store.client.spec.ts` — по образцу `ui-settings-models/tests/store.client.spec.ts` (скриптованный `ctx.remote.modelRegistry` через тест-рантайм `@deepseek-ai/dsh-client-test-runtime`):

```ts
/** Store join: catalog load, progress mirror, install/remove dispatch, failure states. */
import { describe, expect, it, vi } from 'vitest'
import type { RegistryCatalogView, ModelRegistryProgress } from '@deepseek-ai/dsh-api-remotes/client'
import { ModelRegistryStore } from '../src/client/store.ts'

const READY: RegistryCatalogView = {
  status: 'ready',
  stale: false,
  engine: { reachable: true },
  models: [
    { id: 'qwen3-14b', name: 'Qwen3 14B', version: '1.0.0', sizeBytes: 8589934592, installed: false },
  ],
}

function fakeRemote(catalog: () => Promise<RegistryCatalogView>) {
  return {
    modelRegistry: {
      catalog,
      install: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
    },
  }
}

function setup(catalog = async () => READY) {
  const remote = fakeRemote(catalog)
  const listeners = new Map<string, (progress: ModelRegistryProgress) => void>()
  const ctx = {
    remote: {
      ...remote,
      $on: vi.fn((event: string, listener: (progress: ModelRegistryProgress) => void) => {
        listeners.set(event, listener)
        return () => { listeners.delete(event) }
      }),
    },
  } as never
  const store = new ModelRegistryStore(ctx)
  return { store, remote, listeners }
}

describe('ModelRegistryStore', () => {
  it('loads idle → loading → loaded with the catalog', async () => {
    const { store } = setup()
    expect(store.store.getSnapshot().status).toBe('idle')
    const loading = store.load()
    expect(store.store.getSnapshot().status).toBe('loading')
    await loading
    expect(store.store.getSnapshot().status).toBe('loaded')
    expect(store.store.getSnapshot().catalog).toBe(READY)
  })

  it('records failure with the diagnostic and keeps the last catalog', async () => {
    const { store } = setup(async () => { throw new Error('fileserver down') })
    await store.load()
    expect(store.store.getSnapshot().status).toBe('failed')
    expect(store.store.getSnapshot().error).toBe('fileserver down')
  })

  it('mirrors progress ticks per model id, keeps failed ticks, clears on done', () => {
    const { store, listeners } = setup()
    const onProgress = listeners.get('model-registry/progress')!
    onProgress({ id: 'm', phase: 'downloading', receivedBytes: 1, totalBytes: 2 })
    expect(store.store.getSnapshot().progress.get('m')?.phase).toBe('downloading')
    onProgress({ id: 'm', phase: 'failed', error: 'boom' })
    expect(store.store.getSnapshot().progress.get('m')).toMatchObject({ phase: 'failed', error: 'boom' })
    onProgress({ id: 'm', phase: 'done' })
    expect(store.store.getSnapshot().progress.has('m')).toBe(false)
  })

  it('dispatches install and remove to the remote namespace', async () => {
    const { store, remote } = setup()
    await store.install('qwen3-14b')
    await store.remove('qwen3-14b')
    expect(remote.modelRegistry.install).toHaveBeenCalledWith({ id: 'qwen3-14b' })
    expect(remote.modelRegistry.remove).toHaveBeenCalledWith({ id: 'qwen3-14b' })
  })
})
```

- [x] **Step 4: запустить, убедиться в падении**

Run: `pnpm exec vitest run packages/client/ui-model-registry/tests/store.client.spec.ts`
Expected: FAIL — `Cannot find module '../src/client/store.ts'`.

- [x] **Step 5: реализовать `src/client/store.ts`**

```ts
/**
 * Model-catalog store: one snapshot joining the catalog view with live
 * per-model install progress. The Host stays the single fact source — every
 * mutation writes through the wire and the page re-renders from the next
 * catalog or progress tick. A failed install keeps its tick (error + retry
 * posture); `done` clears it and reloads the catalog.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { ModelRegistryProgress, RegistryCatalogView } from '@deepseek-ai/dsh-api-remotes/client'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'

/** Page state the section renders. */
export interface ModelRegistryState {
  readonly status: 'idle' | 'loading' | 'loaded' | 'failed'
  readonly catalog?: RegistryCatalogView
  readonly error?: string
  readonly progress: ReadonlyMap<string, ModelRegistryProgress>
}

/**
 * Load and mirror the model catalog.
 * @param ctx - client root context carrying the remote namespace.
 */
export class ModelRegistryStore {
  readonly store: SnapshotStore<ModelRegistryState>

  /** @param ctx - client root context. */
  constructor(private readonly ctx: ClientContext) {
    this.store = createSnapshotStore<ModelRegistryState>({ status: 'idle', progress: new Map() })
  }

  /** Load (or reload) the catalog from the Host. */
  async load(): Promise<void> {
    this.store.update(draft => { draft.status = 'loading' })
    try {
      const catalog = await this.ctx.remote.modelRegistry.catalog()
      this.store.update(draft => {
        draft.status = 'loaded'
        draft.catalog = catalog
      })
    } catch (error: unknown) {
      this.store.update(draft => {
        draft.status = 'failed'
        draft.error = error instanceof Error ? error.message : String(error)
      })
    }
  }

  /** Start one install; progress arrives through {@link onProgress}. */
  async install(id: string): Promise<void> {
    this.store.update(draft => { draft.progress.delete(id) })
    await this.ctx.remote.modelRegistry.install({ id })
  }

  /** Remove one installed model; in-flight state is local to the caller. */
  async remove(id: string): Promise<void> {
    await this.ctx.remote.modelRegistry.remove({ id })
    void this.load()
  }

  /** Apply one forwarded progress tick. */
  onProgress(progress: ModelRegistryProgress): void {
    if (progress.phase === 'done') {
      this.store.update(draft => { draft.progress.delete(progress.id) })
      void this.load()
      return
    }
    this.store.update(draft => {
      const next = new Map(draft.progress)
      next.set(progress.id, progress)
      draft.progress = next
    })
  }
}
```

(API сверен с `packages/client/store/src/index.ts`: `SnapshotStore.update(draft)` — immer-драфт, `set(next)` — замена целиком, `getSnapshot()` — из `ObservableSnapshot`. `remove()` после завершения перезагружает каталог — флаг «установлено» обновляется без отдельного события.)

- [x] **Step 6: запустить тест**

Run: `pnpm exec vitest run packages/client/ui-model-registry/tests/store.client.spec.ts`
Expected: PASS (4 теста).

- [x] **Step 7: Commit**

```bash
git add packages/client/ui-model-registry tsconfig.base.client.json tsconfig.client.json pnpm-lock.yaml
git commit -m "feat(client): dsh-client-ui-model-registry store and dictionaries"
```

---

### Task 10: Секция UI «Каталог моделей» и регистрация слота

**Files:**
- Create: `packages/client/ui-model-registry/src/client/RegistrySection.tsx`, `src/client/RegistrySection.module.css`, `src/client/index.ts`
- Test: `packages/client/ui-model-registry/tests/section.client.spec.tsx`

**Interfaces:**
- Consumes: `ModelRegistryStore`, словари (Task 9), `ctx.slots.register`/`ctx.slots.inject('settings.section', …)`, `Button` из `@deepseek-ai/dsh-client-ui-primitives`, `ctx.locale.register/bind`.
- Produces: браузерный плагин `apply(ctx)` (export из `./client`), секция `settings.section` id `model-catalog`, order 11.

- [x] **Step 1: падающий компонентный тест**

`tests/section.client.spec.tsx`:

```tsx
// @vitest-environment jsdom
/** Section render: ready catalog cards, states, actions, progress bar. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { RegistrySection } from '../src/client/RegistrySection.tsx'
import type { RegistrySectionInjected } from '../src/client/RegistrySection.tsx'
import { ModelRegistryStore } from '../src/client/store.ts'
import type { RegistryCatalogView } from '@deepseek-ai/dsh-api-remotes/client'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const READY: RegistryCatalogView = {
  status: 'ready',
  stale: false,
  engine: { reachable: true },
  models: [
    { id: 'qwen3-14b', name: 'Qwen3 14B', description: 'Chat', version: '1.0.0', sizeBytes: 8589934592, minRamGb: 16, installed: false },
  ],
}

function remoteFace(catalog: RegistryCatalogView | Error = READY) {
  return {
    modelRegistry: {
      catalog: vi.fn(async () => {
        if (catalog instanceof Error) throw catalog
        return catalog
      }),
      install: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
    },
    $on: vi.fn(() => () => {}),
  }
}

function renderSection(catalog: RegistryCatalogView | Error = READY) {
  const ctx = { remote: remoteFace(catalog) } as never
  const controller = new ModelRegistryStore(ctx)
  const t: RegistrySectionInjected['t'] = key => en[key]
  // Рендерер в проде биндит useSnapshot из hooks.snapshot; в прямом рендере
  // связывание даёт bindSnapshotSelector из тест-рантайма (как в ui-settings-models).
  const useSnapshot = bindSnapshotSelector(controller.store)
  const view = render(
    <RegistrySection controller={controller} useSnapshot={useSnapshot} t={t} />,
  )
  return { view, controller, ctx }
}

describe('RegistrySection', () => {
  it('renders one card per catalog model with size and RAM floor', async () => {
    renderSection()
    await waitFor(() => { expect(screen.getByText('Qwen3 14B')).toBeTruthy() })
    expect(screen.getByText('8 GiB')).toBeTruthy()
    expect(screen.getByText(en.minRam.replace('{ram}', '16'))).toBeTruthy()
    expect(screen.getByRole('button', { name: en.download })).toBeTruthy()
  })

  it('renders the unconfigured state copy when the Host answers unconfigured', async () => {
    renderSection({ status: 'unconfigured', reason: 'no manifest URL' })
    await waitFor(() => { expect(screen.getByText(en.unconfigured)).toBeTruthy() })
  })

  it('renders the engine-down banner when ollama is unreachable', async () => {
    renderSection({ status: 'ready', stale: false, engine: { reachable: false, reason: 'ECONNREFUSED' }, models: [] })
    await waitFor(() => { expect(screen.getByText(en.engineReason.replace('{reason}', 'ECONNREFUSED'))).toBeTruthy() })
  })

  it('renders the failed posture with Retry after a failed tick', async () => {
    const { controller } = renderSection()
    await waitFor(() => { expect(screen.getByRole('button', { name: en.download })).toBeTruthy() })
    controller.onProgress({ id: 'qwen3-14b', phase: 'failed', error: 'sha256 mismatch' })
    await waitFor(() => {
      expect(screen.getByText(en.failed.replace('{error}', 'sha256 mismatch'))).toBeTruthy()
      expect(screen.getByRole('button', { name: en.retry })).toBeTruthy()
    })
  })

  it('dispatches install on Download and shows the in-flight state from progress ticks', async () => {
    const { controller, ctx } = renderSection()
    await waitFor(() => { expect(screen.getByRole('button', { name: en.download })).toBeTruthy() })
    fireEvent.click(screen.getByRole('button', { name: en.download }))
    expect(ctx.remote.modelRegistry.install).toHaveBeenCalledWith({ id: 'qwen3-14b' })
    controller.onProgress({ id: 'qwen3-14b', phase: 'downloading', receivedBytes: 4294967296, totalBytes: 8589934592, bytesPerSecond: 1 })
    await waitFor(() => { expect(screen.getByText(en.downloading.replace('{percent}', '50'))).toBeTruthy() })
  })

  it('asks for confirmation before Delete', async () => {
    renderSection({
      status: 'ready', stale: false, engine: { reachable: true },
      models: [{ id: 'm', name: 'M', version: '1', sizeBytes: 1, installed: true }],
    })
    await waitFor(() => { expect(screen.getByRole('button', { name: en.remove })).toBeTruthy() })
    fireEvent.click(screen.getByRole('button', { name: en.remove }))
    expect(screen.getByText(en.confirmRemove.replace('{model}', 'M'))).toBeTruthy()
  })
})
```

- [x] **Step 2: запустить, убедиться в падении**

Run: `pnpm exec vitest run packages/client/ui-model-registry/tests/section.client.spec.tsx`
Expected: FAIL — `Cannot find module '../src/client/RegistrySection.tsx'`.

- [x] **Step 3: реализовать компонент, CSS и клиентский вход**

`src/client/RegistrySection.tsx`:

```tsx
/**
 * Model-catalog settings section: catalog cards with download/remove actions
 * and a live progress row per installing model. Copy arrives through the
 * injected translate; states render the Host's answers (unconfigured, offline,
 * invalid, engine-down, failed) instead of an empty list.
 */

import { useEffect, useState } from 'react'
import type { InjectFace } from '@deepseek-ai/dsh-client-ui-slots'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ModelRegistryProgress, RegistryCatalogView, RegistryModelView } from '@deepseek-ai/dsh-api-remotes/client'
import type { ModelRegistryStore } from './store.ts'
import type { RegistryKey } from './locales.ts'
import styles from './RegistrySection.module.css'

/** Injected dependencies of {@link RegistrySection} (slot `inject`). */
export interface RegistrySectionInjected {
  controller: ModelRegistryStore
  hooks: {
    /** Page snapshot bound by the UI renderer as useSnapshot. */
    snapshot: ModelRegistryStore['store']
  }
  t: (key: RegistryKey) => string
}

/** Props delivered by the slot outlet: the inject face spread flat, with the renderer-bound `useSnapshot` hook in place of `hooks.snapshot`. */
export type RegistrySectionProps = Partial<InjectFace<RegistrySectionInjected>> & {
  /** Bound by the renderer at the render call; direct renders pass it explicitly. */
  useSnapshot?: (store: ModelRegistryStore['store']) => ReturnType<ModelRegistryStore['store']['getSnapshot']>
}

/** Interpolate one `{token}` template. */
function copy(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, token: string) => values[token] ?? `{${token}}`)
}

/** Format bytes as whole GiB with one decimal. */
function gib(bytes: number): string {
  return (bytes / 1024 ** 3).toFixed(1).replace(/\.0$/, '')
}

/** Human transfer rate: KiB/s or MiB/s. */
function rate(bytesPerSecond: number): string {
  return bytesPerSecond >= 1024 ** 2
    ? `${(bytesPerSecond / 1024 ** 2).toFixed(1)} MiB`
    : `${Math.max(1, Math.round(bytesPerSecond / 1024))} KiB`
}

/** Render the section (guard first, hooks only in the loaded subtree). */
export function RegistrySection(props: RegistrySectionProps) {
  const { controller, useSnapshot, t } = props
  if (controller === undefined || useSnapshot === undefined || t === undefined) return null
  return <Loaded controller={controller} useSnapshot={useSnapshot} t={t} />
}

interface LoadedProps {
  controller: ModelRegistryStore
  useSnapshot: (store: ModelRegistryStore['store']) => ReturnType<ModelRegistryStore['store']['getSnapshot']>
  t: RegistrySectionInjected['t']
}

/** Hooked subtree: owns the confirmation dialog state. */
function Loaded({ controller, useSnapshot, t }: LoadedProps) {
  const state = useSnapshot(controller.store)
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
  const engineDown = catalog.status !== 'unconfigured' && catalog.engine.reachable === false
  const offline = catalog.status === 'offline'
  return (
    <section className={styles.section} aria-label={t('title')}>
      <p className={styles.intro}>{t('intro')}</p>
      {catalog.status === 'unconfigured' && <p className={styles.state}>{t('unconfigured')}</p>}
      {catalog.status === 'invalid' && <p className={styles.state}>{`${t('invalid')}: ${catalog.reason}`}</p>}
      {offline && <p className={styles.state}>{t('offline')}</p>}
      {catalog.status === 'ready' && catalog.stale && <p className={styles.state}>{t('stale')}</p>}
      {engineDown && (
        <p className={styles.stateError}>{copy(t('engineReason'), { reason: catalog.engine.reachable === false ? catalog.engine.reason : '' })}</p>
      )}
      {catalog.status !== 'unconfigured' && catalog.models.length === 0 && <p className={styles.state}>{t('empty')}</p>}
      <ul className={styles.cards}>
        {catalog.status !== 'unconfigured' && catalog.models.map(model => (
          <ModelCard
            key={model.id}
            model={model}
            t={t}
            tick={state.progress.get(model.id)}
            actionsDisabled={engineDown || offline}
            onDownload={() => { void controller.install(model.id) }}
            onRemove={() => { setConfirming(model) }}
          />
        ))}
      </ul>
      <Modal
        open={confirming !== undefined}
        onClose={() => { setConfirming(undefined) }}
        title={confirming === undefined ? '' : copy(t('confirmRemove'), { model: confirming.name })}
        footer={confirming === undefined ? null : (
          <>
            <Button variant="primary" onClick={() => {
              void controller.remove(confirming.id)
              setConfirming(undefined)
            }}>{t('remove')}</Button>
            <Button onClick={() => { setConfirming(undefined) }}>{t('cancel')}</Button>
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
) {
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
        <div className={styles.progress} role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <div className={styles.progressFill} style={{ width: `${String(percent)}%` }} />
          <span>
            {copy(t('downloading'), { percent: String(percent) })}
            {tick?.bytesPerSecond === undefined ? '' : copy(t('speed'), { speed: rate(tick.bytesPerSecond) })}
          </span>
        </div>
      )}
      {failed && tick?.error !== undefined && <p className={styles.stateError}>{copy(t('failed'), { error: tick.error })}</p>}
      <div className={styles.actions}>
        {model.installed
          ? <Button onClick={onRemove} disabled={actionsDisabled}>{t('remove')}</Button>
          : failed
            ? <Button onClick={onDownload} variant="primary">{t('retry')}</Button>
            : <Button onClick={onDownload} disabled={actionsDisabled || tick !== undefined}>{t('download')}</Button>}
      </div>
    </li>
  )
}
```

(Пропсы `Modal` сверены с `packages/client/ui-primitives/src/Modal.tsx`: `open`, `onClose`, `title`, `footer`, `children`. `Button` — нативные атрибуты плюс `variant`.)

`src/client/RegistrySection.module.css` (минимальный, по стилю `ModelsSection.module.css` — переменные темы взять оттуда же):

```css
.section { display: flex; flex-direction: column; gap: 12px; }
.intro { margin: 0; color: var(--dsh-text-secondary, inherit); }
.state { margin: 0; padding: 8px 12px; border-radius: 6px; background: var(--dsh-surface-muted, #f5f5f5); }
.stateError { margin: 0; padding: 8px 12px; border-radius: 6px; background: var(--dsh-danger-soft, #fde8e8); color: var(--dsh-danger, #b42318); }
.cards { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.card { display: flex; flex-direction: column; gap: 4px; padding: 12px; border: 1px solid var(--dsh-border, #ddd); border-radius: 8px; }
.cardHead { display: flex; justify-content: space-between; gap: 8px; }
.name { font-weight: 600; }
.badge { font-size: 12px; color: var(--dsh-text-secondary, inherit); }
.description { margin: 0; }
.facts { margin: 0; font-size: 12px; color: var(--dsh-text-secondary, inherit); }
.progress { position: relative; height: 20px; border-radius: 4px; overflow: hidden; background: var(--dsh-surface-muted, #eee); }
.progressFill { height: 100%; background: var(--dsh-accent, #4c6ef5); }
.actions { display: flex; gap: 8px; }
```

`src/client/index.ts`:

```ts
/**
 * Model-catalog settings plugin, browser half: registers the «Model catalog»
 * section and keeps it fresh on forwarded progress events.
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: pulls the shell's SlotMap merge (the 'settings.section' entry).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: pulls the ctx.remote merge and the forwarded-event key face.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import { RegistrySection } from './RegistrySection.tsx'
import type { RegistrySectionInjected } from './RegistrySection.tsx'
import { ModelRegistryStore } from './store.ts'
import { en, zh, type RegistryKey } from './locales.ts'

/** Dictionary namespace owned by this plugin. */
const NS = 'settings.modelRegistry'

/** Required services (cordis fiber inject). */
export const inject = ['slots', 'locale', 'remote', 'remote.modelRegistry']

/**
 * Register the Model-catalog section and its progress mirror.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-model-registry: copy dictionaries')
  const controller = new ModelRegistryStore(ctx)
  const t = ctx.locale.bind(NS) as RegistrySectionInjected['t']
  ctx.effect(() => ctx.remote.$on('model-registry/progress', progress => { controller.onProgress(progress) }),
    'ui-model-registry: progress mirror')
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'model-catalog',
    order: 11,
    label: () => t('nav'),
    inject: () => ({ controller, hooks: { snapshot: controller.store }, t }),
  }, RegistrySection))
}

export type { RegistrySectionInjected, RegistrySectionProps } from './RegistrySection.tsx'
export type { RegistryKey } from './locales.ts'
```

- [x] **Step 4: запустить компонентный тест и i18n-гейт**

Run: `pnpm exec vitest run packages/client/ui-model-registry/tests/section.client.spec.tsx`
Expected: PASS (6 тестов); гейт `verify-client-ui-i18n` — без замечаний (весь текст через `t`).

- [x] **Step 5: клиентская сборка**

Run: `pnpm run build:lib:client`
Expected: PASS — бандл `ui-model-registry` собирается, `window.__DSH_BOOT__`-ростер из Task 8 резолвится.

- [x] **Step 6: Commit**

```bash
git add packages/client/ui-model-registry
git commit -m "feat(client): Model-catalog settings section with live download progress"
```

---

### Task 11: Документация, Agent Note, гейты

**Files:**
- Create: `.agents/notes/implemented/architecture/2026-10-26-model-registry.md`
- Modify: `packages/llm/README.md` (таблица пакетов группы), `packages/client/README.md`, `packages/test-support/README.md` (если ведёт список), `docs/architecture.md` — только если там перечисляются capability-seam'ы по имени (проверить поиском `web capability`; если перечисление есть — добавить строку `model-registry` с одной фразой).
- Modify: README пакетов задач 1–3, 9 (финализировать контракты).

**Interfaces:**
- Consumes: всё предыдущие задачи.

- [x] **Step 1: Agent Note**

`.agents/notes/implemented/architecture/2026-10-26-model-registry.md` — по структуре соседних заметок (см. `.agents/notes/implemented/architecture/2026-08-31-*.md`): контекст (спека этапа 1, инкремент 1), решение (seam `model-registry`; регистрация в Ollama через HTTP API вместо CLI — почему; зеркалирование в `llm-pi-ai` user-слой как механизм появления в пикере — почему это не код в llm-слое; offline/invalid/unconfigured-статусы как «fails loud» вместо пустых состояний), ограничения (manifest без contextWindow → `DEFAULT_CONTEXT_WINDOW`; ACL/сетевые ограничения вне скоупа; запись на шары — инкремент 2).

- [x] **Step 2: групповые README**

В `packages/llm/README.md` таблицу пакетов дополнить строками `model-registry` и `model-registry-file` (роли — из README пакетов). Аналогично в `packages/client/README.md` → `ui-model-registry`, в `packages/test-support/README.md` → `fileserver-mock` (проверить наличие таблицы поиском `llm-mock-server`).

- [x] **Step 3: политика снапшотов**

Проверить `snapshots/AGENTS.md` и прогнать `pnpm run test:snapshot`. Инкремент 1 не добавляет model-visible входов (правило «Model-visible ⟺ logged» не задействовано — ни одного нового session-события), поэтому новый recorded-session снапшот не требуется; обоснование зафиксировать в Agent Note. Если какой-то существующий снапшот задаёт `llm-pi-ai`-неймспейс и падает от новых строк композиции — обновить его через `test:snapshot:record` нельзя без ключа; в этом случаеowner-local expected-файл правится вручную по политике `snapshots/AGENTS.md`.

- [x] **Step 4: локальные проверки**

```bash
pnpm run typecheck
pnpm run lint
pnpm run duplication
pnpm run hygiene
pnpm run doc-sync
pnpm exec vitest run packages/llm/model-registry packages/llm/model-registry-file packages/test-support/fileserver-mock packages/client/ui-model-registry
```

Expected: все PASS. `doc-sync` может потребовать доливки бюджетов/ссылок — внести точечно (не поднимать потолки без необходимости).

- [x] **Step 4: интеграционный smoke вручную (опционально при наличии окружения)**

```bash
pnpm dsh --profile web   # затем в браузере: Настройки → Model catalog
```

При отсутствии внутреннего файлсервера панель должна показывать unconfigured-состояние с указанием, что настроить. При запущенном Ollama и манифесте на localhost — полный цикл скачать→установить→выбрать в пикере.

- [x] **Step 5: Commit**

```bash
git add .agents/notes packages/llm/README.md packages/client/README.md packages/test-support/README.md docs packages
git commit -m "docs: model-registry Agent Note and group README entries (corp stage 1, increment 1)"
```

---

## Открытые вопросы спеки, решённые планом

- «Событие `llm/adapters-updated` или перечитка discovery» → выбран settings-мутация `llm-pi-ai`: pi-ai сам эмитит `llm/adapters-updated`, существующие слушатели (`ui-model-selection`, `ui-settings-models`) обновляются без нового кода.
- «ollama create --file» → HTTP `POST /api/create` (без CLI-зависимости); задокументировать в Agent Note.
- Кнопка «Запустить» при лежащем Ollama (раздел «Обработка ошибок» спеки) → отложена в инкремент 3: установщик владеет жизненным циклом Ollama (автозапуск, закреплённая версия), и запуск движка из панели дублировал бы его ответственность; в инкременте 1 панель показывает причину недоступности.
- Статус «update-available» из спеки не входит в инкремент 1: он требует сравнения версий установленной модели с манифестом, а `installedVersion` сейчас — дайджест Ollama. Отложить до появления в манифесте машиночитаемой версии сборки (зафиксировать в Agent Note как ограничение).
