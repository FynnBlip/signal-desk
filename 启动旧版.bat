@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "PYTHONUTF8=1"
set "LAB_PYTHON=.venv\Scripts\python.exe"
if not exist "%LAB_PYTHON%" set "LAB_PYTHON=next\.runtime\venv\Scripts\python.exe"
if not exist "%LAB_PYTHON%" goto :missing
"%LAB_PYTHON%" -c "import sys; sys.exit(0 if sys.version_info[:2] == (3, 12) else 1)"
if errorlevel 1 goto :missing
"%LAB_PYTHON%" scripts\start_local.py
if errorlevel 1 goto :failed
exit /b 0

:missing
 echo [通话评测实验室] 未找到可用的项目 Python 3.12 环境，请先运行 安装.bat。
:failed
pause
exit /b 1
