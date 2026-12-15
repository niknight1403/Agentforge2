# AI-Music-Forge — Optionaler Projekt-Blueprint

Diese Vorlage definiert keine produktive Villa-ID und löst keine Registrierung, Veröffentlichung oder Bereitstellung aus.

## 1. Mission & Systemziel

Baue eine Audiowerkbank für Creator und Produzenten, die rechtmäßig nutzbare Aufnahmen in nachvollziehbare Mehrspur-Projekte und druckfertige Exportpakete überführt. Kernnutzen: Stems prüfen, Clips synchron schneiden, Gain und Fades nicht-destruktiv setzen und den Mix reproduzierbar rendern. Nutze VillaForge für Mandanten-Auth, optionales Test-Billing, Observability und Free-Route-LLM-Cascade für Metadatenentwürfe, nicht für Audio-DSP.

## 2. Verbindliche Architektur & Tech-Stack

`/services/api`: FastAPI mit typisierten REST/OpenAPI-Verträgen; `/services/dsp`: Python, lizenzgeprüfte FFmpeg- und lokale DSP-Adapter; `/apps/web`: React/TypeScript mit Web Audio zur Vorschau; `/infra`: Docker/Compose und persistente PostgreSQL-Jobqueue. Medien in autorisiertem Projekt-Speicher getrennt von Jobdaten. API: `POST /v1/projects/{id}/assets`, `POST /v1/projects/{id}/renders`, `GET /v1/renders/{id}`, `GET /v1/renders/{id}/events` (SSE). `/healthz` Prozess; `/readyz` DB und Codec-Check.

## 3. Kernfunktionen & Domain-Logik

Eingang nur genehmigte eigene oder lizenzierte WAV/FLAC/Stems; Dateiinhalt prüfen, Länge, Kanäle und Sample-Rate auslesen. Konvertiere auf festgelegte Projekt-Rate, erfasse Clip-Start/Ende in Samples, Gain, Fade, Spur-Reihenfolge und optionales Raster. Zeitdehnung/Stem-Separation nur über genehmigte lokale, versionierte Adapter; ohne Modell nur echte vorhandene Stems bearbeiten und Einschränkung anzeigen. Job: `queued → probing → rendering → qc → ready`; alternativ `blocked/failed/cancelled`. Render manifestiert Input-Hashes, Tool-/Preset-Version, Kanalrouting und Output-Hash; Vorschau und Export verwenden dieselbe Projektfassung. Zielpegel aus freigegebenem Preset, QC misst LUFS, True Peak, Clipping und Dauer. Ausgaben: Stereo-WAV, optionale FLAC-/Stem-Bundles und JSON-Bericht; keine Veröffentlichung als Nebenwirkung.

## 4. Sicherheits-, Fehler- & LLM-Routing-Regeln

Rechtehinweis vor Import, keine Kopie fremder Tracks oder Stimmimitation ohne erforderliche Freigabe. AuthZ pro Projekt/Asset/Render, keine öffentlichen Uploads, Pfade begrenzen, Codec-Prozesse isolieren, keine Netzverbindung aus Render-Containern. Eingabe- und Queue-Limits, reproduzierbare Render-Deadlines und höchstens zwei transiente Retries mit Exponential Backoff/Jitter. Checkpoints je verifizierter Stufe, Caching nach Eingabe-Hash und Preset. `.env.example` nur Variablennamen; Secret-Injection, keine Secrets in Berichten. Free-Route-Cascade/Kontingente nur für Metadatenvorschläge; ohne LLM weiterhin echte lokale Bearbeitung. Billing ausschließlich Testmodus, Sandbox-Deploy; Veröffentlichung, bezahlte Modelle und Live-Deploy separat freigeben.

## 5. Autonomer Ausführungsplan (Phasen 1–6)

1. Unterstützte Codecs, Testtöne, Zeitbasis, Zielpegel und Lizenzgrenzen dokumentieren.
2. Ingest-Probe, Clip/Stem-Datenmodell, deterministisches Rendern, Checkpoints und QC implementieren.
3. Mandanten-API, Statusstream, autorisierte Downloads und optionalen Stripe-Teststatus anbinden.
4. Dunkles Hochkontrast-Dashboard mit editierbarer Spuransicht, Pegeln und Keyboard-Bedienung erstellen.
5. Isolierte Render-Container, CI, Worker-/Queue-Metriken und Health einrichten.
6. Kontrolliertes Zweispur-Projekt importieren, bearbeiten, rendern, herunterladen und QC nachrechnen; beschädigten Input und Wiederanlauf prüfen. Nach Wiederholungsbudget stoppen statt unkontrolliert erneut zu rendern.

## 6. Definition of Done (Technische Abnahmekriterien)

Reproduzierbarer Start, `/healthz` und `/readyz` HTTP 200. Lint, Typecheck, Builds, Unit, Integration und E2E grün, ≥90 % Zeilenabdeckung für Sample-Positionen, Pegel-/Clip-Auswertung und Jobübergänge. E2E prüft erwartete Dauer auf Sample-Ebene, Peak-Toleranz, erwartete Kanalzahl, identisches dekodiertes PCM bei identischem Render-Input und autorisierten Download. Ungültiges Audio und fremder Projektzugriff sicher abweisen. README.md mit Setup, Lizenz-/Codecgrenzen und reproduzierbarem Beispiel; `.env.example` ohne Werte; Render-Manifest und SHA-256 im Test nachgewiesen.
