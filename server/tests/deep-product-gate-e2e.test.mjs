import './_env.mjs';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const WORKDIR = mkdtempSync(join(tmpdir(), 'vf-gate-e2e-'));
process.env.VF_DB = join(WORKDIR, 'test.db');
process.env.DEEP_DIR = join(WORKDIR, 'deep');
process.env.PORT = String(47000 + Math.floor(Math.random() * 2000));
process.env.HOST = '127.0.0.1';

const { upsertUser } = await import('../auth.mjs');
const { server } = await import('../server.mjs');

after(() => server.close());

const BASE = `http://127.0.0.1:${process.env.PORT}`;

async function api(path, opts = {}, token) {
  const headers = { 'content-type': 'application/json', ...(opts.headers || {}) };
  if (token) headers.authorization = `Bearer ${token}`;
  const r = await fetch(BASE + path, { ...opts, headers });
  return { status: r.status, body: await r.json() };
}

async function tokenFor(email) {
  upsertUser({ email, password: 'pass1234', role: 'admin', plan: 'pro' });
  const login = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password: 'pass1234' }) });
  return login.body.token;
}


const TASTE_JSON = JSON.stringify({
  statements: [
    { claim: 'Niko will reine Entwicklungsarbeit ohne Marketingpflicht', evidence: { source: 'repo:commits' } },
    { claim: 'Niko zahlt nur fuer belegten Nutzen, nicht fuer Reichweite', evidence: { source: 'https://github.com/niknight1403/CyberSarah-Control-Center' } },
    { claim: 'Niko bevorzugt Android-Apps mit sofort nutzbarem Build', evidence: { source: 'feedback:apk' } },
  ],
});
const SPION_JSON = JSON.stringify({
  competitors: [
    { name: 'Anbieter A', observation: 'Baut Web-Apps direkt im Browser ohne lokale Installation.', source: 'https://a.example', date: '2026-10-20' },
    { name: 'Anbieter B', observation: 'Exportiert Projekte als ZIP fuer den eigenen Rechner.', source: 'https://b.example', date: '2026-10-21' },
  ],
});

test('Develop-Endpunkt verweigert die Villa, solange kein Produkt belegt ist', async () => {
  const token = await tokenFor('gate-block@example.com');
  const created = await api('/api/deep/projects', {
    method: 'POST',
    body: JSON.stringify({ idea: 'Analysiere die fachlichen Anforderungen fuer die Abrechnung von Freelancern.' }),
  }, token);
  const projectId = Number(created.body?.project?.id || created.body?.id);
  assert.ok(projectId > 0, JSON.stringify(created.body));

  const res = await api(`/api/deep/projects/${projectId}/develop`, { method: 'POST', body: '{}' }, token);
  assert.equal(res.status, 409);
  assert.equal(res.body.gateBlocked, true);
  assert.equal(res.body.villaId, 0);
  const keys = res.body.blockers.map((b) => b.key);
  assert.ok(keys.includes('source'), JSON.stringify(res.body.blockers));
  assert.ok(keys.includes('tests'));
  assert.ok(keys.includes('verification'));
  assert.match(res.body.message, /Produkt-Gate nicht erfuellt/);
});

test('Mit belegtem Produkt im Projektordner passiert das Gate', async () => {
  const token = await tokenFor('gate-pass@example.com');
  const created = await api('/api/deep/projects', {
    method: 'POST',
    body: JSON.stringify({ idea: 'Ein kleiner Rechnungsgenerator mit CSV-Export fuer Selbststaendige.' }),
  }, token);
  const projectId = Number(created.body?.project?.id || created.body?.id);
  assert.ok(projectId > 0);

  const dir = join(process.env.DEEP_DIR, String(projectId));
  mkdirSync(join(dir, 'src'), { recursive: true });
  mkdirSync(join(dir, 'tests'), { recursive: true });
  writeFileSync(join(dir, 'src', 'app.mjs'), 'export const start=()=>"ok";');
  writeFileSync(join(dir, 'src', 'invoice.mjs'), 'export const total=(a)=>a;');
  writeFileSync(join(dir, 'docs-spec.md'), '# Spezifikation\n' + 'Rechnung anlegen, Positionen erfassen, CSV exportieren. '.repeat(6));
  writeFileSync(join(dir, 'acceptance.json'), JSON.stringify({ criteria: ['Rechnung anlegen', 'CSV exportieren'] }));
  writeFileSync(join(dir, 'app.test.mjs'), 'test("ok",()=>{});');
  writeFileSync(join(dir, 'README.md'), '# Rechnungen\n\nStart: npm start\n');
  writeFileSync(join(dir, 'verification.json'), JSON.stringify({
    build: { status: 'passed', artifact: { path: 'dist/app.zip', sha256: 'a'.repeat(64), bytes: 4096 } },
    tests: { status: 'passed', passed: 12, failed: 0, skipped: 0, runId: 'ci-e2e-123' },
    userFlow: {
      status: 'passed',
      smoke: { status: 'passed', runId: 'smoke-e2e-123' },
      download: { status: 'passed', url: '/api/villas/1/build/download', sha256: 'b'.repeat(64), bytes: 4096 },
    },
  }));
  writeFileSync(join(dir, 'taste.json'), TASTE_JSON);
  writeFileSync(join(dir, 'spion.json'), SPION_JSON);

  const res = await api(`/api/deep/projects/${projectId}/develop`, { method: 'POST', body: '{}' }, token);
  // Das Gate laesst durch: keine Gate-Blockade mehr. Ob danach eine Villa
  // entsteht, haengt am Sprachmodell - in der Testumgebung sind keine
  // Cloud-Keys gesetzt, deshalb ist LLM_UNAVAILABLE hier das erwartete,
  // ehrliche Ergebnis und kein Gate-Fehler.
  assert.equal(res.body.gateBlocked, undefined, JSON.stringify(res.body));
  if (res.body.error) {
    assert.equal(res.body.code, 'LLM_UNAVAILABLE', JSON.stringify(res.body));
  } else {
    assert.ok(Number(res.body.villaId) > 0, JSON.stringify(res.body));
  }
});

test('Belegtes Produkt ohne TASTE/SPION erzeugt keine Villa', async () => {
  const token = await tokenFor('gate-artifacts@example.com');
  const created = await api('/api/deep/projects', {
    method: 'POST',
    body: JSON.stringify({ idea: 'Ein kleiner Rechnungsgenerator mit CSV-Export fuer Selbststaendige.' }),
  }, token);
  const projectId = Number(created.body?.project?.id || created.body?.id);
  assert.ok(projectId > 0, JSON.stringify(created.body));

  const dir = join(process.env.DEEP_DIR, String(projectId));
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(join(dir, 'src', 'app.mjs'), 'export const start=()=>"ok";');
  writeFileSync(join(dir, 'src', 'invoice.mjs'), 'export const total=(a)=>a;');
  writeFileSync(join(dir, 'docs-spec.md'), '# Spezifikation\n' + 'Rechnung anlegen, Positionen erfassen, CSV exportieren. '.repeat(6));
  writeFileSync(join(dir, 'acceptance.json'), JSON.stringify({ criteria: ['Rechnung anlegen', 'CSV exportieren'] }));
  writeFileSync(join(dir, 'app.test.mjs'), 'test("ok",()=>{});');
  writeFileSync(join(dir, 'README.md'), '# Rechnungen\n\nStart: npm start\n');
  writeFileSync(join(dir, 'verification.json'), JSON.stringify({
    build: { status: 'passed', artifact: { path: 'dist/app.zip', sha256: 'a'.repeat(64), bytes: 4096 } },
    tests: { status: 'passed', passed: 12, failed: 0, skipped: 0, runId: 'ci-e2e-123' },
    userFlow: {
      status: 'passed',
      smoke: { status: 'passed', runId: 'smoke-e2e-123' },
      download: { status: 'passed', url: '/api/villas/1/build/download', sha256: 'b'.repeat(64), bytes: 4096 },
    },
  }));
  writeFileSync(join(dir, 'taste.json'), JSON.stringify({ statements: [
    { claim: 'Niko will reine Entwicklungsarbeit ohne Marketingpflicht', evidence: { source: 'repo:commits' } },
  ] }));

  const res = await api(`/api/deep/projects/${projectId}/develop`, { method: 'POST', body: '{}' }, token);
  assert.equal(res.status, 409);
  assert.equal(res.body.artifactBlocked, true);
  assert.equal(res.body.villaId, 0);
  const keys = res.body.blockers.map((b) => b.key);
  assert.ok(keys.includes('taste'), JSON.stringify(res.body.blockers));
  assert.ok(keys.includes('spion'), JSON.stringify(res.body.blockers));
  assert.match(res.body.message, /Uebergabe-Artefakte fehlen/);
});

test('Concurrent bootstrap acknowledges an existing development job without hanging',async()=>{
 const token=await tokenFor('bootstrap-concurrent@example.com');
 const created=await api('/api/deep/projects',{method:'POST',body:JSON.stringify({idea:'Analysiere die fachlichen Anforderungen fuer die Abrechnung von Freelancern.'})},token);
 const projectId=Number(created.body?.id);
 assert.ok(projectId>0,JSON.stringify(created.body));
 const {runDeepProjectDevelopmentOnce}=await import('../deepagent.mjs');
 let release;
 const hold=new Promise(resolve=>{release=resolve;});
 const job=runDeepProjectDevelopmentOnce(projectId,()=>hold);
 try {
  const response=await api(`/api/deep/projects/${projectId}/bootstrap`,{method:'POST',body:'{}',signal:AbortSignal.timeout(3000)},token);
  assert.equal(response.status,202,JSON.stringify(response.body));
  assert.equal(response.body.pending,true);
  assert.equal(response.body.projectId,projectId);
  assert.equal(response.body.villaId,0);
  const detail=await api(`/api/deep/projects/${projectId}`,{},token);
  assert.equal(detail.body.development.pending,true);
 } finally {
  release({ok:true});
  await job;
 }
 const after=await api(`/api/deep/projects/${projectId}`,{},token);
 assert.equal(after.body.development.pending,false);
});

test('Bootstrap allows a new idea into development without prematurely declaring delivery verified',async()=>{
 const token=await tokenFor('bootstrap-idea@example.com');
 const created=await api('/api/deep/projects',{method:'POST',body:JSON.stringify({idea:'Eine Android App zur Verwaltung von Inventar und QR Codes.'})},token);
 const projectId=Number(created.body?.id);
 assert.ok(projectId>0,JSON.stringify(created.body));
 const result=await api(`/api/deep/projects/${projectId}/bootstrap`,{method:'POST',body:'{}'},token);
 assert.notEqual(result.body.gateBlocked,true,JSON.stringify(result.body));
 assert.notEqual(result.body.artifactBlocked,true,JSON.stringify(result.body));
 // Automatic handoff may already be running. A second request must get
 // an immediate 202 response rather than hanging on the first job's Promise.
 if (result.body.pending) {
  assert.equal(result.status,202,JSON.stringify(result.body));
  assert.equal(result.body.projectId,projectId);
  assert.equal(result.body.started,false);
  const detail=await api(`/api/deep/projects/${projectId}`,{},token);
  assert.equal(detail.status,200);
  assert.equal(typeof detail.body.development?.pending,'boolean');
 } else if(result.body.error) {
  assert.ok(['LLM_UNAVAILABLE','DEVELOPMENT_START_FAILED'].includes(result.body.code),JSON.stringify(result.body));
 } else {
  assert.ok(Number(result.body.villaId)>0,JSON.stringify(result.body));
  assert.equal(result.body.projectId,projectId);
 }
});

test('Projektanlage erkennt Build-Absicht und gibt echten Autostart-Status zurueck',async()=>{
 const token=await tokenFor('auto-intent@example.com');
 const created=await api('/api/deep/projects',{method:'POST',body:JSON.stringify({idea:'Entwickle eine Android App mit lokalem Inventarspeicher und Suche.'})},token);
 assert.equal(created.status,200,JSON.stringify(created.body));
 assert.equal(created.body.intent,'AUTO_BUILD');
 assert.ok(created.body.development,JSON.stringify(created.body));
 assert.equal(typeof created.body.development.ok,'boolean');
 assert.ok(Number(created.body.id)>0);
});
