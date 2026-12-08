import { readMetrics, readRelay } from "./model.mjs";

const el = id => document.getElementById(id);
const formatter = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });
const times = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const labels = {
  fresh: "Aktueller Snapshot", stale: "Veralteter Snapshot",
  unknown: "Datenstand unbekannt", unavailable: "Nicht verfügbar",
};
let snapshots = [null, null];
let loading = false;

function describe(source) {
  return `GitHub Pages · ${labels[source.state]}${source.checkedAt
    ? ` · ${times.format(new Date(source.checkedAt))} UTC` : ""}`;
}

function render() {
  const now = Date.now();
  const metrics = readMetrics(snapshots[0], now);
  const relay = readRelay(snapshots[1], now);
  el("metrics-source").textContent = describe(metrics);
  el("values").replaceChildren(...metrics.fields.map(field => {
    const group = document.createElement("div");
    const title = document.createElement("dt");
    const value = document.createElement("dd");
    title.textContent = field.label;
    const suffix = field.kind === "latency" ? " ms" : field.kind === "score" ? " / 100" : "";
    value.textContent = field.value === null ? "–" : formatter.format(field.value) + suffix;
    if (field.value === null) value.setAttribute("aria-label", "Nicht verfügbar");
    group.append(title, value);
    return group;
  }));
  el("relay-source").textContent = describe(relay);
  const routes = relay.available === null
    ? "Keine belastbare Routenanzahl." : `${formatter.format(relay.available)} erfolgreiche Routen beim letzten Probe-Lauf.`;
  const status = relay.relayOk === false ? " Der Relay-Check war nicht erfolgreich." : "";
  el("relay-detail").textContent = routes + status;
}

async function fetchSnapshot(path) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9500);
  try {
    const response = await fetch(path, { cache: "no-store", credentials: "omit", redirect: "error", signal: controller.signal });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  } finally { clearTimeout(timer); }
}

async function refresh() {
  if (loading) return;
  loading = true;
  el("refresh").disabled = true;
  el("request").textContent = "Momentaufnahmen werden abgerufen …";
  snapshots = await Promise.all([fetchSnapshot("/data/metrics.json"), fetchSnapshot("/data/providers.json")]);
  render();
  const valid = [readMetrics(snapshots[0], Date.now()), readRelay(snapshots[1], Date.now())]
    .filter(x => x.state === "fresh" || x.state === "stale").length;
  el("request").textContent = valid === 2 ? "Abruf beendet. Datenstand siehe unten."
    : valid === 1 ? "Nur eine Datenquelle lieferte einen belegten Stand."
    : "Keine Quelle lieferte einen belegten Stand. Bitte erneut versuchen.";
  el("refresh").disabled = false;
  loading = false;
}

el("refresh").addEventListener("click", refresh);
document.addEventListener("visibilitychange", () => { if (!document.hidden && !loading) render(); });
setInterval(() => { if (!loading) render(); }, 60000);
void refresh();
