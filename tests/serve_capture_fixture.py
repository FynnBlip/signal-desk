"""Isolated loopback capture server. All recordings discarded with temp directory."""
import sys
import tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from server import capture_routes
import uvicorn

if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='capture-test-') as tmp:
        capture_routes.capture.SESSIONS_ROOT=Path(tmp)
        app=FastAPI();app.include_router(capture_routes.router)
        app.mount('/',StaticFiles(directory=str(Path(__file__).resolve().parents[1]/'app'),html=True))
        uvicorn.run(app,host='127.0.0.1',port=8092)
