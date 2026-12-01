/**
 * LLM-Smoke-Test fuer CI (oder lokal): prueft, ob mindestens eine
 * kostenlose Route mit einem echten Key antwortet.
 *
 * Die Keys kommen NIE ins Repo — sie werden aus der Umgebung gelesen:
 *   - lokal:      Shell-Export oder `--experimental-sqlite`-Start mit env
 *   - GitHub CI:  Repository-Secrets (GEMINI_API_KEY, CEREBRAS_API_KEY,
 *                 GROQ_API_KEY, MISTRAL_API_KEY, OPENROUTER_API_KEY), injiziert
 *                 im Workflow
 *
 * Ablauf:
 *   1. Ohne Key:  Ausgabe "SKIP", Exit 0 (CI bleibt gruen).
 *   2. Mit Key:   Hub auf temporärer DB starten, Villa anlegen,
 *                 Root-Agenten fragen. Muss mit offline=false antworten.
 *   3. Scheitert die echte Route (401/429/Netz), rotiert der Hub auf
 *      Offline → offline=true → Exit 1 (sichtbarer Fehlschlag).
 */
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const KEY_NAMES = ['GEMINI_API_KEY','CEREBRAS_API_KEY','GROQ_API_KEY','MISTRAL_API_KEY','OPENROUTER_API_KEY'];
const present = KEY_NAMES.filter((k) => process.env[k] && process.env[k].length > 8);
if (!present.length) {
  console.log('SKIP: kein LLM-Key in der Umgebung ( Secrets fehlen). Offline-Modus bleibt erlaubt.');
  process.exit(process.env.VF_REQUIRE_LIVE_LLM === "1" ? 1 : 0);
}
console.log('Schluessel vorhanden:', present.join(', '));

const ROOT = resolve(import.meta.dirname, '../..');
const DB = join(tmpdir(), `vf-ci-smoke-${process.pid}.db`);
const PORT = 12991;
const BASE = `http://127.0.0.1:${PORT}`;

const child = spawn(process.execPath, [...process.execArgv, 'server/server.mjs'], {
  cwd: ROOT,
  env: { ...process.env, VF_DB: DB, PORT: String(PORT), HOST: "127.0.0.1", VF_OPEN_MODE: "1", VF_RESUME: "0", VF_LLM_FREE_ONLY: "1" },
  stdio: ['ignore', 'pipe', 'pipe']
});
let log = '';
child.stdout.on('data', (d) => { log += d; });
child.stderr.on('data', (d) => { log += d; });

const cleanup = (code) => {
  child.kill('SIGTERM');
  for (const suffix of ['', '-wal', '-shm']) {
    try { rmSync(DB + suffix, { force: true }); } catch { /* tmp, egal */ }
  }
  process.exit(code);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHub() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok && (await res.json()).ok === true) return;
    } catch { /* noch nicht oben */ }
    await sleep(500);
  }
  throw new Error('Hub ist nicht erreichbar');
}

try {
  await waitForHub();

  const createdResponse = await fetch(`${BASE}/api/villas`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'CI-Smoke', idea: 'Ein-Satz-Antworten testen', agentCount: 3 })
  });
  if (!createdResponse.ok) throw new Error(`Villa-Anlage HTTP ${createdResponse.status}`);
  const created = await createdResponse.json();
  const villaId = Number(created.villaId);
  if (!Number.isSafeInteger(villaId) || villaId <= 0) throw new Error('Villa-Anlage lieferte keine gueltige villaId.');

  /* Free-Tier-Kapazitaet ist zeitweise knapp (429), besonders von geteilten
     CI-Runnern aus. Ein einzelner 429 ist kein Beweis fuer einen Defekt der
     Kaskade, deshalb wartet die Abnahme persistent statt sofort zu scheitern.
     Der Lauf endet erst, wenn ein echtes Modell geantwortet hat oder das
     Zeitbudget nachweislich erschoepft ist. */
  const maxAttempts = Math.max(1, Number(process.env.VF_LLM_SMOKE_ATTEMPTS) || 4);
  const budgetMs = Math.max(30_000, Number(process.env.VF_LLM_SMOKE_BUDGET_MS) || 480_000);
  const startedAt = Date.now();
  const waitFor = async (ms) => { const until = Date.now() + ms; while (Date.now() < until) await sleep(Math.min(2000, until - Date.now())); };
  const retryDelayMs = (res, body, attempt) => {
    const header = Number(res?.headers?.get('retry-after'));
    if (Number.isFinite(header) && header > 0) return Math.min(header * 1000, 180_000);
    const fromBody = Number(body?.retryAfter) || Number(body?.retryAfterMs);
    if (Number.isFinite(fromBody) && fromBody > 0) return Math.min(fromBody > 1000 ? fromBody : fromBody * 1000, 180_000);
    return Math.min(20_000 * attempt, 90_000);
  };
  let chatRes = null;
  let lastFailure = '';
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const chatResponse = await fetch(`${BASE}/api/villas/${villaId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Antworte mit genau einem kurzen Satz, dass du einsatzbereit bist.' })
    });
    const body = await chatResponse.json().catch(() => null);
    const usable = chatResponse.ok && body?.offline === false
      && typeof body.route === 'string' && body.route.trim()
      && typeof body.answer === 'string' && body.answer.trim();
    if (usable) { chatRes = body; break; }
    lastFailure = chatResponse.ok
      ? 'Antwort ohne verifizierbare route/answer/offline-Angabe'
      : `HTTP ${chatResponse.status}${body?.code ? ' ' + body.code : ''}`;
    const wait = retryDelayMs(chatResponse, body, attempt);
    const remaining = budgetMs - (Date.now() - startedAt);
    console.log(`Versuch ${attempt}/${maxAttempts}: ${lastFailure}; warte ${Math.round(wait / 1000)}s auf freie Modellkapazitaet.`);
    if (attempt === maxAttempts || remaining <= wait) break;
    await waitFor(wait);
  }
  if (!chatRes) throw new Error(`LLM-Smoke: keine echte Modellantwort (${lastFailure}) nach ${maxAttempts} Versuchen / ${Math.round((Date.now() - startedAt) / 1000)}s.`);

  console.log(`Antwort-Route: ${chatRes.route} | Modell: ${chatRes.model || 'unbekannt'} | offline: false`);
  console.log('Antwort:', chatRes.answer.slice(0, 140).replace(/\\n/g, ' '));
  console.log('OK: echte LLM-Route hat geantwortet.');
  cleanup(0);
} catch (err) {
  console.error('FEHLER:', err.message);
  console.error('Hub-Log (Auszug):\n' + log.slice(-1500));
  cleanup(1);
}
