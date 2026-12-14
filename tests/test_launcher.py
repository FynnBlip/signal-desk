"""Isolated launcher failure/reuse checks; never open a browser or real server."""
import io
import json
import tempfile
import unittest
from contextlib import ExitStack, redirect_stdout
from pathlib import Path
from unittest.mock import Mock, patch
from scripts import start_local as launcher


class LauncherTests(unittest.TestCase):
    def test_health_requires_this_service_and_workspace(self):
        for service, workspace, expected in [
            ("other", launcher.workspace_id(Path.cwd()), False),
            ("signal-desk", "other-workspace", False),
            ("signal-desk", launcher.workspace_id(Path.cwd()), True),
        ]:
            opener = Mock()
            opener.open.return_value = io.BytesIO(json.dumps({"status": "ok", "service": service, "workspace_id": workspace}).encode())
            with patch.object(launcher.urllib.request, "build_opener", return_value=opener):
                self.assertEqual(launcher.current_service(Path.cwd()), expected)

    def run_case(self, occupied=False, healthy=False, missing=None, child=None, times=None):
        with ExitStack() as stack:
            output = stack.enter_context(redirect_stdout(io.StringIO()))
            stack.enter_context(patch.object(launcher, "missing_dependencies", return_value=missing or []))
            port = stack.enter_context(patch.object(launcher, "port_in_use", return_value=occupied))
            health = stack.enter_context(patch.object(launcher, "current_service", side_effect=healthy if isinstance(healthy, list) else None, return_value=healthy))
            opened = stack.enter_context(patch.object(launcher, "open_workbench"))
            spawned = stack.enter_context(patch.object(launcher.subprocess, "Popen", return_value=child))
            stack.enter_context(patch.object(launcher.time, "sleep"))
            if times:
                stack.enter_context(patch.object(launcher.time, "monotonic", side_effect=times))
            result = launcher.main()
            return result, output.getvalue(), opened.call_count, spawned.call_count, port.call_count

    def test_missing_dependency_is_actionable(self):
        code, message, opened, spawned, _ = self.run_case(missing=["fastapi"])
        self.assertEqual(code, 1)
        self.assertIn("安装.bat", message)
        self.assertEqual((opened, spawned), (0, 0))

    def test_other_workspace_is_never_opened_or_stopped(self):
        code, message, opened, spawned, _ = self.run_case(occupied=True)
        self.assertEqual(code, 1)
        self.assertIn("8090", message)
        self.assertEqual((opened, spawned), (0, 0))

    def test_own_service_reused_without_new_process(self):
        code, _, opened, spawned, _ = self.run_case(occupied=True, healthy=True)
        self.assertEqual((code, opened, spawned), (0, 1, 0))

    def test_early_exit_does_not_wait_for_timeout(self):
        child = Mock(); child.poll.return_value = 1
        code, message, opened, _, _ = self.run_case(child=child)
        self.assertEqual(code, 1)
        self.assertIn("服务提前退出", message)
        self.assertEqual(opened, 0)
        child.terminate.assert_not_called()

    def test_slow_health_waits_and_does_not_misidentify_own_port(self):
        child = Mock(); child.poll.side_effect = [None, None, None, 0]; child.wait.return_value = 0
        code, _, opened, _, port_checks = self.run_case(child=child, healthy=[False, True])
        self.assertEqual((code, opened, port_checks), (0, 1, 1))

    def test_timeout_stops_only_spawned_child(self):
        child = Mock(); child.poll.return_value = None
        code, message, opened, _, _ = self.run_case(child=child, times=[0, 121])
        self.assertEqual(code, 1)
        self.assertIn("120 秒", message)
        self.assertEqual(opened, 0)
        child.terminate.assert_called_once()
