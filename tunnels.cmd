@echo off
rem Статус, запуск и остановка туннелей cloudflared на этой машине - обёртка общего
rem tunnel.mjs (правила и команды - в его заголовке). Двойной клик показывает
rem все коннекторы: имя, PID, домены, origin-порты и жив ли origin.
rem Использование:
rem   tunnels.cmd              все коннекторы cloudflared
rem   tunnels.cmd run <имя> [--force]  поднять коннектор: дождаться origin и
rem                                     запустить cloudflared (--force заменит
rem                                     уже работающий коннектор)
rem   tunnels.cmd stop <имя…>  погасить коннекторы туннелей по имени
rem   tunnels.cmd stop all     погасить ВСЕ коннекторы cloudflared
rem Logic lines are ASCII (cmd parses this file in the OEM codepage until the
rem chcp below takes effect); Cyrillic appears only in echo text after chcp 65001.
rem Keep this file UTF-8 without BOM, with CRLF line endings.
setlocal EnableExtensions
chcp 65001 >nul
title Туннели cloudflared

set "ROOT=%~dp0"
if not exist "%ROOT%.tools\node\node.exe" (
    echo ОШИБКА: не найден портативный Node: "%ROOT%.tools\node\node.exe"
    pause
    exit /b 1
)
if "%~1"=="" (
    "%ROOT%.tools\node\node.exe" "%ROOT%tunnel.mjs" status
) else (
    "%ROOT%.tools\node\node.exe" "%ROOT%tunnel.mjs" %*
)
echo.
pause
