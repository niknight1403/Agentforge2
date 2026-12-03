# Einheitliches Modellrouting (Free-Route-Hunter)

Agentforge2 verwendet ohne zusätzliche Konfiguration unverändert seine
vorhandene Kaskade. Um den Router als primären Provider zu verwenden, setze die
Variablen im **Hub-Prozess** (bei Containern ausdrücklich als Service-Environment):

- `FREE_ROUTE_HUNTER_BASE_URL`: zum Beispiel `http://127.0.0.1:8080/v1` bei gemeinsamem Netzwerk-Namespace, sonst eine HTTPS-URL des eigenen Routers.
- `MASTER_ROUTER_KEY`: derselbe Router-Schlüssel wie beim Routerdienst. Bei HTTPS erforderlich, ohne Schlüssel nur auf Loopback. Nicht in Frontends, Git oder Logs hinterlegen.
- `VF_LLM_FREE_ONLY=1` und `VF_FREE_ROUTE_HUNTER_PREPAID=0`: sichere Voreinstellung. Anbieterzugänge werden nur im Routerdienst gepflegt. Kein Agentforge-Abonnement nötig.
- `VF_LOCAL_LLM_URL` und `VF_LOCAL_LLM_MODEL`: vorhandene direkte Ollama-Reserve konfigurieren, damit der Hub auch bei einem nicht erreichbaren Router weiterarbeitet. Bei Containerbetrieb stellt Loopback denselben Netzwerk-Namespace voraus.

Alle Standard-LLM-Aufrufe des Hubs gehen zuerst an den Router. Wenn der Router
nicht erreichbar ist, bleiben nur vorhandene direkte lokale bzw. bewusst
freigegebene selbst gehostete Modellpfade aktiv. Explizite Offline-/Privatsphäre-
Aufträge verwenden niemals den zentralen Router, da sein eigener Cloudpfad
nicht zur Offline-Garantie des Hubs zählt.

Der Hub setzt im Standardmodus zusätzlich `X-Route-Hunter-Free-Only: 1` und verlangt
`X-Route-Hunter-Cost-Tier: free` in der Antwort. Prepaid darf nur dann versucht werden,
wenn es **auch** im Routerbudget eingeschaltet ist, die beiden Hub-Schalter den
Pfad freigeben, das Hub-Budget verfügbar ist und der jeweilige Aufruf bewusst
`allowPaidFallback: true` setzt. Ein Wechsel der Schalter allein bucht keinen
Dienst; der normale Agentenpfad zieht kein Guthaben.

Unter Konto → KI-Routenkette zeigt der Hub den zuletzt erfolgreichen Router-
Provider, tatsächliche Kostenstufe, die drei Stufen und eine Modellübersicht
aus `/v1/models`. Bei einem Ausfall wird kein erfolgreicher Anbieter behauptet.
Die Auswahl gilt nur für den Master-Chat im aktuellen Browser-Tab; andere Agenten
verwenden weiterhin die Standardkaskade. Modelle können auch in programmatischen Hub-Aufrufen mit `preferredModel: 'hunter:<id>'`
gewählt werden.
