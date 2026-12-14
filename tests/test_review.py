"""Read-only fixtures for the workbench, including simultaneous draft edits."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from fastapi import HTTPException
from next.workbench import detail, identity, ordered_rounds, scores, summary, review_router
from server import main
from server.contracts import ComparisonPlan


class ReviewTests(unittest.TestCase):
    def setUp(self):
        self.rows = [
            dict(stem="a", scene_id="road", baseline_pq=5, candidate_pq=5.5, regular=True),
            dict(stem="b", scene_id="road", baseline_pq=5, candidate_pq=4.75, regular=True),
            dict(stem="c", scene_id="metro", baseline_pq=5, candidate_pq=3, regular=False),
            dict(stem="d", scene_id="metro", baseline_pq=5, candidate_pq=None),
        ]
        self.item = dict(experiment_id="exp", run_id="one", rows=self.rows, time="2026-10-01")

    def test_scene_means_use_pairs_only_and_focus_regular_gate(self):
        result = summary(self.item, True)
        self.assertEqual(result["metrics"]["paired"], 3)
        self.assertEqual(result["metrics"]["regressed"], 2)
        self.assertEqual(result["metrics"]["focus"]["stem"], "b")
        self.assertEqual(result["scenes"][0]["mean"], .125)
        self.assertEqual(result["scenes"][1]["mean"], -2)
        self.assertIsNone(scores([{"candidate_pq": False, "baseline_pq": 4}])["mean"])
        self.assertIsNone(scores([])["focus"])

    def test_current_ledger_wins_without_merging_two_experiments(self):
        stale = dict(self.item, rows=[])
        other = dict(stale, experiment_id="other", time="2026-09-01")
        items = ordered_rounds({"rounds": [self.item]}, {"rounds": [other, stale]})
        self.assertEqual(items, [self.item, other])
        self.assertEqual(identity({"round": 1}), ("legacy", "round-1-"))

    def test_no_raw_audio_paths_or_assignments_in_review(self):
        self.rows[0].update(baseline_path="private", candidate_file="private", candidate_model="private")
        self.item.update(version_specs="private", decision={"action":"iterate", "extra":"private"})
        for view in (detail(self.item), summary(self.item, True)):
            self.assertNotIn("private", json.dumps(view))
        with TemporaryDirectory() as tmp, patch.object(main, "LOOP_JOB",
                {"state":"done","result":dict(self.item, status="ok", blind_pairs=[{"stem":"a","A":"private"}])}):
            api = {r.path:r.endpoint for r in review_router(main, Path(tmp)).routes}
            self.assertNotIn("private", json.dumps(api["/api/next/pending"]("one")))
            self.assertNotIn("rows", api["/api/next/job"]()["result"])
            with self.assertRaises(HTTPException):
                api["/api/next/pending"]("foreign")

    def test_job_strip_includes_only_live_counters(self):
        active = {"state":"running","progress":50,"done":1,"total":2,"result":"private","message":"private"}
        with TemporaryDirectory() as tmp, patch.object(main, "LOOP_JOB", {"state":"idle"}), \
                patch.object(main, "EVAL_JOB", active), patch.object(main, "VOICE_COHORT_JOB", {"state":"done"}):
            api = {r.path:r.endpoint for r in review_router(main, Path(tmp)).routes}
            self.assertEqual(api["/api/next/job"]()["activities"],
                             [{"kind":"evaluate","progress":50,"done":1,"total":2}])

    def test_audio_cannot_resolve_outside_workspace(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "data").mkdir()
            file = root / "orphan.wav"
            file.touch()
            self.rows[0]["baseline_path"] = str(file)
            api = {r.path:r.endpoint for r in review_router(main, root / "data").routes}
            with patch.object(main.loop, "load_status", return_value={"rounds":[self.item]}):
                with self.assertRaises(HTTPException) as error:
                    api["/api/next/history-audio/{experiment}/{run}/{stem}/{side}"]("exp","one","a","baseline")
                self.assertEqual(error.exception.status_code,404)

    def test_preview_prevents_draft_overwrite(self):
        preview={"state":"done","result":{"status":"ok","run_id":"one"}}
        with patch.object(main, "LOOP_JOB", preview), patch.object(main.loop, "save_status") as save:
            for result in [main.loop_config({"candidate":"v2"}),main.loop_new_experiment(),
                           main.loop_establish_baseline({"version":"v1"}),main.loop_benchmark_run(),
                           main.loop_run(main.LoopRunRequest())]:
                self.assertEqual(result["status"], "error")
            self.assertFalse(main._claim_loop_job(preview,"test"))
            self.assertEqual(preview["result"]["run_id"],"one")
            save.assert_not_called()

    def test_stale_plan_and_missing_inputs_cannot_commit(self):
        draft = dict(baseline="v1",candidate="v2",experiment_id="now")
        plan = ComparisonPlan(experiment_id="now",previous_candidate="v3",baseline="v1",candidate="v4",start=True)
        versions = [dict(id=v,ready=True) for v in ("v1","v2","v4")]
        with patch.object(main.loop, "load_status",side_effect=lambda:dict(draft)), \
             patch.object(main.loop,"list_versions",return_value=versions), \
             patch.object(main.loop,"save_status") as save, \
             patch.object(main,"_golden_benchmark_readiness",return_value={"ready":False}), \
             patch.object(main,"LOOP_JOB",{"state":"idle"}):
            with self.assertRaises(HTTPException) as error:
                main.loop_plan(plan)
            self.assertEqual(error.exception.status_code,409)
            plan.previous_candidate="v2"
            self.assertEqual(main.loop_plan(plan)["status"],"error")
            save.assert_not_called()
            plan.start=False
            self.assertEqual(main.loop_plan(plan)["candidate"],"v4")
            save.assert_called_once()

    def test_custom_scoring_accepts_arithmetic_only(self):
        def calculate(expr):
            return main.evaluate.eval_custom_formula(expr, 4, 3, 2, 1)
        self.assertEqual(calculate("round((PQ + pc) / 2, 2) + sqrt(CU) + CE ** 2"), 8.5)
        for expr in ("1/0", "10**10000000", "1e1000", "unknown(1)", "PQ.real", "[PQ]"):
            with self.subTest(expr=expr), self.assertRaises(ValueError):
                calculate(expr)


    def test_scoring_cache_uses_content_and_model_not_file_time(self):
        loop=main.loop
        with TemporaryDirectory() as tmp:
            audio=Path(tmp)/"input.wav"
            audio.write_bytes(b"one")
            original=loop._file_cache_signature(audio)
            cache={}
            loop._store_cached_scores(cache,str(audio),original,{"sha256":"model1"},{"pq":4})
            def lookup(model="model1"):
                return loop._lookup_cached_scores(cache[str(audio)],loop._file_cache_signature(audio),{"sha256":model})
            os.utime(audio,ns=(original["mtime_ns"],original["mtime_ns"]-1000000000))
            self.assertEqual(lookup(),{"pq":4})
            self.assertIsNone(lookup("model2"))
            audio.write_bytes(b"two")
            os.utime(audio,ns=(original["mtime_ns"],original["mtime_ns"]))
            self.assertIsNone(lookup())
