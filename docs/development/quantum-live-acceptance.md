# Quantum Infinity: Live-Abnahme

Drei Nachweise bleiben getrennt: **echter Hub-Status**, **Modellantwort pro Route** und **Bedienung der gebauten App**. Ein grüner Hub-Status beweist weder Modellantworten noch UI-Funktionen. Die Anzahl im Hub zählt aktivierte Modellrouten, nicht API-Endpunkte oder native Screens.

## Reproduzierbares Hub-Inventar ohne Schreibzugriff

```sh
node scripts/quantum-hub-audit.mjs --hub https://hub.cybersarah-ki.com --expected-routes 26
```

Der Befehl liest nur öffentliche Health-Felder und gibt `PUBLIC_HEALTH_ONLY` aus. Die erwartete Zahl ist optional und gehört zur jeweils geprüften Umgebung. Für das Inventar zusätzlich `--authenticated` verwenden; der Runner liest `VF_AUDIT_BEARER` aus dem bereitgestellten Secret-Store. Den Token nicht als CLI-Argument, in Logs oder in Testdateien ablegen. Ein erfolgreiches Inventar gibt `AUTHENTICATED_INVENTORY_ONLY` aus. Beide Status sind ausdrücklich **keine Live-Gesamtabnahme**. Exit 1 kennzeichnet ein Daten-/Health-Gate, Exit 2 fehlende bzw. ungültige Authentifizierung, Exit 64 fehlerhafte Verwendung.

Das Werkzeug verwendet ausschließlich GET, folgt keinen Weiterleitungen und erfasst bei der authentifizierten Prüfung nur Sitzungsgültigkeit und technische Route-IDs/Zustände. Es ruft keine Modelle auf und ändert weder Routen noch Villen.

## Android- und Live-Gate

1. PR-CI: Android-Lint, Unit-Tests, Debug-Build und Emulator mit dem isolierten Hub; diese Ergebnisse nicht als Produktionsbeleg ausgeben.
2. Live-Hub und App-Version belegen, dann jede tatsächlich aktivierte Modellroute separat mit einer erlaubten kostenlosen Modellanfrage und einem zugeordneten Antwortnachweis abnehmen. Nicht erzwingbare Modellrouten bleiben offen.
3. Mit einer autorisierten isolierten Test-Villa die vier Tabs durchgehen. Echte Chat-Nachrichten senden, bei unklarem Ausgang denselben Entwurf wiederholen und prüfen, dass nur eine Nachricht persistiert. Vorschau aktualisieren und Verbindungswechsel prüfen.
4. Einen neuen Vorschlag bestätigen und einen unabhängigen Vorschlag ablehnen. Nach Neuladen echte Entscheidung und Villa-Zuordnung bestätigen. Keine anderen Villen oder laufenden Produktivjobs berühren.

## Chat-Vertrag

Native Clients schicken eine UUID v4 als `clientRequestId`. Dieselbe Anfrage darf bei unklarem Netzwerkausgang mit derselben UUID wiederholt werden. Solange die Originalnachricht im Verlauf liegt, startet der Hub dadurch keine zweite Modellanfrage: Er liefert das bestehende Ergebnis oder meldet den noch nicht bestätigten Status. Eine bereits gebundene Sende-ID mit anderem Inhalt wird abgewiesen. Clients ohne Feld behalten den alten Vertrag. Android hält die Sende-ID eines unsicheren Entwurfs im laufenden App-Prozess; keine Zusage über Wiedervorlage nach App-Neustart. Nach einem Hub-Abbruch bleibt ein gespeicherter, aber nicht abgeschlossener Auftrag sichtbar; er wird nicht automatisch neu ausgeführt.
