#!/usr/bin/env node
/**
 * Repariert das Villa-12-Projekt auf der VM (Hub-Deploy via
 * scripts/test-project-sandbox.mjs, nach verify-villa, als root, gegen
 * PRODUKTIONS-DB via VF_DB).
 * Env: VF_VERIFY_VILLA_ID (Pflicht, ganzzahlig). Ohne ID: Exit 2, kein
 * DB-/Projektzugriff (Skript ist fuer Villa 12 gedacht, Default 12).
 * Ablauf: projectDirectory(id) (Fallback VF_WORKSPACE/villa-<id>,
 * server/data/workspace/villa-<id>); nicht gefunden -> Exit 2.
 * package.json: scripts.build/test mit 'pip'/'pytest' auf Node
 * umstellen, nur wenn Ziel existiert (build: node --check <index.js|
 * app.js|main.js|server.js>, erste existierende; kein No-Op
 * "node -e \"\"", den verificationPlan/isNoOpScript ablehnt, und
 * fehlendes build ist nach verifyProjectRuntime ein Blocker ausser
 * villaforge.verify.json liefert expliziten build; test: "node --test
 * tests/" falls tests/, sonst "node --test" falls *.test.mjs im Root).
 * Sonst Fehler-JSON + Exit 1 (nicht raten). Nur scripts-Feld
 * zurueckschreiben (Format erhalten). Dann verifyProjectRuntime(id)
 * + projectReadiness(id); eine JSON-Zeile stdout, Fortschritt stderr.
 * Exit 0 nur bei readiness.verified, sonst 1, Fehler Exit 2.
 * Keine Secrets. builds.mjs: villaDir(id) ist projectDirectory(Number(id)).
 */
import { existsSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
const DEFAULT_VILLA_ID = 12;
const log = (...a) => console.error('[fix-villa12]', ...a);
const PIP_RE = /\b(?:pip3?|pytest)\b/i;
const isPipScript = (v) => typeof v === 'string' && PIP_RE.test(v);
function dirHasTestFiles(dir, recursive) {
  try {
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return false;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isFile() && /\.test\.(?:mjs|js)$/.test(e.name)) return true;
      if (recursive && e.isDirectory() && dirHasTestFiles(join(dir, e.name), true)) return true;
    }
    return false;
  } catch { return false; }
}
const isNodeTestTestsScript = (v) => typeof v === 'string' && /^node\s+--test\b/.test(v.trim()) && v.trim().split(/\s+/).some((tok) => /^(?:\.\/)?tests(?:\/.*)?$/.test(tok.replace(/^['"]|['"]$/g, '')));
function summarizeChecks(checks) {
  if (!checks || typeof checks !== 'object') return {};
  const out = {};
  for (const [kind, check] of Object.entries(checks)) {
    if (!check || typeof check !== 'object') { out[kind] = { status: String(check ?? 'unknown') }; continue; }
    const s = { status: check.status ?? 'unknown' };
    if (typeof check.reason === 'string' && check.reason) s.reason = check.reason.slice(0, 380);
    if (typeof check.score === 'number') s.score = check.score;
    if (Array.isArray(check.command)) s.command = check.command.map(String);
    out[kind] = s;
  }
  return out;
}
function parseEnv() {
  const raw = process.env.VF_VERIFY_VILLA_ID;
  if (raw === undefined || String(raw).trim() === '') return { error: `VF_VERIFY_VILLA_ID fehlt (Pflicht, ganzzahlig; Skript fuer Villa ${DEFAULT_VILLA_ID})` };
  const t = String(raw).trim();
  if (!/^\d+$/.test(t) || !Number.isSafeInteger(Number(t)) || Number(t) <= 0) return { error: `VF_VERIFY_VILLA_ID ungueltig: ${JSON.stringify(t)} (positive Ganzzahl erwartet)` };
  return { villaId: Number(t) };
}
const emit = (result, code) => { console.log(JSON.stringify(result)); process.exitCode = code; };
function errorResult(villaId, message, code, extra = {}) {
  const msg = String(message || 'unbekannter Fehler').slice(0, 400);
  log(`ERROR: ${msg}`);
  emit({ villaId: villaId ?? null, verified: false, error: msg, ...extra }, code);
}
async function main() {
  const env = parseEnv(); // vor jedem Server-Import: ohne ID kein DB-Zugriff
  if (env.error) { errorResult(null, env.error, 2); return; }
  const { villaId } = env;
  const result = { villaId, verified: false, fixes: [] };
  try {
    log(`fix: Villa ${villaId}, Projektverzeichnis ermitteln ...`);
    let pv = {};
    try { pv = await import('../server/project-verification.mjs'); }
    catch (e) { log(`fix: project-verification.mjs nicht ladbar (${String(e?.message || e).slice(0, 200)}), Fallback-Pfade nutzen`); }
    const { projectDirectory, verificationPlan, verifyProjectRuntime, projectReadiness } = pv;
    const wb = resolve(process.env.VF_WORKSPACE || 'server/data/workspace');
    const candidates = [];
    const add = (p) => { if (p && !candidates.includes(resolve(p))) candidates.push(resolve(p)); };
    try { if (typeof projectDirectory === 'function') add(projectDirectory(villaId)); }
    catch (e) { log(`fix: projectDirectory(${villaId}) fehlgeschlagen (${String(e?.message || e).slice(0, 200)}), Fallbacks pruefen`); }
    add(join(wb, `villa-${villaId}`, 'project')); add(join(wb, `villa-${villaId}`));
    add(join('server/data/workspace', `villa-${villaId}`, 'project')); add(join('server/data/workspace', `villa-${villaId}`));
    const isDir = (p) => { try { return existsSync(p) && statSync(p).isDirectory(); } catch { return false; } };
    const root = candidates.find(isDir);
    if (!root) { errorResult(villaId, `Projektverzeichnis fuer Villa ${villaId} nicht gefunden (geprueft: ${candidates.join(', ')})`, 2, { fixes: result.fixes }); return; }
    result.projectRoot = root;
    log(`fix: Projektverzeichnis ${root}`);
    const pkgPath = join(root, 'package.json');
    if (!existsSync(pkgPath)) { errorResult(villaId, `package.json fehlt in ${root} — nichts zu fixen, kein Raten`, 1, { fixes: result.fixes }); return; }
    let rawPkg; try { rawPkg = readFileSync(pkgPath, 'utf8'); }
    catch (e) { errorResult(villaId, `package.json nicht lesbar: ${String(e?.message || e).slice(0, 200)}`, 1, { fixes: result.fixes }); return; }
    let pkg; try { pkg = JSON.parse(rawPkg); }
    catch (e) { errorResult(villaId, `package.json ungueltiges JSON: ${String(e?.message || e).slice(0, 200)}`, 1, { fixes: result.fixes }); return; }
    if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) { errorResult(villaId, 'package.json enthaelt kein JSON-Objekt', 1, { fixes: result.fixes }); return; }
    if (!pkg.scripts || typeof pkg.scripts !== 'object' || Array.isArray(pkg.scripts)) pkg.scripts = {};
    // verificationPlan(root) lesen (fuer Diagnose/explizite villaforge.verify.json)
    let custom = null; try { custom = JSON.parse(readFileSync(join(root, 'villaforge.verify.json'), 'utf8')); } catch {}
    const hasExplicit = (k) => !!custom && typeof custom === 'object' && custom[k]?.binary && Array.isArray(custom[k]?.args);
    let plan = null; try { if (typeof verificationPlan === 'function') plan = verificationPlan(root); } catch {}
    const fixes = [], problems = [];
    if (isPipScript(pkg.scripts.build)) {
      const entry = ['index.js', 'app.js', 'main.js', 'server.js'].find((f) => existsSync(join(root, f)));
      if (entry) { fixes.push({ script: 'build', from: pkg.scripts.build.slice(0, 200), to: `node --check ${entry}` }); pkg.scripts.build = `node --check ${entry}`; }
      else if (hasExplicit('build')) { fixes.push({ script: 'build', from: pkg.scripts.build.slice(0, 200), to: null }); delete pkg.scripts.build; }
      else problems.push(`scripts.build enthaelt pip/pytest (${JSON.stringify(pkg.scripts.build.slice(0, 120))}), aber keine von index.js/app.js/main.js/server.js existiert — kein node --check-Ziel; nicht geraten/entfernen (fehlendes build waere Blocker, No-Op abgelehnt)`);
    }
    if (isPipScript(pkg.scripts.test)) {
      const hasTestsDir = (() => { try { return existsSync(join(root, 'tests')) && statSync(join(root, 'tests')).isDirectory(); } catch { return false; } })();
      const hasRootTest = (() => { try { return readdirSync(root).some((n) => n.endsWith('.test.mjs')); } catch { return false; } })();
      if (hasTestsDir) { fixes.push({ script: 'test', from: pkg.scripts.test.slice(0, 200), to: 'node --test tests/' }); pkg.scripts.test = 'node --test tests/'; }
      else if (hasRootTest) { fixes.push({ script: 'test', from: pkg.scripts.test.slice(0, 200), to: 'node --test' }); pkg.scripts.test = 'node --test'; }
      else if (hasExplicit('tests')) { fixes.push({ script: 'test', from: pkg.scripts.test.slice(0, 200), to: null }); delete pkg.scripts.test; }
      else problems.push(`scripts.test enthaelt pip/pytest (${JSON.stringify(pkg.scripts.test.slice(0, 120))}), aber weder tests/ noch *.test.mjs im Root existiert — kein node --test-Ziel; nicht geraten/entfernen`);
    } else if (isNodeTestTestsScript(pkg.scripts.test)) {
      // Node-Test-Pfad-Fix: tests/ ohne Testdateien, aber packages/ mit Testdateien -> packages/
      const testsDir = join(root, 'tests');
      const pkgsDir = join(root, 'packages');
      if (!dirHasTestFiles(testsDir, false) && dirHasTestFiles(pkgsDir, true)) {
        fixes.push({ script: 'test', from: pkg.scripts.test.slice(0, 200), to: 'node --test packages/' });
        pkg.scripts.test = 'node --test packages/';
      }
      // sonst unveraendert lassen (Ziel nicht verifiziert -> nicht raten)
    }
    if (problems.length) { errorResult(villaId, problems.join('; '), 1, { fixes: result.fixes, problems }); return; }
    if (fixes.length) {
      const indent = rawPkg.match(/\n(\s+)"/)?.[1] || '  ';
      writeFileSync(pkgPath, JSON.stringify(pkg, null, indent) + (rawPkg.endsWith('\n') ? '\n' : ''));
      result.fixes = fixes; log(`fix: package.json scripts angepasst: ${JSON.stringify(fixes)}`);
    } else log('fix: keine pip/pytest-Scripts in package.json — nichts zu aendern');
    if (typeof verifyProjectRuntime !== 'function' || typeof projectReadiness !== 'function') { errorResult(villaId, 'verifyProjectRuntime/projectReadiness nicht verfuegbar (Import fehlgeschlagen)', 2, { fixes: result.fixes }); return; }
    log(`verify: verifyProjectRuntime(${villaId}) ...`);
    const runtime = await verifyProjectRuntime(villaId);
    result.verification = { ok: runtime?.ok === true, checks: summarizeChecks(runtime?.checks), blockers: Array.isArray(runtime?.blockers) ? runtime.blockers.map(String) : [] };
    log(`verify: ok=${result.verification.ok} blockers=${JSON.stringify(result.verification.blockers)}`);
    log(`verify: projectReadiness(${villaId}) ...`);
    const r = projectReadiness(villaId);
    result.readiness = { verified: r?.verified === true, status: r?.status ?? null, blockers: Array.isArray(r?.blockers) ? r.blockers.map(String) : [], sourceFiles: r?.sourceFiles ?? null };
    log(`verify: verified=${result.readiness.verified} status=${result.readiness.status} blockers=${JSON.stringify(result.readiness.blockers)}`);
    result.verified = result.readiness.verified;
    log(`fertig: verified=${result.verified}`);
    emit(result, result.verified ? 0 : 1);
  } catch (e) { errorResult(villaId, String(e?.message || e || 'unbekannter Fehler'), 2, { fixes: result.fixes }); }
}
main();

