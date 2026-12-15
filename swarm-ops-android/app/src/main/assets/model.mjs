export const MAX_AGE_MS = 2 * 60 * 60 * 1000;
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;
const orderedFields = {
  processed: ["throughput", "processed", "Verarbeitet", "count"],
  failed: ["throughput", "failed", "Fehlgeschlagen", "count"],
  retrying: ["throughput", "retrying", "In Wiederholung", "count"],
  p50: ["latency_ms", "p50_inference", "Modell-Latenz P50", "latency"],
  p95: ["latency_ms", "p95_inference", "Modell-Latenz P95", "latency"],
  score: ["quality", "avg_evaluator_score", "Qualitätswert", "score"],
};
const isRecord = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;

function timestamp(value) {
  if (typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/u.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function source(raw, timestampKey, now) {
  if (!isRecord(raw) || raw.ok !== true) return { state: "unavailable", checkedAt: null };
  const time = timestamp(raw[timestampKey]);
  if (time === null || time > now + FUTURE_TOLERANCE_MS) return { state: "unknown", checkedAt: null };
  return { state: now - time <= MAX_AGE_MS ? "fresh" : "stale", checkedAt: new Date(time).toISOString() };
}

function valueFor(value, kind) {
  if (kind === "count") return count(value);
  if (!Number.isFinite(value) || value < 0 || (kind === "score" && value > 100)) return null;
  return value;
}

export function readMetrics(raw, now) {
  const valid = isRecord(raw?.throughput) && raw?.ok === true;
  const meta = source(valid ? raw : null, "generated_at", now);
  const fields = Object.entries(orderedFields).map(([id, [section, key, label, kind]]) => ({
    id, label, kind, value: valid && (meta.state === "fresh" || meta.state === "stale")
      ? valueFor(raw[section]?.[key], kind) : null,
  }));
  return { ...meta, fields };
}

export function readRelay(raw, now) {
  const validSchema = isRecord(raw) && typeof raw.ok === "boolean" && isRecord(raw.relay);
  const meta = source(validSchema ? { ok: true, checked_at: raw.checked_at } : null, "checked_at", now);
  const valid = meta.state === "fresh" || meta.state === "stale";
  return {
    ...meta, available: valid ? count(raw.ok_count) : null,
    relayOk: valid && typeof raw.relay?.ok === "boolean" ? raw.relay.ok : null,
  };
}

/** Bounded display-only projection of public probe results. No error bodies or URLs. */
export function readProviderDetails(raw, now) {
  const meta = readRelay(raw, now);
  if (!["fresh", "stale"].includes(meta.state) || !Array.isArray(raw?.providers)) return [];
  const label = value => typeof value === "string" && value.trim() ? value.trim().slice(0, 100) : null;
  return raw.providers.slice(0, 100).flatMap(row => {
    if (!isRecord(row)) return [];
    const provider = label(row.provider), model = label(row.model);
    if (!provider || !model) return [];
    return [{ provider, model, ok: typeof row.ok === "boolean" ? row.ok : null,
      status: Number.isInteger(row.status) && row.status >= 100 && row.status <= 599 ? row.status : null,
      freshness: meta.state }];
  });
}
