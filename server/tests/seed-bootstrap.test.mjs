// Seed-Bootstrap-Tests fuer ensureSuperadmin (server/seed.mjs).
// DB ist durch ./_env.mjs isoliert (eigene Test-DB pro Prozess).
import './_env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { db } = await import('../db.mjs');
const { ensureSuperadmin } = await import('../seed.mjs');

function snapshotEnv() {
  return {
    email: process.env.VF_ADMIN_EMAIL,
    password: process.env.VF_ADMIN_PASSWORD,
    nodeEnv: process.env.NODE_ENV,
  };
}

function restoreEnv(saved) {
  if (saved.email === undefined) delete process.env.VF_ADMIN_EMAIL;
  else process.env.VF_ADMIN_EMAIL = saved.email;
  if (saved.password === undefined) delete process.env.VF_ADMIN_PASSWORD;
  else process.env.VF_ADMIN_PASSWORD = saved.password;
  if (saved.nodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = saved.nodeEnv;
}

function clearAdminEnv() {
  delete process.env.VF_ADMIN_EMAIL;
  delete process.env.VF_ADMIN_PASSWORD;
}

function userCount() {
  return db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
}

function clearUsers() {
  db.prepare('DELETE FROM users').run();
}

test('(1) keine Env + leere users + NODE_ENV!=production -> null, kein User', () => {
  const saved = snapshotEnv();
  clearUsers();
  try {
    clearAdminEnv();
    process.env.NODE_ENV = 'development';
    assert.equal(userCount(), 0);
    assert.equal(ensureSuperadmin(), null);
    assert.equal(userCount(), 0);
  } finally {
    restoreEnv(saved);
  }
});

test('(2) keine Env + NODE_ENV=production + keine Users -> wirft', () => {
  const saved = snapshotEnv();
  clearUsers();
  try {
    clearAdminEnv();
    process.env.NODE_ENV = 'production';
    assert.equal(userCount(), 0);
    assert.throws(
      () => ensureSuperadmin(),
      /Production-Start ohne Nutzer blockiert: VF_ADMIN_EMAIL und VF_ADMIN_PASSWORD muessen/,
    );
    assert.equal(userCount(), 0);
  } finally {
    restoreEnv(saved);
  }
});

test('(3) Email gesetzt aber ungueltig -> wirft NICHT, gibt null (aktuelles Verhalten, seed.mjs Zeile 18-35)', () => {
  const saved = snapshotEnv();
  clearUsers();
  try {
    process.env.VF_ADMIN_EMAIL = 'keine-email';
    process.env.VF_ADMIN_PASSWORD = 'ein-super-geheimes-passwort';
    assert.doesNotThrow(() => {
      assert.equal(ensureSuperadmin(), null);
    });
    assert.equal(userCount(), 0);
  } finally {
    restoreEnv(saved);
  }
});

test('(4) Passwort kuerzer als 12 Zeichen -> wirft NICHT, gibt null (aktuelles Verhalten, seed.mjs Zeile 18-35)', () => {
  const saved = snapshotEnv();
  clearUsers();
  try {
    process.env.VF_ADMIN_EMAIL = 'admin@example.com';
    process.env.VF_ADMIN_PASSWORD = 'zu-kurz';
    assert.doesNotThrow(() => {
      assert.equal(ensureSuperadmin(), null);
    });
    assert.equal(userCount(), 0);
  } finally {
    restoreEnv(saved);
  }
});

test('(5) valide Env -> SUPERADMIN angelegt, zweiter Aufruf aendert pwhash nicht', () => {
  const saved = snapshotEnv();
  clearUsers();
  try {
    process.env.VF_ADMIN_EMAIL = 'admin@example.com';
    process.env.VF_ADMIN_PASSWORD = 'ein-super-geheimes-passwort';
    const admin = ensureSuperadmin();
    assert.ok(admin, 'ersten Aufruf gibt User zurueck');
    assert.equal(admin.email, 'admin@example.com');
    assert.equal(admin.role, 'SUPERADMIN');
    assert.ok(admin.pwhash, 'pwhash gesetzt');
    assert.equal(userCount(), 1);

    const firstHash = admin.pwhash;

    // Zweiter Aufruf mit anderem gueltigem Passwort: bestehendes
    // Passwort darf nie ersetzt werden (pwhash bleibt identisch).
    process.env.VF_ADMIN_PASSWORD = 'ein-anderes-geheimes-passwort';
    const again = ensureSuperadmin();
    assert.ok(again);
    assert.equal(again.id, admin.id);
    assert.equal(again.role, 'SUPERADMIN');
    assert.equal(again.pwhash, firstHash);
    assert.equal(userCount(), 1);
  } finally {
    restoreEnv(saved);
  }
});

test('production rejects invalid bootstrap on an empty database but preserves existing access', () => {
  const saved = snapshotEnv();
  clearUsers();
  try {
    process.env.NODE_ENV = 'production';
    process.env.VF_ADMIN_EMAIL = 'invalid';
    process.env.VF_ADMIN_PASSWORD = 'valid-test-password';
    assert.throws(ensureSuperadmin, /Production-Start ohne Nutzer blockiert/);
    process.env.VF_ADMIN_EMAIL = 'admin@example.com';
    process.env.VF_ADMIN_PASSWORD = 'short';
    assert.throws(ensureSuperadmin, /Production-Start ohne Nutzer blockiert/);
    assert.equal(userCount(), 0);
    process.env.VF_ADMIN_PASSWORD = 'valid-test-password';
    const admin = ensureSuperadmin();
    process.env.VF_ADMIN_PASSWORD = 'short';
    assert.equal(ensureSuperadmin(), null);
    assert.equal(db.prepare('SELECT pwhash FROM users WHERE id=?').get(admin.id).pwhash, admin.pwhash);
  } finally {
    restoreEnv(saved);
    clearUsers();
  }
});
