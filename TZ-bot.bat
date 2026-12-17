@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul
title Проверки NW (окно не закрывать)
rem Telegram-бот «Проверки NW»: поднимает собственный сервер демо на порту 8767 и опрашивает Telegram.
rem Код бота берётся из текущего checkout, а если он на другой ветке — из рабочей копии
rem .worktrees\tz-bot-live, поэтому кнопка запуска живёт в корне любой ветки.
rem Токен и белый список чатов читаются из .env.north-waterfront рядом с батником,
rem а для рабочей копии в .worktrees — из корня основного checkout.
rem Остановка — закрыть это окно или Ctrl+C. Сайт NW на 3081 и демо на 8765/8766 не трогаются.
cd /d "%~dp0"
rem Основной checkout: рабочая копия лежит в .worktrees\<имя>, её корень — два уровня вверх.
set "MAIN_DIR=%~dp0"
if exist "%~dp0..\..\.git" if exist "%~dp0..\..\.worktrees" set "MAIN_DIR=%~dp0..\..\"
set "ENV_FILE=%MAIN_DIR%.env.north-waterfront"
if not defined TZ_BOT_DEMO_PORT set "TZ_BOT_DEMO_PORT=8767"
if not defined TZ_DEMO_NW_URL set "TZ_DEMO_NW_URL=http://127.0.0.1:3081"

rem Код бота: текущий checkout с tz-demo, иначе рабочая копия ветки TZ_control.
set "BOT_DIR="
if exist "%~dp0tz-demo\tools\bot\run.mjs" set "BOT_DIR=%~dp0"
if not defined BOT_DIR if exist "%~dp0.worktrees\tz-bot-live\tz-demo\tools\bot\run.mjs" set "BOT_DIR=%~dp0.worktrees\tz-bot-live\"
if not defined BOT_DIR (
  echo Код бота не найден: в этом checkout нет tz-demo\tools\bot.
  echo Переключитесь на ветку TZ_control или создайте рабочую копию:
  echo   git worktree add .worktrees\tz-bot-live TZ_control
  pause
  exit /b 1
)

rem Настройка агента — пользовательский файл в данных основного checkout (не в git):
rem рабочей копии передаём его явно, иначе демо бота вернёт пустой agentId.
if not defined TZ_DEMO_SETTINGS_PATH if exist "%MAIN_DIR%tz-demo\data\agent-settings.json" if /i not "%MAIN_DIR%"=="%BOT_DIR%" set "TZ_DEMO_SETTINGS_PATH=%MAIN_DIR%tz-demo\data\agent-settings.json"

rem История проверок берётся из того же набора прогонов, что страница 8766/TZ-reports.html.
if not defined TZ_DEMO_RUNS_DIR if exist "%MAIN_DIR%.worktrees\tz-structured-document\tz-demo\runs" set "TZ_DEMO_RUNS_DIR=%MAIN_DIR%.worktrees\tz-structured-document\tz-demo\runs"

rem Данные ТЗ NW_documents_raw не в git: рабочей копии подключаем каталог основного checkout.
if not exist "%BOT_DIR%NW_documents_raw\TZ\tz_full_text.txt" if /i not "%BOT_DIR%"=="%MAIN_DIR%" if exist "%MAIN_DIR%NW_documents_raw\TZ\tz_full_text.txt" (
  echo Подключаю данные ТЗ основного checkout в рабочую копию...
  powershell -NoProfile -Command "New-Item -ItemType Junction -Path '%BOT_DIR%NW_documents_raw' -Target '%MAIN_DIR%NW_documents_raw' | Out-Null"
)
if not exist "%BOT_DIR%NW_documents_raw\TZ\tz_full_text.txt" (
  echo Не найден текст ТЗ: NW_documents_raw\TZ\tz_full_text.txt рядом с кодом бота или в корне checkout.
  pause
  exit /b 1
)

rem Токен и белый список берём из файла окружения рядом с батником.
if not defined TELEGRAM_BOT_TOKEN if exist "%ENV_FILE%" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "TELEGRAM_BOT_TOKEN=" "%ENV_FILE%"`) do set "TELEGRAM_BOT_TOKEN=%%B"
)
if not defined TELEGRAM_ALLOWED_CHATS if exist "%ENV_FILE%" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "TELEGRAM_ALLOWED_CHATS=" "%ENV_FILE%"`) do set "TELEGRAM_ALLOWED_CHATS=%%B"
)
if not defined TELEGRAM_JOIN_LOG_CHAT_ID if exist "%ENV_FILE%" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "TELEGRAM_JOIN_LOG_CHAT_ID=" "%ENV_FILE%"`) do set "TELEGRAM_JOIN_LOG_CHAT_ID=%%B"
)
rem Локальный Telegram Bot API сервер (Docker) для PDF больше 20 МБ: api_id и api_hash из .env.north-waterfront.
if not defined TELEGRAM_API_ID if exist "%ENV_FILE%" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "TELEGRAM_API_ID=" "%ENV_FILE%"`) do set "TELEGRAM_API_ID=%%B"
)
if not defined TELEGRAM_API_HASH if exist "%ENV_FILE%" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "TELEGRAM_API_HASH=" "%ENV_FILE%"`) do set "TELEGRAM_API_HASH=%%B"
)
if not defined TELEGRAM_BOT_API_URL if exist "%ENV_FILE%" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "TELEGRAM_BOT_API_URL=" "%ENV_FILE%"`) do set "TELEGRAM_BOT_API_URL=%%B"
)
if not defined TZ_BOT_LOG_PATH if exist "%ENV_FILE%" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "TZ_BOT_LOG_PATH=" "%ENV_FILE%"`) do set "TZ_BOT_LOG_PATH=%%B"
)
if not defined TELEGRAM_BOT_TOKEN (
  echo Не найден TELEGRAM_BOT_TOKEN в .env.north-waterfront — задайте переменную и повторите.
  pause
  exit /b 1
)
if not defined TELEGRAM_ALLOWED_CHATS (
  echo Не найден TELEGRAM_ALLOWED_CHATS в .env.north-waterfront — задайте переменную и повторите.
  pause
  exit /b 1
)

rem Прошлый экземпляр бота: окно, закрытое без Ctrl+C, оставляет процессы живыми, и старый сервер
rem демо держит порт — новый запуск падает. Останавливаем только процессы бота по узкой подстроке
rem пути: чужие node-процессы, интерактивные демо на 8765/8766 и сайт NW не затрагиваются.
powershell -NoProfile -Command "$stale = Get-CimInstance Win32_Process -Filter 'Name=''node.exe''' | Where-Object { $_.CommandLine -like '*tz-demo\tools\bot\*.mjs*' -or $_.CommandLine -like '*tz-demo/tools/bot/*.mjs*' }; $stale | ForEach-Object { Write-Host ('  остановлен прошлый экземпляр бота, PID ' + $_.ProcessId); Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; if ($stale) { $deadline = (Get-Date).AddSeconds(10); while ((Get-NetTCPConnection -LocalPort %TZ_BOT_DEMO_PORT% -State Listen -ErrorAction SilentlyContinue) -and ((Get-Date) -lt $deadline)) { Start-Sleep -Milliseconds 200 } }"

rem Локальный Telegram Bot API сервер: контейнер Docker на 127.0.0.1:8081.
rem Поднимается только когда в .env заданы TELEGRAM_API_ID и TELEGRAM_API_HASH и не задан TELEGRAM_BOT_API_URL.
if defined TELEGRAM_API_ID if defined TELEGRAM_API_HASH if not defined TELEGRAM_BOT_API_URL (
  where docker >nul 2>&1
  if errorlevel 1 (
    echo Docker не найден, а в .env заданы TELEGRAM_API_ID и TELEGRAM_API_HASH для локального Bot API сервера.
    echo Установите Docker Desktop или уберите эти переменные, чтобы работать через api.telegram.org с лимитом 20 МБ.
    pause
    exit /b 1
  )
  docker info >nul 2>&1
  if errorlevel 1 (
    echo Docker не запущен — локальный Telegram Bot API сервер поднять нельзя. Запустите Docker Desktop и повторите.
    pause
    exit /b 1
  )
  set "TELEGRAM_BOT_API_URL=http://127.0.0.1:8081"
  set "TG_API_CONTAINER=nw-telegram-bot-api"
  set "TG_API_DATA=!USERPROFILE!\.north-waterfront-telegram-bot-api"
  if not exist "!TG_API_DATA!" mkdir "!TG_API_DATA!"
  set "TG_API_RUNNING="
  for /f "usebackq delims=" %%S in (`docker inspect -f "{{.State.Running}}" !TG_API_CONTAINER! 2^>nul`) do set "TG_API_RUNNING=%%S"
  if /i not "!TG_API_RUNNING!"=="true" (
    docker rm -f !TG_API_CONTAINER! >nul 2>&1
    echo Запускаю локальный Telegram Bot API сервер в Docker...
    docker run -d --name !TG_API_CONTAINER! -p 127.0.0.1:8081:8081 -e TELEGRAM_API_ID=!TELEGRAM_API_ID! -e TELEGRAM_API_HASH=!TELEGRAM_API_HASH! -v "!TG_API_DATA!:/var/lib/telegram-bot-api" aiogram/telegram-bot-api:latest >nul
    if errorlevel 1 (
      echo Не удалось запустить контейнер локального Telegram Bot API сервера.
      pause
      exit /b 1
    )
  )
  set "TG_API_READY="
  for /l %%I in (1,1,60) do if not defined TG_API_READY (
    curl -s -o nul --max-time 2 http://127.0.0.1:8081/ >nul 2>&1
    if not errorlevel 1 set "TG_API_READY=1"
    if not defined TG_API_READY ping -n 2 127.0.0.1 >nul
  )
  if not defined TG_API_READY (
    echo Локальный Telegram Bot API сервер не ответил на 127.0.0.1:8081.
    pause
    exit /b 1
  )
)

rem Состояние чатов и лог — у основного checkout, код и данные — из папки бота.
if not defined TZ_BOT_LOG_PATH set "TZ_BOT_LOG_PATH=%MAIN_DIR%logs\tz-bot.log"
set "TZ_BOT_STATE_PATH=%MAIN_DIR%.bot-state.json"
pushd "%BOT_DIR%"
node "tz-demo\tools\bot\run.mjs"
set "CODE=%errorlevel%"
popd
if not "%CODE%"=="0" (
  echo Бот остановлен.
  pause
)
