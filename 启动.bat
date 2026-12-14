@echo off
setlocal
cd /d "%~dp0"
call "next\Start Signal Desk.cmd" %*
exit /b %errorlevel%
