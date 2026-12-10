@echo off
setlocal
chcp 65001 >nul
title Проверки NW (окно не закрывать)
rem Telegram-бот «Проверки NW»: поднимает собственный сервер демо на порту 8767 и опрашивает Telegram.
rem Токен бота и белый список чатов читаются из .env.north-waterfront рядом с батником.
rem Остановка — закрыть это окно или Ctrl+C. Сайт NW на 3081 и демо на 8765/8766 не трогаются.
cd /d "%~dp0"
if not defined TZ_BOT_DEMO_PORT set "TZ_BOT_DEMO_PORT=8767"
if not defined TZ_DEMO_NW_URL set "TZ_DEMO_NW_URL=http://127.0.0.1:3081"
if not defined TZ_DEMO_DATA_DIR set "TZ_DEMO_DATA_DIR=%~dp0tz-demo\data"
rem Токен и белый список берём из файла окружения рядом с батником.
if not defined TELEGRAM_BOT_TOKEN if exist "%~dp0.env.north-waterfront" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "TELEGRAM_BOT_TOKEN=" "%~dp0.env.north-waterfront"`) do set "TELEGRAM_BOT_TOKEN=%%B"
)
if not defined TELEGRAM_ALLOWED_CHATS if exist "%~dp0.env.north-waterfront" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "TELEGRAM_ALLOWED_CHATS=" "%~dp0.env.north-waterfront"`) do set "TELEGRAM_ALLOWED_CHATS=%%B"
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
node tz-demo\tools\bot\run.mjs
if errorlevel 1 (
  echo Бот остановлен.
  pause
)
