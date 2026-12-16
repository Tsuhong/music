@echo off
call "%~dp0import-singlefile.cmd" r %*
exit /b %ERRORLEVEL%
