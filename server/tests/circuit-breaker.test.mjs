import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCircuitBreaker } from '../circuit-breaker.mjs';

const err = status => Object.assign(new Error(`status ${status}`), { status });

function make(opts) {
  let now = 1000;
  const cb = createCircuitBreaker({ clock: () => now, ...opts });
  return { cb, advance: ms => { now += ms; }, now: () => now };
}

test('CLOSED: erfolgreiche execute liefert Ergebnis', async () => {
  const { cb } = make({});
  assert.equal(cb.permits('p'), true);
  assert.equal(await cb.execute('p', async () => 'ok'), 'ok');
  assert.deepEqual(cb.snapshot('p'), { state: 'CLOSED', failures: 0, openedAt: 0, retryAt: 0 });
});

test('3 tripende Fehler (500) → OPEN, permits=false, execute wirft CIRCUIT_OPEN', async () => {
  const { cb } = make({});
  for (let i = 0; i < 3; i++) await assert.rejects(cb.execute('p', async () => { throw err(500); }), /status 500/);
  const snap = cb.snapshot('p');
  assert.equal(snap.state, 'OPEN');
  assert.equal(snap.failures, 3);
  assert.equal(cb.permits('p'), false);
  await assert.rejects(cb.execute('p', async () => 'never'), e => e.code === 'CIRCUIT_OPEN' && e.busy === true);
});

test('snapshot().retryAt = openAt + resetAfterMs', async () => {
  const { cb, now } = make({ resetAfterMs: 5000 });
  for (let i = 0; i < 3; i++) await assert.rejects(cb.execute('p', async () => { throw err(500); }));
  const snap = cb.snapshot('p');
  assert.equal(snap.openedAt, now());
  assert.equal(snap.retryAt, snap.openedAt + 5000);
});

test('clock += resetAfterMs → HALF_OPEN, erste permits=true, zweite=false', async () => {
  const { cb, advance } = make({ resetAfterMs: 5000 });
  for (let i = 0; i < 3; i++) await assert.rejects(cb.execute('p', async () => { throw err(500); }));
  advance(5000);
  assert.equal(cb.permits('p'), true);
  assert.equal(cb.snapshot('p').state, 'HALF_OPEN');
  assert.equal(cb.permits('p'), false);
});

test('HALF_OPEN: Erfolg via execute → CLOSED failures=0', async () => {
  const { cb, advance } = make({ resetAfterMs: 5000 });
  for (let i = 0; i < 3; i++) await assert.rejects(cb.execute('q', async () => { throw err(500); }));
  advance(5000);
  // execute() ruft intern permits() genau einmal — das ist die Probe.
  assert.equal(await cb.execute('q', async () => 'recovered'), 'recovered');
  assert.deepEqual(cb.snapshot('q'), { state: 'CLOSED', failures: 0, openedAt: 0, retryAt: 0 });
});

test('400-Fehler trippen nicht (bleibt CLOSED)', async () => {
  const { cb } = make({});
  for (let i = 0; i < 5; i++) await assert.rejects(cb.execute('p', async () => { throw err(400); }), /status 400/);
  assert.equal(cb.snapshot('p').state, 'CLOSED');
  assert.equal(cb.snapshot('p').failures, 0);
  assert.equal(cb.permits('p'), true);
});

test('reset(key) → wieder CLOSED; resetAll() löscht alle Keys', async () => {
  const { cb } = make({});
  for (let i = 0; i < 3; i++) await assert.rejects(cb.execute('p', async () => { throw err(500); }));
  assert.equal(cb.snapshot('p').state, 'OPEN');
  cb.reset('p');
  assert.deepEqual(cb.snapshot('p'), { state: 'CLOSED', failures: 0, openedAt: 0, retryAt: 0 });
  assert.equal(cb.permits('p'), true);
  for (let i = 0; i < 3; i++) await assert.rejects(cb.execute('q', async () => { throw err(500); }));
  cb.resetAll();
  assert.equal(cb.snapshot('q').state, 'CLOSED');
});
