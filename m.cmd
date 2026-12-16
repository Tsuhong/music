@echo off
setlocal
pushd "%~dp0" || exit /b 1
node tools\cli\shortcut.mjs %*
set "MUSIC_RESULT=%ERRORLEVEL%"
popd
exit /b %MUSIC_RESULT%
