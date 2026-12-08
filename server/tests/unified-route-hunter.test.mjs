import test from 'node:test';
import assert from 'node:assert/strict';
import { hunterConfig, hunterRoute, hunterRequestPolicy, inspectHunter, isManagedHunterRoute } from '../unified-route-hunter.mjs';

test('URL and key are deployment-owned; remote routes require HTTPS and authentication', () => {
  for (const url of ['http://example.test/v1', 'https://key@example.test/v1',
      'https://example.test/v1?key=x', 'https://example.test/foo', 'ftp://example.test/v1']) {
    assert.equal(hunterConfig({ FREE_ROUTE_HUNTER_BASE_URL: url, MASTER_ROUTER_KEY: 'test-key' }), null);
  }
  assert.equal(hunterConfig({ FREE_ROUTE_HUNTER_BASE_URL: 'https://example.test' }), null);
  const local = hunterConfig({ FREE_ROUTE_HUNTER_BASE_URL: 'http://127.0.0.1:8080/v1/' });
  assert.equal(local.baseUrl, 'http://127.0.0.1:8080/v1');
  assert.equal(isManagedHunterRoute(hunterRoute(local), local), true);
  assert.equal(isManagedHunterRoute({ ...hunterRoute(local), id: 8 }, local), false);
});

test('prepaid requires every explicit gate and never makes free/local cost money', () => {
  const config = hunterConfig({ FREE_ROUTE_HUNTER_BASE_URL: 'https://example.test/v1',
    MASTER_ROUTER_KEY: 'test-key', VF_FREE_ROUTE_HUNTER_PREPAID: '1' });
  const gates = { freeOnly: false, allowPaidFallback: true, budgetAllowsPaid: true };
  for (const gate of ['freeOnly', 'allowPaidFallback', 'budgetAllowsPaid']) {
    const policy = hunterRequestPolicy(config, { ...gates, [gate]: !gates[gate] });
    assert.equal(policy.headers['X-Route-Hunter-Free-Only'], '1');
    assert.equal(policy.model, 'free');
  }
  assert.equal(hunterRequestPolicy(config, gates).headers['X-Route-Hunter-Free-Only'], undefined);
  assert.equal(hunterRequestPolicy(config, gates).model, 'auto');
  assert.equal(hunterRequestPolicy(config, { ...gates, preferredModel: 'hunter:local' }).headers['X-Route-Hunter-Free-Only'], '1');
});

test('status uses guarded authenticated GETs and never includes credentials or unapproved fields', async () => {
  const config = hunterConfig({ FREE_ROUTE_HUNTER_BASE_URL: 'https://example.test/v1', MASTER_ROUTER_KEY: 'test-key' });
  const calls = [];
  const status = await inspectHunter({ config, fetchImpl: async (url, opts) => {
    calls.push(url);
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.headers.Authorization, 'Bearer test-key');
    assert.equal(opts.headers['X-Route-Hunter-Free-Only'], '1');
    return Response.json(url.endsWith('/health')
      ? { ok: true, prepaidEnabled: true, stages: [{ stage: 1, ready: true }, { stage: 3, ready: true }],
          activeRoute: { provider: 'ollama', stage: 2, costTier: 'free', local: true, ignored: 'secret' } }
      : { data: [{ id: 'free' }, { id: 'local' }, { id: 'https://bad.test/path' }] });
  } });
  assert.deepEqual(calls, ['https://example.test/health', 'https://example.test/v1/models', 'https://example.test/v1/capabilities']);
  assert.equal(status.capabilities.status, 'unavailable');
  assert.deepEqual(status.activeRoute, { provider: 'ollama', stage: 2, costTier: 'free', local: true });
  assert.equal(status.prepaidEnabled, false);
  assert.equal(status.stages[2].ready, false);
  assert.deepEqual(status.models.map(m => m.id), ['hunter:free','hunter:local']);
  assert.doesNotMatch(JSON.stringify(status), /test-key|secret/);
});

test('router connection failure reports unavailable instead of inventing live readiness', async () => {
  const config = hunterConfig({ FREE_ROUTE_HUNTER_BASE_URL: 'http://127.0.0.1:8080' });
  const status = await inspectHunter({ config, fetchImpl: async () => { throw Error('private data'); } });
  assert.equal(status.available, false);
  assert.equal(status.activeRoute, null);
  assert.deepEqual(status.models, []);
});


test('central capability sync preserves a previous valid revision and isolates rotated credentials', async () => {
  const { inspectCapabilities } = await import('../hunter-capability-sync.mjs');
  const config = hunterConfig({ FREE_ROUTE_HUNTER_BASE_URL: 'https://sync.example.test', MASTER_ROUTER_KEY: 'test-key' });
  const manifest = { schema_version: 1, catalog_version: '2.1.1', revision: 'a'.repeat(64), policy: 'STRICT_FREE_ONLY', live_verified: false,
    routes: [{ id: 'tool', kind: 'api', label: 'Tool', capabilities: ['search'], configured_status: 'active', execution: 'cli_only', free_only: true, cost: 0 }] };
  const ready = await inspectCapabilities(config, { fetchImpl: async (url, opts) => {
    assert.equal(url, 'https://sync.example.test/v1/capabilities');
    assert.equal(opts.headers['X-Route-Hunter-Free-Only'], '1');
    assert.equal(opts.redirect, 'error');
    return Response.json(manifest);
  } });
  assert.equal(ready.status, 'ready');
  assert.equal(ready.routeCount, 1);
  const fetchImpl = async () => Response.json({ ...manifest, routes: [{ ...manifest.routes[0], cost: 1 }] });
  const stale = await inspectCapabilities(config, { fetchImpl });
  assert.equal(stale.status, 'stale');
  assert.equal(stale.revision, ready.revision);
  const isolated = await inspectCapabilities({ ...config, key: 'rotated-key' }, { fetchImpl });
  assert.equal(isolated.status, 'unavailable');
  assert.equal(isolated.revision, null);
  assert.equal(ready.liveVerified, false);
});
