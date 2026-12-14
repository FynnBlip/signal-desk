"""Selective integration of PR #2: immutable PCM chunks, corroboration only.

Script prompts originate from AAAlenwow/signal-desk PR #2 (1d98e284).
The lifecycle and integrity checks are rewritten against local evidence.py.
"""
import array
import datetime
import hashlib
import importlib.util
import json
import math
import os
import re
import sys
import uuid
import wave
from contextlib import contextmanager
from pathlib import Path

SOURCE_ROOT = Path(__file__).resolve().parents[2]
ROOT = Path(os.environ.get("SIGNAL_DESK_WORKSPACE") or SOURCE_ROOT).resolve()
SESSIONS_ROOT = ROOT / 'data/real_capture/sessions'
SCRIPTS = json.loads(Path(__file__).with_name('scripts.json').read_text(encoding='utf-8'))
spec = importlib.util.spec_from_file_location('capture_evidence', Path(__file__).with_name('evidence.py'))
evidence = importlib.util.module_from_spec(spec)
spec.loader.exec_module(evidence)
ROUTES = ('phone_internal', 'wired_headset', 'bluetooth_hfp', 'bluetooth_le', 'usb_mic', 'unknown')
MAX_CHUNKS, MAX_CHUNK_BYTES, MAX_FRAMES = 1200, 384000, 57600000


def integer(value, name, maximum):
    if type(value) is not int or not 0 <= value <= maximum:
        raise ValueError(f'{name} 必须为 0–{maximum} 的整数')
    return value


def folder(session_id):
    if not isinstance(session_id, str) or not re.fullmatch(r'rc-[0-9a-f]{32}', session_id):
        raise ValueError('会话 ID 无效')
    path = SESSIONS_ROOT / session_id
    if not (path / 'session.json').is_file():
        raise ValueError('会话不存在')
    return path


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def write(path, data):
    temp = path.with_name('.' + path.name + '.tmp')
    try:
        temp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


@contextmanager
def locked(path):
    # File exclusivity also covers multiple worker processes. No stale-lock deletion.
    lock = path / '.write-lock'
    try:
        fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    except FileExistsError:
        raise ValueError('会话正在写入或封存，请稍后重试；若进程异常退出请检查锁文件')
    try:
        yield
    finally:
        os.close(fd)
        lock.unlink()


def create_session(payload):
    if payload.get('consent_local_recording') is not True:
        raise ValueError('必须确认录音者知情并同意本地保存')
    rate = integer(payload.get('sample_rate'), 'sample_rate', 96000)
    if rate < 8000 or payload.get('channel_count') != 1 or type(payload.get('channel_count')) is not int:
        raise ValueError('要求 8–96 kHz、单声道 PCM')
    route = payload.get('declared_route', 'unknown')
    if route not in ROUTES:
        raise ValueError('未知输入链路声明')
    processing = evidence._normalise_processing(payload.get('processing'))
    reported = payload.get('settings_reported', False)
    if type(reported) is not bool:
        raise ValueError('settings_reported 必须为布尔值')
    code = payload.get('speaker_code', 'SPK-01')
    if not isinstance(code, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,32}', code):
        raise ValueError('speaker_code 仅允许 1–32 位字母、数字、横线；不要填写姓名')
    sid = 'rc-' + uuid.uuid4().hex
    session = {'schema_version': 2, 'session_id': sid, 'tier': 'real_device',
               'created_at': datetime.datetime.now().isoformat(timespec='seconds'),
               'sample_rate': rate, 'channel_count': 1, 'speaker_code': code,
               'declared_route': route, 'route_verified': False, 'processing': processing,
               'settings_reported': reported, 'consent_local_recording': True,
               'device_label': str(payload.get('device_label') or '')[:200],
               'browser': str(payload.get('browser') or '')[:300]}
    path = SESSIONS_ROOT / sid
    (path / 'chunks').mkdir(parents=True)
    write(path / 'session.json', session)
    return {'status': 'ok', 'session': session}


def append_chunk(session_id, seq, frames, pcm):
    integer(seq, 'seq', MAX_CHUNKS - 1)
    integer(frames, 'frames', MAX_CHUNK_BYTES // 2)
    if not pcm or len(pcm) != frames * 2 or len(pcm) > MAX_CHUNK_BYTES:
        raise ValueError('PCM 字节数必须精确等于 frames × 2，且分片非空')
    path = folder(session_id)
    with locked(path):
        if (path / 'result.json').exists():
            raise ValueError('会话已封存，不能追加或改写')
        target = path / 'chunks' / f'{seq:04d}.pcm'
        if target.exists():
            if target.read_bytes() != pcm:
                raise ValueError('重复序号内容不一致，拒绝覆盖')
            return {'status': 'ok', 'duplicate': True}
        if sum(p.stat().st_size for p in (path / 'chunks').glob('*.pcm')) + len(pcm) > MAX_FRAMES * 2:
            raise ValueError('会话超过采集容量限制')
        temp = target.with_suffix('.tmp')
        try:
            temp.write_bytes(pcm)
            os.rename(temp, target)
        finally:
            temp.unlink(missing_ok=True)
        return {'status': 'ok', 'seq': seq, 'frames': frames}


def _segments(items, total):
    if not isinstance(items, list) or not items:
        return [], False
    result, end = [], 0
    for order, row in enumerate(items):
        if not isinstance(row, dict) or row.get('script_id') not in {s['id'] for s in SCRIPTS}:
            raise ValueError('脚本段 ID 无效')
        start = integer(row.get('start_frame'), 'start_frame', MAX_FRAMES)
        stop = integer(row.get('end_frame'), 'end_frame', MAX_FRAMES)
        if start != end or stop <= start or stop > total:
            raise ValueError('脚本段必须按顺序连续覆盖声明的 PCM 帧，不允许重叠或越界')
        result.append({'order': order, 'script_id': row['script_id'], 'start_frame': start, 'end_frame': stop})
        end = stop
    return result, end == total


def finalize_session(session_id, report):
    path = folder(session_id)
    with locked(path):
        result_path = path / 'result.json'
        if result_path.exists():
            return {'status': 'ok', 'result': read(result_path), 'reused': True}
        session = read(path / 'session.json')
        inventory = []
        samples = clipped = 0
        peak = square = 0
        for fp in sorted((path / 'chunks').glob('*.pcm')):
            pcm = fp.read_bytes()
            if len(pcm) % 2:
                raise ValueError('已保存 PCM 损坏，不能封存')
            values = array.array('h', pcm)
            if sys.byteorder != 'little':
                values.byteswap()
            samples += len(values)
            clipped += sum(abs(v) >= 32760 for v in values)
            peak = max(peak, max((abs(v) for v in values), default=0))
            square += sum(v * v for v in values)
            inventory.append({'seq': int(fp.stem), 'frames': len(values), 'sha256': hashlib.sha256(pcm).hexdigest()})
        expected, total = report.get('chunks'), report.get('total_frames')
        failures = report.get('client_upload_failures')
        if failures is not None:
            integer(failures, 'client_upload_failures', MAX_CHUNKS)
        known = expected is not None and total is not None
        missing, mismatch = [], []
        missing_frames = None
        if known:
            integer(total, 'total_frames', MAX_FRAMES)
            if not isinstance(expected, list) or len(expected) > MAX_CHUNKS:
                raise ValueError('chunks 必须为有界数组')
            for seq, row in enumerate(expected):
                if not isinstance(row, dict) or type(row.get('seq')) is not int or row['seq'] != seq:
                    raise ValueError('预期分片序号必须从 0 开始连续且不重复')
                if integer(row.get('frames'), 'frames', MAX_CHUNK_BYTES // 2) == 0:
                    raise ValueError('预期分片不能为空')
            if sum(r['frames'] for r in expected) != total:
                raise ValueError('预期分片总帧数与 total_frames 不符')
            actual = {r['seq']: r for r in inventory}
            missing = [r['seq'] for r in expected if r['seq'] not in actual]
            mismatch = [r['seq'] for r in inventory if r['seq'] >= len(expected) or r['frames'] != expected[r['seq']]['frames']]
            missing_frames = sum(expected[i]['frames'] for i in missing) if not mismatch else None
        segments, traced = _segments(report.get('segments'), total if known else samples)
        complete = known and not missing and not mismatch and samples == total and samples > 0
        continuity = bool(complete and failures == 0 and traced)
        record = evidence.build_real_device_evidence({
            'tier': 'real_device', 'processing': session['processing'], 'settings_reported': session['settings_reported'],
            'continuity_reported': continuity, 'dropped_frames': len(missing), 'dropped_frame_indices': missing,
            'clipped_samples': clipped, 'continuity_repaired': False})
        wav_name = None
        # No concatenation when completeness is unproven; retain each raw chunk.
        if complete:
            wav_name = 'mic.wav'
            with wave.open(str(path / wav_name), 'wb') as wav:
                wav.setnchannels(1)
                wav.setsampwidth(2)
                wav.setframerate(session['sample_rate'])
                for row in inventory:
                    wav.writeframesraw((path / 'chunks' / f"{row['seq']:04d}.pcm").read_bytes())
        result = {'schema_version': 2, 'session': session, 'tier': 'real_device', 'capture_grade': record['grade'],
                  'loop_vote_allowed': False, 'purpose': 'ecological_validity_corroboration',
                  'evidence': record, 'received_chunks': inventory, 'client_report': report,
                  'integrity': {'complete': bool(complete), 'continuity_reported': continuity,
                                'missing_sequences': missing, 'mismatched_sequences': mismatch,
                                'missing_pcm_frames': missing_frames, 'missing_frames_basis': 'client_declared' if missing_frames is not None else 'unknown',
                                'received_frames': samples, 'client_upload_failures': failures},
                  'segments': segments, 'segments_verified': False,
                  'metrics': {'clipped_samples': clipped, 'duration_s': samples / session['sample_rate'],
                              'peak_dbfs': 20 * math.log10(peak / 32768) if peak else None,
                              'rms_dbfs': 10 * math.log10(square / samples / 32768**2) if square and samples else None},
                  'wav': wav_name, 'wav_sha256': hashlib.sha256((path / wav_name).read_bytes()).hexdigest() if wav_name else None}
        write(result_path, result)
        return {'status': 'ok', 'result': result}
