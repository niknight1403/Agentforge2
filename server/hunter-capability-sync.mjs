// Read-only catalog synchronization. Metadata never authorizes tool execution.
import { createHash } from 'node:crypto';
const TTL = 300_000;
const LIMIT = 1024 * 1024;
let cache, attempt, pending;
const identity = config => createHash('sha256').update(JSON.stringify([config.origin, config.key])).digest('hex');

function parseManifest(m) {
  if (!m || m.schema_version !== 1 || m.policy !== 'STRICT_FREE_ONLY' || m.live_verified !== false ||
      typeof m.catalog_version !== 'string' || typeof m.revision !== 'string' || !/^[a-f0-9]{64}$/.test(m.revision) ||
      !Array.isArray(m.routes) || m.routes.length > 2000) throw Error('Invalid manifest');
  const ids = new Set();
  for (const r of m.routes) {
    if (!r || typeof r.id !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(r.id) || ids.has(r.id) ||
        !['llm','api','mcp','plugin','plugins'].includes(r.kind) || r.free_only !== true || r.cost !== 0 ||
        r.execution !== 'cli_only' || typeof r.label !== 'string' || typeof r.configured_status !== 'string' ||
        !Array.isArray(r.capabilities) || !r.capabilities.every(c => typeof c === 'string')) throw Error('Invalid route');
    ids.add(r.id);
  }
  return { revision: m.revision, routeCount: ids.size, catalogVersion: m.catalog_version };
}
async function boundedJson(response) {
  const reader = response.body?.getReader();
  if (!reader) throw Error('Missing body');
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > LIMIT) throw Error('Oversize manifest');
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
export async function inspectCapabilities(config, { fetchImpl = fetch, clock = Date.now, cachedReads = fetchImpl === fetch } = {}) {
  const key = identity(config);
  const old = () => cache?.key === key ? cache : null;
  const summary = failed => ({ status: old() ? (failed || clock() - old().at > TTL * 2 ? 'stale' : 'ready') : 'unavailable',
    revision: old()?.value.revision ?? null, routeCount: old()?.value.routeCount ?? 0,
    catalogVersion: old()?.value.catalogVersion ?? null, liveVerified: false });
  if (cachedReads && pending?.key === key) return pending.promise;
  if (cachedReads && attempt?.key === key && clock() - attempt.at < TTL) return summary(attempt.failed);
  const entry = { key, promise: null };
  const run = async () => {
    let failed = true;
    try {
      const response = await fetchImpl(config.origin + '/v1/capabilities', {
        redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: { ...(config.key ? { Authorization: 'Bearer ' + config.key } : {}), 'X-Route-Hunter-Free-Only': '1' }
      });
      if (!response.ok) { await response.body?.cancel(); return summary(true); }
      const value = parseManifest(await boundedJson(response));
      if (!cachedReads || pending === entry) cache = { key, at: clock(), value };
      failed = false;
      return summary(false);
    } catch { return summary(true); }
    finally { if (!cachedReads || pending === entry) attempt = { key, at: clock(), failed }; }
  };
  if (!cachedReads) return run();
  entry.promise = run().finally(() => { if (pending === entry) pending = undefined; });
  pending = entry;
  return entry.promise;
}
