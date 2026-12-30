"""Offline contract tests for the Python OmniMesh runtime client."""
from __future__ import annotations

import asyncio
import http.server
import json
import sys
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from omni_mesh import OmniMeshPython, OmniMeshPythonError  # noqa: E402

TOKEN = "fixture-only-mesh-token-0123456789abcdef"
TASK_ID = "11111111-2222-4333-8444-555555555555"


class FakeResponse:
    def __init__(self, payload, status=200):
        self._payload = json.dumps(payload).encode("utf-8")
        self._status = status

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def getcode(self):
        return self._status

    def read(self, _limit=-1):
        return self._payload


class FakeOpener:
    def __init__(self, responses):
        self.responses = list(responses)
        self.requests = []

    def open(self, request, timeout):
        self.requests.append((request, timeout))
        response = self.responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response


class OmniMeshPythonTests(unittest.TestCase):
    def client(self, opener):
        with patch("urllib.request.build_opener", return_value=opener):
            return OmniMeshPython("https://runtime.example", TOKEN)

    def test_submit_task_uses_runtime_auth_and_idempotency_header(self):
        opener = FakeOpener([FakeResponse({"id": TASK_ID, "status": "PENDING"}, 202)])
        client = self.client(opener)
        receipt = asyncio.run(client.submit_task("Build project", {"kind": "project.generate", "prompt": "Create a small demo"}, idempotency_key="request:demo-1"))
        request, _timeout = opener.requests[0]
        self.assertEqual(receipt, {"id": TASK_ID, "status": "PENDING"})
        self.assertEqual(request.full_url, "https://runtime.example/tasks")
        self.assertEqual(request.get_header("Authorization"), "Bearer " + TOKEN)
        self.assertEqual(request.get_header("Idempotency-key"), "request:demo-1")
        self.assertEqual(json.loads(request.data), {"title": "Build project", "input": {"kind": "project.generate", "prompt": "Create a small demo"}})

    def test_wait_task_polls_to_terminal_state(self):
        opener = FakeOpener([
            FakeResponse({"id": TASK_ID, "status": "RUNNING"}),
            FakeResponse({"id": TASK_ID, "status": "COMPLETED", "result": {"ok": True}}),
        ])
        task = asyncio.run(self.client(opener).wait_task(TASK_ID, timeout_seconds=1, poll_interval_seconds=0.1))
        self.assertEqual(task["status"], "COMPLETED")
        self.assertEqual(len(opener.requests), 2)
        self.assertEqual(opener.requests[1][0].full_url, "https://runtime.example/tasks/" + TASK_ID)

    def test_rejects_insecure_origins_and_short_tokens(self):
        for url in ["http://runtime.example", "https://user:pass@runtime.example", "https://runtime.example/?token=bad"]:
            with self.subTest(url=url), self.assertRaises(ValueError):
                OmniMeshPython(url, TOKEN)
        with self.assertRaises(ValueError):
            OmniMeshPython("https://runtime.example", "short")

    def test_custom_opener_is_not_a_public_transport_option(self):
        with self.assertRaises(TypeError):
            OmniMeshPython("https://runtime.example", TOKEN, opener=lambda *_args, **_kwargs: None)

    def test_rejects_credentials_in_task_input_before_network(self):
        opener = FakeOpener([])
        client = self.client(opener)
        with self.assertRaisesRegex(ValueError, "credential fields"):
            asyncio.run(client.submit_task("Task", {"nested": [{"api_key": "secret"}]}))
        self.assertEqual(opener.requests, [])

    def test_runtime_errors_are_sanitized(self):
        opener = FakeOpener([FakeResponse({"error": "internal"}, 401)])
        with self.assertRaises(OmniMeshPythonError) as raised:
            asyncio.run(self.client(opener).get_task(TASK_ID))
        self.assertEqual(raised.exception.status, 401)
        self.assertNotIn(TOKEN, str(raised.exception))

    def test_bearer_token_is_not_forwarded_to_redirect_target(self):
        received = []

        class TargetHandler(http.server.BaseHTTPRequestHandler):
            def _record(self):
                received.append(self.headers.get("Authorization"))
                self.send_response(200)
                self.send_header("Content-Length", "0")
                self.end_headers()

            do_GET = _record
            do_POST = _record

            def log_message(self, *_args):
                pass

        class RedirectHandler(http.server.BaseHTTPRequestHandler):
            location = ""

            def do_POST(self):
                self.rfile.read(int(self.headers.get("Content-Length", "0")))
                self.send_response(302)
                self.send_header("Location", self.location)
                self.send_header("Content-Length", "0")
                self.end_headers()

            def log_message(self, *_args):
                pass

        target = http.server.ThreadingHTTPServer(("127.0.0.1", 0), TargetHandler)
        RedirectHandler.location = f"http://127.0.0.1:{target.server_port}/capture"
        source = http.server.ThreadingHTTPServer(("127.0.0.1", 0), RedirectHandler)
        threads = [threading.Thread(target=server.serve_forever, daemon=True) for server in (target, source)]
        for thread in threads:
            thread.start()
        try:
            client = OmniMeshPython(f"http://127.0.0.1:{source.server_port}", TOKEN)
            with self.assertRaises(OmniMeshPythonError) as raised:
                asyncio.run(client.submit_task("Task", {"kind": "fixture"}))
            self.assertEqual(raised.exception.status, 302)
            self.assertEqual(received, [])
        finally:
            source.shutdown()
            target.shutdown()
            source.server_close()
            target.server_close()
            for thread in threads:
                thread.join(timeout=2)


if __name__ == "__main__":
    unittest.main()
