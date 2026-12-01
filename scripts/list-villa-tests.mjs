#!/usr/bin/env node
// list-villa-tests.mjs — Testdateien eines Villa-Projekts auflisten.
// VF_VERIFY_VILLA_ID (Pflicht, ganzzahlig) -> projectDirectory(id) -> Testdateien.
// Genau eine JSON-Zeile auf stdout; Fortschritt auf stderr; Exit 2 bei Fehlern.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const fail = (msg) => { console.error(`[list-villa-tests] Fehler: ${msg}`); process.exit(2); };
const info = (msg) => console.error(`[list-villa-tests] ${msg}`);

const raw = process.env.VF_VERIFY_VILLA_ID;
if (raw === undefined || String(raw).trim() === '') fail('VF_VERIFY_VILLA_ID fehlt (Pflicht, ganzzahlig)');
const trimmed = String(raw).trim();
if (!/^\d+$/.test(trimmed) || !Number.isSafeInteger(Number(trimmed)) || Number(trimmed) <= 0)
  fail(`VF_VERIFY_VILLA_ID ungueltig: ${JSON.stringify(trimmed)} (positive Ganzzahl erwartet)`);
const villaId = Number(trimmed);
info(`Villa ${villaId}: lade projectDirectory`);
let projectDirectory;
try { ({ projectDirectory } = await import('../server/project-verification.mjs')); }
catch (e) { fail(`project-verification-Import fehlgeschlagen: ${e.message}`); }
if (typeof projectDirectory !== 'function') fail('projectDirectory nicht als Funktion exportiert');
let projectRoot;
try { projectRoot = projectDirectory(villaId); } catch (e) { fail(`projectDirectory(${villaId}) fehlgeschlagen: ${e.message}`); }
if (!projectRoot || !existsSync(projectRoot) || !statSync(projectRoot).isDirectory())
  fail(`Projektverzeichnis fuer Villa ${villaId} nicht gefunden: ${projectRoot ?? '(leer)'}`);
info(`Projektverzeichnis: ${projectRoot}`);

const SKIP = new Set(['node_modules', '.git', '__pycache__', '.venv']);
const MAX_DEPTH = 6, MAX_FILES = 50;
const isTestFile = (rel, name) => {
  if (/\.test\.mjs$/.test(name) || /\.test\.js$/.test(name)) return true;
  if (/^test_.*\.py$/.test(name) || /_test\.py$/.test(name)) return true;
  return name.endsWith('.py') && rel.split('/').includes('tests'); // *.py unter tests/
};
const found = [];
function walk(dir, depth) {
  if (depth > MAX_DEPTH || found.length >= MAX_FILES) return;
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)); }
  catch (e) { info(`Ueberspringe ${dir}: ${e.message}`); return; }
  for (const ent of entries) {
    if (found.length >= MAX_FILES || depth > MAX_DEPTH) break;
    const full = join(dir, ent.name);
    if (ent.isDirectory()) { if (!SKIP.has(ent.name)) walk(full, depth + 1); continue; }
    if (!ent.isFile()) continue;
    const rel = relative(projectRoot, full).split(sep).join('/');
    if (isTestFile(rel, ent.name)) found.push(full);
  }
}
info('Suche Testdateien (max. Tiefe 6, max. 50 Dateien)');
walk(projectRoot, 0);
info(`${found.length} Testdatei(en) gefunden`);

const files = [];
for (const full of found) {
  let text;
  try { text = readFileSync(full, 'utf8'); } catch (e) { info(`Ueberspringe ${full}: ${e.message}`); continue; }
  const rawLines = text.split(/\r?\n/);
  if (rawLines.length && rawLines[rawLines.length - 1] === '') rawLines.pop();
  const asserts = [];
  for (const line of rawLines) {
    if (/^[A-Z_]+=/ .test(line.trim())) continue; // Secrets verwerfen
    if (!(line.includes('assert') || line.includes('def test_') || line.includes('expect('))) continue;
    const clean = line.replace(/[\u0000-\u001F\u007F-\u009F]/g, '').trim().slice(0, 200);
    if (clean) asserts.push(clean);
    if (asserts.length >= 40) break;
  }
  files.push({ path: relative(projectRoot, full).split(sep).join('/'), lines: rawLines.length, asserts });
}
info(`Fertig: ${files.length} Datei(en), ${files.reduce((n, f) => n + f.asserts.length, 0)} Assert-Zeilen`);
console.log(JSON.stringify({ villaId, projectRoot, files, total: files.length }));
