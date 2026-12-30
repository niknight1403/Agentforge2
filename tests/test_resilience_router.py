"""
Selbsttest für den ResilienceRouter — ohne Netzwerkzugriff.
Ausführen: python3 tests/test_resilience_router.py
"""
import asyncio
import http.server
import json
import sys
import threading
import types
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from resilience import AllProvidersFailed, build_router  # noqa: E402
from resilience.router import NETWORK, QUOTA, RATE_LIMIT, SERVER_ERROR, ProviderConfig, ResilienceRouter  # noqa: E402

ENV = {
    "GEMINI_API_KEY": "g-key",
    "GROQ_API_KEY": "q-key",
    "OPENROUTER_API_KEY": "or-key",
}

LEGACY_TEST_CONFIG = {
    "defaults": {"timeout_seconds": 45.0},
    "cooldowns": {"rate_limit": 120, "server_error": 60, "quota": 3600, "network": 30},
    "providers": [
        {"name": "gemini-free", "kind": "gemini", "priority": 10,
         "base_url": "https://generativelanguage.googleapis.com/v1beta/openai", "model": "gemini-2.0-flash", "api_key_env": "GEMINI_API_KEY", "cooldowns": {"rate_limit": 90}},
        {"name": "groq-free", "kind": "groq", "priority": 20,
         "base_url": "https://api.groq.com/openai/v1", "model": "openai/gpt-oss-120b", "api_key_env": "GROQ_API_KEY"},
        {"name": "openrouter-free", "kind": "openrouter", "priority": 30,
         "base_url": "https://openrouter.ai/api/v1", "model": "google/gemma-4-31b-it:free", "api_key_env": "OPENROUTER_API_KEY"},
        {"name": "ollama-local", "kind": "ollama", "priority": 90, "is_local": True,
         "base_url": "http://localhost:11434/v1", "model": "llama3.2:3b", "api_key_env": ""},
    ],
}


def ok_body(text="hallo"):
    return json.dumps({"choices": [{"message": {"content": text}}]})


class FakeTransport:
    """Liefert Antworten je Endpunkt in Reihenfolge; protokolliert Aufrufe."""

    def __init__(self, script):
        self.script = {k: list(v) for k, v in script.items()}
        self.calls = []

    async def __call__(self, url, payload, key, timeout):
        self.calls.append(url)
        for base, answers in self.script.items():
            if base in url:
                if not answers:
                    return answers_fallback(url)
                item = answers.pop(0)
                if isinstance(item, Exception):
                    raise item
                return item
        return 500, "no route"


def answers_fallback(url):
    return 500, "script leer"


def router_with(script, cfg=None, clock=None):
    transport = FakeTransport(script)
    r = build_router(cfg or LEGACY_TEST_CONFIG, env=ENV, transport=transport)
    if clock is not None:
        r._clock = clock
    return r, transport


def test_erster_provider_gewinnt():
    r, t = router_with({"generativelanguage": [(200, ok_body("gemini!")), ]})
    res = asyncio.run(r.complete([{"role": "user", "content": "hi"}]))
    assert res["provider"] == "gemini-free", res
    assert res["text"] == "gemini!"
    assert len(t.calls) == 1
    assert any(e["kind"] == "ok" for e in r.events)
    print("ok 1 - erster Provider gewinnt, Latenz + Event protokolliert")


def test_429_failover_mit_cooldown():
    r, t = router_with({
        "generativelanguage": [(429, "rate limit exceeded")],
        "api.groq.com": [(200, ok_body("groq!"))],
    })
    res = asyncio.run(r.complete([{"role": "user", "content": "hi"}]))
    assert res["provider"] == "groq-free", res
    assert res["attempts"][0]["outcome"] == RATE_LIMIT
    assert res["attempts"][0]["cooldown_s"] == 90  # Gemini-spezifischer Cooldown
    status = r.status()
    gem = next(p for p in status["providers"] if p["name"] == "gemini-free")
    assert gem["cooldown_remaining_s"] > 0, gem
    switches = [e for e in r.events if e["kind"] == "switch"]
    assert switches and switches[0]["to"] == "groq-free", switches
    print("ok 2 - 429 setzt Cooldown und schaltet nahtlos zu Groq")


def test_quota_und_5xx_kette():
    r, t = router_with({
        "generativelanguage": [(429, "You exceeded your current quota")],
        "api.groq.com": [(503, "overloaded")],
        "openrouter": [(200, ok_body("or!"))],
    })
    res = asyncio.run(r.complete([{"role": "user", "content": "hi"}]))
    assert res["provider"] == "openrouter-free", res
    outcomes = [a["outcome"] for a in res["attempts"]]
    assert outcomes[0] == QUOTA, outcomes
    assert outcomes[1] == "SERVER_ERROR", outcomes
    print("ok 3 - Quota und 5xx fuehren ueber die Kette zu OpenRouter")


def test_alle_extern_belegt_nutzt_ollama():
    r, t = router_with({
        "generativelanguage": [(429, "rate limited")],
        "api.groq.com": [(429, "rate limited")],
        "openrouter": [(503, "down")],
        "11434": [(200, ok_body("ollama!"))],
    })
    res = asyncio.run(r.complete([{"role": "user", "content": "hi"}]))
    assert res["provider"] == "ollama-local", res
    assert res["text"] == "ollama!"
    assert any(e["kind"] == "switch" and e["to"] == "ollama-local" for e in r.events)
    print("ok 4 - alle externen gesperrt => automatischer Ollama-Fallback")


def test_netzwerkfehler_zaehlt_als_ausfall():
    r, t = router_with({
        "generativelanguage": [asyncio.TimeoutError("timeout")],
        "api.groq.com": [(200, ok_body("groq!"))],
    })
    res = asyncio.run(r.complete([{"role": "user", "content": "hi"}]))
    assert res["attempts"][0]["outcome"] == NETWORK, res["attempts"]
    assert res["provider"] == "groq-free"
    print("ok 5 - Timeout wird als Netzwerkausfall behandelt")


def test_alles_down_wirft_sammelfehler():
    r, t = router_with({
        "generativelanguage": [(500, "err")],
        "api.groq.com": [(500, "err")],
        "openrouter": [(500, "err")],
        "11434": [(500, "err")],
    })
    try:
        asyncio.run(r.complete([{"role": "user", "content": "hi"}]))
    except AllProvidersFailed as exc:
        assert len(exc.attempts) == 4, exc.attempts
        print("ok 6 - Totalausfall liefert AllProvidersFailed mit 4 Versuchen")
        return
    raise AssertionError("AllProvidersFailed erwartet")


def test_cooldown_laeuft_ab():
    jetzt = [1000.0]
    r, t = router_with({
        "generativelanguage": [(429, "rate limited"), (200, ok_body("wieder da"))],
        "api.groq.com": [(200, ok_body("groq"))],
    }, clock=lambda: jetzt[0])
    asyncio.run(r.complete([{"role": "user", "content": "a"}]))
    gem = next(p for p in r.status()["providers"] if p["name"] == "gemini-free")
    assert gem["cooldown_remaining_s"] == 90, gem
    jetzt[0] += 91  # Cooldown abgelaufen
    gem = next(p for p in r.status()["providers"] if p["name"] == "gemini-free")
    assert gem["cooldown_remaining_s"] == 0, gem
    res = asyncio.run(r.complete([{"role": "user", "content": "b"}]))
    assert res["provider"] == "gemini-free", res
    print("ok 7 - Cooldown laeuft nach Ablauf automatisch aus")


def test_fehlender_key_wird_uebersprungen():
    cfg = None
    r, t = router_with({"api.groq.com": [(200, ok_body("groq"))], }, cfg=cfg)
    # Gemini-Key entfernen
    r.env = {"GROQ_API_KEY": "q-key", "OPENROUTER_API_KEY": "or-key"}
    res = asyncio.run(r.complete([{"role": "user", "content": "hi"}]))
    assert res["provider"] == "groq-free", res
    gem = next(p for p in r.status()["providers"] if p["name"] == "gemini-free")
    assert gem["configured"] is False
    print("ok 8 - Provider ohne Key wird uebersprungen, kein Abbruch")


def test_latenz_statistik():
    r, t = router_with({"generativelanguage": [(200, ok_body("x")), (200, ok_body("y"))]})
    asyncio.run(r.complete([{"role": "user", "content": "1"}]))
    asyncio.run(r.complete([{"role": "user", "content": "2"}]))
    lat = r.status()["providers"][0]["latency"]
    assert lat["count"] == 2 and lat["ok"] == 2, lat
    assert lat["avg_ms"] is not None and lat["min_ms"] <= lat["max_ms"], lat
    print("ok 9 - Latenz-Tracking sammelt avg/min/max korrekt")


def test_omniroute_only_ignoriert_direkte_provider_und_sendet_nullpreis_policy():
    env = {
        "VF_OMNIROUTE_ONLY": "1",
        "VF_OMNIROUTE_BASE_URL": "https://omniroute.example/v1",
        "VF_OMNIROUTE_FREE_MODELS": "openrouter/openai/gpt-oss-20b:free,groq/openai/gpt-oss-120b,anthropic/claude-4,auto",
        "OMNIROUTE_API_KEY": "fixture-only-gateway-key",
        "GROQ_API_KEY": "direct-provider-must-be-ignored",
    }
    calls = []

    async def transport(url, payload, key, timeout):
        calls.append((url, payload, key))
        return 200, ok_body("omniroute")

    router = build_router(LEGACY_TEST_CONFIG, env=env, transport=transport)
    result = asyncio.run(router.complete([{"role": "user", "content": "hi"}]))
    assert result["model"] == "openrouter/openai/gpt-oss-20b:free", result
    assert len(router.providers) == 2, router.status()
    assert len(calls) == 1 and "omniroute.example" in calls[0][0], calls
    assert calls[0][2] == "fixture-only-gateway-key"
    assert calls[0][1]["provider"]["allow_fallbacks"] is False
    assert calls[0][1]["provider"]["max_price"] == {"prompt": 0, "completion": 0, "request": 0, "image": 0, "audio": 0}
    print("ok 10 - OmniRoute-only ignoriert Direktprovider und sperrt bezahlte Fallbacks")


def test_omniroute_only_ohne_gateway_key_faellt_nicht_auf_lokal_zurueck():
    env = {
        "VF_OMNIROUTE_ONLY": "1",
        "VF_OMNIROUTE_BASE_URL": "https://omniroute.example/v1",
        "VF_OMNIROUTE_FREE_MODELS": "openrouter/openai/gpt-oss-20b:free",
        "GROQ_API_KEY": "direct-provider-must-be-ignored",
    }
    calls = []

    async def transport(url, payload, key, timeout):
        calls.append(url)
        return 200, ok_body()

    router = build_router(LEGACY_TEST_CONFIG, env=env, transport=transport)
    assert len(router.providers) == 1 and router.providers[0].kind == "omniroute"
    try:
        asyncio.run(router.complete([{"role": "user", "content": "hi"}]))
    except AllProvidersFailed:
        pass
    else:
        raise AssertionError("Ohne Gateway-Key muss die Anfrage fail-closed scheitern")
    assert calls == [], calls
    print("ok 11 - Gateway ohne Key bleibt geschlossen und nutzt keinen lokalen Fallback")


def test_urllib_fallback_does_not_forward_gateway_key_on_redirect():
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
        provider = ProviderConfig(
            name="omniroute", kind="omniroute",
            base_url=f"http://127.0.0.1:{source.server_port}/v1",
            model="fixture-free-model", api_key_env="OMNIROUTE_API_KEY",
        )
        router = ResilienceRouter([provider], env={"OMNIROUTE_API_KEY": "fixture-only-gateway-key"})
        with patch.dict(sys.modules, {"aiohttp": None}):
            try:
                asyncio.run(router.complete([{"role": "user", "content": "hi"}]))
            except AllProvidersFailed as exc:
                assert exc.attempts[0]["status"] == 302, exc.attempts
                assert exc.attempts[0]["outcome"] == SERVER_ERROR, exc.attempts
            else:
                raise AssertionError("A redirected request must not count as an LLM success")
        assert received == [], received
    finally:
        source.shutdown()
        target.shutdown()
        source.server_close()
        target.server_close()
        for thread in threads:
            thread.join(timeout=2)
    print("ok 12 - urllib-Redirect wird fail-closed abgewiesen; Gateway-Key bleibt beim Ziel verborgen")


def test_aiohttp_transport_disables_redirects():
    calls = []

    class FakeResponse:
        status = 302

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def text(self):
            return "redirect refused"

    class FakeSession:
        def __init__(self, timeout):
            calls.append(("timeout", timeout))

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        def post(self, url, **kwargs):
            calls.append((url, kwargs))
            return FakeResponse()

    fake_aiohttp = types.SimpleNamespace(
        ClientTimeout=lambda total: total,
        ClientSession=FakeSession,
    )
    provider = ProviderConfig(
        name="omniroute-aiohttp", kind="omniroute",
        base_url="https://gateway.example/v1", model="fixture-free-model",
        api_key_env="OMNIROUTE_API_KEY",
    )
    router = ResilienceRouter([provider], env={"OMNIROUTE_API_KEY": "fixture-only-gateway-key"})
    with patch.dict(sys.modules, {"aiohttp": fake_aiohttp}):
        try:
            asyncio.run(router.complete([{"role": "user", "content": "hi"}]))
        except AllProvidersFailed as exc:
            assert exc.attempts[0]["status"] == 302, exc.attempts
            assert exc.attempts[0]["outcome"] == SERVER_ERROR, exc.attempts
        else:
            raise AssertionError("A redirected request must not count as an LLM success")
    post_call = next(item for item in calls if isinstance(item[0], str) and item[0].startswith("https://"))
    assert post_call[1]["headers"]["Authorization"] == "Bearer fixture-only-gateway-key", post_call
    assert post_call[1]["allow_redirects"] is False, post_call
    print("ok 13 - aiohttp fordert Redirect-Stop an und wertet 302 als Fehler")


ALL = [
    test_erster_provider_gewinnt,
    test_429_failover_mit_cooldown,
    test_quota_und_5xx_kette,
    test_alle_extern_belegt_nutzt_ollama,
    test_netzwerkfehler_zaehlt_als_ausfall,
    test_alles_down_wirft_sammelfehler,
    test_cooldown_laeuft_ab,
    test_fehlender_key_wird_uebersprungen,
    test_latenz_statistik,
    test_omniroute_only_ignoriert_direkte_provider_und_sendet_nullpreis_policy,
    test_omniroute_only_ohne_gateway_key_faellt_nicht_auf_lokal_zurueck,
    test_urllib_fallback_does_not_forward_gateway_key_on_redirect,
    test_aiohttp_transport_disables_redirects,
]

if __name__ == "__main__":
    fails = 0
    for fn in ALL:
        try:
            fn()
        except Exception as exc:  # noqa: BLE001
            fails += 1
            print(f"NOT OK {fn.__name__}: {type(exc).__name__}: {exc}")
    print(f"\n# tests {len(ALL)} | pass {len(ALL) - fails} | fail {fails}")
    sys.exit(1 if fails else 0)
