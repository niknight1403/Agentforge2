# VillaForge Hub — API-Referenz

Alle Endpunkte liefern JSON (`application/json; charset=utf-8`) und sind
relativ zur Hub-Adresse, Standardport `12000`. Die Android-App und die
Web-UI nutzen exakt diese Schnittstelle.

> Kurzreferenz zum Scannen bleibt im README; hier stehen Formen,
> Beispiele und Fehlercodes im Detail.

## Gratis-Kontingente und Selbstheilung

Kostenlose Cloud-Limits variieren nach Anbieter, Konto und Modell. Der Hub sperrt
eine abgewiesene Route zeitweise, versucht weitere zugelassene Routen und hält
KI-Arbeit bei vollständigem Ausfall offen:

| Situation | Verhalten |
| --- | --- |
| 429 von einem Anbieter | Route-Cooldown mindestens 2 min, höchstens 10 min oder entsprechend `Retry-After`; Failover zur nächsten zulässigen Route |
| Alle Kontingente voll | Agentenschritt wartet `VF_RATE_WAIT_MS` (45 s) und wiederholt sich (max. 2x); Orchestrierung reiht fehlgeschlagene Aufgaben wieder ein (max. 2x) und wartet zwischen Runden |
| Trotzdem erfolglos | Aufgabe bleibt `FAILED`, Villa endet `PAUSED` (nie falsches `COMPLETED`) |
| Keine nutzbare Route | KI-Aufgabe bleibt offen/fehlgeschlagen; kein erfundener Offline-Plan wird als KI-Ergebnis oder `DONE` ausgegeben |

Scheitert eine Route, steht eine Zeile im Hub-Log:
`[villaforge] Route fehlgeschlagen (<Name>): <Fehler>`.

## Konventionen

- **Auth:** Ist `VF_TOKEN` gesetzt, verlangt jeder Endpunkt außer
  `GET /api/health` den Header `Authorization: Bearer <token>`.
  Ohne oder mit falschem Token: `401 {"error":"Token ungültig oder fehlt"}`.
- **Rate-Limit:** Schreibende Anfragen (nicht GET, nicht SSE) sind pro IP
  auf `VF_RATE_LIMIT` pro Minute begrenzt (Standard 120, `0` schaltet ab).
  Antworten tragen `X-RateLimit-Limit`, `X-RateLimit-Remaining` und
  `X-RateLimit-Reset` (Sekunden bis zum Ablauf des Fensters); bei
  Überschreitung folgt `429` mit `Retry-After`.
- **Fehler:** immer `{"error": "<meldung>"}` mit passendem Statuscode
  (`400` Validierung, `401` Token, `404` unbekannt, `409` Konflikt,
  `429` Rate-Limit, `500` Server).
- **Statische Dateien** (Web-UI) tragen `ETag`; `If-None-Match` liefert `304`.

## Gesundheit, Metriken, Wartung

### `GET /api/health`
Lebendigkeit ohne Token-Schutz.

```json
{ "ok": true, "ts": 1759600000000, "routes": 3, "version": "1.7.0" }
```

### `GET /api/stats`
Zähler und Laufzustand: `uptimeSec`, Tabellenzeilen (`villas`, `agents`,
`tasks`, `audit`, …), `runningVillas`, `version` und `routesHealth`:
`{ ok, fail, cooling[], configured }` — Summe der LLM-Anrufe, die gerade
drosselnden Routen (`cooldown[]`) und wie viele echte Routen einen
funktionsfähigen Key haben. Zusätzlich `keyPools[]`: je Key-Umgebungsname
(`GROQ_API_KEY`, …) die hinterlegten Key-Namen (Basis + `_2`…`_12`) und wie
viele davon gerade einsatzbereit sind — Werte erscheinen nie.

### `GET /api/backup`
Kompletter Hub-Dump als Download
(`Content-Disposition: attachment`). Jedes Element aus `villas[]` ist
direkt per `POST /api/villas/import` wieder anlegbar.

### `POST /api/maintenance/prune`
```json
{ "days": 90, "dryRun": true }
```
Löscht `audit`-Einträge und Chat-Nachrichten älter als `days` Tage
(1–3650). `dryRun: true` zählt nur (`deleted.audit`,
`deleted.messages`, `deleted.total`). Ein echter Lauf vermerkt
`optimized: true` (WAL-Checkpoint + `PRAGMA optimize`).

## Villen

### `GET /api/villas`
Liefert wie bisher ein JSON-Array sichtbarer, nicht archivierter Villen.

Optional: `GET /api/villas?limit=25`. Das Antwortformat bleibt ein Array.
Falls eine weitere Seite vorhanden ist, enthält die Antwort `X-Next-Cursor`.
Den Wert unverändert als `cursor` senden (z. B. `?limit=25&cursor=<Wert>`).
Ohne Limit bei einem Cursor werden 25, maximal 100 Villen pro Seite geliefert.
Ein ungültiger oder wiederholter Parameter und die Kombination aus Offset und
Cursor-Paginierung liefern HTTP 400. Private DeepAgent-Villen anderer Besitzer
werden vor der Paginierung ausgeschlossen.

### `POST /api/villas`
```json
{ "name": "Meine Villa", "idea": "Ein Budget-Tool bauen", "agentCount": 12, "sourcePath": "/pfad/zum/projekt" }
```
`agentCount` 3–1000 (Standard 12). Antwort `201`:
```json
{ "ok": true, "villaId": 7, "agents": 12, "plannedTasks": 34 }
```

### `GET /api/villas/:id`
Detailobjekt: `villa`, `agents[]` (Wurzel zuerst), `tasks[]`,
`memories[]`, `reports[]` (letzte 50), `audit[]` (letzte 200),
`running` (bool).

### `PATCH /api/villas/:id`
```json
{ "name": "Neuer Name", "idea": "Andere Idee", "mode": "CODING" }
```
Alle Felder optional; mindestens eines nötig, sonst `400`.

### `DELETE /api/villas/:id`
Löscht die Villa mitsamt Agenten, Aufgaben, Gedächtnis, Berichten und
Nachrichten. `409`, solange ein Lauf aktiv ist.

### `GET /api/villas/:id/export`
Villa als importierbares JSON (gleiche Form wie ein Element aus
`/api/backup`).

### `POST /api/villas/import`
Body: ein Export-JSON. Legt die Villa mit neuen IDs an, Antwort `201`
mit `villaId` und übernommenen Zählern.

## Aufgaben, Audit, Analyse

### `GET /api/villas/:id/tasks?status=&limit=`
`status` aus `PENDING|RUNNING|DONE|FAILED|BLOCKED`, `limit` max 500.

### `GET /api/villas/:id/tasks/:taskId` · Aufgabenfelder
Jede Aufgabe trägt `attempts` — wie oft sie angelaufen ist, inklusive
Selbstheilungsrunden und manueller Retries. Die Web-UI zeigt das ab dem
zweiten Anlauf als `FAILED · Versuch N` im Status-Badge.

### `PATCH /api/villas/:id/tasks/:taskId`
```json
{ "status": "DONE", "priority": 2, "result": "fertig" }
```
Eine laufende Aufgabe (`RUNNING`) kann nicht weg-gesetzt werden: `409`.

### `GET /api/villas/:id/audit?limit=&offset=`
Werkzeug-Protokoll mit Pagination. Antwort:
```json
{ "villaId": 7, "total": 214, "limit": 100, "offset": 0,
  "entries": [ { "id": 214, "tool": "writeFile", "args": "{}", "result": "…", "allowed": 1, "ts": 1759600000000 } ] }
```
`limit` max 500 (Deckelung), `offset` nie negativ, Offset hinter dem
Ende liefert eine leere Seite.

### `POST /api/villas/:id/source` · `POST /api/villas/:id/analyze`
Quellpfad hinterlegen bzw. Projekt analysieren (Bericht + Empfehlung
`REBUILD`/`OPTIMIZE`). Berichte: `GET /api/villas/:id/reports`.

## Entwicklung und Chat

### `POST /api/villas/:id/orchestrate`
```json
{ "concurrency": 4, "maxTasks": 200, "adaptive": true }
```
Startet die Entwicklung, Antwort enthält `started: true`.

### `POST /api/villas/:id/stop`
Stoppt einen laufenden Lauf (`409`, falls keiner läuft).

### `POST /api/villas/:id/tasks/:taskId/retry`
Stellt eine `FAILED`-Aufgabe zurück auf `PENDING` und setzt den
Selbstheilungs-Lauf fort. `409` auf Nicht-FAILED-Aufgaben, `404` auf
unbekannte Aufgaben. Antwort: `{ requeued, started | alreadyRunning }`.

### `POST /api/villas/:id/retry-failed`
Requeued alle `FAILED`-Aufgaben der Villa auf einmal und startet den
Lauf; `requeued: 0`, falls keine vorhanden sind. Beide Retry-Endpunkte
schreiben Audit-Einträge (`tool: retry_task` mit Task-Id bzw.
`retry_failed` mit Anzahl), damit Retries nachvollziehbar bleiben.

### Auto-Resume nach Kontingent-Erschoepfung
Scheitert ein Lauf ausschliesslich an erschöpften Gratis-Kontingenten
(alle echten Routen antworten `429`, die Keys sind gültig), markiert der
Hub die Aufgaben mit `quota_blocked: 1` und setzt am Villa-Objekt
`auto_retry_at`. Eine Minute-Ticks prüft fällige Villen und setzt den
Lauf **von selbst** fort (Audit: `auto_resume`), ohne dass jemand den
Retry-Button drücken muss. Echte Fehler (`401/403`, inhaltliche
Fehlschläge) bleiben FAILED und werden nie automatisch neu gestartet.
Die Web-UI zeigt den geplanten Zeitpunkt als Kachel „Auto-Fortsetzung“.

### `GET /api/villas/:id/messages?agentId=`
Chatverlauf, optional auf einen Agenten gefiltert.

### `POST /api/villas/:id/chat` · `POST /api/agents/:id/chat`
```json
{ "message": "Woran arbeitest du?", "agentId": 3 }
```
Antwort enthält `answer` und die verwendete Route (`model`, `route`,
`offline`).

## Routen, Secrets, Werkzeuge, Events

- `GET/POST /api/routes`, `PATCH /api/routes/:id` — LLM-Routenpflege
  (`{ enabled, priority }`). Secrets nie im Klartext.
- `GET /api/secrets` liefert nur Namen; `POST /api/secrets`
  speichert `{ name, value }` serverseitig; `DELETE /api/secrets/:name`.
- `GET /api/tools` — Whitelist der Agenten-Werkzeuge inklusive Spezifikation,
  zugehoerigem Werkzeug-Pack (`pack`, `packTitle`) und aktueller Freigabe
  (`enabled`). Die Freigabe wird pro Anfrage frisch berechnet, damit ein
  umgeschaltetes Pack sofort wirkt.
- `GET /api/events` — Server-Sent Events (`text/event-stream`): alle
  Lifecycle-Ereignisse (`type`, `villaId`, `ts`, …) mit aufsteigender
  `id`. Bei Reconnect sendet `EventSource` automatisch `Last-Event-ID`;
  der Hub replays alles seit dieser ID (Retention begrenzt). Ein
  Kommentar-Ping alle 15 Sekunden hält Proxys offen.

## Feature- und Werkzeug-Packs

Ein Pack ist ein echter Schalter: ein abgeschaltetes Werkzeug-Pack sperrt die
zugehoerigen Werkzeuge der Agenten (`runTool` verweigert, das Audit vermerkt
`allowed = 0` mit Begruendung). Der Hauptschalter `werkzeuge` sperrt alle
Werkzeug-Packs auf einmal.

### `GET /api/packs`

```json
{
  "features": [{ "id": "monitoring", "title": "Monitoring Pack", "description": "…", "enabled": true, "caps": ["/api/health"] }],
  "tools": [{ "id": "projekt", "title": "Projektanalyse", "tools": ["project_tree"], "enabled": true, "effective": true, "count": 3 }],
  "master": { "id": "werkzeuge", "enabled": true },
  "blocked": []
}
```

`enabled` ist der eigene Schalterzustand, `effective` das Ergebnis inklusive
Hauptschalter. `blocked` listet die Werkzeug-Packs, die gerade wirkungslos sind.

### `GET /api/tool-packs`

Schlanke Sicht fuer Klienten: `master`, `packs`, `features`, `blocked`.

### `PATCH /api/packs/:id`

Body `{ "enabled": true | false }`. Antwort 200 mit neuem Zustand, 400 bei
fehlendem oder nicht-booleschem `enabled`, 404 bei unbekanntem Pack. Ist das
Feature-Pack `council` aus, antwortet `POST /api/villas/:id/council` mit 409;
ist `superintelligence` aus, laeuft die automatische Rat-Runde nicht.

## Neurales Agentennetzwerk (Administrator)

```
GET  /api/villas/:id/neural-network
POST /api/villas/:id/neural-network/activate
POST /api/villas/:id/neural-network/deactivate
```

Die Statusantwort enthaelt ausschliesslich die tatsaechliche Agenten-Topologie, Rollen, Eltern-/Workflow-Kanten, Task-Status und Workload-Zuordnung. `activate` nutzt den vorhandenen VillaForge-Scheduler und dessen Slot-/Ressourcenlimits; `deactivate` pausiert nur die ausgewaehlte Villa. Alle drei Routen sind Administrator-Endpunkte.

## Admin integration inventory

`GET /api/integrations` is restricted to administrators. It returns the effective Free-Only policy, configured LLM route metadata and provider catalog, connector origin/status, currently available tool aliases, MCP tool inventory, and media capability summary. Secret values and full connector URLs are never returned. Unauthenticated requests receive 401 when authentication is required, otherwise 403 in open mode.
