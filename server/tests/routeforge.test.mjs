import './_env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { db } = await import('../db.mjs');
const { routeforgeTick, routeforgeStatus, _resetRouteForgeForTests } = await import('../routeforge.mjs');

// routes-Schema exakt nach server/db.mjs — db.mjs legt die Tabelle bereits
// an; das IF NOT EXISTS macht den Test robust, falls die Test-DB frisch ist.
db.exec(`
CREATE TABLE IF NOT EXISTS routes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  provider TEXT NOT NULL,
  base_url TEXT NOT NULL,
  model TEXT NOT NULL,
  key_env TEXT NOT NULL DEFAULT '',
  is_free INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 10,
  weight INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'NEW',
  ok INTEGER NOT NULL DEFAULT 0,
  fail INTEGER NOT NULL DEFAULT 0,
  last_used INTEGER NOT NULL DEFAULT 0
);
`);

function seedRoute(name, { priority = 10, ok = 5, fail = 2 } = {}) {
  const info = db.prepare(
    `INSERT INTO routes (name, provider, base_url, model, enabled, priority, status, ok, fail)
     VALUES (?, 'test-provider', 'https://example.invalid', 'test-model', 1, ?, 'NEW', ?, ?)`
  ).run(name, priority, ok, fail);
  return Number(info.lastInsertRowid);
}

function getRoute(id) {
  return db.prepare('SELECT id, name, priority, ok, fail, enabled, status FROM routes WHERE id = ?').get(id);
}

function bump(id, { ok = 0, fail = 0 } = {}) {
  db.prepare('UPDATE routes SET ok = ok + ?, fail = fail + ? WHERE id = ?').run(ok, fail, id);
}

// Jede Route startet mit leerem In-Memory-Cache; die DB (routeforge_state)
// bleibt bestehen, was fuer eine frische Route keinen Effekt hat.
function freshTick(routeId) {
  _resetRouteForgeForTests();
  // Tick 1: Baseline (= aktuelle Priority) + last_ok/last_fail setzen, kein Wechsel.
  const first = routeforgeTick();
  assert.equal(getRoute(routeId).priority, 10);
  assert.equal(first.actions.some((a) => a.route === routeId), false);
}

test('(a) Demote: fail+3 ohne ok -> P 10 -> 12', () => {
  const id = seedRoute('rf-demote');

  freshTick(id);

  bump(id, { fail: 3 });
  const res = routeforgeTick();

  assert.equal(getRoute(id).priority, 12);
  assert.deepEqual(
    res.actions.filter((a) => a.route === id),
    [{ route: id, name: 'rf-demote', op: 'demote', from: 10, to: 12 }],
  );
});

test('(b) Promote: nach Demote ok+1 -> P 12 -> 11 (eine Stufe Richtung Baseline)', () => {
  const id = seedRoute('rf-promote');

  freshTick(id);
  bump(id, { fail: 3 });
  routeforgeTick();
  assert.equal(getRoute(id).priority, 12);

  bump(id, { ok: 1 });
  const res = routeforgeTick();

  assert.equal(getRoute(id).priority, 11);
  assert.deepEqual(
    res.actions.filter((a) => a.route === id),
    [{ route: id, name: 'rf-promote', op: 'promote', from: 12, to: 11 }],
  );
});

test('(c) Kein Flattern: ok+1 UND fail+1 gleichzeitig -> keine Aenderung', () => {
  const id = seedRoute('rf-no-flap');

  freshTick(id);

  bump(id, { ok: 1, fail: 1 });
  const res = routeforgeTick();

  assert.equal(getRoute(id).priority, 10);
  assert.equal(res.actions.some((a) => a.route === id), false);
});

test('(d) Neustart-Ueberleben: Baseline bleibt persistiert, Heilung laeuft weiter', () => {
  const id = seedRoute('rf-restart');

  freshTick(id);
  bump(id, { fail: 3 });
  routeforgeTick();
  assert.equal(getRoute(id).priority, 12);

  // Nur Maps leeren (Simulated Neustart); routeforge_state in der DB bleibt.
  _resetRouteForgeForTests();

  bump(id, { ok: 1 });
  const res = routeforgeTick();

  // P sinkt um 1 Richtung persistierte Baseline (10) — nicht auf das
  // aktuelle P=12 als neue Baseline zurueckgesetzt.
  assert.equal(getRoute(id).priority, 11);
  assert.deepEqual(
    res.actions.filter((a) => a.route === id),
    [{ route: id, name: 'rf-restart', op: 'promote', from: 12, to: 11 }],
  );

  const persisted = db.prepare(
    'SELECT baseline, last_ok, last_fail FROM routeforge_state WHERE route_id = ?',
  ).get(id);
  assert.equal(Number(persisted.baseline), 10);
  assert.equal(Number(routeforgeStatus().baselines[id]), 10);
});
