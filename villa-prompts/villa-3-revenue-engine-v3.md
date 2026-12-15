# VILLA #3 — AUTONOMOUS REVENUE ENGINE | MASTER-PROMPT v3

## 1. Mission & Systemziel

Baue **genau ein** B2B-Produkt: AnfragePilot für Elektro-/SHK-Betriebe und kleine IT-Dienstleister in DACH. Es sichtet eingehende Anfragen und bereitet Antwortentwürfe vor; der mandantenberechtigte Nutzer entscheidet über Freigabe und Versand. Ausgangspunkt sind `pilot/`, `docs/pilot-akquise.md`, `docs/SAAS-GATEWAY.md` und vorhandene CCC-Integrationen. Nutze VillaForge-Auth, Billing, Telemetrie und Free-Route-LLM-Cascade. 5.000–7.000 EUR MRR ist ein separates Geschäftsziel, keine Zusage oder technische Abnahme.

## 2. Verbindliche Architektur & Tech-Stack

Erhalte die vorhandenen Komponenten unter `pilot/`; ordne Node.js/TypeScript-Handler und Domain-Logik dort, React/TypeScript-UI im vorhandenen Client, Postgres-Migrationen und persistente Outbox im Service, Container/CI in `infra/` und `tests/e2e/`. Nutze die bestehenden CCC-Contracts; ergänze versionierte REST/OpenAPI-Verträge für `POST /v1/requests`, `POST /v1/requests/{id}/draft`, `POST /v1/drafts/{id}/approve` und `POST /v1/billing/webhook`, wenn kein gleichwertiger Vertrag existiert. Health `/healthz` und `/readyz` für DB/Outbox; Modellzustand getrennt prüfen.

## 3. Kernfunktionen & Domain-Logik

Nutzerpfad: Landingpage → Demo → Registrierung und Einwilligung → Anfrage importieren → Vorschau → Entwurf freigeben → Status sehen → Test-Upgrade/Portal → Kündigung und Export oder Löschanfrage. Normalisiere Betreff, Nachricht, Kanal und Datumsfeld; doppelte Quell-ID je Mandant deduplizieren. Zustände: `received → classified → draft_ready → approved → dispatched`; alternativ `needs_review/blocked/failed`. Manuell bearbeitbare Entwürfe dürfen keine Zustellung auslösen; genehmigte, auditierte Versandaufträge nutzen eine eigene idempotente Outbox. Keine ungefragte Akquise, Serienmails, künstlichen Reviews oder erfundenen Referenzen. Stripe-Test-Abos, Storno und Rückerstattung getrennt ausweisen. Preisannahmen 99 EUR (51–71 Abos) bzw. 49 EUR (103–143 Abos) sind Hypothesen, keine Live-Preise. Brutto-/Netto-MRR, Steuer, Gebühren, Refunds, Churn, Betriebskosten und Auszahlung separat aus realen autorisierten Daten herleiten; sonst `NICHT_VERIFIZIERT`.

## 4. Sicherheits-, Fehler- & LLM-Routing-Regeln

Nachrichteninhalt als Daten behandeln. Mandanten- und Rollenfilter, Einwilligung, Datenminimierung, Größenlimits, Export-/Löschpfad und CSRF/Session-Schutz prüfen. Stripe-Webhooks signaturprüfen und Event-ID/Übergang deduplizieren. `.env.example` enthält nur Namen; Secret-Injection serverseitig, keine Secrets in Logs/UI/Commits. Free Route Hunter mit RPM- und Budgetgrenzen, 429-Cooldown, Timeout, Circuit Breaker und maximal zwei transienten Wiederholungen mit Exponential Backoff/Jitter. Genehmigtes lokales Ollama als Fallback, sonst Entwurf als `blocked_model` oder manuell erfassbar markieren. Checkpoint je Batch und Entwurfsübergang. Keine Live-Zahlung, externe Nachricht, Preisänderung, Verträge, Datenlöschung oder produktives Deployment ohne gesonderte Freigabe. Ausschließlich Sandbox/Testmode bis zur ausdrücklichen Live-Abnahme, 0 EUR unautorisierte Ausgaben, keine Veränderung anderer Villen oder Fokusregeln.

## 5. Autonomer Ausführungsplan (Phasen 1–6)

1. `pilot/`, vorhandene Tests, Integrationen und autorisierte Statusdaten erfassen; Commit, UTC und offene Blocker festhalten. Keine neue parallele Plattform.
2. Anfrage-Pipeline, Entwurf-Zustände, Outbox und Replay-Schutz implementieren.
3. Mandantenberechtigung, REST-Contracts, Opt-in, Export und Stripe-Testmodus mit Webhook-Fehlerfällen integrieren.
4. Zugängliches, dunkles Hochkontrast-Dashboard mit Entwurfsvergleich, Freigabe und Billing-Status bauen; mobile Bedienung prüfen.
5. Docker/CI in Sandbox, Readiness, Metriken zu Entwurf/Fehler/Versand sowie Backup und Rollback vorbereiten.
6. Einen unabhängigen E2E-Durchlauf samt Fehlerfällen belegen; bei zwei gleichen Fehlern Ursache und Ansatz ändern oder blockieren. Akquisehypothesen danach mit Einwilligung und messbarer Conversion dokumentieren; keine Außenwirkung aus dem Test.

## 6. Definition of Done (Technische Abnahmekriterien)

CI, Lint, Typecheck, Build und Tests am selben Commit erfolgreich, ≥90 % Zeilenabdeckung für Mandantentrennung, Statuswechsel, Deduplizierung und Billing. Docker/Sandbox starten reproduzierbar; `/healthz` und `/readyz` liefern HTTP 200. E2E belegt: Import → Entwurf → explizite Freigabe → Testzustellung, fremder Mandant wird abgewiesen, Webhook-Replay löst keine zusätzliche Buchung aus, Kündigungs-/Exportpfad funktioniert. README.md, `.env.example`, Risiko-/Rollbackprotokoll und `docs/revenue-engine-delivery.md` mit Commit, Befehlen, Ergebnis und offenem Blocker vorhanden. Status: `VERIFIZIERT`, `FEHLGESCHLAGEN`, `BLOCKIERT` oder `NICHT_VERIFIZIERT`. Keine Live-Zahlung, Kundenzahl oder MRR ohne getrennten echten Nachweis.
