"""Synthetic worker progress tests. No decoder installation or hardware is required."""
import importlib.util
import io
import json
import os
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

def public_worker():
    # Import the worker from this checkout. A stub replaces the optional native library.
    library = types.SimpleNamespace(KaldiRecognizer=Mock(), Model=Mock(), SetLogLevel=Mock())
    spec = importlib.util.spec_from_file_location("worker_under_test", Path(__file__).with_name("hear.py"))
    module = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, {"vosk": library}):
        spec.loader.exec_module(module)
    return module

class StartupFeedback(unittest.TestCase):
    def run_worker(self, report):
        worker = public_worker()
        output = io.StringIO()
        before = []
        def construct(_path):
            before.extend(json.loads(x) for x in output.getvalue().splitlines())
            return object()
        with patch.dict(os.environ, {"ASTRO_HEAR_REPORT_LOADING": report}), patch.object(worker, "Model", side_effect=construct), patch.object(worker, "vocabulary", return_value=(None, set())), patch.object(worker.sys, "stdin", Mock(buffer=io.BytesIO())), patch.object(worker.sys, "stdout", output):
            worker.main()
        return before, [json.loads(x) for x in output.getvalue().splitlines()]
    def test_subscribed_bridge_receives_actual_load_and_ready(self):
        before, messages = self.run_worker("1")
        self.assertEqual(before, [{"loadingModel": True}])
        self.assertEqual(len(messages), 2)
        self.assertTrue(messages[-1]["ready"])
    def test_legacy_clients_only_receive_ready(self):
        before, messages = self.run_worker("")
        self.assertEqual(before, [])
        self.assertEqual(len(messages), 1)
        self.assertTrue(messages[0]["ready"])

if __name__ == "__main__":
    unittest.main()
