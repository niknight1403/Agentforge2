// Sprint 7: duplicates — normalize/villaKey/duplicateGroups/archiveDuplicates/restoreVilla.
import './_env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { db, now } = await import('../db.mjs');
const { normalize, villaKey, duplicateGroups, archiveDuplicates, restoreVilla } = await import('../duplicates.mjs');

let seq = 0;
function villa(name, idea, sourcePath = '', { status = 'RUNNING', autonomy = 1 } = {}) {
  const t = now() + (seq++);
  return Number(db.prepare(
    `INSERT INTO villas (name, idea, status, autonomy, source_path, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?)`
  ).run(name, idea, status, autonomy, sourcePath, t, t).lastInsertRowid);
}
function addTasks(villaId, done, open = 0) {
  const t = now();
  const add = (status, n) => {
    for (let i = 0; i < n; i++) {
      db.prepare('INSERT INTO tasks (villa_id, title, description, status, priority, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
        .run(villaId, 't', 'd', status, 5, t, t);
    }
  };
  add('DONE', done); add('PENDING', open);
}
function villaRow(id) { return db.prepare('SELECT * FROM villas WHERE id=?').get(id); }

test('normalize: NFKC, trim, whitespace kollabiert, de-DE lowercase', () => {
  assert.equal(normalize('  Hello \t\n  WORLD  '), 'hello world');
  assert.equal(normalize('ＡＢＣ ｆｉ'), 'abc fi', 'NFKC: Fullwidth');
  assert.equal(normalize('ﬁle'), 'file', 'NFKC: Ligatur ﬁ -> fi');
  assert.equal(normalize('  ÄÖÜ  Test '), 'äöü test', 'de-DE lowercase');
  assert.equal(normalize('a\u00a0b'), 'a b', 'NBSP wird zu Leerzeichen kollabiert');
  assert.equal(normalize(null), '');
  assert.equal(normalize(undefined), '');
  assert.equal(normalize(''), '');
  assert.equal(normalize('   '), '');
});

test('villaKey: name+idea+source_path, trailing slash entfernt, normalisiert', () => {
  assert.equal(
    villaKey({ name: ' Mein Projekt ', idea: 'IDEA X', source_path: '/repo/ziel/' }),
    villaKey({ name: 'mein projekt', idea: 'idea x', source_path: '/repo/ziel' }),
  );
  assert.equal(
    villaKey({ name: 'A', idea: 'B', sourcePath: '/x/' }),
    villaKey({ name: 'a', idea: 'b', source_path: '/x' }),
    'sourcePath-Fallback',
  );
  assert.notEqual(
    villaKey({ name: 'A', idea: 'B', source_path: '/x' }),
    villaKey({ name: 'A', idea: 'B', source_path: '/y' }),
    'anderer source_path -> anderer Key',
  );
  assert.notEqual(
    villaKey({ name: 'A', idea: 'B' }),
    villaKey({ name: 'A', idea: 'C' }),
    'andere idea -> anderer Key',
  );
});
