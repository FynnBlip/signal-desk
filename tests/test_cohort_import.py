"""Import control flow with generated tones, not speech or quality evidence."""
import copy
import hashlib
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import soundfile as sf
from server import main

voice, loop = main.voice, main.loop
imports = voice.cohort_import


def package(root):
    root.mkdir(parents=True)
    manifest = {"schema": imports.SCHEMA, "evidence_tier": "synthetic_tts", "version_label": "test tones only",
                "probe_text": "统一探针声明，仅测试控制流", "language_scope": "mandarin",
                "source": {"description": "generated test tones, not speech", "provider": "test", "model": "tones",
                           "rights": "test generated", "same_probe_text": True, "distinct_voices": True}, "items": []}
    for i in range(26):
        t = np.arange(16000) / 16000
        f = 100 + (i % 4) * 60 + i * .3
        y = sum(.12 / h * np.sin(2 * np.pi * f * h * t) for h in range(1, 8))
        path = root / f'{i}.wav'
        sf.write(path, y, 16000)
        manifest['items'].append({"voice_id": f"test-{i}", "path": path.name,
                                  "probe_text": manifest['probe_text'], "sha256": hashlib.sha256(path.read_bytes()).hexdigest()})
    file = root / 'manifest.json'
    file.write_text(json.dumps(manifest), encoding='utf-8')
    return file, manifest


class CohortImportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.project = self.root / 'project'
        self.file, self.manifest = package(self.root / 'package')

    def save(self, data):
        self.file.write_text(json.dumps(data), encoding='utf-8')

    def test_no_key_import_real_clustering_activation_and_loop_read(self):
        self.assertEqual(imports.import_cohort(self.file, self.project, dry_run=True)['status'], 'ok')
        self.assertFalse(self.project.exists())
        with patch.object(main.tts._SESSION, 'post', side_effect=AssertionError('network forbidden')):
            result = imports.import_cohort(self.file, self.project, cohort_id='new')
            self.assertEqual(result['status'], 'ok')
            pointer = self.project / 'data/voice/active_cohort.json'
            self.assertFalse(pointer.exists())
            with patch.object(voice, 'PROJECT_ROOT', self.project), \
                 patch.object(loop, 'ACTIVE_COHORT', pointer), \
                 patch.object(loop, 'VOICE_COHORTS_DIR', self.project / 'data/voice/cohorts'):
                self.assertEqual(voice.list_cohorts()[0]['id'], 'new')
                self.assertEqual(voice.activate_cohort('new')['status'], 'error')
                analyzed = voice.analyze_cohort('new', n_clusters=4, use_anchor=False)
                self.assertEqual(analyzed['status'], 'ok', analyzed)
                self.assertEqual(analyzed['n_valid'], 26)
                result_file = Path(result['path']) / 'cluster_result.json'
                bad = copy.deepcopy(analyzed)
                bad['n_clusters'] = 3
                result_file.write_text(json.dumps(bad), encoding='utf-8')
                self.assertEqual(voice.activate_cohort('new')['status'], 'error')
                self.assertFalse(pointer.exists())
                bad = copy.deepcopy(analyzed)
                bad['files'][0]['voice_id'] = 'unrelated'
                result_file.write_text(json.dumps(bad), encoding='utf-8')
                self.assertEqual(voice.activate_cohort('new')['status'], 'error')
                self.assertFalse(pointer.exists())
                result_file.write_text(json.dumps(analyzed), encoding='utf-8')
                self.assertEqual(voice.activate_cohort('new')['status'], 'ok')
                with patch.object(loop.cohort_import, '_verified_pcm_by_file_hash', {}), \
                     patch.object(loop.cohort_import, '_audio', wraps=loop.cohort_import._audio) as decode:
                    self.assertEqual(len(loop._load_active_cohort()['voices']), 26)
                    self.assertEqual(decode.call_count, 26)
                    decode.reset_mock()
                    self.assertEqual(len(loop._load_active_cohort()['voices']), 26)
                    decode.assert_not_called()
                original = pointer.read_bytes()
                manifest_file = Path(result['path']) / 'manifest.json'
                saved = json.loads(manifest_file.read_text(encoding='utf-8'))
                for tier in ('real_device', None, 'unknown'):
                    saved['evidence_tier'] = tier
                    manifest_file.write_text(json.dumps(saved), encoding='utf-8')
                    self.assertEqual(voice.activate_cohort('new')['status'], 'error')
                    with self.assertRaisesRegex(RuntimeError, '来源'):
                        loop._load_active_cohort()
                    self.assertEqual(pointer.read_bytes(), original)
                saved['evidence_tier'] = 'synthetic_tts'
                saved['items'][0]['evidence_tier'] = 'real_device'
                manifest_file.write_text(json.dumps(saved), encoding='utf-8')
                self.assertEqual(voice.activate_cohort('new')['status'], 'error')
                with self.assertRaisesRegex(RuntimeError, '来源'):
                    loop._load_active_cohort()
                saved['items'][0].pop('evidence_tier')
                manifest_file.write_text(json.dumps(saved), encoding='utf-8')
                (Path(result['path']) / 'audio/001__voice.wav').write_bytes(b'changed')
                self.assertEqual(voice.activate_cohort('new')['status'], 'error')
                with self.assertRaisesRegex(RuntimeError, '哈希'):
                    loop._load_active_cohort()
                self.assertEqual(pointer.read_bytes(), original)

    def test_invalid_declarations_paths_ids_hashes_and_counts_never_publish(self):
        mutations = [
            ('tier', lambda d: d.update(evidence_tier='real_device')),
            ('tier', lambda d: d.pop('evidence_tier')),
            ('tier', lambda d: d['items'][3].update(evidence_tier='real_device')),
            ('schema', lambda d: d.update(schema='other')),
            ('declaration', lambda d: d['source'].update(same_probe_text='true')),
            ('declaration', lambda d: d['source'].pop('rights')),
            ('count', lambda d: d['items'].pop()),
            ('duplicate_voice', lambda d: d['items'][1].update(voice_id=d['items'][0]['voice_id'])),
            ('duplicate_content', lambda d: d['items'][1].update(path=d['items'][0]['path'], sha256=d['items'][0]['sha256'])),
            ('probe', lambda d: d['items'][0].update(probe_text='different')),
            ('path', lambda d: d['items'][0].update(path='../outside.wav')),
            ('path', lambda d: d['items'][0].update(path='C:\\outside.wav')),
            ('path', lambda d: d['items'][0].update(path='a.wav:stream')),
            ('file', lambda d: d['items'][0].update(path='missing.wav')),
            ('hash_mismatch', lambda d: d['items'][0].update(sha256='0'*64)),
        ]
        for code, mutate in mutations:
            with self.subTest(code=code):
                data = copy.deepcopy(self.manifest)
                mutate(data)
                self.save(data)
                result = imports.import_cohort(self.file, self.project)
                self.assertEqual(result['status'], 'error')
                self.assertIn(code, [e['code'] for e in result['errors']])
                self.assertFalse(self.project.exists())

    def test_corrupt_nonfinite_empty_stereo_and_decoded_duplicate(self):
        target = self.file.parent / '0.wav'
        for mode in ('corrupt', 'empty', 'nan', 'stereo', 'duplicate'):
            with self.subTest(mode=mode):
                if mode == 'corrupt':
                    target.write_bytes(b'broken wav')
                elif mode == 'duplicate':
                    audio, sr = sf.read(self.file.parent / '1.wav')
                    sf.write(target, audio, sr, subtype='FLOAT')
                else:
                    audio = {'empty': np.zeros(0), 'nan': np.full(16000, np.nan), 'stereo': np.ones((16000, 2))*.1}[mode]
                    sf.write(target, audio, 16000, subtype='FLOAT')
                data = copy.deepcopy(self.manifest)
                data['items'][0]['sha256'] = hashlib.sha256(target.read_bytes()).hexdigest()
                self.save(data)
                result = imports.import_cohort(self.file, self.project)
                self.assertEqual(result['status'], 'error')
                self.assertIn('duplicate_audio' if mode == 'duplicate' else 'audio', [e['code'] for e in result['errors']])
                self.assertFalse(self.project.exists())

    def test_existing_target_and_write_failure_keep_pointer_and_cohort(self):
        result = imports.import_cohort(self.file, self.project, cohort_id='existing')
        target = Path(result['path']) / 'manifest.json'
        before = target.read_bytes()
        pointer = self.project / 'data/voice/active_cohort.json'
        pointer.write_text('{"cohort_id":"existing"}')
        self.assertEqual(imports.import_cohort(self.file, self.project, cohort_id='existing')['status'], 'error')
        with patch.object(imports.os, 'rename', side_effect=OSError('simulated disk failure')):
            self.assertEqual(imports.import_cohort(self.file, self.project, cohort_id='new')['status'], 'error')
        self.assertEqual(target.read_bytes(), before)
        self.assertEqual(json.loads(pointer.read_text())['cohort_id'], 'existing')
        self.assertFalse((target.parent.parent / 'new').exists())
        self.assertEqual(list(pointer.parent.glob('.cohort-import-*')), [])

    def test_symlink_escape(self):
        outside = self.root / 'outside.wav'
        outside.write_bytes((self.file.parent / '0.wav').read_bytes())
        link = self.file.parent / 'link.wav'
        try:
            link.symlink_to(outside)
        except OSError as exc:
            self.skipTest(f'Windows symlink privilege unavailable: {exc}')
        else:
            data = copy.deepcopy(self.manifest)
            data['items'][0]['path'] = 'link.wav'
            self.save(data)
            self.assertIn('path', [e['code'] for e in imports.import_cohort(self.file, self.project)['errors']])
    def test_cli_check(self):
        import sys
        cli = Path(__file__).resolve().parents[1] / 'scripts/import_voice_cohort.py'
        proc = subprocess.run([sys.executable, str(cli), str(self.file), '--check'], capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertTrue(json.loads(proc.stdout)['dry_run'])
