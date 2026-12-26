# OmniMesh für Agentforge2

Eigenständiges Node-Modul ohne Laufzeit-Abhängigkeiten. Es parallelisiert **Aufgaben** und bewertet Ergebnisse. Es verteilt keine Modellgewichte und betreibt kein Tensor-Sharding. Der Hub benutzt das Modul erst, wenn es explizit eingebunden wird. CLI und JS-API funktionieren headless mit Node 22/24; Termux setzt eine kompatible Node-Installation voraus.

## Struktur

    omnimesh/
    ├── cli.mjs                 Shell-Einstieg, Dry-Run, Replay und Text-Leak-Scan
    ├── inputs.mjs              Explizite Auswahl lokaler Textdateien für Map/Reduce
    ├── mesh.mjs                Scheduling, Circuit Breaker, vier Ausführungsmodi
    ├── registry.mjs            Geschlossenes Schema, Env-Konfiguration, Redaction
    ├── routes.schema.json      JSON Schema 2020-12 für die Routenliste
    ├── routes.example.json     Beispieldatei mit Env-Namen, ohne Secrets
    ├── transports.mjs          OpenAI-kompatibel, Ollama, MCP, Worker-JSON
    ├── security.mjs            Egress-Policy, TLS/DNS-Pinning, Quarantäne
    ├── audit.mjs               Text-Leak-Scanner, Replay und Nonce-Cache
    ├── eslint.config.mjs       Nur Entwicklungswerkzeug
    └── test/                   Loopback-HTTP, echter stdio-Prozess, Fehler und Fixtures

## Start

    node omnimesh/cli.mjs --request omnimesh/test/fixtures/request.json --dry-run
    node omnimesh/cli.mjs --request omnimesh/test/fixtures/request.json --replay omnimesh/test/fixtures/replay.json
    node omnimesh/cli.mjs --routes /path/to/routes.json --probe

Dry-Run öffnet keine Verbindung und startet keinen Prozess. Replay liefert explizit gekennzeichnete Testdaten, nimmt nie Kontakt zu einem Modell auf und simuliert hier HTTP 429 mit Ollama-Fallback. CLI-Resultat auf stdout, JSON-Ereignisse auf stderr. Sensible Arbeitsdaten gehören weder in CLI-Argumente noch in Projektlogs.

Lokal: `OMNIMESH_OLLAMA_URL=http://127.0.0.1:11434` setzen und sicherstellen, dass das Modell aus der Route lokal vorhanden ist. Der Prober prüft das Modell in `/api/tags`, die Ausführung läuft über `/api/chat`. OpenAI-kompatible Routen erwarten die konfigurierte vollständige Chat-URL. Standard-HTTP-Probe ist HEAD auf diesem Endpoint. Optional prüft `health_path` per GET einen festen Pfad desselben Ursprungs, etwa `/v1/models`. Ein erfolgreicher Healthcheck ist keine Modellabnahme.

Endpoints, Tool-Zulassung und Preise werden **vom Betreiber** festgelegt, nicht aus Modell- oder Benutzerausgaben abgeleitet. Unkonfigurierte Routen bleiben aus; `cost_tier: free` ist eine Betreiberangabe, keine Preiszusage eines Providers. Credits brauchen separat `ALLOW_CREDIT_ROUTES=true`. Der optionale tägliche `token_budget` reserviert pro Versuch konservativ UTF-8-Bytes plus Output-Limit und Overhead; meldet der Anbieter Nutzungsdaten, werden diese verbucht. Ohne Nutzungsdaten bleibt die Schätzung stehen. Das ist keine Abrechnungs- oder Rechnungsgrenze beim Provider.

## Modi

| Modus | Ablauf |
|---|---|
| `cascade` | Fordert passende Kapazität an, verwirft nicht verfügbare Routen und versucht bei Fehlern andere Routen. Lokales Ollama hat standardmäßig Nachrang. |
| `fan_out_map_reduce` | Teilt freigegebenen Text UTF-8-sicher, bearbeitet bis zu 32 Chunks parallel und synthetisiert in Eingabereihenfolge. Ein fehlgeschlagener Chunk verhindert die Synthese. Einzelne freigegebene Dateien über die CLI auswählen. Keine automatische Repo-Ausleitung. |
| `ensemble_verify` | Prüft 2–3 parallele Antworten mit einem getrennten Judge. Unterschiedliche Route-IDs am selben Ursprung gelten standardmäßig nicht als unabhängig. `failure_domain` gruppiert bekannte gemeinsame Backends. Die optionale lokale `gate`-Funktion kann zusätzlich deterministisch prüfen. |
| `tool_mcp_mesh` | Nur explizit konfigurierte, lesende, idempotente Tools. Dedupliziert gleiche Argumente innerhalb eines Batches; begrenzte Wiederholungen auf alternativen Routen. Modellantworten können keine Tools aufrufen. |
| `probe` | Begrenzte parallele Healthchecks mit MCP-Handshake/Discovery bzw. HTTP/Ollama. Gleichzeitige Halb-offen-Proben sind pro Route gesperrt. |

JS-API: `createMesh(routes, { env, log, gate })` aus `mesh.mjs`, dann `await mesh.run({mode:'cascade', prompt:'…', capability:'text'})`. `gate` ist eine lokal programmierte Prüfung der Antwort als Daten; kein Ausführen von Modelltext. Nur statische, bekannte Tool-Verträge aufnehmen. Das Modul stellt absichtlich keinen öffentlich zugänglichen HTTP-Server bereit.

**MCP:** JSON und SSE über Streamable HTTP, optional explizites Legacy-stdio über absolute, lokale Programmdatei aus Betreiber-Env (JSON-Array mit Argumenten, kein Shell-Aufruf, leere vererbte Umgebung). Setze `mcp_version` für stateless HTTP ausdrücklich auf `2026-07-28`; Standard ist die Sitzung aus `2025-11-25`. Kein Elicitation, kein Sampling, kein Remote-Exec und keine schreibenden Tools. Siehe [MCP-Transports 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports), [MCP-Versionierung](https://modelcontextprotocol.io/docs/2026-07-28/learn/versioning) und [Ollama Chat](https://docs.ollama.com/api/chat).

**Worker-Vertrag:** Eigene Adapter, keine erfundenen Provider-Endpunkte. Ein `tool_runner` akzeptiert POST mit `tool`, `arguments`, `idempotency_key` und liefert `{"result": ...}`. GPU-Adapter akzeptieren `prompt`, `max_tokens` und optional `model`; die Antwort enthält `text` und optional `usage.prompt_tokens`/`usage.completion_tokens`. Externe GPU-Worker müssen `challenge` mit der Auftrags-Nonce und dem Zeitstempel exakt zurückgeben. Keine Skripte oder Tool-Calls im Vertrag.

## Sicherheitsgrenzen

- Externe GPU-Endpunkte sind immer Quarantäne-Routen. Für einen **öffentlichen** Textentwurf braucht es `ALLOW_UNTRUSTED_RUNNERS=true`, eine feste Host-Allowlist in `OMNIMESH_UNTRUSTED_HOSTS` und `publicInput:true` im Ensemble. Maximal eine solche Route pro Ensemble, mindestens ein vertrauenswürdiger Kandidat und ein getrennter vertrauenswürdiger Judge. Ohne diese Bedingungen keine Weitergabe. Fremde Worker erhalten weder Autorisierungsheader noch Dateien oder Zugriff auf Tools.
- HTTPS/TLS 1.2+, Zertifikatsprüfung, keine Redirects, Host exakt erlaubt. DNS-Ergebnis muss ausschließlich aus öffentlichen IPv4-Adressen bestehen; der tatsächliche Verbindungsaufbau verwendet eine gepinnte Adresse. IPv6 und nicht standardmäßige Ports bleiben für Quarantäne-Routen gesperrt. Der Prozess muss eine vom Betreiber kontrollierte Netzumgebung nutzen.
- Die Vorprüfung blockiert verdächtige Schlüssel-, PII-, Entropie- und interne Host-Muster. Der Scanner ist heuristisch und ersetzt keine Datenfreigabe. Secrets werden nicht in Platzhalter umkehrbar abgebildet. Antworten werden begrenzt, nur erlaubte Felder werden weiterverwendet, Kontrollzeichen entfernt; bekannte Injection-Signaturen und veraltete/abweichende Challenges werden verworfen. Ein Judge garantiert keine semantische Korrektheit.
- `MESH_QUARANTINE_ALL=true` sperrt neue Ausführungen im jeweiligen Prozess; laufende Anfragen enden über ihren Timeout. Der Schutz per Nonce/Zeitfenster für eigene **authentifizierte** Eingänge ist separat als `ReplayGuard` verfügbar. Der Prozesscache räumt Zeitabläufe auf und weist ab, wenn er voll ist. Kein geteilter Replay- oder Budget-Schutz über Replikas/Neustarts. Telemetrie publiziert keine Rohtexte, aber Hashes sind weiterhin sensible Audit-Metadaten.
- Stdio ist ausschließlich für programmeigene, überprüfte lokale Adapter. Das Modul provisioniert keine Worker und ist keine Sandbox. Selbst betriebene Runner brauchen eine getrennte rootless Laufzeit, read-only Root-FS, keine Zusatz-Capabilities und keine Privilegienerhöhung, feste Egress-Ziele, CPU/RAM/VRAM/PID/Zeit-Limits und ephemere Arbeitsverzeichnisse.

## Prüfen

    node --test omnimesh/test/*.test.mjs
    node omnimesh/cli.mjs --scan-text path/to/audit.log

Die CI prüft die Änderung und Replay-Ausgaben mit dem Text-Leak-Scanner; Binärartefakte sind davon nicht abgedeckt. Tests nutzen reale Loopback-Verbindungen und einen echten stdio-Kindprozess, aber Modellantworten sind kontrollierte Testdaten. Kein Live-Provider, physisches Android-Gerät oder fremder GPU-Worker wurde damit abgenommen. Vor Live-Betrieb zunächst die eigenen Endpunkte prüfen und einen einzelnen freigegebenen Pilot-Job ausführen.

## Gezielt Dateien verarbeiten

    printf '%s\n' '{"mode":"fan_out_map_reduce","instruction":"Fasse die Module zusammen."}' > request.json
    node omnimesh/cli.mjs --request request.json --root ./freigegebene-kopie --file README.md --file src/main.js --dry-run

Der lokale Aufrufer wählt die Dateien aus einer stabilen Arbeitskopie. Maximal 32 Dateien und 128 KiB einschließlich JSON-Rahmen. Nur erlaubte Text- und Quellcodeformate. Keine Verzeichnissuche, Verknüpfungen, Konfigurationsdateien oder absoluten Dateinamen. Das Modell erhält nummerierte Inhalte. Die Vorprüfung kann sensible oder ungewöhnliche Texte ablehnen. Der Dry-Run liest die ausgewählten Dateien lokal. Ohne Dry-Run können konfigurierte vertrauenswürdige Routen die Inhalte erhalten. Ein externer GPU-Kandidat ist ausschließlich im öffentlichen Ensemble zulässig.

## Betriebsprüfung

Ein echter CLI-Probeaufruf ohne berechtigte Route oder mit mindestens einem fehlgeschlagenen Check liefert Exitcode 2 und healthy=false. Ein positiver Check bestätigt die erreichten Health-Endpunkte. Inferenz, Abrechnung und erfolgreiche Produkterstellung sind gesondert nachzuweisen. Bei Öffnung des Circuit Breakers enthält das Ereignis route_attempt ein alert-Objekt mit dem frühesten Zeitpunkt für die nächste Probe. Konfigurationsänderungen und Schlüsselrotation erfordern eine neue Mesh-Instanz. Lokale stdio-Sitzungen erhalten jeweils ein temporäres Arbeitsverzeichnis. Die ausführbare Datei und ihre Dateiparameter sollten absolute Pfade nutzen. Der Prozess läuft unter den Rechten des aufrufenden Nutzers.
