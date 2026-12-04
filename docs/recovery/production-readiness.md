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
| Kostenlose LLM-Kaskade | GRUEN auf Branch | Run 46565648276 failure -> `npm run test:llm` auf `fix/llm-cascade-per-model-limits-20261201` zweimal success (Runs 46569399668, 46572257611) |
| Produkt-Factory Livebetrieb | ROT | Run 46565648246 failure (`VILLA_NOT_STARTED_INITIAL_PLAN_UNAVAILABLE`); Live-Gate scheitert jetzt spaeter: "no verified answer without side effects" |
| Villa-Qualitaetspruefung | ROT | Run 46566216452 failure, 0/27 abgenommen |
| Zero-Cost Stack Workflow | GRUEN | auf main durch #266 repariert; eigener Nachweis: Run auf `fix/zero-cost-workflow-yaml` success (YAML war unparsebar) |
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

## Nachtrag 04:10 UTC

- `main` ist waehrend der Arbeit um fuenf Commits gewachsen (#263, #265, #266,
  #267, #268) - parallele Arbeit am selben Repo. Der Fix wurde darauf gemerged.
- `#267` hob den 429-Cooldown-Deckel auf 24 h. Mit der alten credentialweiten
  Sperre haette ein einzelner Groq-429 alle Modelle des Kontos einen Tag lang
  blockiert; die modellweite Sperre ist damit noch wichtiger.
- `npm run test:llm` (Abnahmekriterium Sprint 2) lief auf dem Branch zweimal
  gruen mit echten Groq-/OpenRouter-Keys.
- Das Live-Gate (`scripts/live-llm-smoke.mjs`, Produktions-Hub) kommt jetzt
  weiter als vorher: statt `HTTP 503 LLM_UNAVAILABLE` meldet es
  `no verified answer without side effects`. Das heisst: der Hub antwortet,
  aber `/api/master/chat` liefert `steps` (ausgefuehrte Aktionen) fuer eine
  reine Frage, oder eine Offline-Antwort. Naechster Sprint-4-Blocker; braucht
  Hub-Logs oder eine Admin-Session, keine Code-Vermutung.
- Der Live-Smoke wartet jetzt 5/15/30/45/60 s statt 2/4/8/15 s und hat 300 s
  Gesamtbudget, damit ein 429-Sturm im Free-Tier nicht als Release-Fehler zaehlt.

## Nachtrag 02:20 UTC (04.12.)

Beobachtung aus `HUB-WATCH.json` (Hub-publiziert, 03.12. 04:43 UTC):
28 Villen, 505 Agenten, **1429 offene Aufgaben, davon 1 in Ausfuehrung**,
1 laufende Villa. Die Fabrik steht, nicht die Modelle: `llm.eligibleRoutes`
schwankt zwischen 3 und 16 von 26, waehrend nur eine Villa laeuft - es ist
also freie Kapazitaet da, die nicht genutzt wird.

Ursache (belegt im Code, `server/project-focus.mjs`): Der Projekt-Fokus
sperrt alle Starts, solange nicht **jede** Fokus-Villa fertig ist. Eine
pausierte, blockierte oder auf ein Modell wartende Fokus-Villa kann nie
fertig werden - der Fokus loest sich nie auf, und der gesamte Hub startet
keine weitere Villa mehr. Der Modulkopf verspricht ausdruecklich das
Gegenteil ("Ein liegengebliebener Fokus darf den Hub nicht dauerhaft
sperren").

Behoben: Eine Fokus-Villa, die nicht laeuft und seit `VF_FOCUS_STUCK_MS`
(Standard 6 h) keinen Fortschritt gemeldet hat, gibt den Fokus frei; die
Freigabe nennt die Villa und landet im Fokus-Verlauf. Laufende Villen
gelten nie als haengend, innerhalb der Wartezeit aendert sich nichts.
