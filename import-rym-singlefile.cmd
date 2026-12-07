@echo off
setlocal
cd /d "%~dp0"
call npm.cmd run import:rym -- %*
if errorlevel 1 pause
