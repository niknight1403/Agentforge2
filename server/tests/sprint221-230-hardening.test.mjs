// Sprints 221-230 regression hardening via REUSE (no duplicate modules).
import './_env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

test('221 cascade regression: no secret leak on total failure', async () => {
  const { createCascade, LlmUnavailableError } = await import('../llm-cascade.mjs');
  const run = createCascade({ freeOnly: false, routes: () => [{ id: 1, name: 'x', provider: 'ollama', base_url: 'http://127.0.0.1:9/v1', model: 'm', key_env: '', priority: 1 }], key: () => '', call: async () => { throw new Error('sk-secret-leak-check'); } });
  await assert.rejects(run([]), (e) => e instanceof LlmUnavailableError && !JSON.stringify(e).includes('sk-secret'));
});

test('222 hunter cooldown: 429 blocks, 401/403 kills', async () => {
  const { classifyProbe } = await import('../free-route-hunter.mjs');
  assert.equal(classifyProbe({ status: 429 }).cooldownMs, 120000);
  assert.equal(classifyProbe({ status: 401 }).dead, 1);
  assert.equal(classifyProbe({ status: 403 }).enabled, 0);
  assert.equal(classifyProbe({ status: 500 }).cooldownMs, 30000);
  assert.equal(classifyProbe({ status: 200 }).state, 'OK');
});

test('223 circuit half-open: one probe, failure reopens, success closes', async () => {
  const { createCircuitBreaker } = await import('../circuit-breaker.mjs');
  let now = 0;
  const b = createCircuitBreaker({ failureThreshold: 1, resetAfterMs: 100, clock: () => now });
  const fail = async () => { throw Object.assign(new Error('x'), { status: 503 }); };
  await assert.rejects(b.execute('p', fail));
  assert.equal(b.snapshot('p').state, 'OPEN');
  now = 100;
  // Probe via execute(): permits() (inside execute) transitions OPEN->HALF_OPEN
  // synchronously and occupies the single probe slot while in flight.
  let rejectProbe;
  const probe = b.execute('p', () => new Promise((_, rej) => { rejectProbe = rej; }));
  assert.equal(b.snapshot('p').state, 'HALF_OPEN');
  assert.equal(b.permits('p'), false);
  // Concurrent callers are blocked while the probe is in flight; this does
  // not itself reopen the circuit (probe operation has not failed yet).
  await assert.rejects(b.execute('p', async () => 1), e => e.code === 'CIRCUIT_OPEN');
  assert.equal(b.snapshot('p').state, 'HALF_OPEN');
  // A tripping probe failure reopens the circuit (HALF_OPEN -> OPEN).
  rejectProbe(Object.assign(new Error('x'), { status: 503 }));
  await assert.rejects(probe);
  assert.equal(b.snapshot('p').state, 'OPEN');
  // After resetAfterMs a successful probe closes the circuit (OPEN -> CLOSED).
  now = 200;
  assert.equal(await b.execute('p', async () => 7), 7);
  assert.equal(b.snapshot('p').state, 'CLOSED');
});

test('224 vault redaction: decrypt by ref, redactSecrets covers tokens', async () => {
  const { randomBytes } = await import('node:crypto');
  process.env.MCP_CREDENTIAL_MASTER_KEY = randomBytes(32).toString('base64');
  const { storeMcpCredential, readMcpCredential } = await import('../mcp-credential-vault.mjs');
  const { redactSecrets } = await import('../integration-publish.mjs');
  const s = storeMcpCredential('vault-secret-224');
  assert.equal(readMcpCredential(s.credentialRef), 'vault-secret-224');
  assert.ok(!JSON.stringify(s).includes('vault-secret'));
  assert.ok(!redactSecrets('t=ghp_12345678901234567890 end').includes('ghp_'));
  assert.ok(!redactSecrets('u x-access-token:abc@host').includes('abc@'));
});

test('225 podman profile: digest+bounded+network-none, fail-closed', async () => {
  const { createMcpRunnerProfileProvider } = await import('../mcp-rootless-runner-profile.mjs');
  const digest = 'sha256:' + 'b'.repeat(64);
  const mk = (p) => ({ MCP_ROOTLESS_RUNNER_PROFILES_JSON: JSON.stringify({ backend: 'podman-rootless', profiles: [p] }) });
  const base = { id: 's225', image: `reg.example/img@${digest}`, memoryBytes: 256 * 1024 * 1024, cpuQuotaMicros: 50000, pidsLimit: 64, timeoutMs: 30000, network: 'none' };
  assert.equal(createMcpRunnerProfileProvider({ env: mk(base) }).get('s225').rootlessRequired, true);
  for (const bad of [{ ...base, image: 'img:latest' }, { ...base, network: 'bridge' }, { ...base, memoryBytes: 1 }, { ...base, pidsLimit: 1 }]) {
    assert.throws(() => createMcpRunnerProfileProvider({ env: mk(bad) }), { code: 'MCP_RUNNER_PROFILE_INVALID' });
  }
});

test('226 resource bounds: concurrency bounded, RSS/memory clamp', async () => {
  const { safeProcessRss, resourceStatus } = await import('../resource-agent.mjs');
  const { availableMemory } = await import('../resource-memory.mjs');
  assert.equal(safeProcessRss(() => { throw new Error('x'); }), null);
  assert.equal(safeProcessRss(() => -5), null);
  assert.equal(availableMemory(1000, { read: () => 'MemAvailable: 9000 kB', fallback: () => 0 }), 1000);
  const st = resourceStatus();
  assert.ok([1, 2, 6, 8].includes(st.recommendation.maxConcurrentTasks));
  assert.ok(['NORMAL', 'WARNING', 'CRITICAL'].includes(st.pressure));
});

test('227 Android sync: version == package/VERSION, notes exist, signing guard', async () => {
  const { VERSION } = await import('../version.mjs');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const gradle = readFileSync(join(root, 'app/build.gradle.kts'), 'utf8');
  assert.equal(VERSION, pkg.version);
  assert.match(gradle, new RegExp(`versionName = "${VERSION.replaceAll('.', '\\.')}"`));
  assert.ok(Number(gradle.match(/versionCode\s*=\s*(\d+)/)[1]) >= 86);
  assert.ok(readFileSync(join(root, `docs/releases/v${VERSION}.md`), 'utf8').includes(`VillaForge ${VERSION}`));
  assert.match(gradle, /validateReleaseSigning/);
});

test('228 quality gates: fail-closed invalid, threshold 90', async () => {
  const { calculateQualityGate, scoreStandaloneHtmlSecurity, scoreStandaloneHtmlPerformance } = await import('../quality-gate.mjs');
  assert.equal(calculateQualityGate({ syntax: NaN, tests: NaN, security: NaN, performance: NaN }).passed, false);
  assert.equal(calculateQualityGate({ syntax: 100, tests: 100, security: 100, performance: 100 }).passed, true);
  assert.ok(scoreStandaloneHtmlSecurity('<script>eval("1")</script>') < 90);
  assert.equal(scoreStandaloneHtmlPerformance(0), 0);
});
