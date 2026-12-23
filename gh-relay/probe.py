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

def classify_probe(data):
    """Return a fixed diagnostic code only. Never publish provider response text."""
    if not isinstance(data, dict) or data.get("error") is not None:
        return "PROVIDER_ERROR"
    usage = data.get("usage")
    if usage is not None:
        if not isinstance(usage, dict):
            return "INVALID_USAGE"
        if "cost" in usage:
            cost = usage["cost"]
            if type(cost) not in (int, float) or cost != 0:
                return "UNVERIFIED_ZERO_COST"
    choices = data.get("choices")
    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
        return "NO_CHOICES"
    choice = choices[0]
    if choice.get("error") is not None:
        return "PROVIDER_ERROR"
    finish = choice.get("finish_reason")
    if finish == "length":
        return "OUTPUT_TRUNCATED"
    if finish not in (None, "stop"):
        return "INCOMPLETE_RESPONSE"
    message = choice.get("message")
    if not isinstance(message, dict) or message.get("role", "assistant") != "assistant":
        return "INVALID_MESSAGE"
    if message.get("refusal") or message.get("tool_calls") or message.get("function_call"):
        return "NON_TEXT_RESULT"
    content = message.get("content")
    if isinstance(content, list):
        if not all(isinstance(part, dict) and part.get("type") == "text"
                   and isinstance(part.get("text"), str) for part in content):
            return "INVALID_TEXT_PART"
        content = "".join(part["text"] for part in content)
    if not isinstance(content, str) or not content.strip():
        return "NO_TEXT_RESPONSE"
    if content.strip().casefold() != "bereit":
        return "UNEXPECTED_REPLY"
    return None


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
        if row["status"] != 200:
            return {**row, "error": "HTTP_ERROR"}
        issue = classify_probe(data)
        if issue:
            return {**row, "error": issue}
        row["ok"] = True
        row["latency_ms"] = int((time.monotonic() - started) * 1000)
    except urllib.error.HTTPError as error:
        row.update(status=error.code, error="HTTP_ERROR")
    except (OSError, ValueError, TypeError, AttributeError, IndexError, RecursionError):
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
