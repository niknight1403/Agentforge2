# Agentforge2 – Detaillierte Code- und Architekturanalyse

## Kurzfazit

Agentforge2 ist kein einzelner homogener Dienst, sondern ein Verbund mehrerer teils eigenständiger Systeme: ein Node.js-ESM-Hub auf SQLite, ein separater TypeScript-Core, ein persistierender Runtime-Worker auf PostgreSQL/Redis, ein unabhängiger Pilot-SaaS-Dienst, drei Android-Projekte sowie eine breite CI-/Deployment-Landschaft.

Der VillaForge-Hub ist der funktionale Schwerpunkt. Er bedient API und UI, verwaltet Authentifizierung, Quotas, Villen und Aufgaben, routet LLM-Aufrufe und startet Hintergrundjobs. Die Runtime ergänzt eine robuste asynchrone Aufgabenpipeline, ist aber über interne HTTP-Endpunkte eng an den Hub gekoppelt. Der Core enthält Resilienz-/Supervisorbausteine, ist in den geprüften Pfaden jedoch nicht durchgängig in Hub-Ausführung integriert. Pilot und Android bilden eigenständige Produkte bzw. Clients.

**Gesamtbewertung:** Es gibt gute Sicherheits- und Zuverlässigkeitsmuster – darunter gehashte Session-Token, LLM-Host-Allowlisting, Outbox-/DLQ-Verarbeitung, begrenzte Payloads und gezielte Regressionstests. Die wichtigsten Code-Risiken sind jedoch relevant: potenziell offener Hub bei leerer Nutzertabelle, lückenhafte Villa-Isolation, destruktive und offenbar nicht integrierte Core-Bereinigung, Runtime-Recovery ohne sichtbares Fencing, nicht atomare Pilot-Quotas sowie uneinheitliche Secret-, Android- und Deployment-Praktiken.

## Komponenten und Architektur

| Komponente | Aufgabe | Architektur / Schnittstellen |
|---|---|---|
| **Hub / VillaForge Server** | Zentrale HTTP-/JSON-API, statische UI, Auth/Rollen/Quota, Villen, Tasks, Admin-/MCP-Funktionen, Webhooks und Provider-Routing. | Einstieg und Dispatch in `server/server.mjs`; Auth in `server/auth.mjs`; SQLite in `server/db.mjs`; LLM-Routing in `server/llm.mjs`; Scheduler in `server/scheduler.mjs`. API-Dispatch ist überwiegend in einem zentralen Handler konzentriert. |
| **Core** | TypeScript-Bausteine für Supervisor-Heuristiken, Redis Streams, Circuit Breaker und Telemetrie. | Exporte in `core/src/index.ts`; Supervisor in `core/src/supervisor/HierarchicalSupervisor.ts`; Sweep-Service in `core/src/service/supervisorService.ts`; Prisma-Schema in `core/prisma/schema.prisma`. Core-Service nutzt in den analysierten Pfaden SQLite, während das Schema PostgreSQL/Prisma beschreibt. |
| **Runtime** | Asynchrone, persistente Agent-Aufgaben mit Retry/DLQ, Checkpoints und Telemetrie. | HTTP-Eingang und Lifecycle in `runtime/src/main.ts`; Verarbeitung/Outbox in `runtime/src/AgentWorker.ts`; Redis Streams in `runtime/src/RedisEventBus.ts`; PostgreSQL/Prisma-Schema in `runtime/prisma/schema.prisma`. Executor ruft Hub-interne HTTP-Endpunkte auf. |
| **Pilot-SaaS** | Unabhängiger Dienst für Registrierung, Sessions/API-Keys, Antwortgenerierung, Quotas, Dashboard und Stripe. | Express-Routen in `pilot/src/server.js`; SQLite in `pilot/src/db.js`; Auth in `pilot/src/auth.js`; LLM in `pilot/src/llm.js`; Billing in `pilot/src/billing.js`. Keine direkte Runtime-/Mesh-Kopplung wurde in den geprüften Dateien gefunden. |
| **Android** | Compose-Steuerungs-App, Remote-Mission-Console-WebView und lokales Villa-Web-APK-Template. | Haupt-App: UI in `app/src/main/java/dev/villaforge/app/ui/`, Networking/SSE in `app/src/main/java/dev/villaforge/app/net/`. Die beiden Wrapper sind separate Gradle-Projekte; Root-Gradle bindet nur `:app` ein. |
| **Build/Deployment** | Lokale Prüfungen, Teilprojekt-CI, Container- und Deploy-Workflows. | Root-Gate in `scripts/check.mjs`; Workflows unter `.github/workflows/`; Compose unter `docker-compose.agent-mesh.yml`; daneben `deploy.sh` und separate Teilprojekt-Deployments. |

## Zentrale Datenflüsse

### Hub-API, Auth und LLM

HTTP-Anfragen laufen durch URL-/Burst-Prüfungen zum `api(req,res,url)`-Dispatcher und werden in einem AsyncLocalStorage-Nutzerkontext verarbeitet (`server/server.mjs:1971-2012`). JSON-Body, URL und rohe Webhook-Payloads sind begrenzt. Login verwendet scrypt-gehashte Passwörter und speichert einen Hash des zufälligen Session-Tokens samt Ablaufzeit (`server/auth.mjs:26-56, 134-159`). Chat-Aufrufe prüfen Quota, wählen Provider über eine Kaskade, erfassen Verbrauch und nutzen Timeout-, Limiter- und Circuit-Breaker-Mechanismen (`server/llm.mjs`). Provider-Routen werden über Host-/Protokoll-/Pfadregeln beschränkt; Redirects werden nicht verfolgt (`server/llm-route-policy.mjs`, `server/llm.mjs`).

### Hub-Scheduler und Webhooks

Webhook-Handler prüfen Signaturen oder Bearer/API-Keys und speichern Events. Redis liefert globale Deduplikation, bei Redis-Ausfall wird ein In-Process-Fallback verwendet (`server/webhooks.mjs`, `server/redis.mjs`). Scheduler-Queue und Timer liegen im Speicher; Statusdaten liegen in SQLite. Ein Resume-Pfad kann Aufgaben beim Start wieder aufnehmen (`server/scheduler.mjs`, `server/resume.mjs`). Das ist bei Einzelinstanzbetrieb nachvollziehbar, aber nicht automatisch eine verteilte Ausführungskoordination.

### Runtime-Aufgabenpipeline

Die Runtime speichert Task und Outbox transaktional in PostgreSQL; ein Outbox-Flush publiziert nach Redis Streams. Worker claimen Aufgaben, führen Hub-/Generierungs-HTTP-Aufrufe aus und persistieren Status, Steps und Checkpoints. Retries und DLQ sind vorgesehen (`runtime/src/AgentWorker.ts`, `runtime/src/RedisEventBus.ts`). Gute Muster wie Outbox und Event-Receipts werden durch offene Recovery-Fragen ergänzt: Fencing gegen alte Worker und Reconciliation verwaister PENDING-/Outbox-Einträge sind nach Analyse nicht vollständig gesichert.

### Core-Integration

Der Core-Sweep liest Hub-nahe SQLite-Tabellen, analysiert Tool-Nachrichten und protokolliert Interventionsempfehlungen (`core/src/service/supervisorService.ts`). Der Supervisor erzeugt Checkpoint-/Interventionsobjekte; in diesen Pfaden werden sie nicht an eine aktive Agentensteuerung zurückgekoppelt oder über das deklarierte Prisma-Schema persistiert (`core/src/supervisor/HierarchicalSupervisor.ts`, `core/prisma/schema.prisma`). Das deutet auf eine Lücke zwischen Bausteinen und Ende-zu-Ende-Integration hin.

### Android und Pilot

Die Compose-App lädt lokale Snapshots, aktualisiert per API und SSE und verwendet `HubClient` für Auth/API-Aufrufe. Bei 401 kann die App Zugangsdaten erneut nutzen; Passwort und Token liegen in normalen privaten SharedPreferences (`app/.../HubClient.kt`). Der Pilot verarbeitet Auth-/Produktanfragen und Quotas in SQLite und ruft danach LLM-Routen auf; Stripe-Webhooks verifizieren Rohkörper-Signaturen und deduplizieren Events (`pilot/src/server.js`, `pilot/src/billing.js`).

## Stärken

- Hub-Auth verwendet scrypt und gehashte Session-Token; Passwortrotation/Widerruf ist vorgesehen (`server/auth.mjs`).
- LLM-Routenpolicy begrenzt externe Ziele, verlangt HTTPS und beschränkt lokale Provider auf Loopback (`server/llm-route-policy.mjs`).
- Gateway-Keys unterstützen Scopes/Allowlisting; Webhook-Prüfungen, Quotas und Payloadbegrenzungen haben gezielte Tests (`server/api-gateway.mjs`, `server/tests/`).
- Runtime nutzt transaktionale Outbox, Event-Receipts, begrenzte Retries, Backoff, DLQ und Checkpoints (`runtime/src/AgentWorker.ts`).
- Pilot hasht Nutzerpasswörter/API-Keys und prüft Stripe-Webhooks; wichtige Produkt-/Billing-Pfade besitzen Tests (`pilot/src/auth.js`, `pilot/src/billing.js`).
- Android-Haupt-App trennt UI und Netzwerk grob, hat Snapshot-Cache/SSE und schaltet Cleartext im Release ab; Release-Signing ist für die Haupt-App explizit geschützt (`app/build.gradle.kts`).

## Priorisierte Risiken

### 1. Hoch – Hub kann bei leerer Nutzertabelle im offenen Modus laufen

`openMode` ist laut Analyse aktiv, wenn `VF_OPEN_MODE=1` oder keine Nutzer existieren. Dann kann Authentifizierung für zahlreiche Pfade entfallen (`server/server.mjs:127-141, 286-291, 318-325, 671-674`). Produktive Konfiguration wurde nicht geprüft; dies ist ein codebasiertes Expositionsrisiko, kein bestätigter Vorfall.

### 2. Hoch – Villa-Zugriff möglicherweise nicht fail-closed

`canAccessLinkedVilla()` lässt eingeloggte Nicht-Admins bei nicht verknüpften Villen durch; der gleiche Bereich beschreibt unverbundene Villen als administratorverwaltet (`server/server.mjs:680-708, 1212-1242`). Zugriffskontrollen sollten einheitlich für Listen, Details, Tasks, Nachrichten, Artefakte und Mutationen gelten.

### 3. Hoch – Core-Sweep mit destruktiven SQL-Löschungen

`core/src/service/supervisorService.ts` löscht bei Schwellwerten FAILED- und wartende VERIFICATION-Tasks. Laut Analyse fehlen Dry-Run, Freigabe, Transaktion und passende Service-Tests. Ohne klare Schutzmechanismen besteht Risiko für irreversiblen Verlust von Task-Historie.

### 4. Hoch – Runtime-Stale-Recovery ohne sichtbares Fencing

Die Runtime erkennt stale RUNNING-Tasks und plant sie erneut, aber ein alter Worker kann laut Analyse weiterlaufen und später Status/Resultat schreiben (`runtime/src/AgentWorker.ts`). Heartbeat/Lease plus Generation-Fencing sollte jede spätere Mutation eines veralteten Workers verhindern.

### 5. Hoch – Runtime-Deduplizierung kann verwaiste Aufgaben nicht sicher erneut zustellen

Bei vorhandenem Request-Key liefert `enqueue` den vorhandenen Task zurück, erzeugt aber nicht zwingend ein neues Outbox-Event; die Recovery adressiert vor allem RUNNING-Aufgaben (`runtime/src/AgentWorker.ts:29-49, 85-94`). Ein PENDING-Task könnte damit dauerhaft ohne Zustellung verbleiben.

### 6. Hoch – Pilot-Quota-Check und Verbrauch sind nicht atomar

Prüfung und Verbrauch sind getrennte Schritte in `pilot/src/server.js`/`pilot/src/db.js`. Parallel eingehende Requests können dieselbe verbleibende Quote sehen und überschreiten. Rate-Limits und Demo-Zähler sind zudem prozesslokal, also nicht instanzübergreifend.

### 7. Mittel-hoch – Secret-Speicherung

Hub-Secrets stehen als SQLite-Textwerte im Store (`server/db.mjs:91-95`, `server/llm.mjs:13-21`). Die Android-App speichert Passwort und Bearer-Token in gewöhnlichen privaten SharedPreferences (`app/.../HubClient.kt`). Zugriff auf Datenbank/Backup bzw. kompromittiertes Gerät kann dadurch weitreichende Zugangsdaten offenlegen.

### 8. Mittel – Core-Bausteine und Persistenzverträge sind nicht durchgängig integriert

Core-Service nutzt SQLite, Prisma-Schema beschreibt PostgreSQL, Interventionen werden in den analysierten Pfaden nicht an echte Läufe zurückgespielt. Hub-Import/End-to-End-Integration ist nicht belegt. Architekturverträge sollten integriert oder ausdrücklich als eigenständige Komponenten dokumentiert werden.

### 9. Mittel – Deployment- und CI-Drift

`deploy.sh` erwartet `postgres`, `redis`, `hub`, `caddy`, aber laut Analyse fehlt ein Root-Standard-Compose-File und das vorhandene Mesh-Compose verwendet andere Services. Der Befund ist aus Dateien abgeleitet, nicht durch Ausführen des Skripts bestätigt. Zusätzlich sind CI-Gates für Teilprojekte uneinheitlich; `npm run check:all` wird nicht durch das zentrale Hub-Gate ausgeführt. Einzelne SSH-Workflows deaktivieren Hostkey-Prüfung.

### 10. Mittel – Android-Wrapper und Testabdeckung

Die Haupt-App bündelt viele Aufgaben in `HubClient`/`MainViewModel`; die Wrapper haben keine sichtbaren Tests. Das lokale APK-Template aktiviert Datei-/Contentzugriff für seine WebView (`villa-apk-template/.../MainActivity.java`), Mission Console nutzt eine fest codierte Remote-URL. Signierregeln/SDK-Versionen sind zwischen Projekten uneinheitlich.

## Empfohlene Maßnahmen in Reihenfolge

1. Hub nach Erstinstallation grundsätzlich **fail-closed** betreiben; sicheren, einmaligen Admin-Bootstrap erzwingen.
2. Zentrale Villa-Zugriffspolicy definieren und auf sämtliche Endpunkte anwenden; Zwei-Nutzer-Mandantentests ergänzen.
3. Core-Löschpfade standardmäßig auf Dry-Run setzen; Löschungen transaktional, begrenzt und auditierbar machen.
4. Runtime-Leases/Heartbeats und Fencing-Tokens einführen; alte Worker dürfen keine Ergebnisse mehr schreiben.
5. Outbox- und PENDING-Reconciliation ergänzen, inklusive Ausfalltest zwischen DB-Commit und Redis-Publish.
6. Pilot-Quotas atomar reservieren/verbrauchen; bei Mehrinstanzbetrieb Limits in gemeinsamen Store verschieben.
7. Hub-Secrets verschlüsseln oder Secret-Store verwenden; Android-Passwortspeicherung vermeiden bzw. Keystore-geschützte kurzlebige Sitzung einsetzen.
8. Betriebsannahme „Single Instance“ oder „Multi Instance“ pro Service explizit festlegen und technisch erzwingen.
9. Core-SQLite-/Prisma-/Supervisor-Vertrag konsolidieren und aktive Integration per E2E-Test belegen.
10. URL-/Eingabevalidierung zentralisieren; Runtime-Zielprüfung um DNS-/IPv4-/IPv6-Rebinding-Schutz erweitern.
11. Pilot-CSRF-/Origin-Prüfung und klare Aufbewahrungs-/Löschregeln für `requests_log` ergänzen.
12. Android-WebViews minimieren, APK-Signing für alle Projekte definieren und Wrapper-Builds in CI aufnehmen.
13. `deploy.sh` auf ein explizites Compose-Profil und reale Service-Namen abstimmen oder als veraltet markieren; SSH-Hostkeys pinnen.
14. Ein nachvollziehbares Gesamtgate für betroffene Teilprojekte etablieren; fehlende Core-/Runtime-/Pilot-/Android-Tests in CI zuverlässig ausführen.

## Verifikation und Grenzen

Die Analyse war read-only; es wurden keine Codeänderungen vorgenommen. Das Root-Qualitätsgate lief zuvor erfolgreich: **914 Tests bestanden, 0 fehlgeschlagen, 4 übersprungen**, anschließend erfolgreicher Web-Produktionsbuild. Ein gezielter Hub-Testlauf meldete 66/66 bestanden. Core-Tests waren wegen fehlendem Vitest-Binary nicht verifiziert; Runtime-Tests scheiterten vor dem Lauf am fehlenden Prisma-Binary; Pilot-API-/Sales-Tests scheiterten beim Laden wegen fehlendem `better-sqlite3`, während 14 Produkt-/Apollo-Tests bestanden. Android-Gradle-Builds konnten mangels Wrapper/nutzbarem globalen Gradle nicht ausgeführt werden.

Nicht geprüft wurden produktive Secrets/Dateirechte, reale Redis-/Mehrinstanzszenarien, Live-Provider-/Stripe-Aufrufe, SSH-/GitHub-Branch-Protection, Android-Geräteverhalten und Release-Signaturen. Die beschriebenen Auswirkungen sind dort, wo kein Live-Nachweis vorliegt, als Code-Risiko und nicht als Produktionsvorfall zu verstehen.
