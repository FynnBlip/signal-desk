"""Local, all-or-nothing import of declared synthetic benchmark speech.

No credentials, network, clustering, or activation. Declarations are not speech verification.
"""
import datetime
import hashlib
import io
import json
import os
import re
import shutil
import uuid
from pathlib import Path, PureWindowsPath

import numpy as np
import soundfile as sf

SCHEMA = "signal-desk.voice-import.v1"
# Only the last validated cohort's digests are retained, never WAV bytes.
_verified_pcm_by_file_hash = {}


def _text(value):
    return isinstance(value, str) and bool(value.strip())


def _audio(blob):
    with sf.SoundFile(io.BytesIO(blob)) as stream:
        if stream.format not in {"WAV", "WAVEX"}:
            raise ValueError("必须为 WAV")
        rate = stream.samplerate
        if stream.channels != 1 or not 8000 <= rate <= 48000 or stream.frames < rate * .25:
            raise ValueError("要求单声道、8–48 kHz、时长至少 0.25 秒")
        samples = stream.read(dtype="float32")
    if not np.isfinite(samples).all() or not np.any(samples):
        raise ValueError("音频为空、全静音或含非有限数值")
    # Detect identical decoded samples even if WAV headers differ.
    signature = hashlib.sha256(str(rate).encode() + samples.astype('<f4').tobytes()).hexdigest()
    return {"sample_rate": rate, "frames": len(samples), "duration_s": len(samples) / rate,
            "audio_sha256": signature}


def _prepare(manifest_path):
    path = Path(manifest_path).resolve()
    errors, prepared = [], []

    def error(code, message, index=None):
        errors.append({"code": code, "message": message, "index": index})

    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        if not isinstance(data, dict):
            raise ValueError("manifest 必须为对象")
    except (OSError, ValueError) as exc:
        return {}, [], [{"code": "manifest", "message": str(exc), "index": None}]
    if data.get("schema") != SCHEMA:
        error("schema", "不支持的导入 schema")
    if data.get("evidence_tier") != "synthetic_tts":
        error("tier", "正式导入只接受 synthetic_tts；real_device 仅作旁证，未知来源不能用于晋级")
    for key in ("version_label", "probe_text"):
        if not _text(data.get(key)):
            error("declaration", f"缺少 {key}")
    source = data.get("source")
    if not isinstance(source, dict):
        source = {}
    for key in ("description", "provider", "model", "rights"):
        if not _text(source.get(key)):
            error("declaration", f"缺少 source.{key}")
    if source.get("same_probe_text") is not True or source.get("distinct_voices") is not True:
        error("declaration", "须明确声明 same_probe_text=true、distinct_voices=true；不代表自动认证")
    if data.get("language_scope") != "mandarin":
        error("declaration", "当前固定基准要求声明 language_scope=mandarin")
    items = data.get("items")
    if not isinstance(items, list):
        items = []
    if len(items) != 26:
        error("count", "固定基准必须包含 26 个不同音色")
    ids, hashes, audio_hashes = set(), set(), set()
    for index, item in enumerate(items, 1):
        if not isinstance(item, dict):
            error("item", "条目必须为对象", index)
            continue
        vid = item.get("voice_id")
        if not _text(vid):
            error("voice_id", "缺少 voice_id", index)
        elif vid.strip() in ids:
            error("duplicate_voice", "重复 voice_id", index)
        else:
            ids.add(vid.strip())
        if item.get("probe_text") != data.get("probe_text"):
            error("probe", "条目 probe_text 必须与统一探针完全一致", index)
        if item.get("evidence_tier", data.get("evidence_tier")) != "synthetic_tts":
            error("tier", "不能混入其他来源层级", index)
        digest = item.get("sha256")
        if not isinstance(digest, str) or not re.fullmatch('[0-9a-fA-F]{64}', digest):
            error("hash", "sha256 必须为 64 位十六进制内容哈希", index)
            continue
        rel = item.get("path")
        if (not _text(rel) or PureWindowsPath(rel).drive or PureWindowsPath(rel).root
                or ':' in rel or Path(rel).is_absolute() or '..' in PureWindowsPath(rel).parts):
            error("path", "仅允许包内相对 WAV 路径，禁止绝对路径、上级目录和数据流", index)
            continue
        audio = (path.parent / rel).resolve()
        if not audio.is_relative_to(path.parent) or audio.suffix.lower() != '.wav':
            error("path", "路径越界或不是 .wav（含符号链接）", index)
            continue
        try:
            blob = audio.read_bytes()
        except OSError as exc:
            error("file", f"文件缺失或无法读取：{exc}", index)
            continue
        actual = hashlib.sha256(blob).hexdigest()
        if actual != digest.lower():
            error("hash_mismatch", "文件内容与 sha256 不符", index)
        if actual in hashes:
            error("duplicate_content", "重复文件内容", index)
        hashes.add(actual)
        try:
            metadata = _audio(blob)
        except (ValueError, RuntimeError) as exc:
            error("audio", f"无效音频：{exc}", index)
            continue
        if metadata['audio_sha256'] in audio_hashes:
            error("duplicate_audio", "解码后的音频内容重复", index)
        audio_hashes.add(metadata['audio_sha256'])
        prepared.append(({"index": index, "voice_id": vid, "voice_name": item.get("voice_name") or vid,
                          "filename": f"{index:03d}__voice.wav", "kind": "imported",
                          "status": "ok", "sha256": actual, "bytes": len(blob), **metadata}, blob))
    return data, prepared, errors


def import_cohort(manifest_path, project_root, *, dry_run=False, cohort_id=None):
    """Validate everything before writing. Publish a new cohort only; never activate."""
    data, prepared, errors = _prepare(manifest_path)
    cid = cohort_id or 'import-' + uuid.uuid4().hex
    if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}', cid) or PureWindowsPath(cid).is_reserved():
        errors.append({"code": "id", "message": "Cohort ID 无效", "index": None})
    root = Path(project_root) / 'data/voice/cohorts'
    target = root / cid
    if target.exists():
        errors.append({"code": "exists", "message": "目标 Cohort 已存在，拒绝覆盖", "index": None})
    if errors:
        return {"status": "error", "errors": errors, "message": "导入预检失败，未写入 Cohort"}
    if dry_run:
        return {"status": "ok", "dry_run": True, "count": len(prepared), "message": "预检通过；文本与声线来源仅为声明，尚未导入或聚类"}
    root.mkdir(parents=True, exist_ok=True)
    # This directory becomes the published cohort, so inherit the workspace's ACL.
    staging = root.parent / ('.cohort-import-' + uuid.uuid4().hex)
    staging.mkdir()
    try:
        (staging / 'audio').mkdir()
        for item, blob in prepared:
            (staging / 'audio' / item['filename']).write_bytes(blob)
        manifest = {"schema_version": 1, "id": cid, "name": data['version_label'],
                    "version_label": data['version_label'], "provider": data['source']['provider'],
                    "model": data['source']['model'], "evidence_tier": "synthetic_tts",
                    "import_schema": SCHEMA, "source": data['source'], "source_verified": False,
                    "probe_text": data['probe_text'], "language_scope": "mandarin", "status": "ready",
                    "requested_count": 26, "completed_count": 26, "failed_count": 0,
                    "created_at": datetime.datetime.now().isoformat(timespec='seconds'),
                    "items": [item for item, _ in prepared]}
        (staging / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
        if target.exists():
            raise FileExistsError("目标已存在，拒绝覆盖")
        os.rename(staging, target)
        return {"status": "ok", "cohort_id": cid, "path": str(target), "count": 26,
                "message": "导入成功；请在声线聚类页选择资源，四簇聚类后手动锁定。来源声明未经自动认证。"}
    except OSError as exc:
        return {"status": "error", "message": f"导入未发布：{exc}"}
    finally:
        if staging.exists():
            shutil.rmtree(staging)


def validate_benchmark_cohort(manifest, folder):
    """Recheck provenance and stored bytes at activation and Loop input boundaries."""
    global _verified_pcm_by_file_hash
    previous = _verified_pcm_by_file_hash
    verified = {}
    if manifest.get('evidence_tier') != 'synthetic_tts':
        raise ValueError('来源未声明为 synthetic_tts；真人/未知来源不能进入正式基准，请使用有来源声明的资源包重新导入')
    items = manifest.get('items') or []
    if manifest.get('status') != 'ready' or len(items) != 26:
        raise ValueError('固定基准要求 26 个完整音色')
    ids, hashes, names = set(), set(), set()
    for item in items:
        if item.get('evidence_tier', manifest['evidence_tier']) != 'synthetic_tts':
            raise ValueError('固定基准不能混入真人或未知来源条目')
        vid, name = item.get('voice_id'), item.get('filename')
        if not _text(vid) or vid.strip() in ids:
            raise ValueError('固定基准音色身份缺失或重复')
        ids.add(vid.strip())
        if not _text(name) or Path(name).name != name or name in names:
            raise ValueError('固定基准音频文件名无效或重复')
        names.add(name)
        path = (Path(folder) / 'audio' / name).resolve()
        if not path.is_relative_to((Path(folder) / 'audio').resolve()):
            raise ValueError('固定基准音频路径越界')
        blob = path.read_bytes()
        digest = hashlib.sha256(blob).hexdigest()
        if item.get('status') != 'ok' or digest != item.get('sha256'):
            raise ValueError('固定基准音频缺失、未完成或哈希变化')
        pcm_hash = previous.get(digest)
        if pcm_hash is None:
            pcm_hash = _audio(blob)['audio_sha256']
        if pcm_hash in hashes:
            raise ValueError('固定基准音频内容重复')
        hashes.add(pcm_hash)
        verified[digest] = pcm_hash
    _verified_pcm_by_file_hash = verified
    return {item['filename']: item['voice_id'] for item in items}
