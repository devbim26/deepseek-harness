@echo off
chcp 65001 >nul
title TZ control 2 - сервер демо (окно не закрывать)
rem Предпросмотр демо TZ control 2: раздаёт tz-demo, корень — собранная страница TZ-structured.html.
rem Код демо берётся из текущего checkout, а если в нём нет tz-demo\tools — из рабочей копии
rem ветки tz-structured-document (.worktrees\tz-structured-document), поэтому лаунчер живёт
rem в корне любой ветки.
rem Публичный адрес https://tz-control2.dev-bim.com/ идёт через туннель: надзорник
rem (node tz-demo\tools\supervise.mjs) поднимает его общим tunnel.mjs — гасит лишние
rem коннекторы tz-control2 и ждёт готовности сервера.
rem Надзорник же открывает браузер, когда сервер готов, а по кнопке «Перезапустить демо» на странице
rem пересобирает страницу и перезапускает сервер и туннель в этом же окне. Повторный запуск гасит
rem прежние процессы этого демо — сервер, надзорник и его окно — и поднимает всё заново.
rem Старое демо на порту 8765, сайт NW и чужие приложения не трогаются.
rem Остановка — закрыть это окно или Ctrl+C. Порт меняется переменной PORT перед запуском.
rem Пароль публичного доступа сервер читает из окружения: берём его из .env рядом с батником,
rem затем из .env в папке кода демо.

set "DEMO_ROOT=%~dp0"
if not exist "%~dp0tz-demo\tools\supervise.mjs" if exist "%~dp0.worktrees\tz-structured-document\tz-demo\tools\supervise.mjs" set "DEMO_ROOT=%~dp0.worktrees\tz-structured-document\"
if not exist "%DEMO_ROOT%tz-demo\tools\supervise.mjs" (
  echo Код демо не найден: нет tz-demo\tools\supervise.mjs ни в этом checkout, ни в .worktrees\tz-structured-document.
  echo Переключитесь на ветку tz-structured-document или создайте рабочую копию:
  echo   git worktree add .worktrees\tz-structured-document tz-structured-document
  pause
  exit /b 1
)

if not defined TZ_DEMO_PASSWORD if exist "%~dp0.env" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "TZ_DEMO_PASSWORD=" "%~dp0.env"`) do set "TZ_DEMO_PASSWORD=%%B"
)
if not defined TZ_DEMO_PASSWORD if exist "%DEMO_ROOT%.env" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b "TZ_DEMO_PASSWORD=" "%DEMO_ROOT%.env"`) do set "TZ_DEMO_PASSWORD=%%B"
)

cd /d "%DEMO_ROOT%" || (
  echo Папка кода демо не найдена: %DEMO_ROOT%
  pause
  exit /b 1
)
if not defined PORT set "PORT=8766"
rem Чистый запуск: гасим прежние процессы этого демо. Сервер находится по порту, его надзорник —
rem по родителю сервера, окно TZ.bat — по родителю надзорника; дополнительно ищутся node-процессы
rem с абсолютным путём папки кода. Убийство сервера заставляет старый надзорник выйти сам.
echo Останавливаю прежние процессы демо TZ control 2...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference='SilentlyContinue';" ^
  "$p=%PORT%;" ^
  "$work=(Get-Location).Path;" ^
  "$found=@();" ^
  "$listener=Get-NetTCPConnection -LocalPort $p -State Listen | Select-Object -First 1;" ^
  "if($listener){$proc=Get-CimInstance Win32_Process | Where-Object {$_.ProcessId -eq $listener.OwningProcess}; if($proc -and $proc.Name -eq 'node.exe' -and $proc.CommandLine -like '*serve.mjs*'){$found+=$proc.ProcessId; $parent=Get-CimInstance Win32_Process | Where-Object {$_.ProcessId -eq $proc.ParentProcessId}; if($parent -and $parent.CommandLine -like '*supervise.mjs*'){$found+=$parent.ProcessId; $window=Get-CimInstance Win32_Process | Where-Object {$_.ProcessId -eq $parent.ParentProcessId}; if($window -and $window.CommandLine -like '*TZ.bat*'){$found+=$window.ProcessId}}}};" ^
  "foreach($item in Get-CimInstance Win32_Process){if($item.Name -eq 'node.exe' -and $item.CommandLine -and $item.CommandLine -like ('*'+$work+'*') -and ($item.CommandLine -like '*serve.mjs*' -or $item.CommandLine -like '*supervise.mjs*')){$found+=$item.ProcessId; $parent=Get-CimInstance Win32_Process | Where-Object {$_.ProcessId -eq $item.ParentProcessId}; if($parent -and $parent.CommandLine -like '*supervise.mjs*'){$found+=$parent.ProcessId; $window=Get-CimInstance Win32_Process | Where-Object {$_.ProcessId -eq $parent.ParentProcessId}; if($window -and $window.CommandLine -like '*TZ.bat*'){$found+=$window.ProcessId}}}};" ^
  "$found | Sort-Object -Unique | ForEach-Object {Stop-Process -Id $_ -Force};" ^
  "Start-Sleep -Milliseconds 700"
if not exist "tz-demo\TZ-structured.html" (
  echo Собранная страница не найдена — собираю: node tz-demo\tools\build.mjs
  node tz-demo\tools\build.mjs || (echo Сборка не удалась. & pause & exit /b 1)
)
echo Запуск демо TZ control 2: поднимаю туннель и сервер, страница откроется сама — подождите.
node tz-demo\tools\supervise.mjs
if errorlevel 1 (
  echo Сервер остановлен.
  pause
)
