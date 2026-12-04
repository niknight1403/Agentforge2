#!/usr/bin/env node
/** Inspektion Villa 53: listet Projektdateien auf und gibt Inhalt (gekürzt) aus. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { db } from '../server/db.mjs';

const log = (...a) => console.error('[inspect-villa53]', ...a);

function parseEnv() {
  const raw = process.env.VF_VERIFY_VILLA_ID;
  if (raw === undefined || String(raw).trim() === '') return { error: 'VF_VERIFY_VILLA_ID fehlt' };
  const t = String(raw).trim();
  if (!/^\d+$/.test(t)) return { error: 'VF_VERIFY_VILLA_ID ungueltig' };
  return { villaId: Number(t) };
}

function walk(dir, depth = 0, maxDepth = 6) {
  const out = [];
  if (depth > maxDepth) return out;
  try {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) out.push(...walk(p, depth + 1, maxDepth));
      else if (e.isFile()) {
        try {
          const st = statSync(p);
          if (st.size > 200_000) continue; // große Dateien skippen
          out.push(p);
        } catch { /* skip */ }
      }
    }
  } catch { /* skip */ }
  return out;
}

function sanitize(content) {
  return String(content)
    .replace(/\u001b\[[0-9;]*m/g, '') // ANSI
    .replace(/[^\x09\x0A\x0D\x20-\x7E\x80-\uFFFF]/g, '') // Steuerzeichen
    .split('\n')
    .filter(l => !/^[A-Z_]+=/i.test(l)) // Env-Zeilen entfernen
    .join('\n');
}

async function main() {
  const env = parseEnv();
  if (env.error) { log('ERROR: ' + env.error); process.exitCode = 2; return; }
  const { projectDirectory } = await import('../server/project-verification.mjs');
  const root = projectDirectory(env.villaId);
  if (!root) { log('ERROR: Projektverzeichnis nicht gefunden'); process.exitCode = 2; return; }
  log('projectRoot: ' + root);
  const files = walk(root);
  const result = { villaId: env.villaId, projectRoot: root, files: [] };
  for (const f of files.slice(0, 60)) {
    try {
      const content = sanitize(readFileSync(f, 'utf8'));
      result.files.push({ path: f.slice(root.length + 1), lines: content.split('\n').length, content: content.slice(0, 3000) });
    } catch { result.files.push({ path: f.slice(root.length + 1), lines: 0, content: '<nicht lesbar>' }); }
  }
  log('files: ' + files.length);
  console.log(JSON.stringify(result));
  process.exitCode = 0;
}
main().catch(e => { log('ERROR: ' + String(e?.message || e)); process.exitCode = 2; });