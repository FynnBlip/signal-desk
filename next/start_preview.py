"""Start or reopen the local Windows preview without keeping a console window."""
import argparse
import http.client
import json
import msvcrt
import os
from pathlib import Path
import socket
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parent
RUNTIME = ROOT / ".runtime" / "local"
HOST = "127.0.0.1"
PORT = 8093
URL = f"http://{HOST}:{PORT}/"


def workspace_ready():
    connection = http.client.HTTPConnection(HOST, PORT, timeout=2)
    try:
        connection.request("GET", "/api/next/workspace")
        response = connection.getresponse()
        if response.status != 200:
            return False
        workspace = json.load(response)
        return (isinstance(workspace, dict)
                and workspace.get("profile") == "local"
                and workspace.get("data_path") == str(RUNTIME / "data"))
    except (OSError, ValueError, http.client.HTTPException):
        return False
    finally:
        connection.close()


def start_if_needed():
    RUNTIME.mkdir(parents=True, exist_ok=True)
    # A second double-click must not start a competing copy.
    with (RUNTIME / "launcher.lock").open("a+b") as lock:
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError as exc:
            raise RuntimeError("Signal Desk is already starting.") from exc

        if workspace_ready():
            return
        with socket.socket() as listener:
            listener.settimeout(1)
            if listener.connect_ex((HOST, PORT)) == 0:
                raise RuntimeError(f"Port {PORT} belongs to another workspace or service.")

        error_log = RUNTIME / "launcher.stderr.log"
        with (RUNTIME / "launcher.stdout.log").open("w") as out, error_log.open("w") as err:
            server = subprocess.Popen(
                [sys.executable, "-B", "start.py", "--profile", "local", "--copy-history", "--copy-resources"],
                cwd=ROOT, env={**os.environ, "PYTHONUTF8": "1"}, stdin=subprocess.DEVNULL,
                stdout=out, stderr=err, creationflags=subprocess.CREATE_NO_WINDOW,
            )
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline and server.poll() is None:
            if workspace_ready():
                return
            time.sleep(0.5)
        raise RuntimeError(f"Signal Desk did not start in time. See {error_log}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("-NoBrowser", action="store_true", help="Check startup without opening the browser.")
    args = parser.parse_args()
    try:
        start_if_needed()
        if not args.NoBrowser:
            os.startfile(URL)
    except (OSError, RuntimeError) as exc:
        print(exc, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
