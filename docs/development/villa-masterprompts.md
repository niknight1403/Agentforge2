# Villa-Masterprompts: Quellen und Prüfvertrag

Die Definitionen im Repository sind Vorlagen, keine Inventarliste produktiver Villen. Bestehende IDs, Startzustände, Rollen, Tiers, Routen und Bindings bleiben unverändert. Dieses Upgrade öffnet keine Produktionsdatenbank, startet keine Villa und überschreibt keine gespeicherten Missionen.

## Versionierte Vorlagen

| Quelle | Definition | Einsatz |
| --- | --- | --- |
| `ops/agi-villa.json` | AGI Agenten Villa | Bestehender Ops-Payload; lokale, unbeaufsichtigte Codeanalyse nur im begrenzten QA-Modus |
| `ops/cybersarah-villa.json` | CyberSarah Villa | Bestehender Ops-Payload; Content-, Revisions- und Publishing-Fluss mit Sandbox |
| `hub-snapshot/factory-seed.json` | Commit-Watcher & Changelog-Agent, DS24-Upsell-Agent, UI-Conversion-Scanner-Agent | Drei bestehende Seed-Einträge des Legacy-Hubs |
| `.github/workflows/free-route-villa-create.yml` | Free Route Hunter | Bestehende eingebettete Vorlage für Gratis-Routen-Inventar, Quoten und Fall-back |
| `villa-prompts/` | DeepAgent-Produktvorlage, NexusSphere (Villa 38), Revenue Engine (Villa 3), optionale Projekt-Blueprints | Versionierte Inhalte; der jeweils aktuelle Prompt ist von historischen Nachweisen zu unterscheiden |

Im versionierten Quellenbestand der Ausgangsrevision findet sich kein Katalog mit rund 29 stabilen Villa-Definitionen. `VILLA_STATUS.json` und `docs/quality/` sind Status- und Audit-Snapshots, der MCP-Katalog und die Fullstack-Entity-Templates sind keine Villa-Registries. Neue optionale Blueprint-Dokumente vergeben keine künstlichen Laufzeit-IDs, legen keine Datenbankobjekte an und starten keine Jobs.

## Dynamische Eingänge

Der Master, Scout-Vorschläge, die Missionsverfeinerung, die reguläre Villa-Erstellung und die Legacy-Factory sind getrennte Erzeuger. Bei der regulären Erstellung ist der Masterprompt ein internes Ergebnis des gleichen Modellaufrufs; öffentliche Planfelder und vorhandene Startbedingungen bleiben unverändert. Neue Vorschläge müssen die sechs nummerierten Markdown-Abschnitte in dieser Reihenfolge enthalten: Mission, Architektur, Domain-Logik, Sicherheit, Ausführungsplan, Abnahme. Unvollständige Modellantworten sind in der jeweiligen Pipeline als ungültig zu behandeln; ein gespeicherter Alt-Prompt ist weiterhin lesbar. Das Prüfergebnis bestätigt Prompt-Struktur und Vertrag, nicht die Ausführung des beschriebenen Produkts.

Routen bleiben kostenfrei; Preis- oder Quotenzweifel werden als Blocker behandelt. Prompts enthalten nur Secret-Namen in Beispielkonfigurationen. Zahlung, Veröffentlichung und Deployment bleiben in Sandbox/Testumgebungen, sofern keine eigenständige Freigabe für echte Nebenwirkungen vorliegt.

## Nachweise

`node --import ./server/tests/_env.mjs --test server/tests/villa-masterprompt-inventory.test.mjs` prüft die statischen Operations- und Seed-Payloads inklusive Pflichtüberschriften, Reihenfolge und Feldvertrag. Er prüft außerdem alle aktuellen ausführbaren Markdown-Vorlagen gegen das Speicherlimit. Der Workflowtext wird als Daten geprüft; der Test startet keinen Hub- oder SSH-Lauf.
