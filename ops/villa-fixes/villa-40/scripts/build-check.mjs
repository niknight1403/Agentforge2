// Struktur- und Syntaxpruefung fuer QuantumVault (ohne cargo/npm-Abhaengigkeiten).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const must = ['Cargo.toml', 'src', 'tests'];
const optional = ['frontend', 'gateway', 'crypto_core'];
let fails = 0;
const ok = (m) => console.log('  ok   ' + m);
const bad = (m) => { fails += 1; console.log('  FEHLT ' + m); };

for (const p of must) existsSync(p) ? ok(p) : bad(p);

if (existsSync('Cargo.toml')) {
  const toml = readFileSync('Cargo.toml', 'utf8');
  if (/\[package\]/.test(toml)) ok('Cargo.toml enthaelt [package]'); else bad('Cargo.toml [package]');
  const name = (toml.match(/name\s*=\s*"([^"]+)"/) || [])[1];
  name ? ok('Crate-Name: ' + name) : bad('Crate-Name in Cargo.toml');
}

for (const d of optional) {
  if (!existsSync(d)) continue;
  const entries = readdirSync(d, { withFileTypes: true });
  ok(`${d}/ hat ${entries.length} Eintraege`);
}

for (const f of ['index.js', 'scripts/smoke.mjs']) {
  if (!existsSync(f)) continue;
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); ok('Syntax ' + f); }
  catch { bad('Syntax ' + f); }
}

console.log(fails ? `BUILD FEHLER: ${fails}` : 'BUILD OK');
process.exit(fails ? 1 : 0);
