# -*- coding: utf-8 -*-
"""05 降噪 DUT —— GTCRN / DeepFilterNet3 降噪闭环（第一版）。

复用旧项目 src/denoise_lab.py 的 ONNX 推理实现，去掉命令行入口，
按 通话评测实验室 模块化接口暴露 list_models / list_inputs / run。

数据红线：输入取 04 信道仿真 degraded wav（data/matrix/*.wav）；
输出按模型落 data/denoised/<model>/；每条 run 追加 denoise_runs.csv。
"""

import csv
import datetime
import hashlib
import importlib.metadata
import threading
import uuid
import os
import math
import re
from copy import deepcopy
from pathlib import Path

import librosa
import numpy as np
import onnxruntime as ort
import soundfile as sf
import torch

try:
    import noisereduce
    HAS_NOISEREDUCE = True
except Exception:  # pragma: no cover - 环境缺包时降级为不可用
    noisereduce = None
    HAS_NOISEREDUCE = False

SOURCE_ROOT = Path(__file__).resolve().parent.parent.parent
PROJECT_ROOT = Path(os.environ.get("SIGNAL_DESK_WORKSPACE") or SOURCE_ROOT).resolve()
MODEL_DIR = PROJECT_ROOT / "data" / "models" / "denoise"
MATRIX_DIR = PROJECT_ROOT / "data" / "matrix"
DENOISED_DIR = PROJECT_ROOT / "data" / "denoised"
TRACE_SCHEMA_VERSION = 3
TRACE_FIELDS = [
    "schema_version", "run_id", "timestamp", "slot_id", "provider_id",
    "provider_version", "model_artifact", "model_artifact_sha256", "strength", "strength_mode",
    "input", "input_sha256", "output", "output_sha256", "input_sample_rate",
    "work_sample_rate", "duration_s",
]
_TRACE_LOCK = threading.Lock()

MODEL_FILES = {
    "gtcrn": "gtcrn_simple.onnx",
    "fastenhancer_s": "fastenhancer_s.onnx",
    "deepfilternet3": "denoiser_model_deepfilternet3.onnx",
}
MODEL_SAMPLE_RATES = {
    "gtcrn": 16000,
    "fastenhancer_s": 16000,
    "dpdfnet2": 16000,
    "deepfilternet3": 48000,
    "noisereduce": None,
}
MODEL_LABELS = {
    "fastenhancer_s": "FastEnhancer-S · 16 kHz 流式",
    "dpdfnet2": "DPDFNet2 · 16 kHz 流式",
    "gtcrn": "GTCRN · 16kHz 通话流式",
    "deepfilternet3": "DeepFilterNet3 · 48kHz 全带",
    "noisereduce": "NoiseReduce · 谱门控（prop_decrease 强度旋钮）",
}


def _sha256_file(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _builtin_provenance(model):
    if model == "noisereduce":
        try:
            version = importlib.metadata.version("noisereduce")
        except importlib.metadata.PackageNotFoundError:
            version = "unknown"
        return {"provider_version": version, "model_artifact": "python:noisereduce", "model_artifact_sha256": ""}
    path = MODEL_DIR / MODEL_FILES[model]
    return {
        "provider_version": "onnx",
        "model_artifact": path.name,
        "model_artifact_sha256": _sha256_file(path) if path.is_file() else "",
    }


def _trace_path():
    """Choose a fixed-schema trace without rewriting legacy or malformed logs."""
    base = DENOISED_DIR / "denoise_runs_v3.csv"
    if not base.exists() or base.stat().st_size == 0:
        return base
    try:
        with base.open(encoding="utf-8-sig", newline="") as handle:
            header = next(csv.reader(handle), [])
    except OSError:
        header = []
    if header == TRACE_FIELDS:
        return base
    suffix = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    return DENOISED_DIR / f"denoise_runs_v3_{suffix}.csv"


def _append_trace(row):
    DENOISED_DIR.mkdir(parents=True, exist_ok=True)
    with _TRACE_LOCK:
        path = _trace_path()
        existed = path.exists() and path.stat().st_size > 0
        with path.open("a", newline="", encoding="utf-8-sig") as handle:
            writer = csv.DictWriter(handle, fieldnames=TRACE_FIELDS, extrasaction="ignore")
            if not existed:
                writer.writeheader()
            writer.writerow({key: row.get(key, "") for key in TRACE_FIELDS})
    return path


def _stft(x, n_fft=512, hop=256, win=512):
    """和官方推理脚本一致的 STFT：hann 窗开方，返回 [帧数, 频点, 2]"""
    return torch.stft(
        x, n_fft, hop, win, torch.hann_window(win).pow(0.5), return_complex=False
    )


def _denoise_dpdfnet2(audio, session):
    """Ceva DPDFNet2, 16 kHz. Flush four hops of delay before cropping."""
    meta = session.get_modelmeta().custom_metadata_map
    memory = np.zeros(45424, dtype=np.float32)
    for key, region in (("erb_norm_init", slice(32)), ("spec_norm_init", slice(32, 128))):
        values = np.array(meta[key].split(","), dtype=np.float32)
        if values.size != memory[region].size or not np.isfinite(values).all():
            raise ValueError("DPDFNet2 缺少归一化状态")
        memory[region] = values
    hop, delay = 160, 640
    phase = (np.arange(320) + .5) * (np.pi / 320)
    window = np.sin(np.pi / 2 * np.sin(phase)**2).astype(np.float32)
    padded = np.pad(audio, (0, delay + hop))
    centered = np.pad(padded, hop, mode="reflect")
    output = np.zeros_like(centered, dtype=np.float32)
    for start in range(0, len(padded)+1, hop):
        chunk = slice(start, start+320)
        spectrum = np.fft.rfft(centered[chunk] * window).astype(np.complex64)
        enhanced, memory = session.run(["spec_e", "state_out"], {
            "spec": spectrum.view(np.float32).reshape(1,1,161,2), "state_in": memory})
        # Vorbis windows one half-frame apart have complementary squared gains.
        output[chunk] += np.fft.irfft(enhanced.reshape(-1).view(np.complex64)) * window
    return output[hop+delay:hop+delay+len(audio)]


def _denoise_fast_s(audio, session):
    """DNS v1.0.0 waveform graph. Reset recurrent state for each recording.
    The 512-sample window incurs one hop of delay. Flush it even on exact hops.
    """
    hop = 256
    total = ((len(audio) + hop - 1) // hop + 1) * hop
    blocks = np.zeros((total // hop, hop), dtype=np.float32)
    blocks.ravel()[:len(audio)] = np.clip(audio, -1, 1)
    memory = {x.name: np.zeros(x.shape, dtype=np.float32)
              for x in session.get_inputs() if x.name.startswith("cache_in_")}
    for block in blocks:
        wave, *state = session.run(None, {"wav_in": block[None], **memory})
        block[:] = wave[0]
        memory = {f"cache_in_{i}": v for i, v in enumerate(state)}
    result = blocks.ravel()[hop:hop+len(audio)]
    if not np.isfinite(result).all():
        raise ValueError("FastEnhancer-S 输出异常")
    return result.clip(-1, 1)


def _denoise_gtcrn(audio, session):
    """GTCRN 逐帧推理（16k 单声道 numpy float32）。"""
    x = torch.from_numpy(audio)
    x = _stft(x)[None]  # [1, 频点, 帧数, 2]

    conv_cache = np.zeros([2, 1, 16, 16, 33], dtype="float32")
    tra_cache = np.zeros([2, 3, 1, 1, 16], dtype="float32")
    inter_cache = np.zeros([2, 1, 33, 16], dtype="float32")

    inputs = x.numpy()
    outputs = []
    for i in range(inputs.shape[-2]):
        out_i, conv_cache, tra_cache, inter_cache = session.run(
            [],
            {
                "mix": inputs[..., i : i + 1, :],
                "conv_cache": conv_cache,
                "tra_cache": tra_cache,
                "inter_cache": inter_cache,
            },
        )
        outputs.append(out_i)

    outputs = np.concatenate(outputs, axis=2)
    spec = (outputs[..., 0] + 1j * outputs[..., 1])[0]
    enhanced = librosa.istft(
        spec,
        n_fft=512,
        hop_length=256,
        win_length=512,
        window=np.hanning(512) ** 0.5,
    )
    return enhanced.astype("float32")


def _denoise_deepfilternet3(audio, session, atten_lim_db=0.0):
    """DeepFilterNet3 逐帧推理（48k 单声道 numpy float32）。"""
    hop_size = 480
    fft_size = 960

    input_audio = torch.from_numpy(audio).float()
    orig_len = input_audio.shape[0]

    hop_pad = (hop_size - orig_len % hop_size) % hop_size
    orig_len += hop_pad
    input_audio = torch.nn.functional.pad(input_audio, (0, fft_size + hop_pad))
    chunked_audio = torch.split(input_audio, hop_size)

    state = np.zeros(45304, dtype="float32")
    atten = np.zeros(1, dtype="float32")
    atten[0] = atten_lim_db

    enhanced = []
    for frame in chunked_audio:
        out = session.run(
            None,
            input_feed={
                "input_frame": frame.numpy(),
                "states": state,
                "atten_lim_db": atten,
            },
        )
        enhanced.append(torch.tensor(out[0]))
        state = out[1]

    enhanced_audio = torch.cat(enhanced).unsqueeze(0)  # [1, t]
    d = fft_size - hop_size
    enhanced_audio = enhanced_audio[:, d : orig_len + d]
    return enhanced_audio.squeeze(0).numpy().astype("float32")


def _denoise_noisereduce(audio, sr, prop_decrease=1.0):
    """NoiseReduce 谱门控降噪：prop_decrease 是真实、可引用的强度旋钮。

    1.0 = 100% 降噪，0.0 = 不降噪。非平稳模式，按输入采样率直接工作，
    不依赖 GPU；论文：Sainburg et al. 2020（PLoS Comp Bio），DOI 10.5281/zenodo.3243139。
    """
    if not HAS_NOISEREDUCE:
        raise RuntimeError("noisereduce 未安装，请先 pip install noisereduce")
    n_fft = 512 if sr <= 16000 else 1024
    enhanced = noisereduce.reduce_noise(
        y=audio,
        sr=sr,
        stationary=False,
        prop_decrease=prop_decrease,
        n_fft=n_fft,
    )
    enhanced = np.asarray(enhanced, dtype="float32")
    n = min(len(audio), len(enhanced))
    enhanced = enhanced[:n]
    if n < len(audio):
        enhanced = np.pad(enhanced, (0, len(audio) - n))
    return enhanced


def list_model_ids():
    """返回全部可用模型 id（ONNX 模型 + NoiseReduce 算法）。"""
    return [*PROVIDERS, *_imports()]


def _imports():
    folder = MODEL_DIR / "imports"
    return sorted(p.stem for p in folder.glob("*.onnx") if _adapter(p.stem)) if folder.exists() else []


def _adapter(name):
    if not isinstance(name, str):
        return None
    match = re.fullmatch(r"(gt|df|dp)-[0-9a-f]{12}", name)
    return {"gt":"gtcrn", "df":"deepfilternet3", "dp":"dpdfnet2"}[match[1]] if match else None


def onnx_session(data, adapter):
    # Load a single self-contained model from bytes. No external data paths.
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(data, sess_options=options, providers=["CPUExecutionProvider"])
    expected = ({"mix":[1,257,1,2], "conv_cache":[2,1,16,16,33], "tra_cache":[2,3,1,1,16],
                 "inter_cache":[2,1,33,16]} if adapter == "gtcrn"
                else {"input_frame":[480], "states":[45304], "atten_lim_db":[]})
    if adapter == "dpdfnet2":
        expected = {"spec": [1,1,161,2], "state_in": [45424]}
        meta = session.get_modelmeta().custom_metadata_map
        required = {"profile":"dpdfnet_16khz", "window_type":"vorbis", "n_fft":"320",
                    "hop_length":"160", "state_size":"45424", "sample_rate":"16000"}
        outputs = {x.name:x.shape for x in session.get_outputs() if x.type=="tensor(float)"}
        if (not required.items() <= meta.items() or
                outputs != {"spec_e":[1,1,161,2],"state_out":[45424]}):
            raise ValueError("请选用 DPDFNet2 的 16 kHz ONNX 文件")
    if adapter == "fastenhancer_s":
        expected = {"wav_in": [1, 256], **{f"cache_in_{i}": [1, 256] if i<2 else [1, 36, 48] for i in range(5)}}
        outputs = [(x.name, x.shape, x.type) for x in session.get_outputs()]
        if outputs != [(k.replace("_in", "_out"), shape, "tensor(float)") for k, shape in expected.items()]:
            raise ValueError("FastEnhancer-S 输出接口不匹配")
    inputs = {x.name:x.shape for x in session.get_inputs() if x.type=="tensor(float)"}
    if inputs != expected or len(inputs)!=len(session.get_inputs()):
        raise ValueError("ONNX 输入接口与所选适配器不匹配")
    return session


def load_model(model_name):
    adapter = _adapter(model_name)
    if not adapter and model_name not in MODEL_FILES:
        raise ValueError("不支持的降噪模型")
    path = MODEL_DIR / "imports" / (model_name+".onnx") if adapter else MODEL_DIR / MODEL_FILES[model_name]
    data = path.read_bytes()
    if adapter and not hashlib.sha256(data).hexdigest().startswith(model_name[3:]):
        raise ValueError("本地模型文件已变化，请重新导入")
    kind = adapter or model_name
    return onnx_session(data, kind), MODEL_SAMPLE_RATES[kind]


def _process_builtin(input_wav, output_wav, version_spec=None, session=None):
    """统一入口：输入一条 wav，输出降噪后的 wav。"""
    spec = dict(version_spec or {})
    model_name = spec.get("model", "noisereduce")
    atten_lim_db = float(spec.get("atten_lim_db", 0.0))
    strength = float(spec.get("strength", 1.0))

    audio, in_sr = sf.read(str(input_wav), dtype="float32")
    if audio.ndim > 1:
        audio = audio.mean(axis=1)

    if model_name == "noisereduce":
        # NoiseReduce 用自己的强度旋钮 prop_decrease，按输入采样率直接工作，不重采样。
        enhanced = _denoise_noisereduce(audio, in_sr, prop_decrease=strength)
        work_sr = in_sr
        strength_mode = "native_prop_decrease"
    else:
        if session is None:
            session, work_sr = load_model(model_name)
        else:
            work_sr = MODEL_SAMPLE_RATES[_adapter(model_name) or model_name]

        if in_sr != work_sr:
            audio_work = librosa.resample(audio, orig_sr=in_sr, target_sr=work_sr)
        else:
            audio_work = audio

        if (_adapter(model_name) or model_name) == "gtcrn":
            enhanced_work = _denoise_gtcrn(audio_work, session)
        elif _adapter(model_name) == "dpdfnet2":
            enhanced_work = _denoise_dpdfnet2(audio_work, session)
        elif model_name == "fastenhancer_s":
            enhanced_work = _denoise_fast_s(audio_work, session)
        else:
            enhanced_work = _denoise_deepfilternet3(audio_work, session, atten_lim_db)

        if in_sr != work_sr:
            enhanced = librosa.resample(enhanced_work, orig_sr=work_sr, target_sr=in_sr)
        else:
            enhanced = enhanced_work

        if model_name == "fastenhancer_s" or _adapter(model_name) == "dpdfnet2":
            # A round trip through the model rate can round up by one frame.
            enhanced = enhanced[:len(audio)]
        # ONNX 模型没有原生强度旋钮，暂用湿/干混合演示；NoiseReduce 走 prop_decrease。
        if strength < 1.0:
            n = min(len(audio), len(enhanced))
            enhanced = enhanced[:n] * strength + audio[:n] * (1.0 - strength)
        strength_mode = "wet_dry_demo"

    out_path = Path(output_wav)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_path), enhanced, in_sr)

    return {
        "status": "ok",
        "model": model_name,
        "input": str(input_wav),
        "output": str(out_path),
        "input_sample_rate": int(in_sr),
        "work_sample_rate": int(work_sr),
        "duration_s": round(len(audio) / in_sr, 2),
        "strength_mode": strength_mode,
        "version_spec": spec,
    }


def _builtin_models():
    """返回可用的降噪模型清单（含是否就绪）。"""
    models = []
    for model_id, filename in MODEL_FILES.items():
        path = MODEL_DIR / filename
        models.append(
            {
                "id": model_id,
                "name": MODEL_LABELS.get(model_id, model_id),
                "file": filename,
                "work_sample_rate": MODEL_SAMPLE_RATES[model_id],
                "bytes": path.stat().st_size if path.exists() else 0,
                "ready": path.exists(),
                "strength_mode": "wet_dry_demo",
            }
        )
    models.append(
        {
            "id": "noisereduce",
            "name": MODEL_LABELS.get("noisereduce", "noisereduce"),
            "file": "noisereduce (pip)",
            "work_sample_rate": MODEL_SAMPLE_RATES["noisereduce"],
            "bytes": 0,
            "ready": HAS_NOISEREDUCE,
            "strength_mode": "native_prop_decrease",
        }
    )
    return models


class BuiltinProvider:
    def __init__(self, model):
        self.model = model

    def health(self):
        return next(row for row in _builtin_models() if row["id"] == self.model)

    def identity(self):
        return _builtin_provenance(self.model)

    def validate(self, spec):
        if set(spec) - {"id", "model", "strength", "atten_lim_db", "dut_identity", "label"}:
            raise ValueError("内置降噪不支持这些参数")
        strength = spec.get("strength", 1.0)
        if isinstance(strength, bool) or not isinstance(strength, (int, float)) or not 0 <= strength <= 1:
            raise ValueError("strength 必须为 0–1 的有限数值")
        atten = spec.get("atten_lim_db", 0.0)
        if isinstance(atten, bool) or not isinstance(atten, (int, float)) or not math.isfinite(atten) or atten < 0:
            raise ValueError("atten_lim_db 必须为非负有限数值")

    def process(self, input_wav, output_wav, spec, session=None):
        return _process_builtin(input_wav, output_wav, spec, session)


# Trusted local registrations; extensions implement health/identity/validate/process.
PROVIDERS = {name: BuiltinProvider(name) for name in (*MODEL_FILES, "noisereduce")}


class ImportedProvider(BuiltinProvider):
    def health(self):
        path = MODEL_DIR / "imports" / (self.model + ".onnx")
        kind = _adapter(self.model)
        return {"id":self.model, "name":MODEL_LABELS[kind].split(" · ")[0]+" · "+self.model,
                "ready":path.is_file(), "work_sample_rate":MODEL_SAMPLE_RATES[kind],
                "strength_mode":"wet_dry_demo", "imported":True}

    def identity(self):
        path = MODEL_DIR / "imports" / (self.model + ".onnx")
        return {"provider_version":"onnx", "model_artifact":path.name,
                "model_artifact_sha256":_sha256_file(path) if path.is_file() else ""}


def get_provider(model):
    if _adapter(model):
        return ImportedProvider(model)
    if not isinstance(model, str) or not re.fullmatch(r"[a-zA-Z0-9_-]+", model) or model not in PROVIDERS:
        raise ValueError(f"未知降噪 Provider：{model}")
    return PROVIDERS[model]


def _provider_provenance(model):
    return deepcopy(get_provider(model).identity())


def list_models():
    rows = []
    for name in list_model_ids():
        provider = get_provider(name)
        try:
            rows.append({"name": name, **provider.health(), "id": name})
        except Exception as exc:
            rows.append({"id": name, "name": name, "ready": False, "message": str(exc)})
    return rows


def process(input_wav, output_wav, version_spec=None, session=None):
    """Validate and atomically publish provider output; failures leave no new cache."""
    spec = deepcopy(version_spec or {"model": "noisereduce", "strength": 1.0})
    model = spec.setdefault("model", "noisereduce")
    provider = get_provider(model)
    provider.validate(spec)
    if not provider.health().get("ready"):
        raise RuntimeError(f"降噪 Provider 未就绪：{model}，请检查依赖或模型权重")
    source, rate = sf.read(str(input_wav), always_2d=True)
    if not source.size or not np.isfinite(source).all():
        raise ValueError("输入 WAV 为空或含非有限数值")
    destination = Path(output_wav)
    destination.parent.mkdir(parents=True, exist_ok=True)
    # Keep libsndfile staging paths short even when a matrix stem has nested suffixes.
    temp = destination.with_name(f".dut-{uuid.uuid4().hex}.wav")
    try:
        result = provider.process(input_wav, temp, spec, session=session)
        if result.get("status") != "ok":
            raise RuntimeError(result.get("message") or "降噪执行失败")
        audio, out_rate = sf.read(str(temp), always_2d=True)
        # Existing frame-based ONNX code may round its final frame; never extend
        # this tolerance to third-party adapters or silently pad/truncate output.
        tolerance = 1024 if (_adapter(model) or model) in ("gtcrn", "deepfilternet3") else 0
        if (not audio.size or not np.isfinite(audio).all() or out_rate != rate
                or audio.shape[1] != 1 or abs(len(audio) - len(source)) > tolerance):
            raise ValueError("降噪输出不满足有限单声道、原采样率与时长契约")
        os.replace(temp, destination)
        return {**result, "model": model, "output": str(destination),
                "input_sample_rate": rate, "duration_s": len(source) / rate,
                "output_frames": len(audio), "version_spec": spec}
    finally:
        temp.unlink(missing_ok=True)


def list_inputs():
    """返回 data/matrix/ 下可用的 degraded wav（04 产物）。"""
    if not MATRIX_DIR.exists():
        return []
    return [{"name": p.name, "path": str(p)} for p in sorted(MATRIX_DIR.glob("*.wav"))]


def run(input_wav, model="noisereduce", strength=1.0):
    """对一条 degraded wav 跑降噪，落盘并按模型追加 CSV。"""
    try:
        get_provider(model).validate({"model": model, "strength": strength})
        strength = float(strength)
    except (ValueError, TypeError) as exc:
        return {"status": "error", "message": str(exc)}
    input_wav = Path(input_wav)
    if not input_wav.exists():
        return {"status": "error", "message": f"输入 wav 不存在：{input_wav}"}
    if model not in list_model_ids():
        return {
            "status": "error",
            "message": f"未知模型：{model}，可选 {list_model_ids()}",
        }

    out_dir = DENOISED_DIR / model
    suffix = "" if strength >= 1.0 else f"__s{int(round(strength * 100))}"
    output_wav = out_dir / f"{input_wav.stem}__{model}{suffix}.wav"

    try:
        result = process(str(input_wav), str(output_wav), {"model": model, "strength": strength})
    except Exception as exc:
        return {"status": "error", "message": str(exc)}

    if result.get("status") != "ok":
        return result

    provenance = _provider_provenance(model)
    row = {
        "schema_version": TRACE_SCHEMA_VERSION,
        "run_id": f"dn-{datetime.datetime.now().strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:8]}",
        "timestamp": datetime.datetime.now().isoformat(timespec="seconds"),
        "slot_id": "05_denoise",
        "provider_id": model,
        **provenance,
        "strength": strength,
        "strength_mode": result.get("strength_mode"),
        "input": str(input_wav),
        "input_sha256": _sha256_file(input_wav),
        "output": str(output_wav),
        "output_sha256": _sha256_file(output_wav),
        "input_sample_rate": result.get("input_sample_rate"),
        "work_sample_rate": result.get("work_sample_rate"),
        "duration_s": result.get("duration_s"),
    }
    csv_path = _append_trace(row)

    return {
        "status": "ok",
        "model": model,
        "strength": strength,
        "model_name": MODEL_LABELS.get(model, model),
        "input": str(input_wav),
        "output": str(output_wav),
        "filename": output_wav.name,
        "input_sample_rate": result.get("input_sample_rate"),
        "work_sample_rate": result.get("work_sample_rate"),
        "duration_s": result.get("duration_s"),
        "csv": str(csv_path),
        "run_id": row["run_id"],
        "trace_schema_version": TRACE_SCHEMA_VERSION,
        "strength_mode": result.get("strength_mode"),
        "input_sha256": row["input_sha256"],
        "output_sha256": row["output_sha256"],
    }
