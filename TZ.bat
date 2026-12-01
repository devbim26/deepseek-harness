@echo off
chcp 65001 >nul
rem Предпросмотр демо TZ control: раздаёт tz-demo, корень — собранная страница TZ-control.html.
rem Публичный адрес https://nw-tz.dev-bim.com/ идёт через туннель — батник сам гасит лишние коннекторы
rem nw-tz и поднимает свой (свёрнутое окно «TZ tunnel») при старте и при каждом перезапуске.
rem Кнопка «Перезапустить демо» на странице кладёт файл перезапуска и завершает сервер: цикл ниже
rem пересобирает страницу, перезапускает туннель и поднимает сервер снова.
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
call :restart-tunnel
:serve
node tz-demo\tools\serve.mjs
if not exist "tz-demo\data\restart.flag" (
  echo Сервер остановлен.
  pause
  exit /b 0
)
del "tz-demo\data\restart.flag"
echo Перезапуск демо по кнопке: пересобираю страницу — node tz-demo\tools\build.mjs
node tz-demo\tools\build.mjs || (echo Сборка не удалась. & pause & exit /b 1)
call :restart-tunnel
goto :serve

:restart-tunnel
rem Туннель nw-tz перезапускается как в run-tunnel-nw-tz.bat: лишние коннекторы гасятся, новый стартует свёрнутым окном.
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='cloudflared.exe'\" | Where-Object { $_.CommandLine -match 'config-nw-tz' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }" >nul 2>&1
pushd "%USERPROFILE%\.cloudflared"
start "TZ tunnel" /min cloudflared.exe tunnel --config config-nw-tz.yml run nw-tz
popd
exit /b 0
