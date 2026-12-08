# Swarm Ops für Android

Eigenständige, lesende Android-Vorschau für den öffentlichen Agentforge2-Swarm.
Die App verwendet die beiden JSON-Snapshots unter
`https://niknight1403.github.io/Agentforge2/swarm/`. Der Zeitpunkt
stammt aus dem jeweiligen Dokument, nicht vom Abruf. Nach zwei Stunden wird
der Stand als veraltet ausgewiesen. Fehlende Werte werden nicht ergänzt.
Das Relay-Ergebnis sagt nichts über die Aktualität der Kennzahlen aus.

Die Vorschau enthält keine Beispiel-Leads, keinen Umsatz und keine
Anlage/Ausführung von Aufträgen. Sie speichert keine Zugangsdaten, verwendet
keinen Base44-Fallback und sendet weder Token noch Cookies an die
Datenquellen. Die Android-Webansicht lädt nur mitgelieferte Ressourcen und
die fest vorgegebenen öffentlichen Snapshots; kein JavaScript-Native-Bridge-Objekt
wird freigegeben.

## Reproduzierbarer Buildweg

JDK 17, Gradle 8.11.1 und Android SDK Plattform 35 mit Build Tools installieren.
Aus dem Repo-Stamm:

```sh
node --test swarm-ops-android/tests/*.test.mjs
gradle -p swarm-ops-android --no-daemon :app:lintDebug :app:assembleDebug
adb install swarm-ops-android/app/build/outputs/apk/debug/app-debug.apk
```

Der Workflow **Swarm Ops Android preview** baut und verifiziert den Debug-Build,
installiert ihn im Emulator und legt APK plus Prüfsumme in den Actions-Artefakten
ab. Debug-Schlüssel können sich zwischen Umgebungen unterscheiden; der Build ist
keine bitidentische Reproduktion und kein Produktionsrelease. Die Paket-ID
`de.swarmops.observer.preview` hält ihn getrennt von Swarm Ops 1.3. Kein
bestehendes APK oder dessen Signatur wird ersetzt. Ein Produktionsupdate benötigt
einen separaten Freigabe- und Signierschritt.
