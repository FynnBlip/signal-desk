@echo off
setlocal
set "SIGNAL_DESK_PYTHON=%~dp0.runtime\venv\Scripts\python.exe"
if not exist "%SIGNAL_DESK_PYTHON%" set "SIGNAL_DESK_PYTHON=%~dp0..\.venv\Scripts\python.exe"
if not exist "%SIGNAL_DESK_PYTHON%" goto missing
"%SIGNAL_DESK_PYTHON%" -B "%~dp0start_preview.py" %*
if errorlevel 1 goto failed
exit /b 0

:missing
echo Python environment missing. See next/README.md for setup.
:failed
pause
exit /b 1
