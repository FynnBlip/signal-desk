# -*- coding: utf-8 -*-
"""Evidence-tier contracts and the server-side no-cross-tier gate."""

import copy
import importlib.util
import unittest
from pathlib import Path
from unittest.mock import patch

from server import main
from server.contracts import LoopApplyRequest


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("sd_capture_evidence_test", ROOT / "modules" / "08_capture" / "evidence.py")
evidence = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(evidence)


def clean_record(**changes):
    record = {
        "tier": "real_device",
        "settings_reported": True,
        "processing": {
            "echo_cancellation": False,
            "noise_suppression": False,
            "auto_gain_control": False,
        },
        "dropped_frames": 0,
        "dropped_frame_indices": [],
        "clipped_samples": 0,
        "continuity_repaired": False,
    }
    record.update(changes)
    return record


class EvidenceGradeTests(unittest.TestCase):
    def test_explicit_clean_capture_is_grade_a_but_never_votes(self):
        item = evidence.build_real_device_evidence(clean_record())
        self.assertEqual(item["grade"], "grade_a")
        self.assertFalse(item["loop_vote_allowed"])

    def test_missing_browser_settings_is_grade_b(self):
        self.assertEqual(evidence.classify_real_device(clean_record(settings_reported=False)), "grade_b")

    def test_numeric_processing_flags_cannot_masquerade_as_booleans(self):
        for value in (0, 1, 0.0, 1.0, "false", [], {}):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "必须是 true"):
                record = clean_record()
                record["processing"]["noise_suppression"] = value
                evidence.build_real_device_evidence(record)

    def test_unreported_continuity_is_never_grade_a_even_after_normalisation(self):
        for key in ("dropped_frames", "dropped_frame_indices", "clipped_samples", "continuity_repaired"):
            with self.subTest(key=key):
                record = clean_record()
                del record[key]
                normalised = evidence.build_real_device_evidence(record)
                self.assertEqual(normalised["grade"], "grade_b")
                self.assertFalse(normalised["continuity_reported"])
                self.assertEqual(evidence.classify_real_device(normalised), "grade_b")

    def test_drops_and_clipping_are_grade_b(self):
        dropped = clean_record(dropped_frames=2, dropped_frame_indices=[17, 18])
        self.assertEqual(evidence.classify_real_device(dropped), "grade_b")
        self.assertEqual(evidence.classify_real_device(clean_record(clipped_samples=3)), "grade_b")

    def test_forced_processing_is_grade_c(self):
        record = clean_record(processing={
            "echo_cancellation": False,
            "noise_suppression": True,
            "auto_gain_control": False,
        })
        self.assertEqual(evidence.classify_real_device(record), "grade_c")

    def test_drop_count_must_match_recorded_indices(self):
        with self.assertRaisesRegex(ValueError, "断档序号数量一致"):
            evidence.build_real_device_evidence(clean_record(dropped_frames=1))

    def test_silent_continuity_repair_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "禁止用补零"):
            evidence.build_real_device_evidence(clean_record(continuity_repaired=True))

    def test_declared_grade_cannot_override_computed_grade(self):
        with self.assertRaisesRegex(ValueError, "应为 grade_a"):
            evidence.validate_real_device_evidence(clean_record(grade="grade_b"))

    def test_only_synthetic_tier_may_change_loop_state(self):
        self.assertTrue(evidence.loop_decision_guard("synthetic_tts")["allowed"])
        self.assertFalse(evidence.loop_decision_guard("real_device")["allowed"])
        self.assertFalse(evidence.loop_decision_guard(None)["allowed"])


class LoopTierGateTests(unittest.TestCase):
    def test_real_device_preview_cannot_promote(self):
        state = {
            "baseline": "v1", "candidate": "v2", "rounds": [],
            "evaluated_versions": [], "experiment_id": "tier-test",
        }
        preview = {
            "status": "ok", "run_id": "real-1", "experiment_id": "tier-test", "baseline": "v1", "candidate": "v2",
            "evidence_tier": "real_device", "judge": {"promoted": True},
            "decision": {"action": "accept", "allowed_actions": {"actions": ["accept"]}},
        }
        with patch.object(main, "LOOP_JOB", {"state": "done", "result": preview}), \
             patch.object(main.loop, "load_status", return_value=copy.deepcopy(state)), \
             patch.object(main.loop, "save_status") as save:
            result = main.loop_apply(LoopApplyRequest(experiment_id="tier-test", run_id="real-1", decision={"action": "accept"}))
        self.assertEqual(result["status"], "error")
        self.assertIn("真机证据只用于生态效度旁证", result["message"])
        save.assert_not_called()
        self.assertEqual(state["baseline"], "v1")


if __name__ == "__main__":
    unittest.main()
