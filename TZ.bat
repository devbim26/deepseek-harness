@echo off
chcp 65001 >nul
title TZ control 2 - сервер демо (окно не закрывать)
rem Предпросмотр демо TZ control 2: раздаёт tz-demo, корень — собранная страница TZ-structured.html.
rem Публичный адрес https://tz-control2.dev-bim.com/ идёт через туннель: надзорник (node tz-demo\tools\supervise.mjs)
rem поднимает его общим tunnel.mjs — гасит лишние коннекторы tz-control2 и ждёт готовности сервера.
rem Надзорник же открывает браузер, когда сервер готов, а по кнопке «Перезапустить демо» на странице
rem пересобирает страницу и перезапускает сервер и туннель в этом же окне. Повторный запуск при
rem работающем демо сам сообщает о дубле и закрывает своё окно.
rem Остановка — закрыть это окно или Ctrl+C. Порт меняется переменной PORT перед запуском.
cd /d "%~dp0"
if not exist "tz-demo\TZ-structured.html" (
  echo Собранная страница не найдена — собираю: node tz-demo\tools\build.mjs
  node tz-demo\tools\build.mjs || (echo Сборка не удалась. & pause & exit /b 1)
)
rem Пароль публичного доступа сервер читает из окружения: берём его из .env рядом с батником.
if not defined TZ_DEMO_PASSWORD if exist ".env" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "TZ_DEMO_PASSWORD=" .env`) do set "TZ_DEMO_PASSWORD=%%B"
)
if not defined PORT set "PORT=8766"
echo Запуск демо TZ control 2: поднимаю туннель и сервер, страница откроется сама — подождите.
node tz-demo\tools\supervise.mjs
if errorlevel 1 (
  echo Сервер остановлен.
  pause
)
