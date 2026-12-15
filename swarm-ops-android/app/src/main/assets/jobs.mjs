import { readMetrics, readRelay } from "./model.mjs";

const checks = Object.freeze({
  metrics: { label: "Kennzahlen", path: "/data/metrics.json", read: readMetrics },
  relay: { label: "Provider-Relay", path: "/data/providers.json", read: readRelay },
});
export const JOBS = Object.freeze({
  snapshots: { label: "Beide Datenquellen prüfen", checks: ["metrics", "relay"] },
  relay: { label: "Nur Provider-Relay prüfen", checks: ["relay"] },
});

export async function fetchSnapshot(path, { fetchFn = fetch, signal, timeoutMs = 9500 } = {}) {
  if (!Object.values(checks).some(check => check.path === path)) return { state: "blocked" };
  if (signal?.aborted) return { state: "cancelled" };
  const controller = new AbortController();
  const cancel = () => controller.abort();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; cancel(); }, timeoutMs);
  signal?.addEventListener("abort", cancel, { once: true });
  const aborted = () => signal?.aborted ? "cancelled" : timedOut ? "timeout" : null;
  try {
    const response = await fetchFn(path, {
      cache: "no-store", credentials: "omit", redirect: "error", signal: controller.signal,
    });
    if (aborted()) return { state: aborted() };
    if (!response.ok) return { state: "http", status: response.status };
    try {
      const data = await response.json();
      return aborted() ? { state: aborted() } : { state: "received", data };
    } catch {
      return { state: aborted() ?? "invalid-json" };
    }
  } catch {
    return { state: aborted() ?? "network" };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

const errors = {
  blocked: "Quelle nicht freigegeben.",
  timeout: "Zeitlimit für den Abruf erreicht.",
  "invalid-json": "Antwort enthält kein lesbares JSON.",
  network: "Keine Verbindung zur Datenquelle.",
  cancelled: "Abruf abgebrochen.",
};

function evaluate(key, outcome, now) {
  if (outcome.state !== "received") {
    const detail = outcome.state === "http"
      ? `Abruf fehlgeschlagen (HTTP ${Number.isInteger(outcome.status) ? outcome.status : "unbekannt"}).`
      : errors[outcome.state] ?? "Abruf fehlgeschlagen.";
    return { state: outcome.state === "cancelled" ? "cancelled" : "failed", detail };
  }
  const model = checks[key].read(outcome.data, now);
  const stamped = out => ({ ...out, checkedAt: model.checkedAt });
  if (model.state !== "fresh" && model.state !== "stale") {
    return stamped({ state: "failed", detail: "Antwort ohne gültigen Datenstand oder ohne passendes Schema." });
  }
  const notes = [];
  if (model.state === "stale") notes.push("Snapshot älter als zwei Stunden.");
  if (key === "relay") {
    if (model.relayOk === false) notes.push("Der Relay-Check meldet einen Fehler.");
    if (model.available === 0) notes.push("Keine erfolgreiche Modellroute im Probe-Lauf.");
    if (model.available === null || model.relayOk === null) {
      return stamped({ state: "failed", detail: "Ergebnis des Relay-Probe-Laufs unvollständig." });
    }
  } else if (model.fields.some(f => (f.id === "processed" || f.id === "failed") && f.value === null)) {
    return stamped({ state: "failed", detail: "Pflichtkennzahlen fehlen oder sind ungültig." });
  }
  return stamped(notes.length
    ? { state: "warning", detail: notes.join(" ") }
    : { state: "passed", detail: "Öffentlicher Snapshot aktuell und vollständig geprüft." });
}

export async function runSnapshotJob(id, { fetchFn, signal, now = Date.now, onStep = () => {} } = {}) {
  if (!Object.hasOwn(JOBS, id)) throw new TypeError("Auftrag nicht freigegeben.");
  const steps = [];
  for (const key of JOBS[id].checks) {
    if (signal?.aborted) return { state: "cancelled", steps };
    const label = checks[key].label;
    onStep({ key, label, state: "running" });
    const answer = await fetchSnapshot(checks[key].path, { signal, fetchFn });
    const step = { key, label, ...evaluate(key, answer, now()) };
    steps.push(step);
    onStep(step);
    if (step.state === "cancelled" || signal?.aborted) return { state: "cancelled", steps };
  }
  return {
    state: steps.some(step => step.state === "failed") ? "failed"
      : steps.some(step => step.state === "warning") ? "warning" : "passed",
    steps,
  };
}
