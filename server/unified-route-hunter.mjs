// Optional, deployment-owned bridge to the central OpenAI-compatible router.
import { createHash } from 'node:crypto';
import { inspectCapabilities } from './hunter-capability-sync.mjs';
export const HUNTER_PROVIDER = 'free-route-hunter';
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const strictYes = value => String(value || '').toLowerCase() === '1';
const safeId = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._:/-]{0,99}$/i.test(value) ? value : null;
const safeModel = value => safeId(value) && !value.includes('://') ? value : null;
const ttl = 15_000;
let cached, pending;

export function hunterConfig(env = process.env) {
  const raw = String(env.FREE_ROUTE_HUNTER_BASE_URL || '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const loopback = LOOPBACK.has(url.hostname);
    const key = String(env.MASTER_ROUTER_KEY || '');
    if (url.username || url.password || url.search || url.hash ||
        !['http:', 'https:'].includes(url.protocol) || (url.protocol === 'http:' && !loopback) ||
        !/^\/(?:v1\/?)?$/.test(url.pathname) || (!loopback && !key) ||
        /[^\x21-\x7e]/.test(key) || key.length > 512) return null;
    return { origin: url.origin, baseUrl: url.origin + '/v1', key, prepaid: strictYes(env.VF_FREE_ROUTE_HUNTER_PREPAID) };
  } catch { return null; }
}

export function hunterRoute(config = hunterConfig()) {
  if (!config) return null;
  return { id: -1, name: 'Free-Route-Hunter', provider: HUNTER_PROVIDER, base_url: config.baseUrl,
    model: 'auto', key_env: '', priority: 0, enabled: 1, weight: 1, status: 'NEW' };
}

export function isManagedHunterRoute(route, config = hunterConfig()) {
  return !!config && route?.id === -1 && route.provider === HUNTER_PROVIDER && route.base_url === config.baseUrl;
}

export function hunterRequestPolicy(config, { allowPaidFallback = false, freeOnly = true,
  budgetAllowsPaid = false, preferredModel = '' } = {}) {
  const paid = config.prepaid && allowPaidFallback === true && !freeOnly && budgetAllowsPaid === true;
  const preferred = safeModel(preferredModel);
  const model = preferred?.startsWith('hunter:') && safeModel(preferred.slice(7)) ? preferred.slice(7) : (paid ? 'auto' : 'free');
  const zeroCost = !paid || model === 'free' || model === 'local';
  return { model, headers: { ...(config.key ? { Authorization: 'Bearer ' + config.key } : {}),
    ...(zeroCost ? { 'X-Route-Hunter-Free-Only': '1' } : {}) } };
}

function activeRoute(value) {
  if (!value || ![1, 2, 3].includes(value.stage) || !safeId(value.provider) ||
      !['free', 'prepaid_payg'].includes(value.costTier)) return null;
  return { provider: value.provider, stage: value.stage, costTier: value.costTier,
    local: value.stage === 2 && value.local === true };
}
const stages = [{ stage: 1, name: '0 € Free' }, { stage: 2, name: '0 € Lokal' }, { stage: 3, name: 'Prepaid' }];

export async function inspectHunter({ config = hunterConfig(), freeOnly = true, budgetAllowsPaid = false,
  fetchImpl = fetch, clock = Date.now, cachedReads = fetchImpl === fetch } = {}) {
  if (!config) return null;
  const prepaidRequested = config.prepaid && !freeOnly && budgetAllowsPaid;
  const pendingKey = createHash('sha256').update(JSON.stringify([config.baseUrl, config.key, prepaidRequested])).digest('hex');
  if (cachedReads && cached?.key === pendingKey && cached.until > clock()) return cached.value;
  if (cachedReads && pending?.key === pendingKey) return pending.promise;
  const run = async () => {
    const data = await Promise.all(['health', 'v1/models'].map(async path => {
      try {
        const response = await fetchImpl(config.origin + '/' + path, { redirect: 'error',
          signal: AbortSignal.timeout(path === 'health' ? 1400 : 5000), headers: hunterRequestPolicy(config, {
            freeOnly, allowPaidFallback: true, budgetAllowsPaid }).headers });
        if (!response.ok) return null;
        return await response.json();
      } catch { return null; }
    }));
    const [health, models] = data;
    const capabilities = await inspectCapabilities(config, { fetchImpl, clock, cachedReads });
    const prepaidEnabled = prepaidRequested && health?.prepaidEnabled === true;
    const safeModels = Array.isArray(models?.data)
      ? [...new Set(models.data.slice(0, 100).map(row => safeModel(row?.id)).filter(Boolean))] : [];
    return { available: health?.ok === true, prepaidEnabled, capabilities,
      activeRoute: activeRoute(health?.activeRoute),
      stages: stages.map(item => ({ ...item,
        ready: (item.stage < 3 || prepaidEnabled) && Array.isArray(health?.stages) &&
          health.stages.some(row => row?.stage === item.stage && row.ready === true) })),
      models: safeModels.map(id => ({ id: 'hunter:' + id, name: id })) };
  };
  if (!cachedReads) return run();
  const entry = { key: pendingKey, promise: null };
  entry.promise = run().then(value => {
    if (pending === entry) cached = { key: pendingKey, until: clock() + ttl, value };
    return value;
  }).finally(() => { if (pending === entry) pending = null; });
  pending = entry;
  return entry.promise;
}
