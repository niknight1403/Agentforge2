"""Bind the CI debug APK and emulator installation to the exact source SHA."""
import argparse
import hashlib
import json
from pathlib import Path
import re


def file_identity(path):
    if not path.is_file() or path.stat().st_size == 0:
        raise ValueError("APK is missing or empty")
    with path.open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
    return digest


def build_evidence(apk, revision):
    if re.fullmatch(r"[a-f0-9]{40}", revision) is None:
        raise ValueError("Expected an exact Git commit SHA")
    return {
        "source_revision": revision,
        "debug_apk_sha256": file_identity(apk),
        "production_release": False,
    }


def verify(apk, revision, receipt):
    actual = build_evidence(apk, revision)
    if set(receipt) != set(actual) or receipt.get("production_release") is not False or actual != receipt:
        raise ValueError("APK bytes or source revision do not match the debug receipt")
    return actual


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    parser.add_argument("revision")
    parser.add_argument("receipt", nargs="?", type=Path)
    args = parser.parse_args()
    try:
        if args.receipt is None:
            result = build_evidence(args.apk, args.revision)
        else:
            result = verify(args.apk, args.revision, json.loads(args.receipt.read_text()))
    except (OSError, ValueError, TypeError) as exc:
        parser.exit(1, f"Debug APK verification failed: {exc}\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
