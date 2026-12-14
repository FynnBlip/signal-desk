@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "PYTHONUTF8=1"
set "PYTHON_EXE=py"
set "PYTHON_ARGS=-3.12"
py -3.12 -c "import sys; sys.exit(0 if sys.version_info[:2] == (3, 12) else 1)" >nul 2>nul
if not errorlevel 1 goto :python_ready
set "PYTHON_EXE=python"
set "PYTHON_ARGS="
python -c "import sys; sys.exit(0 if sys.version_info[:2] == (3, 12) else 1)" >nul 2>nul
if not errorlevel 1 goto :python_ready
 echo [通话评测实验室] 未找到 Python 3.12。请安装 Python 3.12，并启用 py 启动器或将 python 加入 PATH。
goto :failed

:python_ready
if exist ".venv\Scripts\python.exe" goto :check_venv
 echo [通话评测实验室] 正在创建项目独立环境 .venv...
"%PYTHON_EXE%" %PYTHON_ARGS% -m venv ".venv"
if errorlevel 1 goto :failed
:check_venv
".venv\Scripts\python.exe" -c "import sys; sys.exit(0 if sys.version_info[:2] == (3, 12) else 1)"
if errorlevel 1 goto :wrong_venv
 echo [通话评测实验室] 正在安装项目依赖，首次安装需要下载较大的音频计算组件...
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 goto :failed
".venv\Scripts\python.exe" -m pip check
if errorlevel 1 goto :failed
 echo [通话评测实验室] 安装完成。请运行 启动.bat 打开本机工作台。服务会在后台运行。
pause
exit /b 0

:wrong_venv
 echo [通话评测实验室] 现有 .venv 不是可用的 Python 3.12 环境。请先将 .venv 改名备份，再重新运行 安装.bat。
:failed
 echo [通话评测实验室] 安装未完成，请按上方原始错误处理后重试 安装.bat。
pause
exit /b 1
