"""Adapter/Loop integration with fixture scores, never quality evidence."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import numpy as np
import soundfile as sf
from server import main

loop = main.loop
denoise = loop.denoise


class FixtureDut:
    mode = "ok"
    revision = "1"

    def health(self):
        return {"ready": True, "strength_mode": "fixture_gain"}

    def identity(self):
        return {"provider_version": self.revision, "model_artifact": "fixture", "model_artifact_sha256": ""}

    def validate(self, spec):
        if not 0 <= spec.get("strength", 1) <= 1:
            raise ValueError("invalid strength")

    def process(self, source, target, spec, session=None):
        audio, rate = sf.read(source)
        if self.mode == "raise":
            raise RuntimeError("fixture failure")
        if self.mode == "short":
            audio = audio[:10]
        if self.mode == "nan":
            audio[:] = np.nan
        sf.write(target, audio * spec.get("strength", 1), rate, subtype="FLOAT")
        return {"status": "ok", "strength_mode": "fixture_gain"}


class DenoiseProviderTests(unittest.TestCase):
    def test_fast_s_restarts_and_preserves_partial_hops(self):
        folder = Path(__file__).resolve().parents[1]/"third_party"/"fastenhancer"
        with patch.object(denoise, "MODEL_DIR", folder):
            session, rate = denoise.load_model("fastenhancer_s")
            self.assertEqual(rate, 16000)
            self.assertEqual(denoise.get_provider("fastenhancer_s").identity()["model_artifact_sha256"],
                             "d7c937d6b475dbe89a6e6a69853b685fe62d629f4c96077559c556ac6f8aaa2d")
            for n in [8000, 8192, 8193]:
                x = np.random.default_rng(n).normal(0, .02, n).astype("float32")
                first = denoise._denoise_fast_s(x, session)
                self.assertEqual(first.shape, x.shape)
                self.assertGreater(float(first.std()), 0)
                np.testing.assert_array_equal(first, denoise._denoise_fast_s(x, session))
            with self.assertRaises(ValueError):
                denoise.onnx_session((folder/"fastenhancer_s.onnx").read_bytes(), "dpdfnet2")

    def test_dp_streaming_window_and_delay(self):
        # An identity spectral filter delayed by four hops must recover the full
        # original including the very first sample and the final partial frame.
        class Filter:
            custom_metadata_map = {"erb_norm_init": ",".join(["1"]*32),
                                   "spec_norm_init": ",".join(["0.2"]*96)}

            def get_modelmeta(self):
                self.queue = [np.zeros((1,1,161,2), dtype="float32") for _ in range(4)]
                return self

            def run(self, names, inputs):
                self.queue.append(inputs["spec"].copy())
                return self.queue.pop(0), inputs["state_in"]

        for n in [159, 160, 8000, 8181]:
            audio = np.random.default_rng(n).normal(0, .1, n).astype("float32")
            output = denoise._denoise_dpdfnet2(audio, Filter())
            np.testing.assert_allclose(output, audio, atol=1e-6)

    def test_custom_round_snapshot_cache_and_audio(self):
        adapter = FixtureDut()
        with tempfile.TemporaryDirectory() as tmp, patch.object(loop, "PROJECT_ROOT", Path(tmp)), \
             patch.object(loop, "LOOP_DIR", Path(tmp) / "data/loop"), \
             patch.dict(denoise.PROVIDERS, {"fixture": adapter}):
            root = Path(tmp)
            configfile = root / "data/dut_versions.json"
            configfile.parent.mkdir(parents=True)
            configfile.write_text(json.dumps([{"id": "custom", "model": "fixture", "strength": .5}]))
            custom = next(v for v in loop.list_versions() if v["model"] == "fixture")
            sf.write(root / "in.wav", np.random.default_rng(5).normal(0, .01, 32000), 16000)
            sample = {"stem": "test", "clean": str(root / "in.wav"), "degraded": str(root / "in.wav"),
                      "denoised_root": str(root / "data/out"), "snr_db": 15, "scene_id": "OOFFICE", "noise_label": "office"}
            def matrix(*args, **kwargs):
                # Configuration edits during matrix preparation cannot change this run.
                configfile.write_text(json.dumps([{"id": "custom", "model": "fixture", "strength": .2}]))
                return [sample], {"root": root, "fingerprint": "fixture-matrix"}
            def scores(predictor, files, **kwargs):
                return {str(p): {"pq": 5.0} for p in files}
            with patch.object(loop, "prepare_golden_matrix", side_effect=matrix), \
                 patch.object(loop.evaluate, "load_predictor", return_value=object()), \
                 patch.object(loop.evaluate, "score_files", side_effect=scores):
                result = loop.run_round({"baseline": "v1", "candidate": custom["id"], "matrix": {"source": "golden"}})
            self.assertEqual(result["status"], "ok")
            self.assertEqual(result["version_specs"]["candidate"]["strength"], .5)
            self.assertTrue(Path(result["rows"][0]["candidate_path"]).is_file())
            pairs, assignments = loop.build_blind_pairs("custom-run", result["rows"], include_assignments=True)
            with patch.object(main, "PROJECT_ROOT", root), patch.dict(main.LOOP_BLIND_ASSIGNMENTS, {"custom-run": assignments}):
                for side in ("A", "B"):
                    response = main.loop_blind_audio("custom-run", "test", side)
                    self.assertTrue(Path(response.path).is_file())
            self.assertNotIn("fixture", json.dumps(pairs))
            state = {"baseline": "v1", "candidate": custom["id"], "rounds": [{**result, "round": 1, "decision": {}}]}
            self.assertIn(custom["id"], loop.build_markdown(state))
            with patch.object(main, "PROJECT_ROOT", root):
                options = main.loop_options()
            self.assertIn(custom["id"], [v["id"] for v in options["versions"]])
            self.assertEqual(loop.get_version(custom["id"])["strength"], .5)
            self.assertTrue(any(v["id"] != custom["id"] and v["model"] == "fixture" for v in loop.list_versions()))
            saved = result["version_specs"]["candidate"]
            self.assertEqual(loop.ensure_denoised([sample], saved)["created"], 0)
            adapter.revision = "2"
            with self.assertRaisesRegex(RuntimeError, "已变化"):
                loop._snapshot_version(saved)

    def test_round_staging_fits_windows_audio_path_budget(self):
        adapter = FixtureDut()
        with tempfile.TemporaryDirectory() as tmp, patch.dict(denoise.PROVIDERS, {"fixture": adapter}):
            root = Path(tmp)
            source = root / "input.wav"
            sf.write(source, np.ones(1600) * .01, 16000)
            parent = root / "data" / "loop" / "benchmarks" / ("m" * 36) / "denoised"
            sample = {"stem": "voice__" + "scene_" * 10, "degraded": str(source),
                      "denoised_root": str(parent)}
            version = {"id": "test", "model": "fixture", "strength": .5}
            output = loop._denoised_path(sample, version)
            # Simulate a libsndfile path ceiling with room for the final WAV.
            budget = len(str(output)) + 8
            process = adapter.process

            def with_path_budget(source_path, target, spec, session=None):
                self.assertLess(len(str(target)), budget)
                return process(source_path, target, spec, session)

            with patch.object(adapter, "process", side_effect=with_path_budget):
                self.assertEqual(loop.ensure_denoised([sample], version)["created"], 1)
            self.assertTrue(output.is_file())
            self.assertTrue(loop._denoise_identity_sidecar(output).is_file())

    def test_invalid_output_never_replaces_existing_file(self):
        adapter = FixtureDut()
        with tempfile.TemporaryDirectory() as tmp, patch.dict(denoise.PROVIDERS, {"fixture": adapter}):
            root = Path(tmp)
            source, target = root / "in.wav", root / "out.wav"
            sf.write(source, np.ones(1600) * .01, 16000)
            target.write_bytes(b"previous")
            for mode in ("nan", "short", "raise"):
                adapter.mode = mode
                with self.subTest(mode=mode), self.assertRaises((ValueError, RuntimeError)):
                    denoise.process(source, target, {"model": "fixture"})
                self.assertEqual(target.read_bytes(), b"previous")
            with self.assertRaises(ValueError):
                denoise.process(source, target, {"model": "unknown"})
            with self.assertRaises(ValueError):
                denoise.process(source, target, {"model": "noisereduce", "strength": float("nan")})
            sf.write(source, np.zeros(0), 16000)
            with self.assertRaises(ValueError):
                denoise.process(source, target, {"model": "fixture"})
