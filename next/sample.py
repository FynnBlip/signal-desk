"""Isolated sample workflow. Scores are fixtures; WAV files are generated locally."""
from datetime import datetime
from pathlib import Path
import json
from speech import clip_path
import time
import uuid
import secrets

from fastapi import FastAPI, HTTPException
from workbench import ordered_rounds, summary, detail, identity
from starlette.responses import FileResponse

SCENES = [
    ("NPARK", "公园", 25, 0.64), ("OOFFICE", "办公室", 15, 0.73),
    ("PCAFETER", "咖啡厅", 10, 0.22), ("PRESTO", "食堂", 5, 0.45),
    ("TRAFFIC", "路口", 0, -0.32), ("TMETRO", "地铁", -10, -0.71),
]
STAGES = ["prepare", "dut", "evaluate", "decision"]


def sample_app(data: Path):
    app = FastAPI()
    saved = data / "experiment.json"
    state = json.loads(saved.read_text(encoding="utf-8")) if saved.exists() else {}
    state.setdefault("experiment_id", uuid.uuid4().hex)
    state.setdefault("baseline", "v1")
    state.setdefault("candidate", "v2")
    state.setdefault("rounds", [])
    job = {"state": "idle"}
    audio_dir = data / "audio"
    audio_dir.mkdir(exist_ok=True)

    def save():
        temp = saved.with_suffix(".tmp")
        temp.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")
        temp.replace(saved)

    # Opaque per-run assignment. Both versions always use the same utterance.
    pending_file = data / "pending.json"
    assignments = {}

    def persist_pending():
        stage = pending_file.with_suffix(".tmp")
        stage.write_text(json.dumps({"job":job,"assignments":assignments},ensure_ascii=False),encoding="utf-8")
        stage.replace(pending_file)

    if pending_file.exists():
        cached=json.loads(pending_file.read_text(encoding="utf-8"))
        found=cached["job"]["result"]
        if not saved.exists():
            state.update({key:found[key] for key in ("experiment_id","baseline","candidate")})
        if found["experiment_id"]==state["experiment_id"] and not any(
                item["run_id"]==found["run_id"] for item in state["rounds"]):
            job.update(cached["job"])
            assignments.update(cached["assignments"])


    def clip(stem, side):
        try:
            return FileResponse(clip_path(audio_dir,stem,side), media_type="audio/wav",
                                headers={"Cache-Control":"no-store"})
        except RuntimeError as exc:
            raise HTTPException(503,str(exc)) from exc

    def get_job():
        if job["state"] == "running":
            elapsed = time.monotonic() - job["started"]
            step = min(3, int(elapsed / 2.5))
            done = min(12, int(elapsed * 1.2))
            job.update(stage=STAGES[step], progress=min(100, int(elapsed * 10)), done=done)
            if elapsed >= 10:
                rows = []
                for scene, name, snr, change in SCENES:
                    for i in range(2):
                        baseline = round(6.3 + snr / 30 + i / 10, 2)
                        rows.append({"stem": f"{scene}-{i+1}", "scene_id": scene, "noise_label": name,
                                     "voice_name": ["参考音色 01", "参考音色 02"][i], "snr_db": snr,
                                     "baseline_pq": baseline, "candidate_pq": round(baseline + change - i * .08, 3)})
                result = {"status": "ok", "run_id": job["run_id"], "experiment_id": state["experiment_id"],
                          "candidate": state["candidate"], "baseline": state["baseline"], "evidence_tier": "sample",
                          "rows": rows, "blind_pairs": [{"stem": row["stem"]} for row in rows],
                          "decision": {"action": "no_solution", "reason": "模拟结果中，路口和地铁样本出现回退，建议保留当前基准。"},
                          "judge": {"regular_delta": .304, "gate_checks": [
                              {"label": "常规场景平均改善", "pass": True, "actual": "+0.304", "threshold": "> 0"},
                              {"label": "极端场景回退", "pass": False, "actual": "-0.790", "threshold": "≥ -0.500"},
                          ]}}
                assignments.clear()
                assignments.update({r["stem"]: secrets.choice(("baseline","candidate")) for r in rows})
                job.update(state="done", stage="review", result=result)
                persist_pending()
        return {k: v for k, v in job.items() if k != "started"}

    @app.get("/api/loop/status")
    async def status():
        return {**state, "benchmark": {"ready": True, "readiness": dict.fromkeys(["voice", "noise", "dut", "evaluator"], True)}}

    @app.get("/api/next/workspace")
    def workspace():
        return {"profile": "sample", "data_path": str(data)}

    @app.get("/api/next/overview")
    def overview(history: bool = False):
        rounds = ordered_rounds(state, {})
        return {**{key: state[key] for key in ("experiment_id", "baseline", "candidate")},
                "round_count": len(rounds),
                "rounds": [summary(item, i == 0) for i, item in enumerate(rounds if history else rounds[:3])]}

    @app.get("/api/next/readiness")
    async def readiness():
        return (await status())["benchmark"]

    @app.get("/api/next/round")
    def archived(experiment: str, run: str):
        for item in state["rounds"]:
            if identity(item) == (experiment, run):
                return detail(item)
        raise HTTPException(404, "未找到这轮样例。")

    @app.get("/api/next/pending")
    def pending(run: str):
        result = get_job().get("result")
        if not result or result["run_id"] != run:
            raise HTTPException(409, "样例轮次已变化")
        return result

    @app.get("/api/loop/options")
    async def options():
        return {"versions": [{"id": v, "label": v.upper()} for v in ("v1", "v2", "v3", "v4")]}

    @app.get("/api/next/job")
    async def public_job():
        current = get_job()
        if current.get("result"):
            current["result"] = {**summary(current["result"], True), "status": "ok"}
        return current

    @app.get("/api/loop/job")
    async def current():
        return get_job()

    @app.get("/api/loop/archive")
    async def archive():
        return {"rounds": state["rounds"]}

    @app.post("/api/loop/config")
    async def configure(payload: dict):
        if get_job()["state"] in {"running", "done"}:
            raise HTTPException(409, "当前任务需要先处理")
        state.update({k: payload[k] for k in ["candidate", "baseline"] if k in payload})
        save()
        return {"status": "ok"}

    @app.post("/api/loop/run")
    async def run():
        if get_job()["state"] in {"running", "done"} or not state["candidate"] or state["candidate"] == state["baseline"]:
            raise HTTPException(409, "请先选择有效版本并处理当前结果")
        job.clear()
        job.update(state="running", run_id=uuid.uuid4().hex, started=time.monotonic(), total=12)
        return get_job()

    @app.post("/api/loop/cancel")
    async def cancel():
        if get_job()["state"] == "running":
            job.update(state="cancelled")
        return get_job()

    @app.post("/api/loop/listen")
    async def listen(payload: dict):
        result = get_job().get("result")
        if not result or result["run_id"] != payload.get("run_id"):
            raise HTTPException(409, "该轮结果已变化")
        stem=payload.get("stem")
        if not isinstance(stem,str) or stem not in assignments or payload.get("pick") not in ("A","B","tie"):
            raise HTTPException(422,"请先选择有效的样例和听感")
        first=assignments[stem]
        sides={"A":first,"B":"candidate" if first=="baseline" else "baseline"}
        review={"run_id":result["run_id"],"stem":stem,"pick":payload["pick"],"sides":sides}
        with (data / "listening.jsonl").open("a", encoding="utf-8") as log:
            log.write(json.dumps(review, ensure_ascii=False) + "\n")
        return {"status":"ok","sides":sides}

    @app.post("/api/loop/apply")
    async def apply(payload: dict):
        result = get_job().get("result")
        if not result or any(payload.get(k) != result[k] for k in ["run_id", "experiment_id"]):
            raise HTTPException(409, "该轮结果已变化")
        action = payload.get("decision", {}).get("action")
        if action not in {"reject", result["decision"]["action"]}:
            raise HTTPException(400, "请确认本轮建议或放弃结果")
        if action != "reject":
            state["rounds"].append({**result, "round": len(state["rounds"]) + 1,
                                    "time": datetime.now().isoformat(timespec="seconds")})
            save()
        pending_file.unlink(missing_ok=True)
        job.clear()
        job["state"] = "idle"
        return {"status": "ok"}

    @app.get("/api/next/preview")
    def preview():
        return clip("NPARK-1","input")

    @app.get("/api/loop/blind/audio/{run}/{stem}/{side}")
    def blind_audio(run: str, stem: str, side: str):
        result = get_job().get("result")
        if result and run == result["run_id"] and side in {"A", "B"} and any(r["stem"] == stem for r in result["rows"]):
            first = assignments[stem]
            second = "candidate" if first == "baseline" else "baseline"
            return clip(stem,first if side == "A" else second)
        raise HTTPException(404)

    @app.get("/api/next/history-audio/{experiment}/{run}/{stem}/{side}")
    def history_audio(experiment: str, run: str, stem: str, side: str):
        if side in {"baseline", "candidate"}:
            for item in state["rounds"]:
                if (experiment, run) == (item["experiment_id"], item["run_id"]) and any(r["stem"] == stem for r in item["rows"]):
                    return clip(stem, side)
        raise HTTPException(404)

    return app
