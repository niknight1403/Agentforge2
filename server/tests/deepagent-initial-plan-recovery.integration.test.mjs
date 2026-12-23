import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { db } from '../db.mjs';
import { createUser, createSession } from '../auth.mjs';

// Keep this write-heavy fixture in its own test process and database.
// The hub's real burst limit remains enabled for both authorization suites.
test('initial-plan recovery is authenticated, owner-scoped and creates no Villa or extra project', async t => {
  process.env.PORT = '0';
  process.env.HOST = '127.0.0.1';
  process.env.VF_RESUME = '0';
  delete process.env.VF_OPEN_MODE;
  const owner = createUser({ email: 'plan-owner@example.invalid', password: 'test-password-owner' });
  const foreign = createUser({ email: 'plan-foreign@example.invalid', password: 'test-password-foreign' });
  const tokenA = createSession(owner.id);
  const tokenB = createSession(foreign.id);
  const { server } = await import('../server.mjs');
  if (!server.listening) await once(server, 'listening');
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await (await fetch(base + '/api/health')).json()).testFixture, true);
  const ts = Date.now();
  const projectId = Number(db.prepare(
    'INSERT INTO deep_projects(title,idea,status,created_at,updated_at,owner_user_id) VALUES (?,?,?,?,?,?)'
  ).run('Local recovery fixture', 'A private local test plan', 'ACTIVE', ts, ts, owner.id).lastInsertRowid);
  const planPath = base + '/api/deep/projects/' + projectId + '/initial-plan';
  const countVillas = db.prepare('SELECT COUNT(*) AS n FROM villas').get().n;
  const countProjects = db.prepare('SELECT COUNT(*) AS n FROM deep_projects').get().n;
  const request = (token, retry = false) => fetch(planPath + (retry ? '/retry' : ''), {
    method: retry ? 'POST' : 'GET',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(10000)
  });
  try {
    for (const retry of [false, true]) {
      assert.equal((await request(null, retry)).status, 401);
      assert.equal((await request(tokenB, retry)).status, 404);
    }
    const before = await (await request(tokenA)).json();
    assert.equal(before.ready, false);
    assert.equal(before.evidence, null);
    assert.equal((await request(tokenA, true)).status, 202);
    let status;
    for (let i = 0; i < 80; i++) {
      const response = await request(tokenA);
      assert.equal(response.status, 200);
      status = await response.json();
      if (!status.pending) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(status.pending, false);
    assert.equal(status.ready, true);
    assert.equal(status.evidence.projectId, projectId);
    assert.equal(status.evidence.costTier, 'free');
    assert.equal(status.evidence.testFixture, true);
    assert.equal(status.evidence.provider, 'test-provider');
    assert.equal(status.evidence.model, 'test-model');
    assert.equal(status.evidence.routeId, 'fixture-route');
    assert.match(status.evidence.replySha256, /^[a-f0-9]{64}$/);
    assert.equal(Object.hasOwn(status, 'reply'), false);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM villas').get().n, countVillas);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM deep_projects').get().n, countProjects);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM deep_project_villas WHERE project_id=?').get(projectId).n, 0);
  } finally {
    const deleted = await fetch(base + '/api/deep/projects/' + projectId, {
      method: 'DELETE', headers: { Authorization: `Bearer ${tokenA}` }
    });
    assert.equal(deleted.status, 200);
  }
});
