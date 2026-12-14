"""Read models for the review UI. Never mutate the scoring ledger on navigation."""
from collections import defaultdict
import re
from math import isfinite
from pathlib import Path

from fastapi import APIRouter, HTTPException
from starlette.responses import FileResponse

ROUND_FIELDS = ("experiment_id", "run_id", "round", "time", "baseline", "candidate",
                "evidence_tier", "matrix_fingerprint")
SAMPLE_FIELDS = ("stem", "scene_id", "noise_label", "voice_name", "voice_id", "cluster_id",
                 "snr_db", "regular", "baseline_pq", "candidate_pq", "degraded_pq")
JUDGE_FIELDS = ("verdict", "regular_delta", "regular_worst_delta", "gate_checks",
                "gate_status", "regular_retreat", "n_regular", "n_extreme", "extreme_delta")


def pick(source, fields):
    return {key: source[key] for key in fields if key in source}


def identity(item):
    return (str(item.get("experiment_id") or "legacy"),
            str(item.get("run_id") or f'round-{item.get("round")}-{item.get("time") or ""}'))


def ordered_rounds(state, archive):
    # A confirmed run can be present in both stores. Prefer its current ledger record.
    unique = {identity(r): r for source in (archive, state) for r in source.get("rounds") or []}
    return sorted(unique.values(), key=lambda r: (r.get("time") or "", r.get("round") or 0), reverse=True)


def scores(rows):
    pairs = []
    for row in rows:
        a, b = row.get("baseline_pq"), row.get("candidate_pq")
        if all(type(v) in (int, float) and isfinite(v) for v in (a, b)):
            pairs.append((b - a, row))
    declines = [(delta, r) for delta, r in pairs if delta < 0]
    regular = [pair for pair in declines if pair[1].get("regular") is True]
    worst = min(regular or declines, key=lambda pair: pair[0], default=None)
    return {
        "count": len(rows), "paired": len(pairs), "regressed": len(declines),
        "mean": round(sum(d for d, _ in pairs) / len(pairs), 6) if pairs else None,
        "focus": {**pick(worst[1], SAMPLE_FIELDS), "delta": round(worst[0], 6)} if worst else None,
    }


def summary(item, include_scenes=False):
    rows = item.get("rows") or []
    result = {
        **pick(item, ROUND_FIELDS),
        "judge": pick(item.get("judge") or {}, JUDGE_FIELDS),
        "decision": pick(item.get("decision") or {}, ("action", "reason", "version")),
        "metrics": scores(rows),
    }
    if include_scenes:
        grouped = defaultdict(list)
        for row in rows:
            grouped[row.get("scene_id") or row.get("noise_label") or "unknown"].append(row)
        result["scenes"] = []
        for key, group in grouped.items():
            metrics = scores(group)
            result["scenes"].append({"id": key, "label": group[0].get("noise_label") or key,
                                     **pick(metrics, ("count", "paired", "regressed", "mean"))})
    return result


def detail(item):
    return {**summary(item, True),
            "rows": [pick(r, SAMPLE_FIELDS) for r in item.get("rows") or []]}


def matrix_source(root, key):
    # A saved comparison only refers to the noisy input in its own fixed matrix.
    if not isinstance(key, str) or not re.fullmatch(r"[0-9a-f]{16}/[^/\\:]+[.]wav",key):
        return None
    fingerprint, filename = key.split("/")
    folder = root / "loop" / "benchmarks" / ("golden-v1-" + fingerprint) / "matrix"
    path = (folder / filename).resolve()
    return path if path.parent == folder and path.is_file() else None


def review_router(backend, data):
    router = APIRouter(prefix="/api/next")
    loop = backend.loop
    root = data.resolve()

    def find(experiment, run):
        for source in (loop.load_status, loop.load_history_archive):
            for item in reversed(source().get("rounds") or []):
                if identity(item) == (experiment, run):
                    return item
        raise HTTPException(404, "找不到这轮评测，请从实验历史重新选择。")

    @router.get("/overview")
    def overview(history: bool = False):
        state = loop.load_status()
        items = ordered_rounds(state, loop.load_history_archive())
        return {**pick(state, ("experiment_id", "baseline", "candidate", "workspace_mode", "updated_at")),
                "round_count": len(items),
                "rounds": [summary(item, i == 0) for i, item in enumerate(items if history else items[:3])]}

    @router.get("/readiness")
    def readiness():
        return backend._golden_benchmark_readiness()

    @router.get("/benchmark")
    def benchmark():
        state = loop.load_status()
        blank = state.get("workspace_mode") == "blank" and not state.get("baseline") and not state.get("candidate")
        tournament = None if blank else loop.load_version_tournament(state.get("config"))
        return {"benchmark_run": bool(tournament and tournament.get("status") == "ok"),
                "version_summary": tournament["version_summary"] if tournament else
                loop.build_version_summary({**state, "rounds": []} if blank else state)}

    @router.get("/job")
    def job():
        with backend.JOB_LOCK:
            current = backend.LOOP_JOB
            public = pick(current, ("state", "run_id", "done", "total", "progress", "message",
                                    "stage", "cancel_requested", "started_at", "finished_at"))
            public["events"] = list(current.get("events") or [])[-20:]
            # Only counters, never the results, file paths or requests of other jobs.
            activities = []
            for kind, field in (("benchmark", "LOOP_BENCHMARK_JOB"), ("evaluate", "EVAL_JOB"),
                                ("cohort", "VOICE_COHORT_JOB"), ("regression", "VOICE_REGRESSION_JOB")):
                task = getattr(backend, field, None) or {}
                if task.get("state") == "running":
                    activities.append({"kind": kind, **pick(task, ("progress", "done", "total"))})
            trial=getattr(backend,"studio_task",{}).copy()
            if trial:
                activities.append({"kind":"denoise",**trial})
            if activities:
                public["activities"] = activities
            result = current.get("result")
            if result and result.get("status") == "ok":
                public["result"] = {**summary(result, True), "status": "ok"}
            return public

    @router.get("/round")
    def round_detail(experiment: str, run: str):
        item = find(experiment, run)
        result = detail(item)
        if item.get("matrix_fingerprint"):
            for raw, row in zip(item["rows"],result["rows"]):
                key = item["matrix_fingerprint"]+"/"+str(raw.get("degraded_file",""))
                if matrix_source(root,key):
                    row["replay"] = key
        return result

    @router.get("/pending")
    def pending(run: str):
        with backend.JOB_LOCK:
            result = backend.LOOP_JOB.get("result")
            if not result or result.get("run_id") != run or backend.LOOP_JOB.get("state") != "done":
                raise HTTPException(409, "待复核轮次已变化，请刷新。")
            return {**detail(result), "status": "ok",
                    "blind_pairs": [pick(p, ("stem",)) for p in result.get("blind_pairs") or []]}

    @router.get("/history-audio/{experiment}/{run}/{stem}/{side}")
    def history_audio(experiment: str, run: str, stem: str, side: str):
        if side not in {"baseline", "candidate"}:
            raise HTTPException(404)
        for row in find(experiment, run).get("rows") or []:
            if row.get("stem") != stem or not row.get(f"{side}_path"):
                continue
            path = Path(row[f"{side}_path"]).resolve()
            if path.is_relative_to(root) and path.suffix.lower() == ".wav" and path.is_file():
                return FileResponse(path, media_type="audio/wav")
        raise HTTPException(404, "本机工作区中没有此音频")

    return router
