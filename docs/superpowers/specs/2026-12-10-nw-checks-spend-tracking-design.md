# Учёт расходов по каждой проверке на north-waterfront.dev-bim.com

Дата: 2026-12-10. Статус: утверждено пользователем (дизайн).

## Задача

Для панели «Автоматизированные проверки» клиентского сайта NW считать расход
(токены и деньги) по каждой проверке прогона и складывать результат в
машиночитаемый JSON — манифест прогона `run-*.json`.

## Контекст и исходные факты

- Проверки выполняет плагин `dsh-plugin-checks` (исходники:
  `проект SOFT_2/normy_dsh_skills/plugin/dsh-plugin-checks`, поставка — tgz в
  профиль `~/.dsh-north-waterfront/profiles/web`, текущая версия 0.4.2).
- Прогон — последовательность шагов; один шаг = один агент = одна «проверка».
  Манифесты: `%USERPROFILE%\north-waterfront\checks\runs\run-*.json`,
  в каждом шаге уже записан `sessionId`.
- Сессия шага лежит в `<DSH_HOME>/sessions/<кодированный cwd шага>/session-<id>/session.v4.jsonl.zstd`;
  события `assistant/message` несут `data.usage {inputTokens, outputTokens,
  cacheReadTokens}` и `message.source {provider, model}`. Проверено на
  реальном прогоне `run-mwthb2eg-f7def96a`: 9 вызовов,
  `openrouter/anthropic/claude-sonnet-5.5`.
- Хук в коде: `runner.js → runStep()` — после `step.finishedAt` и
  `store.save(run)`; учёт должен срабатывать и для упавших шагов (они тоже
  сожгли токены), поэтому вызов — в `finally` вокруг тела шага.
- Конфиг плагина объявляется в `cordis.patch.yml` (`config:` рядом с
  `rootEnv`, `reportsRootEnv`, `botTokenEnv`).

## Архитектура

Новый модуль плагина `spend.js` (источник `src/spend.ts`, сборка tsc+tsdown,
как остальные модули) с тремя функциями:

1. `readSessionUsage(dshHome, sessionId)` — находит лог сканом
   `sessions/*/` по имени каталога `session-<id>` (без зависимости от схемы
   кодирования cwd), декодирует zstd встроенным `node:zlib` (Node ≥ 24,
   внешних зависимостей нет), суммирует usage по всем событиям
   `assistant/message`, собирает множество моделей. Возвращает
   `{ llmCalls, inputTokens, outputTokens, cacheReadTokens, models[] }`.
2. `priceUsage(usage, pricing)` — считает деньги по прайс-таблице; модель без
   цены → `costUsd: null`, `pricingStatus: "unpriced"`. При нескольких моделях
   в шаге сумма считается по каждой, статус `priced` только если оценены все.
3. `attachSpend(store, run)` — обновляет манифест: `step.usage`, `step.cost`
   для каждого шага с `sessionId`, затем `run.totals`.

Раннер (`runner.js`) вызывает `attachSpend` для шага в `finally` вокруг тела
`runStep` (после `store.save`), а после завершения прогона — пересчёт
`run.totals`. CLI `spend.mjs` (добавляется в `files` пакета) проходит по всем
`runs/*.json` и дозаписывает учёт задним числом; им наполняем существующие
манифесты. Запуск: `node node_modules/dsh-plugin-checks/spend.mjs` из папки
профиля (читает `DSH_HOME` и `NW_CHECKS_DIR` из окружения, как плагин).

DSH_HOME плагин получает из окружения процесса (`DSH_HOME`, фолбэк `~/.dsh`) —
в деплое сайта это `~/.dsh-north-waterfront`.

## Формат данных в манифесте прогона

Поля опциональные: старые манифесты без них остаются валидными.

```json
{
  "id": "run-mwthb2eg-f7def96a",
  "steps": [{
    "agentId": "custom/agent-6",
    "sessionId": "session-f0502800-…",
    "usage": {"llmCalls": 9, "inputTokens": 32796, "outputTokens": 9396, "cacheReadTokens": 0},
    "cost": {"usd": 0.2398, "currency": "USD", "models": ["openrouter/anthropic/claude-sonnet-5.5"], "pricingStatus": "priced"}
  }],
  "totals": {
    "usage": {"llmCalls": 9, "inputTokens": 32796, "outputTokens": 9396, "cacheReadTokens": 0},
    "costUsd": 0.2398,
    "unpricedSteps": 0
  }
}
```

`pricingStatus`: `priced` | `unpriced` | `no-usage` (лог не найден/пуст).

## Прайс-таблица

Поле `pricing` в конфиге плагина в `cordis.patch.yml` (никаких зашитых цен):

```yaml
- insert:
    - id: checks
      name: 'dsh-plugin-checks'
      config:
        pricing:
          openrouter/anthropic/claude-sonnet-5.5: { input: 3.0, output: 15.0, cacheRead: 0.3 }
          openrouter/deepseek/deepseek-chat-v3.2: { input: 0.28, output: 0.42, cacheRead: 0.028 }
```

Цены в $/1M токенов, валюта USD. Подписочные планы (Z.AI, Kimi coding) в
таблицу не входят → их шаги получают `unpriced` с токенами.

## Обработка ошибок

Учёт — следящая фича, никогда не роняет прогон: отсутствующий/битый лог,
нет прав, неизвестная модель → `pricingStatus: "no-usage"`/`"unpriced"` и
warning в журнал плагина; проверка и доставка отчёта идут дальше.
`attachSpend` не бросает исключений наружу.

## Тесты

- Юнит-тесты `readSessionUsage`/`priceUsage` на записанном фрагменте лога
  (fixture `.jsonl.zstd`, создаётся тестом через тот же `node:zlib`):
  суммирование по вызовам, несколько моделей в шаге, модель без цены,
  битый файл, отсутствующая сессия.
- Тест раннера: settle шага (в т.ч. упавшего) → манифест содержит
  `usage`/`cost`; `run.totals` сходится с суммой шагов.
- Тест CLI: прогон по фиктивному `runs/` дозаписывает старые манифесты,
  не трогая шаги без `sessionId`.

## Выкатка

1. Версия плагина 0.4.2 → 0.4.3, `npm pack`.
2. Переустановка tgz в `~/.dsh-north-waterfront/profiles/web` (pnpm install
   по `file:` пути), добавление `pricing` в `cordis.patch.yml` профиля.
3. CLI-прогон по существующим манифестам (110 шт. на момент спеки).
4. Перезапуск сайта (`dsh-web-north-waterfront.cmd`).

## Не входит (YAGNI)

- Отображение стоимости в веб-интерфейсе и PDF-протоколах (отдельная задача;
  пользователь выбрал JSON).
- Автозагрузка цен из OpenRouter API — таблица ведётся вручную.
- Учёт других деплоев (drawing5, smeta) — при желании тот же CLI применим,
  но не настраивается сейчас.
