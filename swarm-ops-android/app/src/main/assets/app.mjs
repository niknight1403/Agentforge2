import { readMetrics, readRelay, readProviderDetails } from "./model.mjs";
import { JOBS, fetchSnapshot, runSnapshotJob } from "./jobs.mjs";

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
  el("metrics-source").dataset.state = metrics.state;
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
  el("relay-source").dataset.state = relay.state;
  const routes = relay.available === null
    ? "Keine belastbare Routenanzahl." : `${formatter.format(relay.available)} erfolgreiche ${relay.available === 1 ? "Route" : "Routen"} beim letzten Probe-Lauf.`;
  const status = relay.relayOk === false ? " Der Relay-Check war nicht erfolgreich." : "";
  el("relay-detail").textContent = routes + status;
  const details = readProviderDetails(snapshots[1], now);
  el("provider-empty").hidden = details.length > 0;
  el("provider-details").replaceChildren(...details.map(item => {
    const row = document.createElement("li");
    const name = document.createElement("strong");
    const model = document.createElement("span");
    const state = document.createElement("span");
    name.textContent = item.provider;
    model.textContent = item.model;
    state.textContent = (item.freshness === "stale" ? "Veraltet · " : "") +
      (item.ok === true ? "Probe erfolgreich" : item.ok === false ? "Probe fehlgeschlagen" : "Unbekannt") +
      (item.status === null ? "" : " · HTTP " + item.status);
    state.dataset.state = item.freshness === "stale" ? "stale" : item.ok === true ? "fresh" : "unavailable";
    row.append(name, model, state);
    return row;
  }));
}

async function refresh() {
  if (loading || currentJob) return;
  loading = true;
  el("refresh").disabled = true;
  el("job-start").disabled = true;
  el("request").textContent = "Momentaufnahmen werden abgerufen …";
  const replies = await Promise.all([fetchSnapshot("/data/metrics.json"), fetchSnapshot("/data/providers.json")]);
  snapshots = replies.map(reply => reply.state === "received" ? reply.data : null);
  render();
  const valid = [readMetrics(snapshots[0], Date.now()), readRelay(snapshots[1], Date.now())]
    .filter(x => x.state === "fresh" || x.state === "stale").length;
  el("request").textContent = valid === 2 ? "Abruf beendet. Datenstand siehe unten."
    : valid === 1 ? "Nur eine Datenquelle lieferte einen belegten Stand."
    : "Keine Quelle lieferte einen belegten Stand. Bitte erneut versuchen.";
  el("refresh").disabled = false;
  el("job-start").disabled = false;
  loading = false;
}

const jobStatus = {
  running: "Läuft", passed: "Bestanden", warning: "Mit Warnungen beendet",
  failed: "Fehlgeschlagen", cancelled: "Abgebrochen",
};
let currentJob = null;
const jobButtons = ["job-start", "job-type", "refresh"];
for (const [id, job] of Object.entries(JOBS)) el("job-type").add(new Option(job.label, id));

async function startJob() {
  if (currentJob || loading) return;
  const id = el("job-type").value;
  const controller = new AbortController();
  currentJob = controller;
  for (const name of jobButtons) el(name).disabled = true;
  el("job-cancel").hidden = false;
  el("job-cancel").disabled = false;
  el("job-result").textContent = "Prüfauftrag läuft …";
  el("job-details").hidden = false;
  el("job-details").open = true;
  el("job-steps").replaceChildren();
  const rows = new Map();
  try {
    const result = await runSnapshotJob(id, {
      signal: controller.signal,
      onStep(step) {
        const row = rows.get(step.key) ?? document.createElement("li");
        if (!rows.has(step.key)) {
          rows.set(step.key, row);
          el("job-steps").append(row);
        }
        const stamp = step.checkedAt ? ` · Datenstand: ${times.format(new Date(step.checkedAt))} UTC` : "";
        row.textContent = `${step.label} · ${jobStatus[step.state]}${step.detail ? `: ${step.detail}` : ""}${stamp}`;
      },
    });
    el("job-result").textContent = `Ergebnis: ${jobStatus[result.state]}.`;
  } catch {
    el("job-result").textContent = "Ergebnis: Prüfung konnte nicht ausgeführt werden.";
  } finally {
    currentJob = null;
    for (const name of jobButtons) el(name).disabled = false;
    el("job-cancel").hidden = true;
  }
}

el("job-start").addEventListener("click", startJob);
el("job-cancel").addEventListener("click", () => {
  el("job-cancel").disabled = true;
  currentJob?.abort();
});
el("refresh").addEventListener("click", refresh);
document.addEventListener("visibilitychange", () => { if (!document.hidden && !loading) render(); });
setInterval(() => { if (!loading) render(); }, 60000);
void refresh();
