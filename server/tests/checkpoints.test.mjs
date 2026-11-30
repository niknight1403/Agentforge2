// Sprint 8: checkpoints — Sequenz/Parent-Verkettung, Korruption, Limits.
import './_env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { db, now } = await import('../db.mjs');
const { saveCheckpoint, recoverCheckpoint } = await import('../checkpoints.mjs');

let seq = 0;
function freshTask() {
  const t = now() + (seq++);
  const villaId = Number(db.prepare(
    'INSERT INTO villas (name, idea, status, autonomy, created_at, updated_at) VALUES (?,?,?,?,?,?)'
  ).run(`Checkpoint-Villa-${seq}`, 'i', 'RUNNING', 1, t, t).lastInsertRowid);
  const taskId = Number(db.prepare(
    'INSERT INTO tasks (villa_id, title, description, status, priority, created_at, updated_at) VALUES (?,?,?,?,?,?,?)'
  ).run(villaId, 'Checkpoint-Task', 'd', 'PENDING', 5, t, t).lastInsertRowid);
  return { villaId, taskId, agentId: 1 };
}

test('(1) Zwei sequenzielle Checkpoints: Sequenz 1,2, Parent-Verkettung, recover gibt neuesten', () => {
  const { villaId, taskId, agentId } = freshTask();
  assert.equal(recoverCheckpoint(taskId, agentId), null, 'vor erstem Checkpoint: null');

  const cp1 = saveCheckpoint({ taskId, agentId, state: { step: 1, note: 'first' }, createdAt: 1000 });
  const cp2 = saveCheckpoint({ taskId, agentId, state: { step: 2, note: 'second' }, createdAt: 2000 });

  assert.equal(cp1.sequence, 1);
  assert.equal(cp1.parentId, null);
  assert.equal(cp1.villaId, villaId, 'villa_id wird aus tasks gelesen');
  assert.equal(cp2.sequence, 2);
  assert.equal(cp2.parentId, cp1.checkpointId, 'Parent verweist auf Vorgaenger');
  assert.notEqual(cp2.checkpointId, cp1.checkpointId);
  assert.equal(cp2.villaId, villaId);

  const latest = recoverCheckpoint(taskId, agentId);
  assert.equal(latest.sequence, 2, 'recover gibt den neuesten Checkpoint zurueck');
  assert.equal(latest.checkpointId, cp2.checkpointId);
  assert.equal(latest.parentId, cp1.checkpointId);
  assert.deepEqual(latest.state, { step: 2, note: 'second' });
  assert.equal(latest.createdAt, 2000);
});

test('(2) Korrumpierte Zeile (state_json direkt per SQL geaendert) -> recover gibt null', () => {
  const { taskId, agentId } = freshTask();
  saveCheckpoint({ taskId, agentId, state: { step: 1 }, createdAt: 1000 });
  saveCheckpoint({ taskId, agentId, state: { step: 2 }, createdAt: 2000 });
  assert.notEqual(recoverCheckpoint(taskId, agentId), null, 'vor Korruption gueltig');

  // Gueltiges JSON, aber Hash passt nicht mehr zur referenzierten Kette.
  db.prepare('UPDATE agent_checkpoints SET state_json=? WHERE task_id=? AND agent_id=? AND sequence=1')
    .run('{"step":999}', taskId, agentId);

  assert.equal(recoverCheckpoint(taskId, agentId), null, 'Hash-Mismatch -> null statt Daten');
});

test('(3) Verbotenes Feld im State (FORBIDDEN-Regex) -> save wirft', () => {
  const { taskId, agentId } = freshTask();
  assert.throws(
    () => saveCheckpoint({ taskId, agentId, state: { token: 'x' }, createdAt: 1000 }),
    /cannot persist sensitive field: token/
  );
  assert.throws(
    () => saveCheckpoint({ taskId, agentId, state: { nested: { password: 'x' } }, createdAt: 1000 }),
    /cannot persist sensitive field: password/,
    'auch verschachtelte verbotene Felder werden erkannt'
  );
  assert.equal(recoverCheckpoint(taskId, agentId), null, 'abgewiesene Saves persistieren nichts');
});

test('(4) Nesting >16 -> Fehler', () => {
  const { taskId, agentId } = freshTask();
  let deep = {}; let cur = deep;
  for (let i = 0; i < 25; i++) { cur.level = {}; cur = cur.level; }
  cur.value = 1;
  assert.throws(
    () => saveCheckpoint({ taskId, agentId, state: deep, createdAt: 1000 }),
    /nesting is too deep/
  );
});

test('(5) State >64KiB -> Fehler', () => {
  const { taskId, agentId } = freshTask();
  assert.throws(
    () => saveCheckpoint({ taskId, agentId, state: { payload: 'x'.repeat(70 * 1024) }, createdAt: 1000 }),
    /exceeds 64 KiB/
  );
});

test('(6) Ungueltige taskId/agentId -> Fehler', () => {
  const { taskId, agentId } = freshTask();
  for (const bad of [0, -1, 1.5, NaN, '1', null, undefined]) {
    assert.throws(
      () => saveCheckpoint({ taskId: bad, agentId, state: { step: 1 }, createdAt: 1000 }),
      /Valid taskId and agentId are required/,
      `taskId=${String(bad)}`
    );
    assert.throws(
      () => saveCheckpoint({ taskId, agentId: bad, state: { step: 1 }, createdAt: 1000 }),
      /Valid taskId and agentId are required/,
      `agentId=${String(bad)}`
    );
  }
});
