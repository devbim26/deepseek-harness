# Добавление расхода в веб-интерфейс панели «Автоматизированные проверки»

Дата: 2026-12-10. Продолжение задачи учёта расходов NW.

## Что уже сделано в предыдущей сессии

- `dsh-plugin-checks@0.4.3` считает `usage`/`cost` по шагу и `run.totals`.
- Бэкфилл 110 манифестов выполнен; 95 прогонов имеют `totals.costUsd`.
- Сайт `north-waterfront.dev-bim.com` запущен на порту 3081.
- В `src/client/page.tsx` начато изменение: добавлены `RunTotals` в `types.ts`, helper `spendLabel`, и строка под заголовком `RunCard`.
- Плагин пересобран (`npm run build`), tarball `dsh-plugin-checks-0.4.3.tgz` обновлён.
- Переустановка в профиль `~/.dsh-north-waterfront/profiles/web` была прервана пользователем.

## Что осталось сделать

1. **Переустановить плагин в профиль сайта.**
   ```bash
   cd ~/.dsh-north-waterfront/profiles/web
   pnpm install
   ```
   Проверить: `node_modules/dsh-plugin-checks/package.json` → `"version": "0.4.3"`, `lib/client.js` содержит строку `spendLabel`.

2. **Перезапустить сайт** (если он ещё запущен — сначала `./dsh-web-north-waterfront.cmd stop`, затем `start`).
   ```bash
   cd "C:/Users/Lenovo/Desktop/проект SOFT_2/Models FIN/Harness"
   ./dsh-web-north-waterfront.cmd restart
   ```
   Проверка: `curl -s http://127.0.0.1:3081/plugins/checks/api/config` возвращает JSON.

3. **Проверить отображение в браузере.**
   - Открыть https://north-waterfront.dev-bim.com (или http://127.0.0.1:3081).
   - Войти, открыть панель «Автоматизированные проверки».
   - В карточке каждого прогона с `totals` должна быть строка вида:
     `Расход: $1,13 · 2 000 in / 100 out · 12 вызовов`.
   - Если `costUsd === null` — строка `Расход: 2 000 in / 100 out · 12 вызовов · цены не заданы`.

4. **Доработки по вкусу (опционально).**
   - Добавить CSS-класс для строки расхода, чтобы визуально отделить от мета-информации.
   - Показывать расход по каждому шагу, а не только итог прогона.
   - Добавить tooltip с разбивкой по моделям (`step.cost.models`).

## Проверки

- Тесты плагина: `cd .../dsh-plugin-checks && npm test` — должны быть 37/37 PASS.
- Сборка: `npm run build` — без ошибок.
- Сайт отвечает, UI отображает расход.

## Файлы, затронутые в предыдущей сессии

- `plugin/dsh-plugin-checks/src/client/page.tsx` (добавлен `spendLabel` и строка в `RunCard`).
- `plugin/dsh-plugin-checks/src/client/types.ts` (добавлен `RunTotals`).
- `plugin/dsh-plugin-checks/lib/client.js` (собранный бандл) — перегенерирован.
- `plugin/dsh-plugin-checks/dsh-plugin-checks-0.4.3.tgz` — пересобран.

## Итог

2026-12-10 выполнено. Плагин 0.4.3 переустановлен в профиль `web`: pnpm не
перечитывал изменённый `file:`-tarball, поэтому удалены
`node_modules/dsh-plugin-checks` и `pnpm-lock.yaml` перед `pnpm install`.
Сайт перезапущен, API отдаёт `totals` у 41 прогона из 50 (у всех есть
`costUsd`), в журнале 41 строка вида
`Расход: $0,8304 · 34 in / 4 570 out · 17 вызовов`. README плагина дополнен
описанием строки расхода.

## Примечание

Если после переустановки профиля сайт не подхватывает новый бандл, проверьте, что
`pnpm install` перезаписал `node_modules/dsh-plugin-checks/lib/client.js` (дата
изменения должна совпадать со временем `npm run build`). При необходимости
очистить кэш DSH (`~/.dsh-north-waterfront/cache`) и перезапустить сайт.
