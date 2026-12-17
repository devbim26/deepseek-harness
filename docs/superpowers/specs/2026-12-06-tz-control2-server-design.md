# Дизайн: сервер демо «TZ control 2» (tz-control2.dev-bim.com)

Дата: 2026-12-06. Ветка: tz-structured-document (воркер `.worktrees/tz-structured-document`).

## Цель

Публичный сервер новых демо-страниц по аналогу со старым сервером «TZ control» (nw-tz.dev-bim.com): надзорник + статик-сервер + туннель Cloudflare + замок по паролю. Корень — `TZ-structured.html`, `/TZ-uploads.html` раздаётся, `/TZ-control.html` редиректит на корень. Старое демо (nw-tz, порт 8765, главный чекаут на ветке TZ_control) не меняется и может работать одновременно с новым.

## Архитектура

Копия существующей схемы с новыми дефолтами:

- `tz-demo/tools/serve.mjs` — статик-сервер `127.0.0.1:8766`, корень `TZ-structured.html`. API-маршруты без изменений: `/api/agent-tasks…` (файл задач `data/agent-tasks.md`), `/api/nw…` (прокси сайта NW и очередь заданий проверки), `/api/agent-settings`, `/api/restart`. Публичный хост `tz-control2.dev-bim.com` закрыт паролем (`/login`, cookie-сессия); петля без замка. Пароль — общий `TZ_DEMO_PASSWORD` из `.env`.
- `tz-demo/tools/supervise.mjs` — надзорник: поднимает сервер, открывает браузер по готовности, по флагу перезапуска пересобирает страницы `build.mjs` и перезапускает туннель через корневой `tunnel.mjs run tz-control2 --force`.
- `TZ.bat` (корень воркер-копии) — лаунчер окна: сборка при отсутствии страниц, чтение пароля из `.env`, запуск надзорника.
- Туннель Cloudflare `tz-control2`: ingress `tz-control2.dev-bim.com` → `http://127.0.0.1:8766`, catch-all `http_status:404`. Конфиг `~/.cloudflared/config-tz-control2.yml`; репозиторная копия `tz-demo/deploy/config-tz-control2.yml` без credentials.

## Изменения по файлам

1. `tz-demo/tools/serve.mjs` — дефолт порта 8765 → 8766; `PUBLIC_HOST` nw-tz.dev-bim.com → tz-control2.dev-bim.com; `INDEX` → `TZ-structured.html`; путь `/TZ-control.html` → редирект 303 на `/` (страница не раздаётся). Шапка файла — под новые дефолты.
2. `tz-demo/tools/supervise.mjs` — `PUBLIC_HOST` → tz-control2.dev-bim.com, имя туннеля nw-tz → tz-control2 (все строки и сообщения), порт 8766.
3. `tz-demo/deploy/config-tz-control2.yml` — новый файл по шаблону config-nw-tz.yml с UUID нового туннеля; config-nw-tz.yml не трогаем.
4. `TZ.bat` — title и rem-шапка под «TZ control 2»; логика не меняется.
5. `tz-demo/tools/test/restart.test.mjs`, `tz-demo/tools/test/public-access.test.mjs` — дефолты хоста/порта/корня под новые; поведение тестов не меняется.

## Одноразовая настройка Cloudflare (одобрено пользователем 2026-12-06)

```sh
cloudflared tunnel create tz-control2                     # → UUID, credentials JSON в ~/.cloudflared
cloudflared tunnel route dns tz-control2 tz-control2.dev-bim.com
```

Затем живой `~/.cloudflared/config-tz-control2.yml` по репозиторной копии (credentials не коммитим).

## Обработка ошибок

Как в старом сервере: без `TZ_DEMO_PASSWORD` публичный хост отвечает отказом с предупреждением в консоль; петля работает. Повторный запуск при занятом порте 8766 — окно-дубликат сообщает и самозакрывается. Туннель без origin не стартует (правило tunnel.mjs): 502 исключён ожиданием готовности порта.

## Проверка

1. `node --test tz-demo/tools/test/` (или существующий агрегат тестов демо) — зелёное.
2. `node tz-demo/tools/build.mjs` — собирает все три страницы.
3. Запуск `TZ.bat` в воркер-копии: `http://127.0.0.1:8766/` отдаёт structured, `/TZ-uploads.html` — uploads, `/TZ-control.html` → 303 на `/`; `https://tz-control2.dev-bim.com/` — замок `/login`, вход общим паролем.
4. Кнопка «Перезапустить демо» — надзорник пересобирает и поднимает сервер и туннель снова.

## Не в scope

Старое демо nw-tz и его файлы в главном чекауте; новые API-маршруты (страницы используют существующие); содержимое страниц structured/uploads.
