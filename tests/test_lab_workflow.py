"""Workflow integration using isolated state, no inference or paid API calls."""
import copy
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch
from server import main as app
from server.contracts import LoopRunRequest, LoopListenRequest, LoopApplyRequest

class InlineThread:
    def __init__(self, target, **kwargs): self.target = target
    def start(self): self.target()

class WorkflowTests(unittest.TestCase):
    def test_prepare_run_listen_confirm_and_new_without_deleting_cache(self):
        trace = {
            "matrix_fingerprint": "fixture-matrix",
            "evaluator": {"sha256": "fixture-checkpoint", "provider": "fixture"},
            "version_specs": {role: {"dut_identity": {"fingerprint": version}}
                              for role, version in (("baseline", "dut-a"), ("candidate", "dut-b"))},
        }
        def result(config, progress_cb):
            progress_cb(1, 1, 'AudioBox 评测')
            return {**trace,'status':'ok','evidence_tier':'synthetic_tts','baseline':'v1','candidate':'v2','rows':[{'stem':'sample','scene_id':'NPARK','baseline_pq':5,'candidate_pq':6}], 'judge':{'promoted':True}}
        with tempfile.TemporaryDirectory() as temp, ExitStack() as stack:
            root = Path(temp); audio = root/'cached-tts.wav'; audio.write_bytes(b'cached audio')
            for name, value in [('LOOP_JOB',{'state':'idle'}),('LOOP_BENCHMARK_JOB',{'state':'idle'}),('LOOP_BLIND_ASSIGNMENTS',{}),('LOOP_PREVIEW_SNAPSHOT',root/'preview.json')]:
                stack.enter_context(patch.object(app,name,value))
            stack.enter_context(patch.object(app.loop, 'LOOP_STATUS', root/'loop_status.json'))
            stack.enter_context(patch.object(app.loop, 'HISTORY_ARCHIVE_FILE', root/'history.json'))
            stack.enter_context(patch.object(app.loop,'list_versions',return_value=[{'id':'v1'},{'id':'v2'}]))
            stack.enter_context(patch.object(app,'_golden_benchmark_readiness',return_value={'ready':True}))
            stack.enter_context(patch.object(app.loop,'run_round',side_effect=result))
            stack.enter_context(patch.object(app.loop,'decide',return_value={'action':'accept','allowed_actions':{'actions':['accept']}}))
            stack.enter_context(patch.object(app.loop,'load_version_tournament',return_value=None))
            stack.enter_context(patch.object(app.loop,'build_version_summary',return_value={}))
            stack.enter_context(patch.object(app.loop,'LOOP_DIR',root))
            stack.enter_context(patch.object(app.loop,'LISTENING_LOG',root/'listening.jsonl'))
            stack.enter_context(patch.object(app.threading,'Thread',InlineThread))
            app.loop_establish_baseline({'version':'v1'})
            identity = app.loop.load_status()['experiment_id']
            self.assertTrue(identity)
            app.loop_establish_baseline({'version':'v1'})
            self.assertEqual(app.loop.load_status()['experiment_id'], identity)
            app.loop_config({'baseline':'v1','candidate':'v2'})
            # An older configured workspace must also get a persisted identity
            # before a new run, without rewriting an old pending preview.
            state = app.loop.load_status()
            del state['experiment_id']
            app.loop.save_status(state)
            started=app.loop_run(LoopRunRequest())
            state = app.loop.load_status()
            self.assertEqual(app.LOOP_JOB['state'],'done')
            self.assertEqual(app.LOOP_JOB['result']['experiment_id'], state['experiment_id'])
            self.assertTrue(state['experiment_id'])
            self.assertTrue(app.LOOP_JOB['events'])
            self.assertEqual(len(state['rounds']),0)
            rows = copy.deepcopy(app.LOOP_JOB['result']['rows'])
            app.LOOP_JOB.clear()
            app.LOOP_JOB.update(state='idle')
            app._restore_loop_preview()
            self.assertEqual(app.LOOP_JOB['state'], 'done')
            self.assertEqual(app.LOOP_JOB['result']['run_id'], started['run_id'])
            self.assertEqual(app.LOOP_JOB['result']['rows'], rows)
            recorded=app.loop_listen(LoopListenRequest(run_id=started['run_id'],stem='sample',pick='tie'))
            self.assertEqual(recorded['status'],'ok')
            self.assertEqual(state['baseline'],'v1')
            request = LoopApplyRequest(experiment_id=state["experiment_id"], run_id=started["run_id"], decision={"action": "accept"})
            matrix = app.LOOP_JOB["result"].pop("matrix_fingerprint")
            blocked = app.loop_apply(request)
            self.assertIn("指纹", blocked["message"])
            self.assertEqual(app.loop.load_status()["rounds"], [])
            app.LOOP_JOB["result"]["matrix_fingerprint"] = matrix
            app.loop_apply(request)
            self.assertEqual(app.loop_apply(request)["status"], "error")
            state = app.loop.load_status()
            for field, value in trace.items():
                self.assertEqual(state["rounds"][0][field], value)
                self.assertEqual(state["baseline_origin"][field], value)
            self.assertEqual(state['baseline'],'v2')
            self.assertEqual(len(state['rounds']),1)
            self.assertEqual(state['rounds'][0]['evidence_tier'],'synthetic_tts')
            self.assertEqual(state['baseline_origin']['evidence_tier'],'synthetic_tts')
            self.assertIn(trace["matrix_fingerprint"], app.loop.build_markdown(state))
            from openpyxl import load_workbook
            report = app.loop.export_report_excel(state, root / "report.xlsx")
            book = load_workbook(report, read_only=True)
            try:
                header, values = book["轮次"].values
                exported = dict(zip(header, values))
                self.assertEqual(exported["矩阵指纹"], "fixture-matrix")
                self.assertEqual(exported["评分器 SHA-256"], "fixture-checkpoint")
                self.assertEqual(exported["基准 DUT 指纹"], "dut-a")
                self.assertEqual(exported["候选 DUT 指纹"], "dut-b")
            finally:
                book.close()
            app.loop_new_experiment()
            state = app.loop.load_status()
            self.assertEqual(state['workspace_mode'],'blank')
            self.assertEqual(len(state['rounds']),1)
            self.assertEqual(audio.read_bytes(),b'cached audio')
            self.assertIsNone(app.LOOP_JOB['result'])
