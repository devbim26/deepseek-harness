# Демо TZ control — задания агента на сервере — план реализации

> **Проект:** [2026-12-01-nw-tz-demo-server-jobs-design.md](2026-12-01-nw-tz-demo-server-jobs-design.md). Исполнено 01.12.2026.

## Файлы

| Файл | Изменение |
|---|---|
| `tz-demo/tools/serve.mjs` | задания агента: реестр, фоновый исполнитель, `POST/GET /api/nw/jobs`; снят прокси `POST/GET /api/nw/runs` |
| `tz-demo/src/index.html` | запуск и опрос через задания, восстановление после загрузки, настоящий пакетный прогон, вердикты агента в прогонах |
| `tz-demo/TZ-control.html` | пересборка `node tz-demo/tools/build.mjs` |
| `tz-demo/tools/test/jobs.test.mjs` | новый: задания на подставном сайте NW |
| `tz-demo/tools/test/nw-proxy.test.mjs` | снятие тестов `/api/nw/runs`, тон прокси |
| `$SCRATCH/check-jobs.mjs` | приёмка страницы безголовым Chrome (`$SCRATCH` — `%TEMP%\nw-tz-jobs`) |

## Порядок

1. **Сервер: задания.** Реестр и исполнитель в `createDemoServer`; параметры `jobSlots`/`jobPollMs`/`jobTimeoutMs`/`jobHistory`; маршруты до `nwRoutes`; снятие `/runs`.
2. **Тесты сервера.** `jobs.test.mjs` по таблице приёмки проекта; обновление `nw-proxy.test.mjs`.
3. **Страница: задания.** `realRuns` с `jobId` и фазой `queued`; `startRealRun` на `POST /api/nw/jobs`; общий цикл опроса; `loadRealRuns` при загрузке; снятие `pollRealRun` и `retry-run`.
4. **Страница: пакетный прогон.** `startRun` создаёт задания; `runOutcome`; живой прогресс, вкладки, список, сводка, журнал, дашборд на вердиктах агента; снятие имитации `pkgProof`/`agentAnswer`; чипы `partial`/`error`/`done`.
5. **Сборка и проверка.** `node tz-demo/tools/build.mjs`; `node --test tz-demo/tools/test/*.test.mjs`; приёмка `check-jobs.mjs`.

## Проверки

- Тесты демо: `node --test tz-demo/tools/test/*.test.mjs` — прежние и новые зелёные.
- Приёмка страницы: `$SCRATCH/check-jobs.mjs` — 0 нарушений, `window.__demoErrors` пуст, файлы репозитория после прогона не изменены.
- Ручной дым: `node tz-demo/tools/serve.mjs` — единичная проверка, перезагрузка страницы при идущей проверке, пакетный прогон.
