# AutoMonetizeSuite — Optionaler Projekt-Blueprint

Diese Vorlage wird nicht automatisch registriert, ausgeführt oder bereitgestellt. Sie setzt keine produktive Villa-ID, Preise oder Routing-Keys.

## 1. Mission & Systemziel

Baue ein kontrolliertes Monetarisierungs-Cockpit für kleine SaaS-Teams. Es verwandelt Produktnutzungsdaten in nachvollziehbare Entwürfe für Tarifexperimente, Test-Rechnungen und Freigabeberichte, ohne Geld oder Kundendaten eigenständig zu bewegen. VillaForge stellt Mandanten-Auth, Billing-Adapter, Observability und Free-Route-LLM-Cascade bereit.

## 2. Verbindliche Architektur & Tech-Stack

`/services/billing`: Node.js/TypeScript mit PostgreSQL für Subscription-Spiegel, Usage Events, Währungswerte in Minor Units und transaktionale Outbox. `/services/coordinator`: persistente Jobs für Ingest, Abgleich und Report, keine dynamisch delegierten Adminrechte. `/apps/web`: React/TypeScript für Review und Abgleich, `/infra`: Docker/Compose. OpenAPI: `POST /v1/usage-events`, `POST /v1/billing/webhook`, `GET /v1/reconciliation/{period}`, `POST /v1/experiments/{id}/review`. Authentisiertes SSE für Reportstatus. `/healthz` und `/readyz` ohne Secrets.

## 3. Kernfunktionen & Domain-Logik

Eingang validiert `tenant, metric, quantity, occurred_at, event_id` gegen bekanntes Metric-Schema; atomare Deduplizierung nach Mandant/ID. Kalenderperiode und UTC-Grenzen festschreiben, verspätete Events als Korrektur zuständiger Vorperiode erfassen. Pipeline: `received → validated → aggregated → reconciled → review_required → approved`; unklare Währung, Preis oder Refunds ergeben `blocked`, nie geschätzte Abrechnung. Abgleich verknüpft Stripe-Test-Events und Subscriptions mit internem Ledger, trennt Brutto, Gebühren und Rückerstattungen. Tarifexperiment erzeugt erklärbaren Testvorschlag mit Hypothese, Stichprobe und Abbruchkriterium. Rollen Ingest, Ledger, Analyse und Review bearbeiten je genau einen Auftrag pro Queue-Eintrag; nur Review darf Entwurf freigeben, ohne Live-Zahlungsrecht.

## 4. Sicherheits-, Fehler- & LLM-Routing-Regeln

Stripe-Testmodus zwingend; signaturgeprüfte Webhooks, Replay-Schutz, idempotente Verarbeitung und Security-Event bei widersprüchlicher Event-ID. Tenant-Filter und RBAC auf jedem Objekt; keine PAN/Karteninformationen speichern. `.env.example` mit Namen, Secret-Injection nur serverseitig. Exporte ohne PII und mit expliziter Freigabe. Free-Route-Cascade nur für Erklärung/Entwurf, niemals als Berechnungsquelle; Timeout, Quota, 429-Cooldown und höchstens zwei Wiederholungen mit exponentiellem Backoff/Jitter. Genehmigtes lokales LLM oder deterministische Textvorlage als gekennzeichneter Fallback. Checkpoint pro Batch mit Perioden-ID und Cursor. Keine Live-Preise, Verträge, Nachrichten, Buchungen, Kosten oder Deploys ohne separate Freigabe.

## 5. Autonomer Ausführungsplan (Phasen 1–6)

1. Festes Metric-Schema, Abrechnungsperioden, Währungs- und Mandantenregeln festlegen.
2. Ledger, Aggregation, Outbox und periodischen Abgleich implementieren.
3. Auth, API und Stripe-Test-Webhooks inklusive Refund und Replay anbinden.
4. Dunkles Hochkontrast-Dashboard für Drift, Entwürfe und Reviewentscheidung bauen.
5. Sandbox-Container, CI, Monitoring für Queue, doppelte Events und Abweichungen sowie Rollback einrichten.
6. Ingest bis Test-Abgleich und gesperrte Live-Wirkung E2E prüfen. Nach zwei gleichen Fehlern gezielt Ursache wechseln oder den Blocker benennen.

## 6. Definition of Done (Technische Abnahmekriterien)

Container starten reproduzierbar, Health/Readiness HTTP 200. Lint, Typecheck, Unit, Build und E2E grün, ≥90 % Zeilenabdeckung für Ledger, Webhook-Deduplizierung, periodische Korrektur und RBAC. E2E zeigt doppelte Usage IDs, ungültige Signatur, Refund, verspätetes Event, mandantenfremden Abruf und nachvollziehbare Test-Beträge; keine Live-Zahlung. README.md mit Beispieldurchlauf, Prüfbefehlen und Einschränkungen, `.env.example` ohne Werte plus Artefakt-Hash.
