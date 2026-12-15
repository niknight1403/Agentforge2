"""Zero-cost-only public heartbeat. Never treat a probe as swarm throughput."""
import datetime
import json
import os
import pathlib
import time
import urllib.error
import urllib.request

FREE_MODEL = "openrouter/free"
FREE_URL = "https://openrouter.ai/api/v1/chat/completions"
MAX_RESPONSE = 262144

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def request_for_free_probe(key):
    if not key:
        raise ValueError("MISSING_KEY")
    body = json.dumps({
        "model": FREE_MODEL,
        "messages": [{"role": "user", "content": "Antworte mit genau einem Wort: bereit"}],
        "max_tokens": 24,
        "stream": False,
    }).encode()
    return urllib.request.Request(FREE_URL, data=body, method="POST", headers={
        "Content-Type": "application/json",
        "Authorization": "Bearer " + key,
        "User-Agent": "swarm-relay/2.0",
    })

def probe_free_router(key, opener=None):
    row = {"provider": "openrouter", "model": FREE_MODEL, "ok": False,
           "cost_policy": "documented_free_router"}
    if not key:
        return {**row, "error": "MISSING_KEY"}
    opener = opener or urllib.request.build_opener(NoRedirect())
    started = time.monotonic()
    try:
        with opener.open(request_for_free_probe(key), timeout=30) as response:
            row["status"] = response.getcode()
            raw = response.read(MAX_RESPONSE + 1)
        if len(raw) > MAX_RESPONSE:
            return {**row, "error": "RESPONSE_TOO_LARGE"}
        data = json.loads(raw)
        choices = data.get("choices")
        content = choices[0].get("message", {}).get("content") if isinstance(choices, list) and choices else None
        row["ok"] = isinstance(content, str) and bool(content.strip())
        if row["ok"]:
            row["latency_ms"] = int((time.monotonic() - started) * 1000)
        else:
            row["error"] = "NO_TEXT_RESPONSE"
    except urllib.error.HTTPError as error:
        row.update(status=error.code, error="HTTP_ERROR")
    except (OSError, ValueError, TypeError, AttributeError, IndexError):
        row["error"] = "PROBE_FAILED"
    return row

def snapshots(row, stamp):
    rows = [row] + [
        {"provider": provider, "model": "nicht verifiziert", "ok": False,
         "error": "SKIPPED_COST_UNVERIFIED", "cost_policy": "blocked"}
        for provider in ("cerebras", "groq")
    ]
    n = int(row["ok"] is True)
    return (
        {"ok": bool(n), "checked_at": stamp, "ok_count": n, "providers": rows,
         "relay": {"ok": False, "error": "BASE44_DISABLED", "replaced": False}},
        {"ok": bool(n), "checked_at": stamp, "provider": row["provider"],
         "model": row["model"], "latency_ms": row.get("latency_ms"), "ok_count": n},
    )

def main():
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    out = pathlib.Path("docs/swarm")
    out.mkdir(parents=True, exist_ok=True)
    providers, heartbeat = snapshots(probe_free_router(os.environ.get("OPENROUTER_API_KEY")), stamp)
    for name, payload in (("providers.json", providers), ("heartbeat.json", heartbeat)):
        (out / name).write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"ok_count": providers["ok_count"], "relay": "disabled"}))
    # Preserve the last actual engine metrics, including its original timestamp.

if __name__ == "__main__":
    main()
