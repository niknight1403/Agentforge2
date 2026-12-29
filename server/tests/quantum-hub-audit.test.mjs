import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { auditQuantumHub } from '../../scripts/quantum-hub-audit.mjs';

// Synthetic loopback HTTP contract only. Never provider or release evidence.
test('hub health audit fails closed on fixtures and absent/invalid fixture markers', async t => {
  let marker = false;
  const server = createServer((req, res) => {
    if (req.url !== '/api/health') {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      ok: true, version: '1.0.0', routes: 1,
      llm: { freeOnly: true }, testFixture: marker
    }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  for (const [value, verdict, healthOk, reported] of [
    [false, 'PUBLIC_HEALTH_ONLY', true, false],
    [true, 'FAIL', false, true],
    [undefined, 'FAIL', false, null],
    ['false', 'FAIL', false, null],
    [null, 'FAIL', false, null]
  ]) {
    marker = value;
    const result = await auditQuantumHub({ baseUrl, expectedRoutes: 1 });
    assert.equal(result.verdict, verdict);
    assert.equal(result.exitCode, healthOk ? 0 : 1);
    assert.equal(result.health.status, 200);
    assert.equal(result.health.ok, healthOk);
    assert.equal(result.health.testFixture, reported);
    assert.equal(result.providerInferenceVerified, false);
    assert.equal(result.mobileUiVerified, false);
    assert.equal(result.authenticated, false);
  }
  marker = false;
  const mismatch = await auditQuantumHub({ baseUrl, expectedRoutes: 2 });
  assert.equal(mismatch.verdict, 'FAIL');
  assert.equal(mismatch.health.testFixture, false);
  assert.equal(mismatch.health.ok, false);
});
