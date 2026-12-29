@echo off
rem 2027go on Windows: a double click starts the app and the home server.
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title 2027go
set "GO2027_CMD=1"
rem The ready package brings its own Node; the archive of the source uses the installed one.
if not exist "launch\kind.txt" goto broken
findstr /b /c:"ready" launch\kind.txt >nul 2>nul
if errorlevel 1 goto installed
if not exist "node\node.exe" goto broken
set "NODE=node\node.exe"
goto run

:installed
set "NODE=node"
where node >nul 2>nul
if not errorlevel 1 goto run
if exist "%ProgramFiles%\nodejs\node.exe" (
  set "NODE=%ProgramFiles%\nodejs\node.exe"
  goto run
)
goto nonode

:run
"%NODE%" --disable-warning=ExperimentalWarning scripts\launch.mjs %*
if errorlevel 1 pause
exit /b 0

:nonode
echo.
echo Не найден Node.js. Он нужен один раз, чтобы запускать 2027go на этом компьютере.
echo Сейчас откроется страница загрузки: скачайте версию LTS для Windows, установите её
echo и снова дважды щёлкните по этому файлу.
start "" "https://nodejs.org/"
pause
exit /b 1

:broken
echo.
echo В папке не хватает файлов приложения. Распакуйте архив ещё раз целиком: правой кнопкой
echo по архиву, «Извлечь все…», и запустите этот файл из распакованной папки.
pause
exit /b 1
