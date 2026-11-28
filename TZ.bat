@echo off
chcp 65001 >nul
rem Предпросмотр демо TZ control: раздаёт tz-demo, корень — собранная страница TZ-control.html.
rem Остановка — закрыть это окно или Ctrl+C. Порт меняется переменной PORT перед запуском.
cd /d "%~dp0"
if not exist "tz-demo\TZ-control.html" (
  echo Собранная страница не найдена — собираю: node tz-demo\tools\build.mjs
  node tz-demo\tools\build.mjs || (echo Сборка не удалась. & pause & exit /b 1)
)
if not defined PORT set "PORT=8765"
start "" http://127.0.0.1:%PORT%/
node tz-demo\tools\serve.mjs
echo Сервер остановлен.
pause
