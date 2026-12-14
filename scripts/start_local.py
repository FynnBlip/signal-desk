"""Start only this checkout's local service, using the project's Python environment."""
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import webbrowser


ROOT = Path(__file__).resolve().parents[1]
URL = "http://127.0.0.1:8090"
START_TIMEOUT = 120


def workspace_id(root):
    return hashlib.sha256(os.path.normcase(str(root.resolve())).encode("utf-8")).hexdigest()


def missing_dependencies(root):
    missing = []
    for line in (root / "requirements.txt").read_text(encoding="utf-8-sig").splitlines():
        match = re.match(r"^([A-Za-z0-9][A-Za-z0-9._-]*)", line.strip())
        if match:
            name = match.group(1)
            try:
                importlib.metadata.version(name)
            except importlib.metadata.PackageNotFoundError:
                missing.append(name)
    return missing


def port_in_use():
    try:
        with socket.create_connection(("127.0.0.1", 8090), timeout=1):
            return True
    except OSError:
        return False


def current_service(root):
    try:
        # A local check must not go through a configured HTTP proxy.
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(URL + "/api/health", timeout=1) as response:
            data = json.load(response)
        return (isinstance(data, dict) and data.get("status") == "ok"
                and data.get("service") == "signal-desk"
                and data.get("workspace_id") == workspace_id(root))
    except (OSError, ValueError, urllib.error.URLError):
        return False


def stop_child(child):
    if child.poll() is None:
        child.terminate()
        try:
            child.wait(timeout=5)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()


def open_workbench():
    print("[通话评测实验室] 服务已就绪，正在打开工作台...", flush=True)
    try:
        opened = webbrowser.open(URL)
    except webbrowser.Error as exc:
        print(f"浏览器打开失败：{exc}", flush=True)
        opened = False
    if not opened:
        print(f"请在浏览器打开 {URL}", flush=True)


def main(root=ROOT):
    if sys.version_info[:2] != (3, 12):
        print("需要 Python 3.12，请运行 安装.bat。", flush=True)
        return 1
    missing = missing_dependencies(root)
    if missing:
        print("缺少项目依赖：" + ", ".join(missing) + "。请先运行 安装.bat。", flush=True)
        return 1
    if port_in_use():
        if current_service(root):
            print("已确认 8090 上是当前项目的服务，复用现有控制台。", flush=True)
            open_workbench()
            return 0
        print("8090 端口已占用，但不是可确认的当前项目服务。未打开网页，也不会停止其他进程。"
              "请检查原服务控制台；确认不再需要时手动停止，再运行 启动.bat。", flush=True)
        return 1

    child = None
    try:
        print("正在启动本地服务；首次加载依赖可能较慢。请保留此控制台，按 Ctrl+C 停止。", flush=True)
        child = subprocess.Popen([sys.executable, str(root / "server" / "main.py")], cwd=root)
        deadline = time.monotonic() + START_TIMEOUT
        while True:
            code = child.poll()
            if code is not None:
                print(f"服务提前退出（退出码 {code}），请查看上方原始错误。"
                      "若缺少依赖，请重新运行 安装.bat。", flush=True)
                return 1
            if current_service(root):
                if child.poll() is not None:
                    continue
                open_workbench()
                code = child.wait()
                if code:
                    print(f"服务退出（退出码 {code}），请查看上方原始错误。", flush=True)
                return 0 if code == 0 else 1
            if time.monotonic() >= deadline:
                print(f"{START_TIMEOUT} 秒内未通过健康检查，已停止本次启动的子进程。"
                      "请查看上方错误；依赖有问题时重跑 安装.bat，修复后再运行 启动.bat。", flush=True)
                return 1
            time.sleep(0.25)
    except KeyboardInterrupt:
        print("\n正在停止本次启动的服务...", flush=True)
        if child is not None:
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
        return 0
    except OSError as exc:
        print(f"启动失败：{exc}。请检查项目环境并运行 安装.bat。", flush=True)
        return 1
    finally:
        if child is not None:
            stop_child(child)


if __name__ == "__main__":
    raise SystemExit(main())
