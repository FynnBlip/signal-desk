"""Run browser acceptance with a temporary sample service and read-only local checks."""
import os
import socket
import subprocess
import tempfile
from pathlib import Path
from threading import Thread
from time import monotonic, sleep

from fastapi.staticfiles import StaticFiles
import uvicorn

from sample import sample_app
from start import NEXT, PUBLIC


def main():
    with tempfile.TemporaryDirectory(prefix="sample-qa-", dir=NEXT / ".runtime") as temp, socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        app = sample_app(Path(temp))

        @app.get("/api/next/workspace")
        def workspace():
            return {"profile": "sample", "data_path": temp}

        app.mount("/", StaticFiles(directory=PUBLIC, html=True))
        server = uvicorn.Server(uvicorn.Config(app, log_level="error"))
        thread = Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            deadline = monotonic() + 10
            while not server.started:
                if not thread.is_alive() or monotonic() > deadline:
                    raise RuntimeError("Sample service did not start")
                sleep(.05)
            env = dict(os.environ, SIGNAL_DESK_SAMPLE_URL=f"http://127.0.0.1:{port}")
            for test in ("verify.cjs", "verify-space.cjs", "verify-review.cjs", "verify-themes.cjs"):
                subprocess.run(["node", test], cwd=NEXT, env=env, check=True, timeout=150)
        finally:
            server.should_exit = True
            thread.join(timeout=10)


if __name__ == "__main__":
    main()
