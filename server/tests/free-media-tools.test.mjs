import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';

// MEDIA_ROOT in free-media-tools.mjs is a module-level const read once from
// VF_MEDIA_DIR at import time, so the env must be set BEFORE the dynamic
// import below (same pattern as generation-worker.test.mjs).
const MEDIA_DIR = mkdtempSync(join(tmpdir(), 'vf-free-media-'));
process.env.VF_MEDIA_DIR = MEDIA_DIR;

const { safePath, verifyArtifact, FREE_MEDIA_TOOLS, mediaRoot } = await import('../free-media-tools.mjs');

const ROOT = mediaRoot();

function assertThrowsMessage(fn, expected) {
  assert.throws(fn, (error) => error instanceof Error && error.message === expected);
}

// --- safePath ----------------------------------------------------------------

test('safePath: leerer Pfad -> PFAD_FEHLT', () => {
  assertThrowsMessage(() => safePath(''), 'PFAD_FEHLT');
  assertThrowsMessage(() => safePath('   '), 'PFAD_FEHLT');
  assertThrowsMessage(() => safePath(null), 'PFAD_FEHLT');
  assertThrowsMessage(() => safePath(undefined), 'PFAD_FEHLT');
});

test('safePath: ausserhalb (../escape) -> PFAD_AUSSERHALB_MEDIENVERZEICHNIS', () => {
  assertThrowsMessage(() => safePath('../escape'), 'PFAD_AUSSERHALB_MEDIENVERZEICHNIS');
  assertThrowsMessage(() => safePath('../../escape/x.png'), 'PFAD_AUSSERHALB_MEDIENVERZEICHNIS');
});

test('safePath: Prefix-Falle <root>-evil/x.png -> PFAD_AUSSERHALB_MEDIENVERZEICHNIS', () => {
  const evil = `${ROOT}-evil${sep}x.png`;
  assertThrowsMessage(() => safePath(evil), 'PFAD_AUSSERHALB_MEDIENVERZEICHNIS');
});

test('safePath: normaler relativer Pfad -> innerhalb von MEDIA_ROOT', () => {
  const result = safePath('subdir/x.png');
  assert.equal(result, join(ROOT, 'subdir', 'x.png'));
  assert.ok(result === ROOT || result.startsWith(ROOT + sep));
});

test('safePath: mustExist mit fehlender Datei -> DATEI_FEHLT', () => {
  assert.throws(
    () => safePath('fehlt.png', { mustExist: true }),
    (error) => error instanceof Error && error.message.startsWith('DATEI_FEHLT:'),
  );
});

// --- verifyArtifact ----------------------------------------------------------

test('verifyArtifact: fehlende Datei -> {ok:false,reason:datei_fehlt}', async () => {
  const result = await verifyArtifact(join(ROOT, 'gibt-es-nicht.bin'));
  assert.deepEqual(result, { ok: false, reason: 'datei_fehlt' });
});

test('verifyArtifact: zu kleine Datei (<1024) -> zu_klein', async () => {
  const file = join(ROOT, 'klein.bin');
  writeFileSync(file, Buffer.alloc(100));
  const result = await verifyArtifact(file);
  assert.equal(result.ok, false);
  assert.ok(String(result.reason).startsWith('zu_klein'));
});

test('verifyArtifact: Datei >=1024 ohne probe -> {ok:true}', async () => {
  const file = join(ROOT, 'gross.bin');
  writeFileSync(file, Buffer.alloc(2048));
  const result = await verifyArtifact(file);
  assert.equal(result.ok, true);
  assert.equal(result.bytes, 2048);
});

// --- FREE_MEDIA_TOOLS --------------------------------------------------------

test('FREE_MEDIA_TOOLS: alle Eintraege haben id/kind/bin/args/purpose, ids eindeutig', () => {
  assert.ok(Array.isArray(FREE_MEDIA_TOOLS));
  assert.ok(FREE_MEDIA_TOOLS.length > 0);
  for (const tool of FREE_MEDIA_TOOLS) {
    assert.ok(typeof tool.id === 'string' && tool.id.length > 0, 'id fehlt');
    assert.ok(typeof tool.kind === 'string' && tool.kind.length > 0, 'kind fehlt');
    assert.ok(typeof tool.bin === 'string' && tool.bin.length > 0, 'bin fehlt');
    assert.ok(Array.isArray(tool.args), 'args kein Array');
    assert.ok(typeof tool.purpose === 'string' && tool.purpose.length > 0, 'purpose fehlt');
  }
  const ids = FREE_MEDIA_TOOLS.map((tool) => tool.id);
  assert.equal(new Set(ids).size, ids.length, 'ids nicht eindeutig');
});
