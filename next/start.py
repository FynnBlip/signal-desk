"""Run the Astryx workbench on a separate loopback origin and data directory."""
import argparse
import os
import importlib
import json
from pathlib import Path
import shutil
import sys

from fastapi.staticfiles import StaticFiles
from starlette.responses import FileResponse
import uvicorn

from workbench import review_router

NEXT = Path(__file__).resolve().parent
PROJECT = NEXT.parent
PUBLIC = NEXT / "public"


def snapshot_history(runtime):
    source = PROJECT / "data"
    target = runtime / "data"
    archive = source / "loop" / "archive"
    status = source / "loop" / "loop_status.json"
    for original in [status, *sorted(archive.glob("*.json"))]:
        if not original.is_file():
            continue
        relative = original.relative_to(source)
        saved = target / relative
        if saved.exists():
            continue
        document = json.loads(original.read_text(encoding="utf-8"))
        for item in document.get("rounds", []):
            for row in item.get("rows", []):
                for side in ("baseline", "candidate"):
                    key = side + "_path"
                    old = Path(row[key]).resolve() if row.get(key) else None
                    row.pop(key, None)
                    if old and old.is_relative_to(source.resolve()) and old.suffix.lower() == ".wav" and old.is_file():
                        copy = target / old.relative_to(source)
                        copy.parent.mkdir(parents=True, exist_ok=True)
                        if not copy.exists():
                            shutil.copy2(old, copy)
                        row[key] = str(copy)
        saved.parent.mkdir(parents=True, exist_ok=True)
        saved.write_text(json.dumps(document, ensure_ascii=False, indent=2), encoding="utf-8")


def snapshot_resources(runtime):
    """Copy known local inputs so the new UI can open existing audio tools."""
    resources = ("data/voice", "data/noise", "data/exam", "data/matrix",
                 "data/denoised", "data/models", "data/runs/evaluate", "data/eval/settings.json",
                 "data/dut_versions.json", "data/corpus/corpus.txt", "models/audiobox-aesthetics/checkpoint.pt")
    extensions = {".wav", ".json", ".csv", ".txt", ".pkl", ".onnx", ".pt", ".pth", ".th"}
    for relative in resources:
        origin = PROJECT / relative
        files = origin.rglob("*") if origin.is_dir() else (origin,)
        for source in files:
            if (not source.is_file() or source.suffix.lower() not in extensions
                    or not source.resolve().is_relative_to(PROJECT.resolve())):
                continue
            destination = runtime / source.relative_to(PROJECT)
            if destination.exists():
                continue
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, destination)


def real_app(runtime):
    # A workspace owns data, model weights and configuration, never executable code.
    os.environ["SIGNAL_DESK_WORKSPACE"] = str(runtime)
    sys.path.insert(0, str(PROJECT))
    backend = importlib.import_module("server.main")
    if backend.PROJECT_ROOT != runtime:
        raise RuntimeError("工作区目录不一致，请在独立进程启动 Signal Desk。")
    app = backend.app
    # Keep the API definitions. Swap the legacy root handlers and static mount.
    app.router.routes[:] = [route for route in app.router.routes
                            if getattr(route, "path", None) not in
                            {"/", "", "/index.html", "/tools.html", "/architecture.html", "/tokens.css"}]

    @app.get("/capture-worklet.js")
    def capture_worklet():
        return FileResponse(PROJECT / "app" / "capture-worklet.js", media_type="text/javascript")

    app.include_router(review_router(backend, runtime / "data"))

    # First-run practice owns a separate job, fixture audio and ledger.
    # Mount ahead of the UI fallback. No formal routes or model calls here.
    from studio import studio_router
    app.include_router(studio_router(backend, runtime))
    from sample import sample_app
    practice = runtime / "practice"
    practice.mkdir(parents=True, exist_ok=True)
    app.mount("/practice", sample_app(practice))
    return app


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", choices=["sample", "local"], default="sample")
    parser.add_argument("--port", type=int)
    parser.add_argument("--copy-history", action="store_true")
    parser.add_argument("--copy-resources", action="store_true")
    parser.add_argument("--checkpoint", type=Path, help="复制已有的 AudioBox checkpoint.pt 到本机隔离目录")
    args = parser.parse_args()
    port = args.port or (8092 if args.profile == "sample" else 8093)
    if port == 8090:
        parser.error("8090 留给原工作台，请为隔离实例指定其他端口")
    if (args.copy_history or args.copy_resources or args.checkpoint) and args.profile != "local":
        parser.error("资源复制选项只用于 local")
    if args.checkpoint and (not args.checkpoint.is_file() or args.checkpoint.stat().st_size == 0):
        parser.error("请指定非空的 AudioBox checkpoint 文件")
    if not (PUBLIC / "assets/main.js").is_file():
        parser.error("请先在 next 目录执行 npm ci 和 npm run build")
    runtime = (NEXT / ".runtime" / args.profile).resolve()
    data = runtime / "data"
    data.mkdir(parents=True, exist_ok=True)
    if args.copy_history:
        snapshot_history(runtime)
    if args.copy_resources:
        snapshot_resources(runtime)
    if args.checkpoint:
        checkpoint = runtime / "models/audiobox-aesthetics/checkpoint.pt"
        if not checkpoint.exists():
            checkpoint.parent.mkdir(parents=True, exist_ok=True)
            temporary = checkpoint.with_suffix(".part")
            shutil.copy2(args.checkpoint, temporary)
            temporary.replace(checkpoint)
    if args.profile == "sample":
        from sample import sample_app
        app = sample_app(data)
    else:
        app = real_app(runtime)

    @app.get("/api/next/workspace")
    def workspace():
        return {"profile": args.profile, "data_path": str(data)}

    @app.get("/tools.html", include_in_schema=False)
    @app.get("/setup.html", include_in_schema=False)
    @app.get("/architecture.html", include_in_schema=False)
    @app.get("/capture.html", include_in_schema=False)
    @app.get("/demo.html", include_in_schema=False)
    def compatible_desktop_links():
        return FileResponse(PUBLIC / "index.html", media_type="text/html")

    app.mount("/", StaticFiles(directory=PUBLIC, html=True), name="next-ui")
    uvicorn.run(app, host="127.0.0.1", port=port)


if __name__ == "__main__":
    main()
