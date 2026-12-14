# -*- coding: utf-8 -*-
"""Evidence-tier contract for synthetic benchmarks and real-device corroboration.

The independent capture surface uses this contract; it is not a Loop provider.
"""

from __future__ import annotations

from copy import deepcopy


SCHEMA_VERSION = 1
SYNTHETIC_TTS = "synthetic_tts"
REAL_DEVICE = "real_device"
TIERS = {SYNTHETIC_TTS, REAL_DEVICE}

GRADE_A = "grade_a"
GRADE_B = "grade_b"
GRADE_C = "grade_c"
GRADES = {GRADE_A, GRADE_B, GRADE_C}
PROCESSING_KEYS = ("echo_cancellation", "noise_suppression", "auto_gain_control")


def _nonnegative_int(value, field):
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise ValueError(f"{field} 必须是非负整数")
    return value


def _normalise_processing(value):
    if value is None:
        value = {}
    if not isinstance(value, dict):
        raise ValueError("processing 必须是对象")
    normalised = {}
    for key in PROCESSING_KEYS:
        setting = value.get(key)
        if setting is not None and not isinstance(setting, bool):
            raise ValueError(f"processing.{key} 必须是 true、false 或 null")
        normalised[key] = setting
    return normalised


def normalise_real_device_evidence(payload):
    """Validate and normalise one real-device evidence record without writing it."""
    if not isinstance(payload, dict):
        raise ValueError("真机证据必须是对象")
    tier = payload.get("tier", REAL_DEVICE)
    if tier != REAL_DEVICE:
        raise ValueError("真机证据的 tier 必须是 real_device")

    continuity_reported = all(key in payload for key in ("dropped_frames", "dropped_frame_indices", "clipped_samples", "continuity_repaired"))
    dropped = _nonnegative_int(payload.get("dropped_frames", 0), "dropped_frames")
    indices = payload.get("dropped_frame_indices", [])
    if not isinstance(indices, list):
        raise ValueError("dropped_frame_indices 必须是数组")
    if any(isinstance(item, bool) or not isinstance(item, int) or item < 0 for item in indices):
        raise ValueError("dropped_frame_indices 只能包含非负整数")
    if len(indices) != len(set(indices)):
        raise ValueError("dropped_frame_indices 不能重复")
    if len(indices) != dropped:
        raise ValueError("dropped_frames 必须与断档序号数量一致，不能静默补齐")

    clipped = _nonnegative_int(payload.get("clipped_samples", 0), "clipped_samples")
    repaired = payload.get("continuity_repaired", False)
    if repaired is not False:
        raise ValueError("禁止用补零或拼接掩盖断档；请保留原始不连续记录")
    settings_reported = payload.get("settings_reported", False)
    if not isinstance(settings_reported, bool):
        raise ValueError("settings_reported 必须是布尔值")

    normalised = {
        "schema_version": SCHEMA_VERSION,
        "tier": REAL_DEVICE,
        "settings_reported": settings_reported,
        "continuity_reported": continuity_reported and payload.get("continuity_reported", True) is True,
        "processing": _normalise_processing(payload.get("processing")),
        "dropped_frames": dropped,
        "dropped_frame_indices": list(indices),
        "clipped_samples": clipped,
        "continuity_repaired": False,
    }
    for key in ("capture_id", "device", "browser", "recorded_at", "wav_sha256"):
        if payload.get(key) is not None:
            normalised[key] = deepcopy(payload[key])
    return normalised


def classify_real_device(payload):
    """Grade provenance quality; the grade never grants Loop voting rights."""
    item = normalise_real_device_evidence(payload)
    processing = item["processing"]
    if any(processing[key] is True for key in PROCESSING_KEYS):
        return GRADE_C
    if (
        not item["settings_reported"]
        or not item["continuity_reported"]
        or any(processing[key] is None for key in PROCESSING_KEYS)
        or item["dropped_frames"] > 0
        or item["clipped_samples"] > 0
    ):
        return GRADE_B
    return GRADE_A


def build_real_device_evidence(payload):
    item = normalise_real_device_evidence(payload)
    item["grade"] = classify_real_device(item)
    item["loop_vote_allowed"] = False
    item["purpose"] = "ecological_validity_corroboration"
    return item


def validate_real_device_evidence(payload):
    item = build_real_device_evidence(payload)
    declared = payload.get("grade") if isinstance(payload, dict) else None
    if declared is not None and declared not in GRADES:
        raise ValueError("grade 必须是 grade_a、grade_b 或 grade_c")
    if declared is not None and declared != item["grade"]:
        raise ValueError(f"grade 与证据不一致：应为 {item['grade']}")
    return item


def loop_decision_guard(tier):
    """Only the controlled synthetic benchmark may change Loop state."""
    if tier == SYNTHETIC_TTS:
        return {"allowed": True, "tier": tier, "message": "固定合成基准可进入 Loop 判定"}
    if tier == REAL_DEVICE:
        return {
            "allowed": False,
            "tier": tier,
            "message": "真机证据只用于生态效度旁证，禁止参与晋级、回滚或版本迭代",
        }
    return {
        "allowed": False,
        "tier": tier,
        "message": "本轮结果缺少可验证的 evidence_tier，禁止写入 Loop 决策",
    }
