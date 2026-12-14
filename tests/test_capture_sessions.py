import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from fastapi import FastAPI
from fastapi.testclient import TestClient
from server import capture_routes as routes

c = routes.capture

class CaptureSessions(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        p = patch.object(c, 'SESSIONS_ROOT', Path(self.tmp.name))
        p.start(); self.addCleanup(p.stop)
    def session(self):
        return c.create_session({'consent_local_recording': True, 'sample_rate': 16000, 'channel_count': 1, 'settings_reported': True, 'processing': {k: False for k in c.evidence.PROCESSING_KEYS}})['session']['session_id']
    def report(self):
        return {'chunks': [{'seq':0,'frames':2},{'seq':1,'frames':1}], 'total_frames':3,'client_upload_failures':0,'segments':[{'script_id':'p1','start_frame':0,'end_frame':2},{'script_id':'p2','start_frame':2,'end_frame':3}]}
    def test_order_duplicate_seal(self):
        sid=self.session(); c.append_chunk(sid,1,1,b'\x01\x00');c.append_chunk(sid,0,2,b'\x01\x00'*2)
        self.assertTrue(c.append_chunk(sid,0,2,b'\x01\x00'*2)['duplicate'])
        with self.assertRaises(ValueError):c.append_chunk(sid,0,2,b'\x02\x00'*2)
        r=c.finalize_session(sid,self.report())['result'];self.assertEqual(r['capture_grade'],'grade_a');self.assertFalse(r['loop_vote_allowed']);self.assertEqual(len(r['segments']),2)
        self.assertTrue(c.finalize_session(sid,{})['reused'])
        with self.assertRaises(ValueError):c.append_chunk(sid,2,1,b'\x00\x00')
    def test_tail_all_middle_missing_and_unknown(self):
        for received in ([],[0],[1]):
            sid=self.session()
            for seq in received:c.append_chunk(sid,seq,2 if seq==0 else 1,b'\x01\x00'*(2 if seq==0 else 1))
            report=self.report();report['client_upload_failures']=1
            r=c.finalize_session(sid,report)['result'];self.assertEqual(r['capture_grade'],'grade_b');self.assertIsNone(r['wav'])
        sid=self.session();c.append_chunk(sid,0,2,b'\x01\x00'*2)
        self.assertEqual(c.finalize_session(sid,{'client_upload_failures':1})['result']['capture_grade'],'grade_b')
    def test_length_and_lock(self):
        sid=self.session()
        with self.assertRaises(ValueError):c.append_chunk(sid,0,3,b'\x01\x00')
        with c.locked(c.folder(sid)):
            with self.assertRaises(ValueError):c.finalize_session(sid,{})
    def test_http_guard_and_invalid_processing(self):
        app=FastAPI();app.include_router(routes.router)
        with patch.object(routes.os,'environ',{**routes.os.environ,'SIGNAL_DESK_CAPTURE_TOKEN':'test-token'}),TestClient(app) as client:
            self.assertEqual(client.get('/api/capture/scripts').status_code,401)
            h={'X-Capture-Token':'test-token'}
            self.assertEqual(client.get('/api/capture/scripts',headers=h).status_code,200)
            for v in ('false',0,1):
                r=client.post('/api/capture/session',headers=h,json={'consent_local_recording':True,'sample_rate':16000,'channel_count':1,'processing':{'echo_cancellation':v}})
                self.assertEqual(r.status_code,400)
        with patch.object(routes.os,'environ',{**routes.os.environ,'SIGNAL_DESK_CAPTURE_TOKEN':''}),TestClient(app,client=('192.168.1.5',123)) as client:
            self.assertEqual(client.get('/api/capture/scripts').status_code,403)
