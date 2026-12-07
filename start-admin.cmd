@echo off
setlocal
cd /d "%~dp0"
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22 || a===22 && b>=13 ? 0 : 1)" >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22.13 or newer first.
  pause
  exit /b 1
)
if not exist "node_modules\next\package.json" call npm.cmd ci
if errorlevel 1 (
  pause
  exit /b 1
)
echo Open http://localhost:3000/ in your browser.
call npm.cmd run admin
if errorlevel 1 pause
