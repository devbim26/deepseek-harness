@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul
title Ассистент — сервер (окно не закрывать)
rem Перезапуск сервера ассистента (помощника) экспериментального интерфейса: гасит прежний
rem процесс tz-demo\experimental\serve.mjs и поднимает новый. Порт — TZ_EXPERIMENT_PORT
rem (или EXPERIMENT_PORT), по умолчанию 8770. Живое демо на 8766, сайт NW и бот не трогаются.
rem Страницы с ассистентом: http://127.0.0.1:8770/ ; остановка — закрыть окно или Ctrl+C.
cd /d "%~dp0"
if not defined TZ_EXPERIMENT_PORT if defined EXPERIMENT_PORT set "TZ_EXPERIMENT_PORT=%EXPERIMENT_PORT%"
if not defined TZ_EXPERIMENT_PORT set "TZ_EXPERIMENT_PORT=8770"
set "ASSISTANT_PORT=%TZ_EXPERIMENT_PORT%"
if not exist "tz-demo\experimental\serve.mjs" (
  echo Сервер ассистента не найден: нет tz-demo\experimental\serve.mjs.
  pause
  exit /b 1
)

rem Чистый запуск: прежний сервер ищется по порту и по строке запуска node с
rem tz-demo\experimental\serve.mjs; другие node-процессы не затрагиваются.
echo Останавливаю прежний сервер ассистента...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference='SilentlyContinue';" ^
  "$port=[int]%ASSISTANT_PORT%;" ^
  "$found=@();" ^
  "$listener=Get-NetTCPConnection -LocalPort $port -State Listen | Select-Object -First 1;" ^
  "if($listener){$proc=Get-CimInstance Win32_Process | Where-Object {$_.ProcessId -eq $listener.OwningProcess}; if($proc -and $proc.Name -eq 'node.exe' -and $proc.CommandLine -like '*experimental*serve.mjs*'){$found+=$proc.ProcessId}};" ^
  "foreach($item in Get-CimInstance Win32_Process){if($item.Name -eq 'node.exe' -and $item.CommandLine -and $item.CommandLine -like '*experimental*serve.mjs*'){$found+=$item.ProcessId}};" ^
  "$found = @($found | Sort-Object -Unique);" ^
  "foreach($id in $found){Write-Host ('  остановлен PID ' + $id); Stop-Process -Id $id -Force};" ^
  "if($found.Count -gt 0){$deadline=(Get-Date).AddSeconds(10); while((Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) -and ((Get-Date) -lt $deadline)){Start-Sleep -Milliseconds 200}}"

echo Запуск сервера ассистента: http://127.0.0.1:%ASSISTANT_PORT%/
node "tz-demo\experimental\serve.mjs"
set "CODE=%errorlevel%"
if not "%CODE%"=="0" (
  echo Сервер ассистента остановлен.
  pause
)
