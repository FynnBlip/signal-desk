"""PR #2 capture guard retained; API accepts only corroboration recordings."""
import importlib.util
import os
import secrets
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, Body, HTTPException, Request
from fastapi.responses import FileResponse

spec = importlib.util.spec_from_file_location('real_capture', Path(__file__).resolve().parents[1] / 'modules/08_capture/capture.py')
capture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(capture)
router = APIRouter(prefix='/api/capture')
LOOPBACK = {'127.0.0.1', '::1', '::ffff:127.0.0.1'}


def guard(request):
    token = os.environ.get('SIGNAL_DESK_CAPTURE_TOKEN', '').strip()
    if token:
        if not secrets.compare_digest(request.headers.get('x-capture-token', ''), token):
            raise HTTPException(401, '采集 token 无效；请填写服务端配置的 token')
    elif not request.client or request.client.host not in LOOPBACK:
        raise HTTPException(403, '远端采集必须配置 SIGNAL_DESK_CAPTURE_TOKEN')
    origin = request.headers.get('origin')
    if origin and urlsplit(origin).netloc != request.headers.get('host'):
        raise HTTPException(403, '拒绝跨站采集请求')


def call(fn, *args):
    try:
        return fn(*args)
    except (ValueError, OSError) as exc:
        raise HTTPException(400, str(exc)) from exc


@router.get('/scripts')
def scripts(request: Request):
    guard(request)
    return {'scripts': capture.SCRIPTS, 'tier': 'real_device', 'loop_vote_allowed': False}


@router.post('/session')
def create(request: Request, payload: dict = Body(...)):
    guard(request)
    return call(capture.create_session, payload)


@router.post('/session/{session_id}/chunk')
async def chunk(session_id: str, request: Request, seq: int, frames: int):
    guard(request)
    parts, size = [], 0
    async for part in request.stream():
        size += len(part)
        if size > capture.MAX_CHUNK_BYTES:
            raise HTTPException(413, '分片过大')
        parts.append(part)
    return call(capture.append_chunk, session_id, seq, frames, b''.join(parts))


@router.post('/session/{session_id}/finalize')
def finalize(session_id: str, request: Request, payload: dict = Body(...)):
    guard(request)
    return call(capture.finalize_session, session_id, payload)


@router.get('/session/{session_id}')
def result(session_id: str, request: Request):
    guard(request)
    path = call(capture.folder, session_id)
    return {'status': 'ok', 'session': capture.read(path / 'session.json'),
            'result': capture.read(path / 'result.json') if (path / 'result.json').exists() else None}


@router.get('/audio/{session_id}')
def audio(session_id: str, request: Request):
    guard(request)
    path = call(capture.folder, session_id)
    if not (path / 'result.json').exists() or not capture.read(path / 'result.json').get('wav'):
        raise HTTPException(404, '未封存或完整性未确认，没有连续 WAV；原始分片保留')
    return FileResponse(path / 'mic.wav', media_type='audio/wav')
