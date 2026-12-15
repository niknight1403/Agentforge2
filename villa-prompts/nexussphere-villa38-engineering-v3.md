# NexusSphere — Villa 38: Engineering-Masterprompt v3

## 1. Mission & Systemziel

Stabilisiere die zu NexusSphere gehörende Villa 38 als sichere Enterprise-Plattform für Betreiber verteilter Agentensysteme. Belege die Zuordnung zum genehmigten Hub-Vorschlag, bevor du Arbeit aufnimmst; keine zweite Villa und kein Fokuswechsel. Mehrwert: persistente Aufträge und nachvollziehbare Worker-Fortschritte über Knoten hinweg. Verwende VillaForge für Mandanten-Auth/RBAC, Stripe-Test-Billing, Observability und Free-Route-LLM-Cascade.

## 2. Verbindliche Architektur & Tech-Stack

Bestehende Pfade bleiben erhalten. Zielstruktur: `/services/core` Rust für Auftragszustände, Lease und Transportverträge; `/services/api` FastAPI/OpenAPI, PostgreSQL für Jobs/Event-Outbox; `/apps/web` React/TypeScript; `/infra` Docker Compose. REST: `POST /v1/jobs`, `GET /v1/jobs/{id}`, `GET /v1/jobs/{id}/events` als autorisiertes SSE. Knotenkommunikation mit etablierter TLS-Implementierung, keine Eigenkryptografie. `/healthz` für Prozess; `/readyz` für Datenbank und Startmigration. Web vor Mobile/Desktop.

## 3. Kernfunktionen & Domain-Logik

Ein Operator reicht eine typisierte Aufgabe ein; der Scheduler vergibt eine zeitlich begrenzte Lease und monotone Generation pro Worker-Zuweisung. Zustände: `queued → leased → running → checking → verified`; Fehler führen zu `retry_wait`, `failed` oder `cancelled`. Späte Antworten alter Generationen verwerfen; Ergebnis-IDs und Ereignisse idempotent speichern. Das UI zeigt Knotenalter, Queue, Fehlergrund und Artefaktstatus ohne Daten anderer Workspaces. Webhook-Eingang prüft Stripe-Signatur, verarbeitet Event-ID einmal und bildet Test-Abo `trialing/active/past_due/canceled` ab. Verwende den vorhandenen Bootstrap-Adapter im MVP-Archiv als Ausgangspunkt; Live-Verbindung ist kein impliziter Nachweis.

## 4. Sicherheits-, Fehler- & LLM-Routing-Regeln

Serverseitige Workspace-Zuordnung für jede Task-ID, normale Nutzer ohne Adminrechte, begrenzte Queue und typisierte Eingaben. Knoten müssen erlaubter Identität angehören. Rate-Limits, Deadline, Lease-Timeout und maximal zwei transiente Wiederholungen mit Exponential Backoff/Jitter; nach Checkpoint (Task, Generation, Stage und Hash) wiederaufnehmen. Free Route Hunter nur über den vertrauenswürdigen Hub-Adapter; RPM/Quota, 429-Cooldown, Circuit Breaker und vorhandenes genehmigtes lokales Ollama als Fallback. Ohne Modell `blocked_model`, keine Erfolgsbehauptung. `.env.example` nur Variablennamen, Injection zur Laufzeit. Test-Checkout und Sandbox-Deploy; Live-Zahlung, Live-Deploy und externe Ausgabe gesondert freigeben lassen.

## 5. Autonomer Ausführungsplan (Phasen 1–6)

1. Arbeitsstand, Originalauftrag, CI und Risiken erfassen; Backup-/Rückrollplan ohne Eingriff in Produktion vorbereiten.
2. Rust-Core, persistente Task-Engine, Lease-Fencing und Cargo-Tests fertigstellen.
3. FastAPI mit typisierten REST/SSE-Verträgen, RBAC und Stripe-Testmodus integrieren.
4. Dunkles Hochkontrast-Dashboard an echte APIs anbinden; mobile Anzeige, Tastatur und unterbrochene Streams prüfen.
5. Docker, CI, Readiness, Metriken für Queue/Worker-Alter und strukturierte Statuslogs einrichten.
6. E2E: Knotenwechsel, verspätetes Ergebnis, Download und Webhook-Replay prüfen; konkrete Ursache beheben, nach zwei gleichen Fehlern blockieren statt schleifen. Pro Phase Diff, Befehl, Ergebnis und Restrisiko notieren.

## 6. Definition of Done (Technische Abnahmekriterien)

`/healthz` und `/readyz` liefern nach reproduzierbarem Sandbox-Start 200. Cargo, Python-/Web-Lint, Typecheck, Build, Unit, Integration und E2E grün; ≥90 % Zeilenabdeckung für Task-Zustände, Lease und Webhook-Deduplizierung. Zwei Testknoten zeigen, dass Ersatz nach Ablauf der Lease fortsetzt und alte Antworten verworfen werden. Test-Checkout und autorisierter Download bestanden; fremde Workspace-ID bleibt gesperrt. README.md, `.env.example`, CI-Belege, Artefakt-Hash und Rollback vorhanden. Keine Live-Aussage ohne Live-Befund.
