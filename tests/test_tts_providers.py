"""Offline adapter contract tests; fixture audio is not speech evidence."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import numpy as np
import soundfile as sf
from server import main

tts = main.tts


class FixtureProvider:
    calls = []

    def __init__(self, env, model=None, parameters=None):
        self.model = model or env.get("TTS_MODEL") or "fixture-v1"
        self.parameters = dict(parameters or {})

    def identity(self):
        return {"schema_version": 2, "provider_id": "fixture", "model": self.model,
                "parameters": self.parameters, "adapter_version": "test-only"}

    def health(self):
        return {"ready": True, "connection_verified": False, "message": "test only"}

    def list_voices(self):
        return [{"voice_id": v, "name": v, "language": "zh-CN", "kind": "system"} for v in ("a", "b")]

    def synthesize(self, text, voice_id, output_dir=None, output_name=None):
        self.calls.append(self.identity())
        path = Path(output_dir) / (output_name or "fixture.wav")
        path.parent.mkdir(parents=True, exist_ok=True)
        sf.write(path, np.zeros(1600), 16000)
        return {"status": "ok", "file": str(path), "bytes": path.stat().st_size}


class TtsProviderTests(unittest.TestCase):
    def setUp(self):
        FixtureProvider.calls = []

    def test_page_catalog_default_and_cached_identity(self):
        identity = {"provider_id": "fixture", "model": "old-model", "parameters": {"speed": 1.2}}
        with tempfile.TemporaryDirectory() as tmp, patch.object(main.voice, "PROJECT_ROOT", Path(tmp)), \
             patch.dict(tts.PROVIDER_FACTORIES, {"fixture": FixtureProvider}), \
             patch.object(tts, "load_env", return_value={"TTS_PROVIDER": "fixture"}):
            catalog = tts.provider_status()
            self.assertEqual([r["id"] for r in catalog if r.get("default")], ["fixture"])
            folder = Path(tmp) / "data/voice/cohorts/cached"
            folder.mkdir(parents=True)
            (folder / "manifest.json").write_text(json.dumps({"identity": identity}), encoding="utf-8")
            self.assertEqual(main.voice.list_cohorts()[0]["identity"], identity)

    def test_minimax_success_via_real_http_route_with_mock_transport(self):
        import io
        from fastapi.testclient import TestClient
        from unittest.mock import Mock
        wav = io.BytesIO()
        sf.write(wav, np.zeros(1600), 32000, format="WAV")
        response = Mock(status_code=200)
        response.json.return_value = {"base_resp": {"status_code": 0}, "data": {"audio": wav.getvalue().hex()}}
        with tempfile.TemporaryDirectory() as tmp, patch.object(main, "PROJECT_ROOT", Path(tmp)), \
             patch.object(tts, "load_env", return_value={"MINIMAX_API_KEY": "test-key", "MINIMAX_GROUP_ID": "test-group"}), \
             patch.object(tts._SESSION, "post", return_value=response) as post, TestClient(main.app) as client:
            result = client.post('/api/tts/synthesize', json={"text": "测试", "voice_id": "a", "model": "test-model", "parameters": {"speed": 1.2}}).json()
            self.assertEqual(result["status"], "ok")
            self.assertEqual(result["audio"]["sample_rate"], 32000)
            self.assertEqual(post.call_args.kwargs["json"]["model"], "test-model")
            self.assertEqual(post.call_args.kwargs["json"]["voice_setting"]["speed"], 1.2)
            self.assertNotIn("test-key", json.dumps(result))

    def test_invalid_adapter_audio_is_not_success(self):
        with patch.dict(tts.PROVIDER_FACTORIES, {"fixture": FixtureProvider}), \
             patch.object(tts, "load_env", return_value={}), \
             patch.object(FixtureProvider, "synthesize", return_value={"status": "ok", "file": "missing.wav"}):
            self.assertEqual(tts.synthesize("t", "a", provider_id="fixture")["status"], "error")

    def test_unknown_and_missing_credentials_never_call_network(self):
        with patch.object(tts, "load_env", return_value={}), patch.object(tts._SESSION, "post") as post:
            self.assertEqual(tts.synthesize("text", "a")["status"], "error")
            self.assertEqual(main.tts_synthesize({"text": "t", "voice_id": "a", "provider_id": "unknown"})["status"], "error")
            self.assertEqual(tts.plan_voice_cohort()["status"], "error")
            post.assert_not_called()

    def test_http_and_cohort_dispatch_snapshot_and_resume(self):
        env = {"TTS_PROVIDER": "fixture", "TTS_MODEL": "fixture-v1"}
        with tempfile.TemporaryDirectory() as tmp, patch.dict(tts.PROVIDER_FACTORIES, {"fixture": FixtureProvider}), \
             patch.object(tts, "load_env", side_effect=lambda: dict(env)), patch.object(main, "PROJECT_ROOT", Path(tmp)):
            result = main.tts_synthesize({"text": "t", "voice_id": "a", "provider_id": "fixture"})
            self.assertEqual(result["identity"]["provider_id"], "fixture")
            plan = main.voice_cohort_plan({"version_label": "test", "count": 2, "provider_id": "fixture"})
            self.assertEqual(plan["selected_count"], 2)
            folder = Path(tmp) / "cohort"
            def progress(*args):
                env["TTS_MODEL"] = "changed-during-run"
            result = tts.generate_voice_cohort(plan, folder, progress_cb=progress)
            self.assertEqual(result["status"], "ok")
            self.assertTrue(all(c["model"] == "fixture-v1" for c in FixtureProvider.calls))
            count = len(FixtureProvider.calls)
            self.assertEqual(tts.generate_voice_cohort(plan, folder)["status"], "ok")
            self.assertEqual(len(FixtureProvider.calls), count)
            changed = tts.plan_voice_cohort(count=2)
            self.assertEqual(tts.generate_voice_cohort(changed, folder)["status"], "error")

    def test_fingerprint_separates_models_parameters_and_providers(self):
        with patch.dict(tts.PROVIDER_FACTORIES, {"fixture": FixtureProvider}), patch.object(tts, "load_env", return_value={}):
            plan = tts.plan_voice_cohort(count=2, provider_id="fixture")
            for field, value in (("provider_id", "other"), ("model", "v2"), ("parameters", {"speed": 2})):
                other = json.loads(json.dumps(plan))
                other["identity"][field] = value
                self.assertNotEqual(tts.cohort_fingerprint(plan), tts.cohort_fingerprint(other))

    def test_credentials_not_in_identity_or_content_fingerprint(self):
        a = tts.MiniMaxProvider({"MINIMAX_API_KEY": "secret-one"}).identity()
        b = tts.MiniMaxProvider({"MINIMAX_API_KEY": "secret-two"}).identity()
        self.assertEqual(a, b)
        self.assertNotIn("secret", json.dumps(a))

    def test_old_cache_cannot_match_new_identity(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(tts, "PROJECT_ROOT", Path(tmp)), \
             patch.dict(tts.PROVIDER_FACTORIES, {"fixture": FixtureProvider}), patch.object(tts, "load_env", return_value={}):
            plan = tts.plan_voice_cohort(count=2, provider_id="fixture")
            root = Path(tmp) / "data/voice/cohorts/old"
            root.mkdir(parents=True)
            (root / "manifest.json").write_text(json.dumps({"status": "ready", "request_fingerprint": plan["request_fingerprint"]}))
            self.assertIsNone(tts.find_existing_cohort(plan))

    def test_invalid_minimax_parameters_rejected(self):
        for params in ({"speed": float("nan")}, {"pitch": .5}, {"api_key": "no"}):
            with self.subTest(params=params), self.assertRaises(ValueError):
                tts.MiniMaxProvider({}, parameters=params)
