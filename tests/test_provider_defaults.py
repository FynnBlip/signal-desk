"""First-use defaults, isolated from personal configuration and audio."""
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import soundfile as sf
from server import main


class ProviderDefaultsTests(unittest.TestCase):
    def test_checkpoint_resolution_and_invalid_explicit_override(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(main.evaluate, "PROJECT_ROOT", Path(tmp)):
            root = Path(tmp)
            default = root / "models/audiobox-aesthetics/checkpoint.pt"
            default.parent.mkdir(parents=True)
            # Bytes test discovery only, not inference or checkpoint validity.
            default.write_bytes(b"discovery fixture")
            custom = root / "custom.pt"
            custom.write_bytes(b"custom discovery fixture")
            empty = root / "empty.pt"
            empty.touch()
            for value, expected in [("", default), ("custom.pt", custom), (str(custom), custom),
                                    ("missing.pt", None), ("empty.pt", None), ("models", None)]:
                with self.subTest(value=value), patch.object(os, "environ", {**os.environ, "AUDIOBOX_CHECKPOINT": value}):
                    self.assertEqual(main.evaluate.get_checkpoint(), str(expected.resolve()) if expected else None)
                    if expected is None:
                        self.assertIn("AUDIOBOX_CHECKPOINT", main.evaluate.checkpoint_status()["message"])
            default.unlink()
            with patch.object(os, "environ", {**os.environ, "AUDIOBOX_CHECKPOINT": ""}):
                self.assertIsNone(main.evaluate.get_checkpoint())

    def test_default_process_runs_without_onnx_and_explicit_model_does_not_fallback(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / "input.wav"
            sf.write(source, np.random.default_rng(42).normal(0, .02, 32000), 16000)
            with patch.object(main.denoise, "MODEL_DIR", root / "missing-models"), \
                 patch.object(main.denoise, "DENOISED_DIR", root / "outputs"):
                result = main.denoise.process(source, root / "out.wav")
                self.assertEqual(result["model"], "noisereduce")
                audio, sr = sf.read(root / "out.wav")
                self.assertEqual((len(audio), sr), (32000, 16000))
                self.assertTrue(np.isfinite(audio).all())
                self.assertEqual(main.denoise.run(source)["status"], "ok")
                self.assertEqual(main.denoise.run(source, model="gtcrn")["status"], "error")
                self.assertEqual(main.denoise.run(root / "missing.wav")["status"], "error")

    def test_http_default_and_explicit_selection(self):
        with patch.object(main.denoise, "run", return_value={"status": "ok"}) as run:
            main.denoise_run({"input_wav": "input.wav"})
            run.assert_called_with("input.wav", model="noisereduce")
            main.denoise_run({"input_wav": "input.wav", "model": "gtcrn"})
            run.assert_called_with("input.wav", model="gtcrn")
