# Сервер демо «TZ control 2» (tz-control2.dev-bim.com) — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Поднять в воркер-копии (ветка tz-structured-document) сервер новых демо-страниц по аналогу со старым «TZ control»: корень `TZ-structured.html`, публичный адрес https://tz-control2.dev-bim.com через туннель Cloudflare, замок общим паролем.

**Architecture:** Копия существующей схемы `serve.mjs` (статик-сервер 127.0.0.1:8766 + API + замок /login) + `supervise.mjs` (надзор, пересборка, рестарт туннеля через корневой `tunnel.mjs`) + named-туннель `tz-control2` → 127.0.0.1:8766. Старое демо nw-tz:8765 в главном чекауте не меняется; оба могут работать одновременно.

**Tech Stack:** Node.js ESM (.mjs), встроенный `node --test`, cloudflared (named tunnel), Windows .bat-лаунчер.

**Спек:** [2026-12-06-tz-control2-server-design.md](../specs/2026-12-06-tz-control2-server-design.md)

## Global Constraints

- Работа идёт в воркер-копии `.worktrees/tz-structured-document`, ветка `tz-structured-document`; все пути ниже относительны её корню.
- ESM (`"type": "module"`); локальные импорты с расширением `.mjs`.
- Комментарии и сообщения — по-русски, в стиле существующих файлов.
- Credentials туннеля (`<UUID>.json` в `~/.cloudflared`) в репозиторий не переносить; коммитим только yml-копию без секретов.
- Имя туннеля — только строчные буквы/цифры/дефис (правило `tunnel.mjs`): `tz-control2`.
- Пароль публичного замка — общий `TZ_DEMO_PASSWORD` из `.env` (новую переменную не заводим).
- Файлы завершаются ровно одной пустой строкой (`git diff --cached --check`).
- Тесты демо запускаются `node --test tz-demo/tools/test/*.test.mjs` и в гейты репозитория не входят.

---

### Task 1: Туннель Cloudflare tz-control2 и конфиг деплоя

**Files:**
- Create: `C:\Users\Lenovo\.cloudflared\config-tz-control2.yml` (живой, вне репозитория)
- Create: `tz-demo/deploy/config-tz-control2.yml` (репозиторная копия)
- Не трогать: `tz-demo/deploy/config-nw-tz.yml`, `tunnel.mjs`

**Interfaces:**
- Consumes: `tunnel.mjs run <имя> [--force]` читает `%USERPROFILE%\.cloudflared\config-<имя>.yml` и ждёт origin-порт из ingress перед запуском cloudflared.
- Produces: туннель `tz-control2` (UUID из вывода create) и DNS-маршрут `tz-control2.dev-bim.com`; Task 3 передаёт это имя в `tunnel.mjs`.

- [ ] **Step 1: Создать named-туннель**

Run: `cloudflared tunnel create tz-control2`
Expected: строка вида `Created tunnel tz-control2 with id <UUID>`; файл `C:\Users\Lenovo\.cloudflared\<UUID>.json` появился. Записать `<UUID>` — он нужен в Steps 3–4.

- [ ] **Step 2: Подключить DNS-маршрут**

Run: `cloudflared tunnel route dns tz-control2 tz-control2.dev-bim.com`
Expected: успешное сообщение о создании CNAME `tz-control2.dev-bim.com → <UUID>.cfargotunnel.com`.

- [ ] **Step 3: Живой конфиг `C:\Users\Lenovo\.cloudflared\config-tz-control2.yml`**

Создать файл (подставить `<UUID>` из Step 1):

```yaml
tunnel: <UUID>
credentials-file: C:\Users\Lenovo\.cloudflared\<UUID>.json

ingress:
  - hostname: tz-control2.dev-bim.com
    # 127.0.0.1, не localhost: сервер демо биндит только петлю, а cloudflared иначе
    # пробует IPv6 ::1, где никто не слушает
    service: http://127.0.0.1:8766
    originRequest:
      noTLSVerify: true
      disableChunkedEncoding: false
      http2Origin: false
  # catch-all — иначе cloudflared откажется стартовать
  - service: http_status:404
```

Проверка: `node tunnel.mjs status` не должен упасть при разборе конфига (коннектор ещё не запущен — это нормально; сервер тоже ещё не поднят).

- [ ] **Step 4: Репозиторная копия `tz-demo/deploy/config-tz-control2.yml`**

Создать файл (подставить `<UUID>`; шапка повторяет стиль config-nw-tz.yml):

```yaml
# Cloudflare named tunnel — tz-control2
# Публичный доступ к демо «TZ control 2»: https://tz-control2.dev-bim.com → локальный сервер демо :8766
# (воркер-копия ветки tz-structured-document, TZ.bat; вход — страница с паролем TZ_DEMO_PASSWORD
#  из .env, замок /login в tz-demo/tools/serve.mjs)
#
# Это копия для воспроизводимости; живая — C:\Users\<user>\.cloudflared\config-tz-control2.yml
# (там же лежат credentials <UUID>.json — их в репозиторий не переносить).
#
# НАСТРОЙКА (выполнено один раз, 2026-12-06):
#   cloudflared tunnel login                      # → cert.pem (зона dev-bim.com)
#   cloudflared tunnel create tz-control2         # → UUID <UUID>
#   cloudflared tunnel route dns tz-control2 tz-control2.dev-bim.com
#   CNAME проверена: tz-control2.dev-bim.com → <UUID>.cfargotunnel.com
#
# ЗАПУСК:
#   cloudflared.exe tunnel --config config-tz-control2.yml run tz-control2

tunnel: <UUID>
credentials-file: C:\Users\Lenovo\.cloudflared\<UUID>.json

ingress:
  - hostname: tz-control2.dev-bim.com
    # 127.0.0.1, не localhost: сервер демо биндит только петлю, а cloudflared иначе
    # пробует IPv6 ::1, где никто не слушает
    service: http://127.0.0.1:8766
    originRequest:
      noTLSVerify: true
      disableChunkedEncoding: false
      http2Origin: false
  # catch-all — иначе cloudflared откажется стартовать
  - service: http_status:404
```

- [ ] **Step 5: Commit**

```bash
git add tz-demo/deploy/config-tz-control2.yml
git commit -m "feat(tz-demo): конфиг туннеля tz-control2 для демо TZ control 2"
```

---

### Task 2: serve.mjs — корень structured, порт 8766, хост tz-control2, редирект старой страницы

**Files:**
- Modify: `tz-demo/tools/serve.mjs` (шапка строки 11, 13–15; константы строки 28, 30, 51; обработчик перед статикой, ~строка 740)
- Test: `tz-demo/tools/test/public-access.test.mjs` (константа `PUBLIC` строка 9 + новый тест)
- Test: `tz-demo/tools/test/restart.test.mjs` (константа `PUBLIC` строка 9)

**Interfaces:**
- Consumes: `createDemoServer(...)` экспортируется из serve.mjs; модульный `INDEX` — файл корня; модульный `PUBLIC_HOST` используется в `isPublicHost` и `assertSameHost`.
- Produces: корень `/` отдаёт `tz-demo/TZ-structured.html`; `/TZ-control.html` → 303 `/`; `/TZ-uploads.html` раздаётся как обычный файл; дефолты `PORT=8766`, `PUBLIC_HOST=tz-control2.dev-bim.com` — их использует supervise.mjs (Task 3) и TZ.bat (Task 4).

- [ ] **Step 1: Обновить константы хоста в существующих тестах и добавить failing-тест**

В `tz-demo/tools/test/public-access.test.mjs` заменить строку 9:

```js
const PUBLIC = 'tz-control2.dev-bim.com';
```

В `tz-demo/tools/test/restart.test.mjs` заменить строку 7:

```js
const PUBLIC = 'tz-control2.dev-bim.com';
```

В конец `tz-demo/tools/test/public-access.test.mjs` добавить:

```js
test('корень — страница structured, uploads раздаётся, адрес старой страницы ведёт на корень', async (t) => {
  const { base } = await startDemo(t);
  const root = await fetch(`${base}/`);
  assert.equal(root.status, 200);
  const rootText = await root.text();
  assert.match(rootText, /Структурированное ТЗ/, 'корень отдаёт собранную TZ-structured.html');
  const uploads = await fetch(`${base}/TZ-uploads.html`);
  assert.equal(uploads.status, 200);
  const old = await raw(base, { path: '/TZ-control.html' });
  assert.equal(old.status, 303);
  assert.equal(old.headers.location, '/');
});
```

- [ ] **Step 2: Показать, что новый тест падает**

Run: `node --test tz-demo/tools/test/public-access.test.mjs tz-demo/tools/test/restart.test.mjs`
Expected: FAIL нового теста — корень сейчас `TZ-control.html` (title «NW · TZ control — демо», нет строки «Структурированное ТЗ»), а `/TZ-control.html` отвечает 200 вместо 303. Падения по константе `PUBLIC` возможны до правки serve.mjs — это ожидаемо.

- [ ] **Step 3: Правки serve.mjs**

Шапка, строка 11 — заменить:

```js
// пересобирает страницу, перезапускает туннель tz-control2 и поднимает сервер снова.
```

Шапка, строки 13–15 — заменить блок:

```js
// Под публичным именем хоста (TZ_DEMO_PUBLIC_HOST, по умолчанию tz-control2.dev-bim.com — вход через
// туннель Cloudflare) вся страница закрыта паролем: путь /login, пароль берётся из окружения
// (TZ_DEMO_PASSWORD, TZ.bat читает его из .env); петля работает без замка.
```

Строка 28 — заменить:

```js
const PORT = Number(process.env.PORT ?? 8766);
```

Строка 30 — заменить:

```js
const INDEX = resolve(DEMO, 'TZ-structured.html');
```

Комментарий перед `PUBLIC_HOST` (~строки 48–50) и строка 51 — заменить блок:

```js
// Публичное имя хоста демо (туннель tz-control2.dev-bim.com → этот порт) и пароль входа под ним.
// Пароль задаётся в окружении (TZ.bat читает его из .env): пустой — публичный хост отвечает
// отказом с подсказкой, петля работает без замка.
const PUBLIC_HOST = (process.env.TZ_DEMO_PUBLIC_HOST ?? 'tz-control2.dev-bim.com').toLowerCase();
```

В обработчике `createServer` (~строка 740) вставить редирект непосредственно перед строкой `const target = pathname === '/' ? INDEX : resolve(DEMO, \`.${pathname}\`);`:

```js
    // Страница старого демо на этом сервере не раздаётся: её адрес ведёт на корень (structured).
    if (pathname === '/TZ-control.html') {
      res.writeHead(303, { 'cache-control': 'no-store', location: '/', 'referrer-policy': 'no-referrer' }).end();
      return;
    }
```

- [ ] **Step 4: Прогнать тесты — зелёное**

Run: `node --test tz-demo/tools/test/*.test.mjs`
Expected: PASS всех файлов, включая новый тест; ни одного упоминания nw-tz в падениях.

- [ ] **Step 5: Commit**

```bash
git add tz-demo/tools/serve.mjs tz-demo/tools/test/public-access.test.mjs tz-demo/tools/test/restart.test.mjs
git commit -m "feat(tz-demo): сервер демо TZ control 2 — корень structured, порт 8766, хост tz-control2"
```

---

### Task 3: supervise.mjs — туннель и хост tz-control2

**Files:**
- Modify: `tz-demo/tools/supervise.mjs` (шапка строки 2–11; константы строки 24–26; функция `restartTunnel` ~строки 51–60)

**Interfaces:**
- Consumes: `tunnel.mjs run tz-control2 --force` (Task 1); `SERVE` и `BUILD` из tz-demo/tools; `PORT` совпадает с дефолтом serve.mjs (Task 2).
- Produces: надзорник, который TZ.bat (Task 4) запускает без изменения интерфейса: переменные `PORT` и `TZ_DEMO_PASSWORD` пробрасываются в serve.mjs как раньше.

- [ ] **Step 1: Правки supervise.mjs**

Шапка, строки 4–5 — заменить:

```js
// build.mjs, перезапускает туннель tz-control2 и поднимает сервер снова — окно TZ.bat остаётся тем же.
```

Шапка, строки 8–9 — заменить:

```js
// Туннель: общий tunnel.mjs (в корне репозитория) гасит лишние коннекторы tz-control2, ждёт
```

Константы, строки 24–26 — заменить блок:

```js
const PUBLIC_HOST = 'tz-control2.dev-bim.com';
const NODE = process.execPath;
const PORT = Number(process.env.PORT ?? 8766);
```

Функция `restartTunnel` (~строки 51–60) — заменить целиком:

```js
// Перезапуск туннеля: скрытый фоновый запуск общего tunnel.mjs. Он сам гасит старые
// коннекторы tz-control2 и ждёт готовности сервера — публичный адрес не отдаёт 502, пока
// демо грузится; сообщение здесь, потому что сам фоновый процесс молчит.
function restartTunnel() {
  console.log('Перезапускаю туннель tz-control2 — поднимется, когда сервер демо будет готов.');
  const tunnel = spawn(NODE, [TUNNEL_SCRIPT, 'run', 'tz-control2', '--force'], {
    detached: true, stdio: 'ignore', windowsHide: true,
  });
  tunnel.on('error', (error) => console.error(`Туннель не запущен (${error.message}) — публичный адрес молчит, локальный работает.`));
  tunnel.unref();
}
```

- [ ] **Step 2: Проверка остатков и тесты**

Run: `grep -n "nw-tz\|8765" tz-demo/tools/supervise.mjs`
Expected: пустой вывод — ссылок на старое демо не осталось.

Run: `node --test tz-demo/tools/test/*.test.mjs`
Expected: PASS (supervise.mjs тестами не покрыт, регресса нет).

- [ ] **Step 3: Commit**

```bash
git add tz-demo/tools/supervise.mjs
git commit -m "feat(tz-demo): надзор демо TZ control 2 — туннель и хост tz-control2"
```

---

### Task 4: TZ.bat — лаунчер демо TZ control 2

**Files:**
- Modify: `TZ.bat` (title строка 3; rem-блок строки 4–11; проверка страницы строки 12–15; порт строка 20; echo строка 21)

**Interfaces:**
- Consumes: `tz-demo/tools/supervise.mjs` (Task 3); `tz-demo/TZ-structured.html` как признак сборки; `.env` с `TZ_DEMO_PASSWORD`.
- Produces: двойной клик поднимает сервер 127.0.0.1:8766 и туннель tz-control2; окно сообщает публичный адрес https://tz-control2.dev-bim.com/.

- [ ] **Step 1: Правки TZ.bat**

Заменить строки 3–11 (title и rem-блок):

```bat
title TZ control 2 - сервер демо (окно не закрывать)
rem Предпросмотр демо TZ control 2: раздаёт tz-demo, корень — собранная страница TZ-structured.html.
rem Публичный адрес https://tz-control2.dev-bim.com/ идёт через туннель: надзорник (node tz-demo\tools\supervise.mjs)
rem поднимает его общим tunnel.mjs — гасит лишние коннекторы tz-control2 и ждёт готовности сервера.
rem Надзорник же открывает браузер, когда сервер готов, а по кнопке «Перезапустить демо» на странице
rem пересобирает страницу и перезапускает сервер и туннель в этом же окне. Повторный запуск при
rem работающем демо сам сообщает о дубле и закрывает своё окно.
rem Остановка — закрыть это окно или Ctrl+C. Порт меняется переменной PORT перед запуском.
```

Заменить строки 12–15 (признак сборки — корневая страница):

```bat
if not exist "tz-demo\TZ-structured.html" (
  echo Собранная страница не найдена — собираю: node tz-demo\tools\build.mjs
  node tz-demo\tools\build.mjs || (echo Сборка не удалась. & pause & exit /b 1)
)
```

Заменить строки 20–21:

```bat
if not defined PORT set "PORT=8766"
echo Запуск демо TZ control 2: поднимаю туннель и сервер, страница откроется сама — подождите.
```

- [ ] **Step 2: Проверка остатков**

Run: `grep -n "nw-tz\|8765\|TZ control -" TZ.bat`
Expected: пустой вывод.

- [ ] **Step 3: Commit**

```bash
git add TZ.bat
git commit -m "feat(tz-demo): лаунчер демо TZ control 2"
```

---

### Task 5: Итоговая проверка (сборка, сервер, туннель, замок)

**Files:**
- Не меняет файлов; только команды. Проверяет интерфейсы Task 1–4 вместе.

- [ ] **Step 1: Сборка и полный прогон тестов**

Run: `node tz-demo/tools/build.mjs`
Expected: успешная сборка всех трёх страниц без ошибок.

Run: `node --test tz-demo/tools/test/*.test.mjs`
Expected: PASS.

- [ ] **Step 2: Сервер на петле**

Run (отдельный процесс, с паролем из .env в окружении):

```bash
TZ_DEMO_PASSWORD=$(grep '^TZ_DEMO_PASSWORD=' .env | cut -d= -f2-) node tz-demo/tools/serve.mjs
```

Expected в выводе: `Демо открыто для предпросмотра: http://127.0.0.1:8766/ (публично: https://tz-control2.dev-bim.com/)`.

Проверки вторым окном:

```bash
curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8766/                       # → 200
curl -s http://127.0.0.1:8766/ | grep -o "Структурированное ТЗ"                      # → Структурированное ТЗ
curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8766/TZ-uploads.html          # → 200
curl -s -o /dev/null -w "%{http_code}" -H "Host: tz-control2.dev-bim.com" http://127.0.0.1:8766/  # → 303 (замок)
curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8766/TZ-control.html          # → 303
```

- [ ] **Step 3: Туннель и публичный адрес**

Run (отдельный процесс): `node tunnel.mjs run tz-control2 --force`
Expected: туннель стартует после готовности порта 8766.

Проверка: `curl -sk -o /dev/null -w "%{http_code}" https://tz-control2.dev-bim.com/`
Expected: 303 (редирект на /login — замок работает публично).

- [ ] **Step 4: Остановка**

Остановить туннель: `node tunnel.mjs stop tz-control2`; остановить сервер (Ctrl+C в его окне).

Run: `node tunnel.mjs status`
Expected: коннектор tz-control2 отсутствует; старый nw-tz (если был запущен) не тронут.
