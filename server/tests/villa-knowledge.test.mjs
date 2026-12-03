// Sprint 7: villa-knowledge — verifizierter, schreibgeschuetzter Erfahrungs-Feed.
import './_env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { db, now } = await import('../db.mjs');
const { sharedVillaLessons, villaLessonsContext } = await import('../villa-knowledge.mjs');

let seq = 0;
function villa(name) {
  const t = now() + (seq++);
  return Number(db.prepare(
    'INSERT INTO villas (name, idea, status, autonomy, created_at, updated_at) VALUES (?,?,?,?,?,?)'
  ).run(name, `idea-${name}`, 'RUNNING', 1, t, t).lastInsertRowid);
}
function ensureUltraTables() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ultra_state (
      villa_id INTEGER PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      cycle INTEGER NOT NULL DEFAULT 0,
      quality_score INTEGER NOT NULL DEFAULT 0,
      last_decision TEXT NOT NULL DEFAULT '',
      last_error TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ultra_lessons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      villa_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      content TEXT NOT NULL,
      score INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ultra_lessons_villa ON ultra_lessons(villa_id, created_at);
  `);
}
function setQuality(villaId, quality) {
  db.prepare(`INSERT INTO ultra_state(villa_id,enabled,cycle,quality_score,last_decision,last_error,updated_at)
    VALUES (?,?,0,?,'','',?)
    ON CONFLICT(villa_id) DO UPDATE SET quality_score=excluded.quality_score, updated_at=excluded.updated_at`)
    .run(villaId, 1, quality, now());
}
function addLesson(villaId, { kind = 'LESSON', content = 'x'.repeat(30), score = 90 } = {}) {
  const t = now() + (++seq) * 10;
  db.prepare('INSERT INTO ultra_lessons(villa_id,kind,content,score,created_at) VALUES (?,?,?,?,?)')
    .run(villaId, kind, content, score, t);
}

test('sharedVillaLessons gibt [] und Context "" zurueck, wenn ultra-Tabellen fehlen', () => {
  assert.deepEqual(sharedVillaLessons(), []);
  assert.deepEqual(sharedVillaLessons({ excludeVillaId: 99999, limit: 3 }), []);
  assert.equal(villaLessonsContext(), '');
});

test('mit Tabellen aber ohne Lessons: [] bzw. ""', () => {
  ensureUltraTables();
  assert.deepEqual(sharedVillaLessons(), []);
  assert.equal(villaLessonsContext(), '');
});

test('experience sharing requires a matching recorded owner', () => {
  ensureUltraTables();
  db.exec('CREATE TABLE IF NOT EXISTS deep_villa_owners (villa_id INTEGER PRIMARY KEY, owner_user_id INTEGER, created_at INTEGER NOT NULL)');
  const target=villa('Target'), sameVilla=villa('Same Owner'), other=villa('Other Owner'), unowned=villa('Unowned');
  const owner=db.prepare('INSERT INTO deep_villa_owners(villa_id,owner_user_id,created_at) VALUES (?,?,?)');
  owner.run(target,11,now()); owner.run(sameVilla,11,now()); owner.run(other,22,now()); owner.run(unowned,null,now());
  for(const id of [target,sameVilla,other,unowned]) {setQuality(id,90); addLesson(id);}
  const sources=options=>sharedVillaLessons(options).map(row=>row.sourceVillaId);
  assert.deepEqual(sources({excludeVillaId:target}),[sameVilla]);
  assert.deepEqual(sources({ownerUserId:22}),[other]);
  assert.deepEqual(sources({excludeVillaId:unowned}),[]);
  assert.deepEqual(sources({}),[]);
});
