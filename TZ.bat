@echo off
chcp 65001 >nul
rem Предпросмотр демо TZ control: раздаёт tz-demo, корень — собранная страница TZ-control.html.
rem Публичный адрес https://nw-tz.dev-bim.com/ отвечает, пока запущен и туннель: run-tunnel-nw-tz.bat.
rem Остановка — закрыть это окно или Ctrl+C. Порт меняется переменной PORT перед запуском.
cd /d "%~dp0"
if not exist "tz-demo\TZ-control.html" (
  echo Собранная страница не найдена — собираю: node tz-demo\tools\build.mjs
  node tz-demo\tools\build.mjs || (echo Сборка не удалась. & pause & exit /b 1)
)
rem Пароль публичного доступа сервер читает из окружения: берём его из .env рядом с батником.
if not defined TZ_DEMO_PASSWORD if exist ".env" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "TZ_DEMO_PASSWORD=" .env`) do set "TZ_DEMO_PASSWORD=%%B"
)
if not defined PORT set "PORT=8765"
start "" http://127.0.0.1:%PORT%/
node tz-demo\tools\serve.mjs
echo Сервер остановлен.
pause
