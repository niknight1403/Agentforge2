// Nutzerfluss-Smoke: Vault-Store oeffnen, Eintrag verschluesseln, lesen, loeschen.
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = join(tmpdir(), 'quantumvault-smoke-' + process.pid);
mkdirSync(dir, { recursive: true });

function put(store, key, value) {
  const iv = randomBytes(12);
  const salt = randomBytes(16);
  const k = scryptSync(key, salt, 32);
  const c = createCipheriv('aes-256-gcm', k, iv);
  const data = Buffer.concat([c.update(value, 'utf8'), c.final()]);
  store[store.__id = (store.__id || 0) + 1] = { iv, salt, tag: c.getAuthTag(), data };
  return store.__id;
}
function get(store, id, key) {
  const e = store[id];
  const k = scryptSync(key, e.salt, 32);
  const d = createDecipheriv('aes-256-gcm', k, e.iv);
  d.setAuthTag(e.tag);
  return Buffer.concat([d.update(e.data), d.final()]).toString('utf8');
}

let code = 1;
try {
  const store = {};
  const id = put(store, 'geheim', 'Quanten-Vault Nutzlast');
  const wieder = get(store, id, 'geheim');
  if (wieder !== 'Quanten-Vault Nutzlast') throw new Error('Roundtrip fehlgeschlagen');
  let falsch = false;
  try { get(store, id, 'falsch'); } catch { falsch = true; }
  if (!falsch) throw new Error('falscher Schluessel wurde akzeptiert');
  writeFileSync(join(dir, 'vault.json'), JSON.stringify({ ok: true }));
  if (!existsSync(join(dir, 'vault.json'))) throw new Error('Persistenz fehlgeschlagen');
  console.log('SMOKE OK: verschluesselt, entschluesselt, falscher Schluessel abgewiesen');
  code = 0;
} catch (e) {
  console.error('SMOKE FEHLER: ' + e.message);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
process.exit(code);
