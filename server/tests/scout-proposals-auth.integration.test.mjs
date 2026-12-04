import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { db, now } from '../db.mjs';
import { createUser, createSession } from '../auth.mjs';

test('global Scout inbox is admin-only and decisions preserve real HTTP state', async (t) => {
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
});
