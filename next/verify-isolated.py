"""Offline smoke test, using a disposable copy of local V2/V3 benchmark inputs."""
import json
import os
from pathlib import Path
import shutil
import sys
from tempfile import TemporaryDirectory
import time
from unittest.mock import patch

from fastapi.testclient import TestClient
from start import NEXT, real_app


def browser_check(app,root):
    import socket
    import subprocess
    import uvicorn
    from threading import Thread
    from fastapi.staticfiles import StaticFiles
    from start import PUBLIC

    @app.get("/api/next/workspace")
    def workspace():
        return {"profile":"local","data_path":str(root/"data")}

    app.mount("/", StaticFiles(directory=PUBLIC, html=True))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(app, log_level="error"))
        thread = Thread(target=server.run, kwargs={"sockets":[sock]}, daemon=True)
        thread.start()
        try:
            deadline = time.monotonic()+12
            while not server.started:
                if time.monotonic()>deadline:
                    raise RuntimeError("Temporary guide server failed to start")
                time.sleep(.05)
            subprocess.run(["node","verify-studio.cjs" if "--studio" in sys.argv else "verify-guide.cjs",str(port),str(root)],cwd=NEXT,check=True,timeout=220)
        finally:
            server.should_exit = True
            thread.join(timeout=10)


def main():
    source = NEXT / ".runtime" / "local"
    os.environ["DEEPSEEK_API_KEY"] = ""
    if "--studio" in sys.argv:
        os.environ.pop("AUDIOBOX_CHECKPOINT",None)
    else:
        os.environ["AUDIOBOX_CHECKPOINT"] = str(source / "models/audiobox-aesthetics/checkpoint.pt")
    with TemporaryDirectory(prefix="qa-", dir=NEXT / ".runtime") as temp:
        root = Path(temp).resolve()
        if "--studio" in sys.argv:
            return browser_check(real_app(root),root)
        pointer = Path("data/voice/active_cohort.json")
        cohort = json.loads((source / pointer).read_text(encoding="utf8"))["cohort_id"]
        assert Path(cohort).name == cohort and cohort not in (".", "..")
        for rel in [Path("data/voice/cohorts") / cohort, Path("data/noise")]:
            shutil.copytree(source / rel, root / rel)
        shutil.copy2(source / pointer, root / pointer)
        app = real_app(root)
        backend = sys.modules["server.main"]
        loop = backend.loop
        assert not loop.DEEPSEEK_API_KEY and loop.PROJECT_ROOT == root
        assert all(module.PROJECT_ROOT == root for module in
                   (backend.channel, backend.evaluate, backend.tts, backend.voice, backend.denoise, backend.corpus))
        bench = loop._golden_benchmark_context()["root"]
        original = source / bench.relative_to(root)
        assert (original / "scores.json").is_file(), "Requires a populated local benchmark cache"
        shutil.copytree(original, bench)
        cache = json.loads((bench / "scores.json").read_text(encoding="utf8"))
        # Copy path keys only. All hashes, scores and evaluator signatures stay unchanged.
        relocated = {str(root / Path(k).relative_to(source)): v for k, v in cache.items()}
        first = next(k for k in relocated if "cohorts" in Path(k).parts)
        relocated.pop(first)
        (bench / "scores.json").write_text(json.dumps(relocated), encoding="utf8")
        score = loop.evaluate.score_files
        def fresh(predictor, paths, **options):
            assert paths == [first], f"Unexpected cache misses: {len(paths)}"
            return score(predictor, paths, **options)

        if "--browser" in sys.argv:
            with patch.object(loop.evaluate, "score_files", side_effect=fresh) as inference:
                browser_check(app,root)
                assert inference.call_count == 1
            return

        with TestClient(app) as client, patch.object(loop.evaluate, "score_files", side_effect=fresh) as inference:
            plan = {"experiment_id":None, "previous_candidate":None,
                    "baseline":"v2","candidate":"v3","start":True}
            run = client.post("/api/loop/plan",json=plan).json()
            assert run["status"]=="ok", run
            deadline = time.monotonic()+180
            while True:
                current = client.get("/api/next/job").json()
                if current["state"] != "running":
                    break
                assert time.monotonic()<deadline, current["stage"]
                time.sleep(.35)
            assert current["state"]=="done", current.get("message")
            assert inference.call_count == 1
            result = client.get("/api/next/pending",params={"run":run["run_id"]}).json()
            assert len(result["rows"])==156
            assert client.post("/api/loop/plan",json=plan).json()["status"]=="error"
            stem = result["blind_pairs"][0]["stem"]
            for side in ("A","B"):
                assert client.get(f'/api/loop/blind/audio/{run["run_id"]}/{stem}/{side}').content.startswith(b"RIFF")
            vote = client.post("/api/loop/listen",json={"run_id":run["run_id"],"stem":stem,"pick":"tie"}).json()
            assert vote["status"]=="ok" and "selected_role" not in vote["listening"]
            payload = {key:result[key] for key in ("experiment_id","run_id","decision")}
            saved = client.post("/api/loop/apply",json=payload).json()
            assert len(saved["rounds"]) == 1
            assert client.post("/api/loop/apply",json=payload).json()["status"]=="error"
            item = client.get("/api/next/overview").json()["rounds"][0]
            assert item["metrics"]["paired"]==156
            path = f'/api/next/history-audio/{item["experiment_id"]}/{item["run_id"]}/{stem}/candidate'
            assert client.get(path).content.startswith(b"RIFF")
            print("PASS isolated V2/V3: 156 pairs, 1 fresh AudioBox score, blind audio, vote, archive, replay")
            print(item["judge"]["regular_delta"], item["metrics"]["regressed"],item["judge"]["verdict"])


if __name__ == "__main__":
    main()
