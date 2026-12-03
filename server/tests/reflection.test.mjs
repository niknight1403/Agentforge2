/**
 * Sprint 4 (v1.35.0) — Reflexions-Loop.
 *
 * Nach jeder echten Modell-Antwort prueft der Agent seine eigene Antwort
 * in einem zweiten kurzen Lauf gegen die Aufgabe und liefert die verbesserte
 * Fassung. Offline-Antworten, Fehler und abgeschaltete Packs fallen sanft
 * auf die Original-Antwort zurueck.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'refl-'));
process.env.VF_DB = join(tmp, 'test.db');
process.env.VF_WORKSPACE = join(tmp, 'ws');
process.env.VF_LLM_FREE_ONLY = '1'; // use a free-classified fixture without paid authorization
// Mock responses share one provider quota across tests; isolate reflection from production throttling.
process.env.VF_RPM_GROQ = '600';

const { db, now } = await import('../db.mjs');
const { executeTask, runAgent, insertAgent } = await import('../agents.mjs');
const { setPackEnabled } = await import('../packs.mjs');

const t = now();
db.prepare("INSERT INTO villas (name, idea, status, max_agents, autonomy, created_at, updated_at) VALUES ('R-Villa','Reflexion','CREATED',100,1,?,?)").run(t, t);
const villaId = Number(db.prepare('SELECT id FROM villas ORDER BY id DESC LIMIT 1').get().id);
const agentId = insertAgent(villaId, 'Coder-001', 'CODER');
const agent = db.prepare('SELECT * FROM agents WHERE id = ?').get(agentId);

// Groq-Route mit Mock-Fetch: jede Runde liefert die naechste Antwort.
db.prepare("INSERT INTO secrets (name, value, updated_at) VALUES ('GROQ_API_KEY','k',0)").run();
db.prepare(
  "INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used) VALUES (?,?,?,?,?,1,1,10,1,'NEW',0,0,0)"
).run('Mock-Route', 'groq', 'https://api.groq.com/openai/v1', 'openai/gpt-oss-120b', 'GROQ_API_KEY');

function mockChat(responses) {
  const orig = globalThis.fetch;
  let i = 0;
  globalThis.fetch = async () => {
    const content = JSON.stringify(responses[Math.min(i++, responses.length - 1)]);
    return new Response(JSON.stringify({ choices: [{ message: { content } }], model: 'mock-model' }), { status: 200 });
  };
  return () => { globalThis.fetch = orig; return i; };
}

test('Reflexion verbessert eine schwache Antwort (IMPROVE -> bessere Fassung)', async () => {
  const restore = mockChat([
    { final: 'Erste duenne Antwort.' },
    { verdict: 'IMPROVE', final: 'Vollstaendige, konkrete und gepruefte Antwort mit allen Punkten.' }
  ]);
  try {
    const out = await runAgent(agent, 'Baue einen Login.', { villaId, gate: true });
    assert.equal(out.reflection, 'improved');
    assert.match(out.answer, /Vollstaendige/);
    assert.ok(out.trace.some((e) => e.reflection === 'improved'));
    assert.equal(restore(), 2, 'zwei Modellaufufe: Antwort + Reflexion');
  } finally { restore(); }
});

test('Reflexion bestaetigt eine gute Antwort (OK -> Original bleibt)', async () => {
  const restore = mockChat([
    { final: 'Sauber durchgearbeitete Loesung mit allen Akzeptanzkriterien.' },
    { verdict: 'OK', final: 'Sauber durchgearbeitete Loesung mit allen Akzeptanzkriterien.' }
  ]);
  try {
    const out = await runAgent(agent, 'Baue einen Login.', { villaId, gate: true });
    assert.equal(out.reflection, 'ok');
    assert.match(out.answer, /Sauber durchgearbeitete/);
  } finally { restore(); }
});

test('Reflexions-Pack aus: nur ein Modellauf, keine Selbstkritik', async () => {
  setPackEnabled('reflexion', false);
  const restore = mockChat([{ final: 'Antwort ohne Spiegel.' }]);
  try {
    const out = await runAgent(agent, 'Baue einen Login.', { villaId, gate: true });
    assert.equal(restore(), 1, 'kein zweiter Lauf');
    assert.notEqual(out.reflection, 'improved');
  } finally {
    restore();
    setPackEnabled('reflexion', true);
  }
});

test('Defektes Reflexions-JSON faellt sanft auf die Original-Antwort zurueck', async () => {
  const orig = globalThis.fetch;
  let i = 0;
  globalThis.fetch = async () => {
    i++;
    if (i === 1) return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ final: 'Solide Original-Antwort.' }) } }] }), { status: 200 });
    return new Response(JSON.stringify({ choices: [{ message: { content: 'kein json, gar nichts' } }] }), { status: 200 });
  };
  try {
    const out = await runAgent(agent, 'Baue einen Login.', { villaId, gate: true });
    assert.match(out.answer, /Solide Original-Antwort/);
    assert.ok(out.trace.some((e) => e.reflection === 'skipped' || e.final === true));
  } finally { globalThis.fetch = orig; }
});

test('identische Tool-Aufrufe loesen Prompt-Selbstheilung aus bevor der Lauf abgebrochen wird', async () => {
  const orig = globalThis.fetch; let i = 0; const sent = [];
  globalThis.fetch = async (url, init) => {
    // The mock must only consume model-completion requests. OpenTelemetry
    // exporters and other auxiliary HTTP calls share global fetch in CI.
    if (!String(url).includes('/chat/completions')) return new Response('{}', { status: 200 });
    const request = JSON.parse(String(init?.body || '{}')); sent.push(request.messages);
    const content = i++ < 3 ? JSON.stringify({ tool: 'project_read', args: { path: 'missing.txt' } }) : JSON.stringify({ final: 'Mit einer anderen Strategie abgeschlossen.' });
    return new Response(JSON.stringify({ choices: [{ message: { content } }], model: 'mock-model' }), { status: 200 });
  };
  try {
    const out = await runAgent(agent, 'Pruefe eine Datei.', { villaId, reflect: false });
    assert.ok(out.answer, `runAgent failed: ${out.error || JSON.stringify(out)}`);
    assert.match(out.answer, /anderen Strategie/);
    assert.equal(i, 4);
    assert.ok(sent[3].some(message => String(message.content).includes('[SELF-HEALING]')));
  } finally { globalThis.fetch = orig; }
});


test('step budget exhaustion leaves a failed task with its recoverable checkpoint, not a finished result', async () => {
  const { recoverCheckpoint } = await import('../checkpoints.mjs');
  const savedLimit = process.env.VF_MAX_STEPS_CAP;
  process.env.VF_MAX_STEPS_CAP = '1';
  const restore = mockChat([{ tool: 'project_read', args: { path: 'not-present.txt' } }]);
  try {
    for (const role of ['RESEARCHER', 'CODER']) {
      const currentAgentId = insertAgent(villaId, `Step budget ${role}`, role);
      const title = `Bounded task for ${role}`;
      const taskId = Number(db.prepare('INSERT INTO tasks(villa_id, agent_id, title, description, status, retry_count, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(villaId, currentAgentId, title, `Rolle: ${role}`, 'RUNNING', 2, now(), now()).lastInsertRowid);
      await executeTask(villaId, db.prepare('SELECT * FROM tasks WHERE id=?').get(taskId));
      const row = db.prepare('SELECT status, result, retry_count FROM tasks WHERE id=?').get(taskId);
      assert.equal(row.status, 'FAILED');
      assert.match(row.result, /maximale Schrittzahl/);
      assert.equal(row.retry_count, 2, 'the existing scheduler owns the bounded retry counter');
      const checkpoint = recoverCheckpoint(taskId, currentAgentId);
      assert.equal(checkpoint.state.status, 'failed');
      assert.equal(checkpoint.state.step, 1);
      assert.equal(checkpoint.state.errorCode, 'STEP_BUDGET_EXHAUSTED');
      assert.equal(db.prepare('SELECT status FROM agents WHERE id=?').get(currentAgentId).status, 'IDLE');
      assert.equal(db.prepare("SELECT COUNT(*) AS count FROM memories WHERE villa_id=? AND kind='ARTIFACT' AND title=?")
        .get(villaId, `Ergebnis: ${title}`).count, 0);
    }
    assert.equal(restore(), 2, 'each task must respect its single-step budget');
  } finally {
    restore();
    if (savedLimit === undefined) delete process.env.VF_MAX_STEPS_CAP;
    else process.env.VF_MAX_STEPS_CAP = savedLimit;
  }
});
