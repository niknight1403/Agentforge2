# Agentforge2 / VillaForge – Production Readiness

Stand: 2026-12-01, Version 1.68.0, Main-Commit `a421cf3`.
Quelle jeder Zeile: GitHub-API (Branches/PRs/Issues/Workflow-Runs), lokaler Testlauf
(`npm test`), oder offener Punkt mit Begruendung. Nichts hier ist geschaetzt.

| System | Status | Nachweis |
| --- | --- | --- |
| Hub-Deployment | GRUEN | Run 46565648326 success |
| DeepAgent-Integration #262 | GRUEN | auf `main` enthalten (Commit-Historie) |
| Hub-Tests | GRUEN | Run 46565648467 success; lokal 1046 Tests, 1042 pass, 4 skipped, 0 fail |
| Android Debug APK | GRUEN | Run 46565648297 success |
| Master-Chat-Probe | GRUEN | Run 46565616433 success |
| MCP Provider Catalog | GRUEN | Run 46565648466 success |
| Live-Test & Design-Audit | GRUEN | Run 46565648300 success |
| CodeQL | GRUEN | Run 46565648279 success |
| Secret Hygiene | GRUEN | Run 46565648294 success |
| Kostenlose LLM-Kaskade | ROT -> FIX AUSSTEHEND VERIFIZIERT | Run 46565648276 failure; Ursache behoben, Live-Abnahme offen |
| Produkt-Factory Livebetrieb | ROT | Run 46565648246 failure (`VILLA_NOT_STARTED_INITIAL_PLAN_UNAVAILABLE`) |
| Villa-Qualitaetspruefung | ROT | Run 46566216452 failure, 0/27 abgenommen |
| Zero-Cost Stack Workflow | ROT | Run 46565646395 failure |
| Produktions-APK-Abnahme | ROT | Run 46566216651 failure (LLM-Antwort fehlt) |

## Belegte Ursache der LLM-Kaskade (Sprint 2)

Der CI-Lauf zeigte `HTTP 429` auf `Groq GPT-OSS 120B` und direkt danach
`HTTP 429` auf `OpenRouter (freie Modelle)`, obwohl vier Cloud-Routen mit
vorhandenen Schluesseln konfiguriert waren. Es wurden nur zwei Routen versucht.

Grund: In `server/llm-cascade.mjs` sperrte ein 429 die **gesamte Credential**
(`base_url|sha256(key)`). Damit waren nach dem ersten Groq-429 auch
`qwen/qwen3.8-27b` und `openai/gpt-oss-20b` blockiert, obwohl Groq sein
Free-Tier **je Modell** begrenzt (30 RPM, 8k TPM, 1.000 RPD, 200k TPD pro Modell).
Zusaetzlich teilten sich in `server/llm.mjs` Circuit-Breaker und RPM-Fenster
denselben schluesselweiten Topf.

## Behoben in diesem Branch

1. `server/llm-cascade.mjs`: 429 sperrt nur die betroffene Route (Modell),
   401/403 weiterhin die ganze Credential. `Retry-After` bleibt wirksam.
2. `server/llm.mjs`: Kontingent- und Circuit-Schluessel sind bei modellbasierten
   Anbietern (Groq, Cerebras, Gemini, SambaNova, NVIDIA, Zhipu, Chutes,
   Hyperbolic, Together, FAL, Pollinations) modellweit; kontoweite Anbieter
   (OpenRouter, Mistral, Hugging Face, xAI) behalten einen gemeinsamen Topf.
3. `server/scripts/llm-smoke.mjs`: Die Abnahme wartet bei 429 persistent
   (Standard 4 Versuche, 8 Minuten Budget, `Retry-After` wird respektiert),
   statt beim ersten 429 zu scheitern.
4. Regressionstests in `server/tests/llm-cascade.test.mjs` und
   `server/tests/route-rpm.test.mjs`.

## Offene Nachweise (nicht durch Code ersetzbar)

- `npm run test:llm` im CI mit echten Groq-/OpenRouter-Keys: mehrere echte
  Modellantworten hintereinander.
- Product Factory: `scripts/verify-live-prompt-product.mjs` gegen den Hub,
  inklusive Villa-Start und Artefakt (HTTP-Erreichbarkeit, Groesse, SHA-256).
- Villa-Audit: 27/27 einzeln abnehmen.
- Diagnose `VILLA_NOT_STARTED_INITIAL_PLAN_UNAVAILABLE` braucht Hub-Logs;
  ohne Admin-Zugang zum Hub nicht belegbar.
