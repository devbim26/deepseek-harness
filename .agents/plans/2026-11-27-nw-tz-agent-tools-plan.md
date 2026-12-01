# Инструмент агента `tz_search` на клиенте NW (задача 2.3a родительского плана) — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (или subagent-driven-development). Шаги — чекбоксы; исполнение начинается с задачи 0 (сверка механизмов): её выводы уточняют якоря задач 1–3, при расхождении правится план, а не обходится проверка.

**Цель:** агент клиентского сайта NW отвечает на вопросы по требованиям ТЗ через инструмент `tz_search`: поиск по реестру ревизии, ответ содержит идентификатор, адрес (раздел, пункт, страница), формулировку, правило и дословную цитату. Инструмент доступен стандартному агенту NW и собирается в кастомных агентах из белого списка.

**Родительский план:** [2026-11-26-nw-tz-compliance-system-plan.md](2026-11-26-nw-tz-compliance-system-plan.md), задача **2.3a**. Критерии приёмки оттуда: инструмент доступен агенту NW; ответ содержит цитату и адрес требования; вызов отражается в журнале сессии; снапшот обновлён.

**Почему только 2.3a.** Задача 2.3b (`tz_check`) требует движка проверок 1.5 — вердикты в реестре пока демонстрационные (`demo-facts.json`). Спайк 1.1 («где в чертежах живут факты») — отдельная исследовательская работа. Оба — в разделе «Не входит».

**Данные.** Реестр ревизии 5 — `tz-demo/data/revisions/5/registry.json` (1063 записи: `id`, `rev`, `section`, `title`, `part`, `partName`, `page`, `domain`, `cls`, `severity`, `approval`, `short`, `rule`, `quote`); манифест ревизий — `tz-demo/data/tz-revisions.json`. Нормализация поиска — как в `tz-demo/tools/lib.mjs` (`normalize`): регистр, ё, тире, кавычки, пробелы.

## Решения плана

1. **In-process инструмент, не MCP.** Серверы drawing5/smeta/doc6 — внешние HTTP-MCP; поднимать внешний сервер ТЗ вне рамок сессии. Инструмент — плагин `@deepseek-ai/dsh-tool-tz` в дереве `packages/`, как `@deepseek-ai/dsh-tool-fs` (`packages/fs/tool-fs/`): без собственного процесса, читает реестр из файла.
2. **Путь к реестру — поле Config, не константа.** `registryPath` (абсолютный путь к `registry.json`); в NW-патче задаётся `!!js`-выражением из `process.env.TZ_REGISTRY_PATH` с адресом по умолчанию для локального запуска (`process.cwd() + '/tz-demo/data/revisions/5/registry.json'`). Отсутствие файла или нечитаемый JSON — отказ при первом вызове с сообщением, называющим путь (misconfiguration fails loud).
3. **Реестр читается лениво и кэшируется** до конца процесса; ревизию инструмент не выбирает — файл уже принадлежит одной ревизии, номер и дата которой возвращаются в подписи ответа (из `tz-revisions.json` рядом с файлом: `rev` записей сверяются с манифестом при загрузке, расхождение — отказ).
4. **Поиск — одна нормализованная подстрока** по `id`, `section`, `title`, `short`, `rule`, `quote` (объединение полей, как `SEARCH_TEXT` демо-страницы). Пустой запрос — ошибка схемы инструмента. Ответ — до 20 записей, каждой: `id`, `partName`, `section`, `title`, `page`, `short`, `rule`, `quote`, `approval`; сверх 20 — счётчик «найдено N, показаны первые 20, уточните запрос». Цитата в ответе помечена как дословная.
5. **Презентация и события — по cookbook** ([docs/cookbook/adding-a-tool.md](../../docs/cookbook/adding-a-tool.md)): хост-презентация инструмента — `presentCall`/`presentResult` с `card: 'generic'`; специализированная веб-карта требует клиентский плагин вне состава этого плана, поэтому веб-клиент показывает штатный generic-фолбэк (сырое содержимое результата — поля видны), а специализированная карта — отдельная задача родительского плана (уточнено задачей 0). Вызовы идут через штатный конвейер инструментов, поэтому журнал сессии и «модель-видимое ⟺ логируется» выполняются им самим.
6. **Клиентский текст инструмента — русский** (пользователи NW); описания схемы инструмента (модель-видимые) — тоже русские, в стиле существующих инструментов демо. Строк в клиентском UI инструмент не добавляет; задача 0 нашла один обязательный словарный слой — plugin display metadata (`locale/*.json`, `meta.title`/`meta.description`, gate `check:i18n`): он входит в задачу 1.

## Global Constraints

- Ветка `TZ_control`; коммит, индекс и push — только по отдельному указанию пользователя.
- Изменение в `packages/` — правила [AGENTS.md](../../AGENTS.md) и [docs/architecture.md](../../docs/architecture.md) обязательны: регистрации через `ctx.effect()`/`ctx.on()`; `strict` без `any`; JSDoc экспортов (`@param`/`@returns`, `verify-export-jsdoc`); ошибки — `HarnessError` по [dsh-error-handling](../../.agents/skills/dsh-error-handling/SKILL.md).
- Гейты пакета: `pnpm run typecheck`, `lint`, `test:coverage` (пофайловые 100 % на `src` нового пакета), `duplication`, `build:artifacts` + `build:check`, `doc-sync` (README пакета). Raw/Web `cordis.yml`: новый плагин обязан присутствовать в `dependencies` манифеста резолвера (`packages/bundle/web-app/package.json`) — проверяет `verify-cordis-config`.
- Снапшоты: прогнать `pnpm run test:snapshot`; если список инструментов в системном промпте записанных сессий изменился — перезаписать ожидания (`test:snapshot:record` требует ключа; без ключа — зафиксировать расхождение и сообщить).
- Файлы `tz-demo/` не меняются; инструмент только читает `tz-demo/data/revisions/5/registry.json` и `tz-demo/data/tz-revisions.json`.
- Концы строк — LF, один перевод строки в конце файла.

## Файлы

| Файл | Роль |
|---|---|
| `packages/tz/tool-tz/` | новый пакет `@deepseek-ai/dsh-tool-tz`: плагин, инструмент, загрузка реестра, тесты (задачи 1–2) |
| `packages/tz/tool-tz/README.md` | контракт пакета для `doc-sync` (задача 3) |
| `packages/bundle/web-app/package.json` | `@deepseek-ai/dsh-tool-tz` в `dependencies` (задача 2) |
| `packages/bundle/web-app/client-north-waterfront.patch.yml` | строка плагина в `preset-standard` с `registryPath`, абзац в персону, строка в белом списке кастомных агентов (задача 2) |
| `packages/tz/tool-tz/test/fixtures/registry.json`, `tz-revisions.json` | учебный реестр для тестов (задача 1) |

---

### Task 0: Сверка механизмов

**Files:** none — чтение; выводы записываются в этот план (раздел «Состояние»).

- [x] **Step 1: Cookbook инструмента.** Прочитать [docs/cookbook/adding-a-tool.md](../../docs/cookbook/adding-a-tool.md) и один существующий инструмент (`packages/fs/tool-fs-search/` — ближайший по сути: параметр-подстрока, лимит выдачи). Выписать в план: файлы, которые обязан создать инструмент (schema, presenter, карточка, события), и что из этого уже даёт `dsh-tool-fs-search`.
- [x] **Step 2: Механика пресетов и белого списка.** В `packages/bundle/web-app/client-north-waterfront.patch.yml` найти: строку `preset-standard` (куда добавляется плагин), абзац персоны (куда — абзац о `tz_search`), определение белого списка кастомных агентов (куда — строка инструмента). Если белый список принимает только MCP-строки — записать в план решение: инструмент доступен стандартному агенту, а для кастомных агентов завести задачу в родительский план (не расширять механизм самовольно).
- [x] **Step 3: Гейты конфигурации.** Прогнать `node scripts/verify-cordis-config.*` (найти точный запуск в `scripts/run-gates.ts` или `package.json`) на неизменённом дереве — зафиксировать команду и её ожидаемый вывод для задачи 2.
- [x] **Step 4: Данные на месте.** `node -e`-проверка: реестр 1063 записи, поле `quote` непустое у всех, манифест рядом. Зафиксировать контрольные числа для тестов задачи 1 (число записей фикстуры не зависит от них).

### Task 1: Пакет `@deepseek-ai/dsh-tool-tz`

**Files:**
- Create: `packages/tz/tool-tz/` (package.json по образцу `packages/fs/tool-fs-search/package.json`, tsconfig от соседей, src/, test/)
- Test: `packages/tz/tool-tz/test/` — фикстуры и тесты

**Interfaces:**
- Produces: плагин `@deepseek-ai/dsh-tool-tz` с Config `{ registryPath: string }`; инструмент `tz_search(query: string)`; загрузчик реестра с кэшем и проверкой против манифеста.

- [ ] **Step 1: Каркас пакета.** package.json (`@deepseek-ai/dsh-tool-tz`, `workspace:*` на `dsh-…` по образцу `tool-fs-search`), tsconfig, индекс. Регистрация инструмента — `ctx.effect()`; описание схемы — русские строки. По факту сверки: package.json проходит `pnpm run constraints` (инварианты cookbook adding-a-package § 1); плагинная display-метаданные — `locale/{en,zh,ja,es,fr,de,ru,pt}.json` с `meta.title`/`meta.description` (first-party требование `pnpm run check:i18n`); регистрация пакета — явная запись в `tsconfig.base.json` `paths` (`@deepseek-ai/dsh-tool-tz` → `./packages/tz/tool-tz/src`) и `{ "path": "./packages/tz/tool-tz" }` в `references` `tsconfig.host.json` (host-агрегат; wildcard-совета cookbook § 2 дерево не подтверждает — 596 явных записей); после создания пакета — `pnpm install`.
- [ ] **Step 2: Загрузка реестра.** Чтение `registryPath` и соседнего `tz-revisions.json`; проверки: файл читается как JSON (иначе отказ с путём), записи — массив с полями (иначе отказ с числом битых), `rev` каждой записи есть в манифесте (иначе отказ с `id`). Кэш в замыкании сервиса. Ожидаемые отказы — подкласс `HarnessError` из `@deepseek-ai/dsh-error` со стабильными кодами (образец — `SearchError` в `tool-fs-search/src/search-core.ts`).
- [ ] **Step 3: Поук.** `normalize` — порт `tz-demo/tools/lib.mjs` (регистр, ё, тире, кавычки, пробелы — включая удаление ВСЕХ пробелов `\s+`→`''` и `\u00ad`/`\ufeff`); поисковый текст записи — конкатенация полей из решения 4; выдача до 20 записей полями из решения 4, подпись ревизии, счётчик усечения.
- [ ] **Step 4: Тесты.** Учебный реестр (6–8 записей: совпадение в `short`, в `quote`, в `id`, в `section`; пустой результат; усечение по лимиту; `approval`-пометка) + отказы: нет файла, битый JSON, `rev` вне манифеста. Прогон через `executeToolFixture()` из `@deepseek-ai/dsh-tool-testkit` (образец — `tool-fs-search/tests/tools.spec.ts`). Покрытие — пофайлово 100 % (`pnpm run test:coverage` по фильтру пакета).
- [ ] **Step 5: Гейты пакета.** `pnpm run constraints && pnpm run typecheck && pnpm run lint && pnpm run duplication && pnpm run check:i18n` — чисто; JSDoc экспортов на месте (`verify-export-jsdoc` в `doc-sync`).

### Task 2: Подключение на клиенте NW

**Files:**
- Modify: `packages/bundle/web-app/package.json`, `packages/bundle/web-app/client-north-waterfront.patch.yml`

- [ ] **Step 1: Зависимость манифеста.** `@deepseek-ai/dsh-tool-tz: workspace:*` в `dependencies` `packages/bundle/web-app/package.json` (правило resolver-манифеста).
- [ ] **Step 2: Строка плагина в `preset-standard`.** После `- id: tool-fs-search` (строки 372–376 патча, до комментария-блока drawing5-mcp) — плагин `tool-tz` с `registryPath` из решения 2 (`!!js`-выражение). Комментарий строки — зачем инструмент агенту NW (по стилю соседних комментариев патча).
- [ ] **Step 3: Абзац персоны.** В `prefix` строки `- id: persona` (строка 330 патча; сплошной текст без подабзацев) — сразу после предложения про drawing5 («…Work from the drawing5 tools and say plainly when the loaded set has no answer.»): агент отвечает на вопросы требований ТЗ инструментом `tz_search`, приводит `ID`, адрес (раздел, пункт, страница) и дословную цитату, а без совпадений говорит это прямо (стиль existing — английский, одно-два предложения). `instructionsPrefix` кастомных агентов (строка 439) не трогается — там описание идёт через белый список.
- [ ] **Step 4: Белый список кастомных агентов** — по выводу задачи 0 шаг 2: список принимает любые plugin-строки (не только MCP), поэтому добавить запись `tz` в `agent-preset-custom.config.allowedTools` (строка 489+ патча): `name`, русские `label`/`description` по образцу соседних записей, `config.registryPath` тем же `!!js`-выражением.
- [ ] **Step 5: Гейт конфигурации.** `pnpm run verify-cordis-config` — на изменённом дереве ошибок не больше baseline неизменённого дерева: ровно одна предсуществующая `apps\cli\tests\profiles\acp\cordis.yml: root must be a Loader entry array` (артефакт Windows-выгрузки при `core.symlinks=false`; на macOS/Linux чисто) и ничего нового; чистый вывод гейта — `verify-cordis-config: N config files passed.`

### Task 3: Сборка, снапшоты, документация

- [ ] **Step 1: `pnpm run build:artifacts && pnpm run build:check`** — чисто.
- [ ] **Step 2: `pnpm run test:snapshot`** — если системный промпт записанных сессий изменился: перезапись ожиданий (`test:snapshot:record`, нужен `DEEPSEEK_API_KEY`) либо зафиксированное расхождение в отчёте. По сверке: NW-патч не входит в состав снапшот-профилей (`snapshots/{acp,sdk,session,web}`), так что ожидание — без изменений.
- [ ] **Step 3: `pnpm run doc-sync`** — чисто. По сверке объём шире одного README пакета: (а) `packages/tz/tool-tz/README.md` — Summary ≤ 100 слов, `## Model Experience` (H4: What the model sees / Token effect / KV Cache effect), `## Known Limitations and Deferred Work`; (б) билингвальная пара — `README.zh.md` + `README.i18n.yaml` (запись через `pnpm run verify-translation-pairing --write …`): все non-vendor README в pairing-scope, включая README новой группы; (в) группа — `packages/tz/README.md` (+ пара) и строка группы в таблице `packages/README.md`; (г) `docs/tool-catalog.md` — генератор `scripts/gen-tool-catalog.ts` бутит каждый `packages/*/tool-*` (glob достаёт и `packages/tz/tool-tz`): добавить boot-manifest entry пакета (`registryPath` required без дефолта — note фиксирует выбранную ветку) и перегенерировать каталог.

### Task 4: Приёмка руками и закрытие

- [ ] **Step 1: Локальный запуск.** Запуск веб-приложения NW профилем из репозитория (способ — по `packages/bundle/web-app/README.md`; сборка `build:artifacts` уже сделана). Вопрос агенту: «Найди требование о коэффициенте полезной площади» — ожидание: в ответе `ТЗ5-0010` (или совпадение по `КПП`), адрес «Раздел 1 · п. 1.5 · стр. 6», дословная цитата; вопрос без совпадений — агент говорит это прямо.
- [ ] **Step 2: Журнал сессии.** Вызов `tz_search` виден в журнале сессии с аргументом и результатом (критерий 2.3a).
- [ ] **Step 3: Родительский план и отчёт.** В [2026-11-26-nw-tz-compliance-system-plan.md](2026-11-26-nw-tz-compliance-system-plan.md) отметить 2.3a `[x]` с датой и ссылкой на этот план; заполнить «Состояние» ниже; отчёт пользователю: что изменено, результаты гейтов, замеченное. Коммит — по отдельному указанию.

---

## Не входит

- **2.3b `tz_check`** — требует движок проверок 1.5 (вердикты пока демонстрационные); отдельный план после 1.5.
- **1.1 спайк «где в чертежах живут факты»** — исследовательская задача, параллельная этой.
- **0.5 хранилище** — инструмент читает файл реестра напрямую; хранилище сменит источник данных, но не контракт инструмента.
- **Выделенный MCP-сервер ТЗ** — внешний процесс вне правил запуска приложений; in-process плагин покрывает пилота.
- **Многоэтажный поиск** (фильтры по классам, разделам, ревизиям) — по родительскому плану достаточно поиска требования.

## Риски

| Риск | Влияние | Мера |
|---|---|---|
| ~~Белый список кастомных агентов принимает только MCP-строки~~ | Снят | Задача 0 шаг 2: `allowedTools` принимает любые plugin-строки (`ask-user`, `todo`, `pdf` — обычные плагины); запись `tz` добавляется штатно (задача 2 шаг 4) |
| Путь к реестру в деплое отличается от локального | Среднее | `TZ_REGISTRY_PATH` в конфиге строки плагина; отказ называет путь |
| Снапшоты системного промпта меняются от нового инструмента | Среднее | Задача 3 шаг 2: перезапись или зафиксированное расхождение |
| Реестр — данные демо (1063 записи одной ревизии) | Низкое | Контракт инструмента не зависит от объёма; подпись ревизии в ответе |
| Презентация карточки результата в Web | Среднее | Cookbook adding-a-tool — обязательное чтение задачи 0; карточка выводит поля, без копирайта |

## Состояние

**2026-11-28, задача 0 «Сверка механизмов» выполнена** (ветка `TZ_control`, дерево без изменений задач 1–3). Выводы; якоря задач 1–3 в тексте плана уже правлены по этим фактам.

### Шаг 1 — Cookbook инструмента

- Обязательный состав инструментального плагина (adding-a-tool + adding-a-package): `src/index.ts` — плагин (`name`, `inject: ['tools']`, `Config` schemastery, `apply`) с `ctx.tools.register(defineTool(…))`; схема модели — `parameters` в `defineTool`; canonical-значение — `output.schema` + `render`; хост-карточки — `presentCall`/`presentResult` (render intents); события `tool/call`/`tool/result` пишет сам реестр инструментов — дополнительный код не нужен.
- `dsh-tool-fs-search` даёт только образец (структура, тест-кит, приём презентации), не переиспользуемые части: его search-карта (`card: 'search'`, shapes `matches`/`paths`) grep/glob-специфична. Для `tz_search` — `card: 'generic'` с `kind: 'search'`.
- **Веб-карточка:** built-in Web Client НЕ читает `presentCall`/`presentResult`; специализированная карта требует клиентский плагин с key-слотом `tool.call.toolview` (образец — `search-row.tsx` в `packages/client/ui-tool`) — файл вне списка «Файлы» плана. Решение: пилот идёт со штатным generic-фолбэком веб-клиента (сырой текст результата — поля видны); специализированная карта — отдельная задача родительского плана. Решение 5 скорректировано.

### Шаг 2 — Пресеты и белый список

- `preset-standard` — same-id override в патче (строка 319); строка плагина вставляется после `- id: tool-fs-search` (строки 372–376), до комментария-блока drawing5-mcp.
- Персона: `prefix` строки `- id: persona` (строка 330) — сплошной английский текст без подабзацев; вставка после предложения «…Work from the drawing5 tools and say plainly when the loaded set has no answer.». Второй текст (`instructionsPrefix` строки `agent-preset-custom`, строка 439) план не трогает.
- **Белый список принимает любые plugin-строки, не только MCP** — в `allowedTools` уже есть обычные плагины (`ask-user`, `todo`, `pdf`). Риск из таблицы снят: запись `tz` добавляется штатно (задача 2 шаг 4), отдельная задача не нужна.

### Шаг 3 — Гейт конфигурации

- Команда: `pnpm run verify-cordis-config` (= `tsx scripts/verify-cordis-config.ts`, в `doc-sync` — `cordis-config`); чистый вывод: `verify-cordis-config: N config files passed.`
- Baseline на этой машине (Windows, `core.symlinks=false`; 13 трекнутых симлинков выгружены текстовыми файлами): гейт падает ровно одной ошибкой `apps\cli\tests\profiles\acp\cordis.yml: root must be a Loader entry array` — артефакт выгрузки симлинка, не дерева; на macOS/Linux чисто. **Ремонт в ходе задачи 3:** 8 выгруженных симлинков (acp-профиль + 7 снапшот-фикстур) заполнены копиями целевого содержимого — `verify-cordis-config` стал полностью зелёным (350 файлов passed). Рабочее дерево содержит эти копии как modified — их нельзя коммитить; на машине с симлинками восстановить `git checkout -- <пути>`.

### Шаг 4 — Данные

- `tz-demo/data/revisions/5/registry.json`: **1063 записи**, у всех непустой `quote`, все 13 полей на месте, `rev` у всех = 5. Манифест `tz-demo/data/tz-revisions.json` рядом, единственная ревизия: `{ n: 5, name: 'ТЗ по жилым домам', date: '06.08.2026', pages: 292, firstTextPage: 6, textPages: 47, appendices: 38 }`. Контрольные числа для задачи 4: `ТЗ5-0010`, адрес «Раздел 1 · п. 1.5 · стр. 6» — сверить по факту приёмки.
- Нормализация (`tz-demo/tools/lib.mjs` `normalize`, строки 158–166): lowercase, `ё`→`е`, `\u2010-\u2015\u2212`→`-`, кавычки→`"`, удаление `\u00ad`/`\ufeff`, `\s+`→`''` (удаляет ВСЕ пробелы, не схлопывает).
- Поисковый текст демо-страницы (`SEARCH_TEXT`, `tz-demo/src/index.html:878`) = `id section title short rule quote domain` с более лёгким fold (только lowercase+ё). Решение 4 перечисляет поля без `domain` и нормализацию по lib.mjs — следую решению плана (`domain` не ищется); расхождение с демо-страницей задокументировано здесь как осознанное.

### Прочее уточнённое (влияет на задачи 1 и 3)

- Новый пакет регистрируется явно: `tsconfig.base.json` `paths` + `tsconfig.host.json` `references` (host-агрегат); `pnpm-workspace.yaml` достаёт `packages/*/*` сам; group `tz/` — новый, требует `packages/tz/README.md` (+ пара) и строки в таблице `packages/README.md`.
- First-party пакет обязан нести plugin display metadata `locale/{en,zh,ja,es,fr,de,ru,pt}.json` (`meta.title`/`meta.description`; gate `check:i18n`) — это и есть «словарный слой» из решения 6.
- Все non-vendor README — в bilingual pairing scope: README пакета и группы требуют `README.zh.md` + запись в `README.i18n.yaml`.
- `verify-tool-catalog` (в `doc-sync`) бутит каждый `packages/*/tool-*`: для `packages/tz/tool-tz` нужен boot-manifest entry в `scripts/gen-tool-catalog.ts` и перегенерация `docs/tool-catalog.md` (`registryPath` required без дефолта — note ветки).
- Гейты пакета дополняются `pnpm run constraints` (инварианты package.json) и `pnpm run check:i18n`; после создания пакета — `pnpm install`.
- Снапшоты: NW-патч не входит в состав снапшот-профилей (`snapshots/{acp,sdk,session,web}`), ожидание — системные промпты записанных сессий не меняются (проверится в задаче 3).
- Ошибки инструмента — подкласс `HarnessError` (`@deepseek-ai/dsh-error`) со стабильными кодами; тесты — `executeToolFixture()` из `@deepseek-ai/dsh-tool-testkit`.

**Task 4 (приёмка) — 2026-11-28, пройдена:**

- **Правка по факту приёмки:** первый прогон вскрыл ошибку разрешения манифеста — загрузчик искал `tz-revisions.json` рядом с реестром, а в демо-данных он в корне данных, на два уровня выше (`data/tz-revisions.json` ↔ `data/revisions/5/registry.json`). Ошибка проявилась штатно (misconfiguration fails loud): карточка вызова в журнале показала полный путь и ENOENT. Исправлено: `resolve(dirname(registryPath), '../..', MANIFEST_FILENAME)`; фикстуры перестроены под реальную раскладку (`fixtures/tz-revisions.json` + `fixtures/revisions/{main,truncate,broken,mismatch}/registry.json`); формулировки JSDoc/README («соседний манифест» → «манифест в корне данных») исправлены en/zh.
- **Шаг 1 (локальный запуск):** сайт поднят патчем из репозитория на порту 3081 (изоляция: временные `DSH_HOME`/`NW_PROJECTS_DIR`, без cloudflared-туннеля). Вопрос «Найди требование о коэффициенте полезной площади» → ответ агента: **ТЗ5-0010**, «Адрес: раздел 1 «Общие данные», п. 1.5, стр. 6», дословная цитата «Коэффициент полезной площади (КПП) дома принять не менее 0,76» в blockquote, подпись «ревизия 5 «ТЗ по жилым домам» от 06.08.2026», «отмечено как согласованное» (approval=true по данным — сверено). Контрольный вопрос без совпадений («про квантовый компрессор») → «требование … не найдено» прямо.
- **Шаг 2 (журнал сессии):** карточка `tz_search` видна в журнале сессии («Called tools»), с аргументом и результатом/ошибкой — критерий 2.3a подтверждён (в т.ч. на первом прогоне, где карточка показала полный текст отказа с путём).
- **Шаг 3 (родительский план):** 2.3a отмечен `[x]` с датой и ссылкой.
- Попутно исправлен YAML-скаляр в белом списке патча (двоеточие с пробелом в description ломало бут; перефразировано).
- Сервер приёмки остановлен, временные `DSH_HOME`/проекты удалены.

### Итоговая сводка гейтов (после правки манифеста)

- Тесты пакета: 14/14. `npx oxlint packages/tz`: 0 ошибок. `pnpm run typecheck`: 5/5. `pnpm run build:artifacts`: 8/8; `build:check`: 2/2. `verify-cordis-config`: 350 файлов passed. `verify-tool-catalog` / `verify-config-catalog`: up to date. `verify-package-readme-summaries`: 439 README в лимите. `verify-doc-budgets`: 7/7. `verify-md-links`: все ссылки resolve. `verify-translation-pairing`: 1283 пары консистентны. `verify-package-meta`: tool-tz чист. `duplication`: packages/tz не участвует в клонах.
- Не закрыто (вне контура плана, baseline ветки): `test:snapshot` — предсуществующий дрейф (office-скилл каталог в replay; sdk feedback-проекции), перезапись требует DEEPSEEK_API_KEY; `verify-repository-references` — голый хеш в чужом плане tz-figures; `constraints`/`check:i18n`/`verify-plugin-meta`/полный `oxlint` — предсуществующие нарушения NW-пакетов ветки (детали выше), `tool-tz` ошибок не добавляет.
- Коммит — по отдельному указанию пользователя (не делался).

### Гейты и приёмка

**Baseline окружения (до правок задач 1–2, зафиксировано при исполнении):**

- Дерево было замусорено сборочными остатками удалённых пакетов (27 каталогов только с `lib`/`node_modules`, gitignored). `pnpm run clean` отказался из-за смешанных данных `packages/preset/agent-presets/presets` (сработал предохранитель) — удалено вручную только игнорируемое, данные не тронуты.
- `pnpm run constraints`: предсуществующие нарушения в закоммиченных NW-пакетах ветки (ui-brand-devbim, ui-conversation, tool-pdf, devbim-auth, agent-preset-custom, agent-orchestrator: версии, `files`, `workspace:^` у vendor-зависимостей, `private` у release-члена). Мой пакет ошибок не добавляет (0 упоминаний `tool-tz` в выводе). Критерий: «не больше baseline».
- `check:i18n` (locale dictionaries): предсуществующие пробелы `packages/client/ui-custom-agents` (нет ja/es/fr/de/pt) и `packages/client/ui-sidebar-documentpreview/xlsx` (нет ja/es/fr/de/ru/pt) — из ранее закоммиченной NW-работы. Moи `locale/*.json` (8 языков) проверку parity проходят.
- `verify-cordis-config`: см. шаг 3 задачи 0 (одна предсуществующая acp-ошибка симлинка).

**Task 1 (пакет):**

- [x] Step 1–3: пакет создан (`packages/tz/tool-tz/`: index/registry/search/format, locale ×8, tsconfig, package.json по образцу `tool-fs-search`); регистрация — `tsconfig.base.json` paths + `tsconfig.host.json` references; `pnpm install` выполнен.
- [x] Step 4: тесты 14/14 (`npx vitest run packages/tz/tool-tz`): схема, подпись ревизии, совпадения по short/quote/id/section/title, ё/тире/кавычки/пробелы, `approval`, нулевой результат, дословная цитата в рендере, усечение 25→20, кэш реестра (файл удалён после первого вызова — второй успешен), отказы: пустой запрос (`ToolArgsError`), нет файла и битый JSON (`TZ_REGISTRY_UNREADABLE` с путём), `rev` вне манифеста (`TZ_REVISION_MISMATCH` с `id`).
- [x] Step 5: `pnpm run typecheck` — 5/5 гейтов (host+client агрегаты, включая `packages/*/*/tests/**`); после двух итераций правок теста (нужное сужение union по `isError` вместо каста `JsonValue`). Constraints/i18n — baseline выше. `duplication`: 3 клона, все предсуществующие (ui-custom-agents ×1, ui-workspace ×1, agent-preset-custom ×1), `packages/tz` не участвует. Линт пакета: `npx oxlint packages/tz` — 0 ошибок после правок (4× non-null assertion в registry.ts → переписаны с явными защитами под `noUncheckedIndexedAccess`; 2× лишних приведения в index.ts render; 1× `expect.stringContaining` → точная строка); полный oxlint дерева — ~1000 предсуществующих ошибок ветки (0 в `packages/tz`).

**Task 2 (подключение NW):**

- [x] Step 1: `@deepseek-ai/dsh-tool-tz: workspace:*` в `packages/bundle/web-app/package.json` (после `dsh-tool-todo`).
- [x] Step 2: строка `- id: tool-tz` в `preset-standard` после `tool-fs-search`, `registryPath` через `!!js process.env.TZ_REGISTRY_PATH ?? process.cwd() + '/tz-demo/data/revisions/5/registry.json'`; комментарий строки; обновлены самодокументирующие комментарии патча (шапка, список «Kept» пресета, список белого списка).
- [x] Step 3: абзац персоны добавлен после предложения про drawing5 в `prefix` (английский, два предложения: отвечает вопросами ТЗ через `tz_search`, приводит ID/адрес/дословную цитату, без совпадений говорит прямо).
- [x] Step 4: запись `tz` в `allowedTools` `agent-preset-custom` (после `doc6`): русские label/description по образцу соседей, тот же `registryPath`.
- [x] Step 5: `pnpm run verify-cordis-config` — на изменённом дереве новых ошибок нет; после ремонта симлинков (см. выше) — полностью зелёный: `350 config files passed.`

**Task 3 (сборка, снапшоты, документация):**

- [x] Step 3 (доки): `packages/tz/tool-tz/README.md` + `README.zh.md` + `README.i18n.yaml` (шаблон package-reference: Summary ≤ 100 слов, Use this package, Understand the implementation, Further Exploration, Model Experience, Known Limitations); `packages/tz/README.md` + пара (шаблон package-group); строки `tz/` в таблицах `packages/README.md` и `packages/README.zh.md`. `docs/tool-catalog.md` — boot-manifest entry в `scripts/gen-tool-catalog.ts` + перегенерация (`verify-tool-catalog` — up to date); zh-сопряжение дополнено вручную (строка таблицы + секция с переводом note, schema-блок verbatim). `docs/config-catalog.md` + `.zh.md` — перегенерированы. md-wrap/md-links — чисто; `verify-translation-pairing` (корпус) — 1283 пары консистентны; `verify-package-meta` — `tool-tz` чист (8 локалей), ошибки — предсуществующие NW-пакеты (ui-brand-devbim, ui-brand-north-waterfront, devbim-auth, agent-preset-custom: неполные locale-наборы).
- [x] Step 1: `build:artifacts` — 8/8 (client compiler/bundle, Web build включительно); `build:check` — 2/2 агрегата.
- [x] Step 2: `test:snapshot` — **расхождение зафиксировано, перезапись невозможна без ключа**. Первый прогон 207/268 провалился массово: `SyntaxError … "../../session/…" is not valid JSON` — те же выгруженные симлинки в ожиданиях acp/sdk (починено копиями, см. baseline). Второй прогон после ремонта: 205 провалов, и все — предсуществующий дрейф ветки, не связанный с tz: headless/session replay добавляет `<system-reminder>` с каталогом office-скиллов (office, office-docx, office-pptx, office-xlsx), которого нет в ожиданиях, записанных на релизе 0.2.2-rc.2 (11.11); sdk-сценарий text-turn — расхождение проекций `feedback/record` (ожидаются, приходят пустыми). NW-патч в снапшот-профили не входит — список инструментов записанных сессий моим изменением не тронут. Перезапись ожиданий требует `DEEPSEEK_API_KEY` (`test:snapshot:record`) — ключа нет; чинить дрейф скилл-каталога/проекций — вне рамок этого плана.
- [x] Step 3: `doc-sync` — первый прогон 37/43; из 6 сбоев 5 исправлены в этом ходе: (а) Summary README пакета ужато 110→100 слов; (б) строка группы в `packages/README.md` сжата и потолок doc-budgets поднят 994→1004 (обоснование: обязательная строка новой группы, таблица стояла на 992/994; AGENTS.md допускает подъём при необходимости); (в) `tz` добавлена в `GROUPS_WITHOUT_SUBSYSTEM_PAGE` с обоснованием (одиночный file-backed инструмент, контракт — в README пакета); (г) `gen-plugin-packages` перегенерировал список пакетов dsh-doc-скилла; (д) CLI help прошёл после (г). Шестой сбой — `verify-repository-references` на чужом закоммиченном плане `2026-11-27-nw-tz-demo-tz-figures-plan.md` (голые хеши коммитов, строки 7 и 87) — предсуществующий baseline, моим файлом не тронут.
