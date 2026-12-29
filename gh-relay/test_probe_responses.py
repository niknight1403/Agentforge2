import io
import json
import unittest

from probe import MAX_RESPONSE, probe_free_router


class Response(io.BytesIO):
    def getcode(self):
        return 200


class ProbeResponses(unittest.TestCase):
    def run_probe(self, data):
        class Fixture:
            def open(self, request, timeout):
                return Response(data if isinstance(data, bytes) else json.dumps(data).encode())

        row = probe_free_router("local-fixture", Fixture())
        self.assertNotIn("do-not-publish", json.dumps(row))
        return row

    def test_string_and_typed_content(self):
        for content in (" bereit\n", [{"type": "text", "text": "ber"}, {"type": "text", "text": "eit"}]):
            row = self.run_probe({"choices": [{"message": {"content": content}, "finish_reason": "stop"}],
                                  "usage": {"cost": 0}})
            self.assertTrue(row["ok"])
            self.assertIn("latency_ms", row)

    def test_non_success_is_not_published_as_a_connection(self):
        for change, code in [
            ({"choices": []}, "NO_CHOICES"),
            ({"error": "do-not-publish"}, "PROVIDER_ERROR"),
            ({"choices": [{"finish_reason": "length"}]}, "OUTPUT_TRUNCATED"),
            ({"choices": [{"message": {"content": ""}}]}, "NO_TEXT_RESPONSE"),
            ({"choices": [{"message": {"content": "do-not-publish"}}]}, "UNEXPECTED_REPLY"),
            ({"choices": [{"message": {"content": [{"type": "image"}]}}]}, "INVALID_TEXT_PART"),
            ({"choices": [{"message": {"content": "bereit", "tool_calls": [{}]}}]}, "NON_TEXT_RESULT"),
            ({"usage": {"cost": False}}, "UNVERIFIED_ZERO_COST"),
            ({"usage": {"cost": 0.01}}, "UNVERIFIED_ZERO_COST"),
        ]:
            with self.subTest(code=code):
                row = self.run_probe({"choices": [{"message": {"content": "bereit"}}], **change})
                self.assertFalse(row["ok"])
                self.assertEqual(row["error"], code)

    def test_bad_json_and_size_limit(self):
        self.assertEqual(self.run_probe(b"{")["error"], "PROBE_FAILED")
        self.assertEqual(self.run_probe(b"x" * (MAX_RESPONSE + 1))["error"], "RESPONSE_TOO_LARGE")
