import './_env.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { db } from '../db.mjs';
import { createUser } from '../auth.mjs';
import '../deepagent.mjs';
import { listVillas, parseVillaPage } from '../villa-list.mjs';

const params = raw => new URLSearchParams(raw);
const makeVilla = (name, createdAt, status = 'CREATED') => Number(db.prepare(
  'INSERT INTO villas (name,idea,created_at,updated_at,status) VALUES (?,?,?,?,?)'
).run(name, name, createdAt, createdAt, status).lastInsertRowid);
const task = (villa, status, title, changed, duration = 0) => db.prepare(
  'INSERT INTO tasks (villa_id,status,title,created_at,updated_at,duration_ms) VALUES (?,?,?,?,?,?)'
).run(villa, status, title, changed, changed, duration);

test('validates explicit page size and canonical safe-integer cursor, preserving the unpaged default', () => {
  assert.equal(parseVillaPage(params('other=123')), null);
  assert.deepEqual(parseVillaPage(params('limit=100')), { limit: 100, cursor: null });
  assert.deepEqual(parseVillaPage(params('cursor=0.1')), { limit: 25, cursor: { createdAt: 0, id: 1 } });
  for (const raw of [
    'limit=', 'limit=0', 'limit=101', 'limit=-1', 'limit=01', 'limit=1.5', 'limit=1e2', 'limit=2&limit=1',
    'cursor=', 'cursor=1', 'cursor=1.0', 'cursor=01.1', 'cursor=1.01', 'cursor=1.1&cursor=1.1',
    'cursor=9007199254740992.1', 'cursor=1.9007199254740992', 'limit=1&offset=0'
  ]) {
    assert.equal(parseVillaPage(params(raw)), false, raw);
  }
});

test('scopes before pagination, aggregates legacy metrics and uses stable timestamp ties', () => {
  const oldest = makeVilla('public old', 1);
  const own = makeVilla('private own', 2);
  const hidden = makeVilla('private other', 2);
  const newest = makeVilla('public new', 2);
  const archived = makeVilla('archived', 3, 'ARCHIVED');
  const owner = db.prepare('INSERT INTO deep_villa_owners (villa_id,owner_user_id,created_at) VALUES (?,?,?)');
  const currentUser = createUser({ email: 'list-owner@example.invalid', password: 'unit-test-only' }).id;
  const otherUser = createUser({ email: 'list-other@example.invalid', password: 'unit-test-only' }).id;
  owner.run(own, currentUser, 2);
  owner.run(hidden, otherUser, 2);
  for (let n = 0; n < 2; n++) db.prepare(
    'INSERT INTO agents (villa_id,name,created_at,last_active_at) VALUES (?,?,1,1)'
  ).run(own, `Agent ${n}`);

  for (let n = 1; n <= 22; n++) task(own, 'DONE', `sample ${n}`, 10, 60_000 * n);
  task(own, 'DONE', 'too long', 11, 1_800_001);
  task(own, 'DONE', 'zero', 12);
  for (let n = 1; n <= 4; n++) task(own, 'RUNNING', `${n}${'x'.repeat(65)}`, 15);
  task(own, 'PENDING', 'pending', 16);
  task(own, 'READY', 'ready', 17);
  task(own, 'FAILED', 'failed', 18);
  task(own, 'BLOCKED', 'blocked', 19);
  task(own, 'CANCELLED', 'cancelled', 20);
  task(hidden, 'RUNNING', 'not included on a visible Villa', 30);
  const retry = { reason: 'transient' };
  const makeOptions = overrides => ({
    ownerId: currentUser, scheduler: { queue: [oldest], retrying: [own], retryDetails: { [own]: retry } },
    isRunning: id => id === own, concurrency: 2, ...overrides
  });
  const result = listVillas(makeOptions());
  assert.equal(result.nextCursor, null);
  assert.deepEqual(result.items.map(x => x.id), [newest, own, oldest]);
  const { tasks_total, tasks_done, tasks_failed, agents_count, runningTasks, openCount,
    etaMin, etaCapped, sampleCount, executing, queued } = result.items[1];
  assert.deepEqual({ tasks_total, tasks_done, tasks_failed, agents_count, runningTasks, openCount,
    etaMin, etaCapped, sampleCount, executing, queued },
  { tasks_total: 33, tasks_done: 24, tasks_failed: 2, agents_count: 2,
    runningTasks: [1, 2, 3].map(n => `${n}${'x'.repeat(59)}`), openCount: 6,
    etaMin: 38, etaCapped: false, sampleCount: 20, executing: 1, queued: 1 });
  assert.equal(result.items[1].retry, retry);
  assert.equal(result.items[0].tasks_total, 0);
  assert.equal(result.items[0].etaMin, 0);
  assert.equal(result.items[0].retry, null);
  assert.equal(result.items[2].queued, 1);
  assert.ok(result.items.every(x => !('_running' in x) && !('_durations' in x)));
  assert.deepEqual(listVillas(makeOptions({ includeAll: true })).items.map(x => x.id), [newest, hidden, own, oldest]);
  assert.ok(result.items.every(x => x.id !== archived));

  const first = listVillas(makeOptions({ page: parseVillaPage(params('limit=1')) }));
  assert.deepEqual(first.items, result.items.slice(0, 1));
  assert.equal(first.nextCursor, `2.${newest}`);
  const second = listVillas(makeOptions({ page: parseVillaPage(params(`limit=1&cursor=${first.nextCursor}`)) }));
  assert.deepEqual(second.items, result.items.slice(1, 2));
  assert.equal(second.nextCursor, `2.${own}`);
  const last = listVillas(makeOptions({ page: parseVillaPage(params(`cursor=${second.nextCursor}`)) }));
  assert.deepEqual(last.items, result.items.slice(2));
  assert.equal(last.nextCursor, null);
});
