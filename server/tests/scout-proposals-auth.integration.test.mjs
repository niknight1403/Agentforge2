import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { db, now } from '../db.mjs';
import { createUser, createSession } from '../auth.mjs';
import { auditQuantumHub } from '../../scripts/quantum-hub-audit.mjs';

test('Scout decisions, session status and Villa chat reflect real persisted HTTP state', async (t) => {
  process.env.PORT = '0';
  process.env.HOST = '127.0.0.1';
  process.env.VF_RESUME = '0';
  delete process.env.VF_OPEN_MODE;
  const member = createSession(createUser({ email: 'scout-member@example.invalid', password: 'test-password-member' }).id);
  const admin = createSession(createUser({ email: 'scout-admin@example.invalid', password: 'test-password-admin', role: 'admin' }).id);


  const { server } = await import('../server.mjs');
  if (!server.listening) await once(server, 'listening');
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const id = Number(db.prepare('INSERT INTO proposals (title, masterprompt, status, created_at) VALUES (?,?,?,?)')
    .run('Isolated scout proposal', 'Isolated specification', 'pending', now()).lastInsertRowid);
  function request(path, { method = 'GET', token } = {}) {
    return fetch(`http://127.0.0.1:${server.address().port}/api/proposals${path}`, {
      method, signal: AbortSignal.timeout(10_000),
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
  }
  assert.equal((await request('')).status, 401);
  assert.equal((await request('', { token: member })).status, 403);
  for (const path of ['/scan', `/${id}/approve`, `/${id}/reject`, `/${id}/classification`]) {
    const result = await request(path, { method: 'POST', token: member });
    assert.equal(result.status, 403);
    assert.equal((await result.json()).code, 'PROPOSALS_ADMIN_REQUIRED');
  }
  assert.equal(db.prepare('SELECT status FROM proposals WHERE id = ?').get(id).status, 'pending');

  const listing = await request('', { token: admin });
  assert.equal(listing.status, 200);
  assert.ok((await listing.json()).some(row => row.id === id));
  const options = { method: 'POST', token: admin };
  const rejected = await request(`/${id}/reject`, options);
  assert.equal(rejected.status, 200);
  assert.equal((await rejected.json()).ok, true);
  assert.equal(db.prepare('SELECT status FROM proposals WHERE id = ?').get(id).status, 'rejected');
  for (const action of ['approve', 'reject']) {
    const stale = await request(`/${id}/${action}`, options);
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).code, 'PROPOSAL_NOT_PENDING');
    const absent = await request(`/999999/${action}`, options);
    assert.equal(absent.status, 404);
    assert.equal((await absent.json()).code, 'PROPOSAL_NOT_FOUND');
  }

  // Keep the real HTTP server, database and router. Remove routes only in this
  // temporary test database, so no upstream model or fake model is contacted.
  const base = `http://127.0.0.1:${server.address().port}`;
  const publicAudit = await auditQuantumHub({ baseUrl: base });
  // VF_TEST is a real HTTP/SQLite test runtime, never production evidence.
  assert.equal(publicAudit.verdict, 'FAIL');
  assert.equal(publicAudit.exitCode, 1);
  assert.equal(publicAudit.health.ok, false);
  assert.equal(publicAudit.health.testFixture, true);
  assert.equal(publicAudit.health.status, 200);
  assert.equal(publicAudit.providerInferenceVerified, false);
  assert.equal(publicAudit.mobileUiVerified, false);
  assert.equal(publicAudit.routeInventory, null);
  const mismatch = await auditQuantumHub({ baseUrl: base, expectedRoutes: 999_999 });
  assert.equal(mismatch.verdict, 'FAIL');
  const denied = await auditQuantumHub({ baseUrl: base, token: 'invalid-test-session' });
  assert.equal(denied.verdict, 'AUTH_REQUIRED');
  assert.equal(denied.routeInventory, null);
  const inventory = await auditQuantumHub({ baseUrl: base, token: admin });
  assert.equal(inventory.authenticated, true);
  assert.equal(inventory.verdict, 'FAIL');
  assert.equal(inventory.exitCode, 1);
  assert.equal(inventory.health.testFixture, true);
  assert.equal(inventory.providerInferenceVerified, false);
  assert.equal(inventory.routeInventory.schemaOk, true);
  assert.ok(inventory.routeInventory.routes.length > 0);
  for (const route of inventory.routeInventory.routes) {
    assert.deepEqual(Object.keys(route).sort(), ['configured', 'eligible', 'free', 'id']);
  }
  assert.equal(JSON.stringify(inventory).includes(admin), false);
  await assert.rejects(auditQuantumHub({ baseUrl: 'https://name:password@example.invalid/' }), /Hub base/);
  const session = await fetch(`${base}/api/auth/me`, { signal: AbortSignal.timeout(10_000) });
  assert.deepEqual(await session.json(), { open: false, user: null });
  const villaId = Number(db.prepare('INSERT INTO villas (name, idea, status, max_agents, autonomy, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
    .run('Isolated chat', 'Test real chat persistence', 'PLANNING', 8, 0, now(), now()).lastInsertRowid);
  const { insertAgent } = await import('../agents.mjs');
  const agentId = insertAgent(villaId, 'Test agent', 'ARCHITECT', null, 1);
  db.prepare('UPDATE routes SET enabled = 0').run();
  const postChat = (message, clientRequestId) => fetch(`${base}/api/villas/${villaId}/chat`, {
    method: 'POST', signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ agentId, message, clientRequestId })
  });
  const invalidChat = await postChat('   ');
  assert.equal(invalidChat.status, 400);
  assert.equal((await invalidChat.json()).code, 'INVALID_CHAT_MESSAGE');
  const malformedId = await postChat('Valid message', 'invalid');
  assert.equal(malformedId.status, 400);
  assert.equal((await malformedId.json()).code, 'INVALID_CHAT_REQUEST_ID');
  const requestId = 'c0d29eee-7a53-41ef-9c95-5eb24d8b63be';
  const content = 'Persist this real message without a model response';
  const attempts = await Promise.all([postChat(content, requestId), postChat(content, requestId)]);
  assert.ok(attempts.every(r => r.status === 503 || r.status === 409));
  const result = await postChat(content, requestId);
  assert.equal(result.status, 503);
  assert.deepEqual(await result.json(), {
    error: 'Nachricht gespeichert, aber keine Modellantwort erhalten.',
    code: 'LLM_UNAVAILABLE', messageStored: true, retryAfter: 15
  });
  const changedPayload = await postChat('Different message', requestId);
  assert.equal(changedPayload.status, 409);
  assert.equal((await changedPayload.json()).code, 'CHAT_REQUEST_CONFLICT');
  assert.deepEqual(db.prepare('SELECT role FROM messages WHERE villa_id = ? ORDER BY id').all(villaId).map(row => row.role), ['user']);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM villa_chat_turns WHERE villa_id = ?').get(villaId).n, 1);

});
