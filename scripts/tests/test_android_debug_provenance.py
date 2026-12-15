import importlib.util
from pathlib import Path
import tempfile
import unittest

path = Path(__file__).resolve().parents[1] / "android_debug_provenance.py"
spec = importlib.util.spec_from_file_location("android_debug_provenance", path)
provenance = importlib.util.module_from_spec(spec)
spec.loader.exec_module(provenance)


class DebugProvenanceTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.apk = Path(tmp.name) / "app-debug.apk"
        self.apk.write_bytes(b"synthetic test artifact")
        self.sha = "a" * 40
        self.receipt = provenance.build_evidence(self.apk, self.sha)

    def test_exact_bytes_and_commit_pass(self):
        self.assertEqual(self.receipt, provenance.verify(self.apk, self.sha, self.receipt))
        self.assertIs(self.receipt["production_release"], False)

    def test_changed_bytes_fail(self):
        self.apk.write_bytes(b"synthetic test substitution")
        with self.assertRaises(ValueError):
            provenance.verify(self.apk, self.sha, self.receipt)

    def test_other_commit_and_non_debug_receipt_fail(self):
        with self.assertRaises(ValueError):
            provenance.verify(self.apk, "b" * 40, self.receipt)
        for flag in (True, 0, None):
            with self.assertRaises(ValueError):
                provenance.verify(self.apk, self.sha, dict(self.receipt, production_release=flag))

    def test_empty_and_abbreviated_commit_fail(self):
        with self.assertRaises(ValueError):
            provenance.build_evidence(self.apk, self.sha[:7])
        self.apk.write_bytes(b"")
        with self.assertRaises(ValueError):
            provenance.build_evidence(self.apk, self.sha)
