import json
import unittest
from probe import FREE_MODEL, FREE_URL, request_for_free_probe, probe_free_router, snapshots, NoRedirect

class ProbeTests(unittest.TestCase):
    def test_request_is_free_only(self):
        req = request_for_free_probe("unit-test-value")
        body = json.loads(req.data)
        self.assertEqual(req.full_url, FREE_URL)
        self.assertEqual(body["model"], FREE_MODEL)
        self.assertEqual(body["model"], "openrouter/free")
        self.assertEqual(body["max_tokens"], 24)
        self.assertNotIn("models", body)
        self.assertNotIn("tools", body)
        self.assertIsNone(NoRedirect().redirect_request(None, None, 302, "", {}, "https://example.test"))
    def test_missing_key_never_calls_network(self):
        row = probe_free_router(None)
        self.assertFalse(row["ok"])
        self.assertEqual(row["error"], "MISSING_KEY")
    def test_real_probe_is_distinct_from_metrics(self):
        row = {"provider": "openrouter", "model": FREE_MODEL, "ok": True, "latency_ms": 42}
        providers, heartbeat = snapshots(row, "2026-12-15T00:00:00Z")
        self.assertEqual(providers["ok_count"], 1)
        self.assertEqual(heartbeat["ok_count"], 1)
        self.assertEqual(len(providers["providers"]), 3)
        self.assertTrue(all(not r["ok"] for r in providers["providers"][1:]))
        self.assertFalse(providers["relay"]["ok"])
        self.assertNotIn("throughput", providers)
        self.assertNotIn("generated_at", heartbeat)
    def test_failed_probe_does_not_invent_success(self):
        providers, heartbeat = snapshots(probe_free_router(None), "2026-12-15T00:00:00Z")
        self.assertEqual(providers["ok_count"], 0)
        self.assertFalse(heartbeat["ok"])

if __name__ == "__main__":
    unittest.main()
