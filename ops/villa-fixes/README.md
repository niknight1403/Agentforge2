# Villa-Fixes (vorbereitet, warten auf erreichbaren Hub)

Die Projektordner der Villen 36 und 40 enthalten auf dem Hub nur Stubs. Die
Villa-Agenten schliessen Aufgaben als DONE ab, ohne Dateien zu schreiben, deshalb
bleibt das Q-Gate rot. Hier liegen fertige, lokal gepruefte Dateibaemme, die per
Workflow `Villa-Projektdateien` direkt in die Projektordner geschrieben werden.

## Inhalt

- `villa-36/` Intelligent Content Creator: dependency-freier Node-MVP-Server
  (index.js, lib/store.js, scripts/smoke.mjs, tests/ideas.test.js, package.json, index.html).
  Lokal: build (node --check) ok, 4/4 Tests gruen, Smoke-Run exit 0.
- `villa-40/` QuantumVault: Pruefkette ohne cargo/npm-Abhaengigkeiten
  (package.json mit build/test/smoke, scripts/build-check.mjs, scripts/smoke.mjs,
  tests/verify.test.mjs). Lokal gegen einen Testbaum: build ok, 4/4 Tests gruen, Smoke ok.
- `payload-36.b64`, `payload-40.b64`: fertige Base64(JSON)-Eingabe fuer den Workflow.

## Ausfuehren, sobald der Hub wieder erreichbar ist

```
gh workflow run villa-project-files.yml \
  -f villa_id=36 -f files_b64="$(cat ops/villa-fixes/payload-36.b64)" \
  -f checks=build,test,smoke
gh workflow run villa-project-files.yml \
  -f villa_id=40 -f files_b64="$(cat ops/villa-fixes/payload-40.b64)" \
  -f checks=build,test,smoke
```

Danach die echte Abnahme im Hub: `villa-control.yml` mit `mode=verify_now`, `ids=36,40`.

## Stand 2026-12-23 04:55

Hub nicht erreichbar: `hub.cybersarah-ki.com` laeuft nicht auf (DNS-Delegation
cybersarah-ki.com ohne erreichbare Nameserver, auch von GitHub-Runnern), SSH auf
92.5.177.159:22 antwortet nicht. Villa 36 ist pausiert (Agent hatte package.json
zerstoert), Villa 40 laeuft, hat aber keine gueltigen Pruefbefehle.
