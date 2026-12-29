#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

function targetOrigin(value) {
  const url = new URL(value);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('Hub base must be an HTTPS origin or an HTTP loopback origin');
  }
  return url.origin;
}

async function smallJson(response) {
  if (!response.headers.get('content-type')?.includes('application/json') || !response.body) return null;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let chars = '', length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(chars + decoder.decode());
      length += value.byteLength;
      if (length > 1_048_576) return null;
      chars += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function request(base, path, token = '') {
  const started = performance.now();
  try {
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(new URL(path, base), {
      method: 'GET', headers, redirect: 'manual', signal: AbortSignal.timeout(10_000)
    });
    const data = res.ok ? await smallJson(res) : (await res.body?.cancel(), null);
    return { status: res.status, ms: Math.round(performance.now() - started), data };
  } catch {
    return { status: null, ms: Math.round(performance.now() - started), data: null };
  }
}

/** No mutations or inference. Report only allowlisted health checks, never response bodies or credentials. */
export async function auditQuantumHub({ baseUrl, expectedRoutes, token = '' }) {
  const base = targetOrigin(baseUrl);
  const health = await request(base, '/api/health');
  const h = health.data;
  const routes = Number.isSafeInteger(h?.routes) && h.routes >= 0 ? h.routes : null;
  const healthOk = health.status === 200 && h?.ok === true && routes !== null && h.testFixture === false &&
    (expectedRoutes == null || routes === expectedRoutes);
  const out = {
    health: { status: health.status, ms: health.ms, ok: healthOk,
      version: /^\d+\.\d+\.\d+$/.test(h?.version || '') ? h.version : null,
      enabledRoutes: routes, freeOnly: h?.llm?.freeOnly === true,
      testFixture: typeof h?.testFixture === 'boolean' ? h.testFixture : null },
    authenticated: false, routeInventory: null, providerInferenceVerified: false, mobileUiVerified: false
  };
  if (!token) return { ...out, verdict: healthOk ? 'PUBLIC_HEALTH_ONLY' : 'FAIL', exitCode: healthOk ? 0 : 1 };
  const auth = await request(base, '/api/auth/me', token);
  out.authenticated = auth.status === 200 && Number.isSafeInteger(auth.data?.user?.id) && auth.data.user.id > 0;
  if (!out.authenticated) return { ...out, authStatus: auth.status, verdict: 'AUTH_REQUIRED', exitCode: 2 };
  const runtime = await request(base, '/api/llm/status', token);
  const runtimeRoutes = runtime.data?.routes;
  const shape = runtime.status === 200 && Array.isArray(runtimeRoutes) && runtimeRoutes.length > 0 &&
    runtimeRoutes.every(r => Number.isSafeInteger(r?.id) && typeof r.eligible === 'boolean' &&
      typeof r.configured === 'boolean' && typeof r.isFree === 'boolean') &&
    new Set(runtimeRoutes.map(r => r.id)).size === runtimeRoutes.length;
  out.routeInventory = { status: runtime.status, ms: runtime.ms, schemaOk: shape,
    activeRuntime: shape ? runtimeRoutes.length : null,
    eligible: shape ? runtimeRoutes.filter(r => r.eligible).length : null,
    countMatchesHealth: shape && routes === runtimeRoutes.length,
    routes: shape ? runtimeRoutes.map(r => ({ id: r.id, configured: r.configured, eligible: r.eligible, free: r.isFree })) : [] };
  const ok = healthOk && out.health.freeOnly && shape && out.routeInventory.countMatchesHealth && out.routeInventory.eligible > 0;
  return { ...out, verdict: ok ? 'AUTHENTICATED_INVENTORY_ONLY' : 'FAIL', exitCode: ok ? 0 : 1 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values } = parseArgs({ options: {
      hub: { type: 'string' }, 'expected-routes': { type: 'string' }, authenticated: { type: 'boolean' }
    } });
    if (!values.hub) throw new Error('Missing Hub origin');
    const expectedRoutes = values['expected-routes'] == null ? null : Number(values['expected-routes']);
    if (expectedRoutes !== null && (!Number.isSafeInteger(expectedRoutes) || expectedRoutes < 1)) throw new Error('Invalid expected count');
    const token = values.authenticated ? (process.env.VF_AUDIT_BEARER || '').trim() : '';
    if (values.authenticated && !token) {
      console.log(JSON.stringify({ verdict: 'AUTH_REQUIRED', exitCode: 2 }));
      process.exitCode = 2;
    } else {
      const report = await auditQuantumHub({ baseUrl: values.hub, expectedRoutes, token });
      console.log(JSON.stringify(report, null, 2));
      process.exitCode = report.exitCode;
    }
  } catch {
    console.error('Usage: quantum-hub-audit.mjs --hub <origin> [--expected-routes <count>] [--authenticated]');
    process.exitCode = 64;
  }
}
