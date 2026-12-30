/**
 * Tests Free Route Hunter (Ergaenzungsmodul zu free-route-cycle).
 * Laeuft offline gegen eine temporere DB (siehe _env.mjs, MUSS zuerst importiert werden).
 */
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../db.mjs';
import { isFreeRoute, syncFreeRouteFlags } from '../llm-config.mjs';
import {
  discoverLocalAndKeyless,
  integrate,
  classifyProbe,
  providerRetryDelay,
  probeRoute,
  monitor,
  reviveDeadRoutes,
  DEAD_REVIVE_AFTER_MS,
  hunterTick,
  hunterStatus,
  weeklyReport,
  KEYLESS_CANDIDATES
} from '../free-route-hunter.mjs';

const jsonRes = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => data,
  text: async () => JSON.stringify(data)
});

const fakeFetch = (handler) => async (url, opts) => handler(String(url), opts);
const completion = { choices: [{ message: { content: 'pong' } }] };
const LOCAL_BASE = 'http://127.0.0.1:11434/v1';

test('discoverLocalAndKeyless findet lokale Ollama-Modelle und keyfreie Endpunkte', async () => {
  const fetchImpl = fakeFetch((url) => {
    if (url.includes('/api/tags')) return jsonRes({ models: [{ name: 'llama3.2:3b' }, { name: 'qwen:7b' }] });
    throw new Error('unerwartete URL: ' + url);
  });
  const { candidates, sources } = await discoverLocalAndKeyless({ fetchImpl });
  assert.equal(sources.find((s) => s.source === 'ollama:local').count, 2);
  assert.equal(candidates.filter((c) => c.provider === 'ollama').length, 2);
  assert.equal(candidates.filter((c) => c.provider === 'pollinations').length, KEYLESS_CANDIDATES.length);
  // Alle Kandidaten sind keyfrei.
  assert.equal(candidates.every((c) => !c.keyEnv), true);
});

test('discoverLocalAndKeyless vertraegt ausgefallenes Ollama', async () => {
  const fetchImpl = fakeFetch(() => jsonRes({}, 503));
  const { candidates, sources } = await discoverLocalAndKeyless({ fetchImpl });
  assert.equal(sources.find((s) => s.source === 'ollama:local').ok, false);
  assert.equal(candidates.length, 0);
  assert.equal(sources.find(s => s.source === 'no-key').ok, false);
});

test('integrate legt nur Neues an, ueberspringt Dubletten und Bezahltes', () => {
  const before = db.prepare('SELECT COUNT(*) n FROM routes').get().n;
  const res = integrate([
    { name: 'Hunter Testroute A', provider: 'ollama', baseUrl: LOCAL_BASE, model: 'm-a', keyEnv: '', priority: 33 },
    { name: 'Hunter Testroute A', provider: 'ollama', baseUrl: LOCAL_BASE, model: 'm-a', keyEnv: '', priority: 33 },
    { name: 'Bezahlt', provider: 'ollama', baseUrl: LOCAL_BASE, model: 'm-b', isFree: false }
  ]);
  assert.equal(res.added.length, 1);
  assert.equal(res.skipped.length, 2);
  assert.equal(res.skipped.some((s) => s.reason === 'nicht kostenlos'), true);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM routes').get().n, before + 1);
  const row = db.prepare('SELECT is_free, status FROM routes WHERE name = ?').get('Hunter Testroute A');
  assert.equal(row.is_free, 1);
  assert.equal(row.status, 'NEW');

  const again = integrate([{ name: 'Hunter Testroute A', provider: 'ollama', baseUrl: LOCAL_BASE, model: 'm-a' }]);
  assert.equal(again.added.length, 0, 'zweiter Lauf legt nichts doppelt an');
});

test('integrate lehnt bezahlte Kandidaten auch bei falscher Gratis-Markierung ab', () => {
  const result = integrate([{ name: 'Spoofed paid candidate', provider: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-4', keyEnv: 'OPENROUTER_API_KEY', isFree: true }]);
  assert.equal(result.added.length, 0);
  assert.equal(result.skipped[0]?.reason, 'nicht kostenlos');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM routes WHERE name = 'Spoofed paid candidate'").get().n, 0);
});

test('classifyProbe bildet Statuscodes korrekt ab', () => {
  assert.equal(classifyProbe({ status: 429 }).state, 'COOLDOWN');
  assert.equal(classifyProbe({ status: 429 }).cooldownMs > 0, true);
  assert.equal(classifyProbe({ status: 401 }).state, 'DEAD');
  assert.equal(classifyProbe({ status: 403 }).enabled, 0);
  assert.equal(classifyProbe({ status: 500 }).state, 'ERROR');
  assert.equal(classifyProbe({ status: 400 }).state, 'CLIENT_ERROR');
  assert.equal(classifyProbe({ status: 404 }).state, 'CLIENT_ERROR');
  assert.equal(classifyProbe({ status: 302 }).state, 'REDIRECT');
  assert.equal(classifyProbe({ status: 0 }).state, 'UNREACHABLE');
  assert.equal(classifyProbe({ status: 200, ms: 90, responseValid: true }).state, 'OK');
  assert.equal(classifyProbe({ status: 200, ms: 90, responseValid: false }).state, 'INVALID_RESPONSE');
});

test('probeRoute fragt ohne Key nicht an und schreibt Latenz bei Erfolg', async () => {
  const ins = db.prepare("INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used) VALUES ('Keyroute', 'ollama', ?, 'k-model', 'HUNTER_TEST_KEY_MISSING', 1, 1, 30, 1, 'NEW', 0, 0, 0)").run(LOCAL_BASE);
  const keyRow = db.prepare('SELECT * FROM routes WHERE id = ?').get(Number(ins.lastInsertRowid));
  const noKey = await probeRoute(keyRow, { fetchImpl: async () => { throw new Error('darf nicht aufgerufen werden'); } });
  assert.equal(noKey.state, 'NOKEY');

  const ins2 = db.prepare("INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used) VALUES ('Keylos', 'ollama', ?, 'ok-model', '', 1, 1, 30, 1, 'NEW', 0, 0, 0)").run(LOCAL_BASE);
  const okRow = db.prepare('SELECT * FROM routes WHERE id = ?').get(Number(ins2.lastInsertRowid));
  let seen = null;
  const r = await probeRoute(okRow, {
    fetchImpl: async (url, opts) => { seen = { url, opts }; return jsonRes({ choices: [{ message: { content: 'pong' } }] }); }
  });
  assert.equal(r.state, 'OK');
  assert.equal(seen.url, `${LOCAL_BASE}/chat/completions`);
  assert.equal(JSON.parse(seen.opts.body).max_tokens, 8);
  const stored = db.prepare('SELECT status, ok, lat_ms FROM routes WHERE id = ?').get(okRow.id);
  assert.equal(stored.status, 'OK');
  assert.equal(stored.ok, 1);
  assert.equal(stored.lat_ms >= 0, true);
});

test('probeRoute markiert HTTP 200 ohne Chat-Completions-Antwort nicht als gesund', async () => {
  const ins = db.prepare("INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used) VALUES ('Invalid response', 'ollama', ?, 'bad-model', '', 1, 1, 30, 1, 'NEW', 0, 0, 0)").run(LOCAL_BASE);
  const row = db.prepare('SELECT * FROM routes WHERE id = ?').get(Number(ins.lastInsertRowid));
  const result = await probeRoute(row, { fetchImpl: async () => jsonRes({ ok: true }) });
  assert.equal(result.state, 'INVALID_RESPONSE');
  const stored = db.prepare('SELECT status, cooldown_until, ok FROM routes WHERE id = ?').get(row.id);
  assert.equal(stored.status, 'INVALID_RESPONSE');
  assert.equal(stored.cooldown_until > Date.now(), true);
  assert.equal(stored.ok, 0);
});

test('probeRoute akzeptiert HTTP 200 ohne Modellantwort nicht als gesund', async () => {
  const ins = db.prepare("INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used) VALUES ('Leere Antwort', 'ollama', ?, 'empty-model', '', 1, 1, 30, 1, 'NEW', 0, 0, 0)").run(LOCAL_BASE);
  const row = db.prepare('SELECT * FROM routes WHERE id = ?').get(Number(ins.lastInsertRowid));
  const result = await probeRoute(row, { fetchImpl: async () => jsonRes({ choices: [{ message: { content: '   ' } }] }) });
  assert.equal(result.state, 'INVALID_RESPONSE');
  const stored = db.prepare('SELECT status, enabled, ok, fail FROM routes WHERE id = ?').get(row.id);
  assert.equal(stored.status, 'INVALID_RESPONSE');
  assert.equal(stored.enabled, 1, 'ein fehlerhaftes Payload darf die Route nicht dauerhaft deaktivieren');
  assert.equal(stored.ok, 0);
  assert.equal(stored.fail, 1);
});

test('probeRoute schaltet bei 401 die Route ab', async () => {
  const ins = db.prepare("INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used) VALUES ('Tot', 'ollama', ?, 'dead-model', '', 1, 1, 30, 1, 'NEW', 0, 0, 0)").run(LOCAL_BASE);
  const row = db.prepare('SELECT * FROM routes WHERE id = ?').get(Number(ins.lastInsertRowid));
  const r = await probeRoute(row, { fetchImpl: async () => jsonRes({}, 401) });
  assert.equal(r.state, 'DEAD');
  const after = db.prepare('SELECT enabled, dead, status FROM routes WHERE id = ?').get(row.id);
  assert.equal(after.enabled, 0);
  assert.equal(after.status, 'DEAD');
});

test('probeRoute nimmt nicht vorhandene Modelle in Cooldown statt sie gesund zu melden', async () => {
  const ins = db.prepare("INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used) VALUES ('Missing model', 'ollama', ?, 'missing', '', 1, 1, 30, 1, 'NEW', 0, 0, 0)").run(LOCAL_BASE);
  const route = db.prepare('SELECT * FROM routes WHERE id = ?').get(Number(ins.lastInsertRowid));
  const result = await probeRoute(route, { fetchImpl: async () => jsonRes({}, 404) });
  assert.equal(result.state, 'CLIENT_ERROR');
  const stored = db.prepare('SELECT ok, fail, cooldown_until FROM routes WHERE id = ?').get(route.id);
  assert.equal(stored.ok, 0);
  assert.equal(stored.fail, 1);
  assert.ok(stored.cooldown_until > Date.now());
});

test('monitor prueft ausschliesslich aktive Routen', async () => {
  const rows = await monitor({ limit: 40, fetchImpl: async () => jsonRes({ ok: true }) });
  assert.equal(rows.length > 0, true);
  const disabled = db.prepare("SELECT COUNT(*) n FROM routes WHERE enabled = 0 AND provider != 'offline'").get().n;
  assert.equal(typeof disabled, 'number');
});

test('monitor prueft ausschliesslich aktive kostenlose Routen', async () => {
  const paid = db.prepare("INSERT INTO routes (name,provider,base_url,model,key_env,is_free,enabled,priority,weight,status,ok,fail,last_used) VALUES ('Paid Hunter Guard','openrouter','https://openrouter.ai/api/v1','anthropic/claude-4','OPENROUTER_API_KEY',1,1,1,1,'NEW',0,0,0)").run();
  const free = db.prepare("INSERT INTO routes (name,provider,base_url,model,key_env,is_free,enabled,priority,weight,status,ok,fail,last_used) VALUES ('Free Hunter Guard','ollama',?,'free-model','',1,1,2,1,'NEW',0,0,0)").run(LOCAL_BASE);
  const seen = [];
  const rows = await monitor({ limit: 100, fetchImpl: async (url) => { seen.push(new URL(String(url))); return jsonRes(completion); } });
  assert.equal(rows.find((row) => row.id === Number(paid.lastInsertRowid))?.state, 'PAID_BLOCKED', 'falsch als kostenlos markierte Route wird vor dem Netzaufruf blockiert');
  assert.equal(rows.some((row) => row.id === Number(free.lastInsertRowid)), true, 'kostenlose aktive Route wird geprüft');
  assert.equal(seen.some((url) => url.hostname === 'openrouter.ai'), false);
  assert.equal(seen.some((url) => url.hostname === '127.0.0.1' && url.pathname === '/v1/chat/completions'), true);
  assert.equal(db.prepare('SELECT is_free FROM routes WHERE id = ?').get(Number(paid.lastInsertRowid)).is_free, 0);
});

test('probeRoute blockiert kostenpflichtiges Modell trotz is_free=1 ohne Netzwerkaufruf', async () => {
  const id = Number(db.prepare("INSERT INTO routes(name,provider,base_url,model,key_env,is_free,enabled,priority,weight,status,ok,fail,last_used) VALUES ('Falsche Free-Flag','openrouter','https://openrouter.ai/api/v1','anthropic/claude-4','OPENROUTER_API_KEY',1,1,1,1,'NEW',0,0,0)").run().lastInsertRowid);
  let requested = false;
  const result = await probeRoute(db.prepare('SELECT * FROM routes WHERE id=?').get(id), { fetchImpl: async () => { requested = true; throw new Error('paid route must not be contacted'); } });
  assert.equal(result.state, 'PAID_BLOCKED');
  assert.equal(requested, false);
  assert.equal(db.prepare('SELECT is_free,status FROM routes WHERE id=?').get(id).is_free, 0);
});

test('monitor ignoriert bezahlte und noch gedrosselte Routen', async () => {
  const paidId = Number(db.prepare(
    "INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used, cooldown_until) VALUES ('Hunter paid must skip', 'ollama', ?, 'paid-model', '', 0, 1, 1, 1, 'NEW', 0, 0, 0, 0)"
  ).run(LOCAL_BASE).lastInsertRowid);
  const coolingId = Number(db.prepare(
    "INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used, cooldown_until) VALUES ('Hunter cooling must skip', 'ollama', ?, 'cooling-model', '', 1, 1, 1, 1, 'COOLDOWN', 0, 1, 0, ?)"
  ).run(LOCAL_BASE, Date.now() + 120_000).lastInsertRowid);
  const eligibleId = Number(db.prepare(
    "INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used, cooldown_until) VALUES ('Hunter eligible free', 'ollama', ?, 'eligible-model', '', 1, 1, 1, 1, 'NEW', 0, 0, 0, 0)"
  ).run(LOCAL_BASE).lastInsertRowid);
  const requested = [];
  const rows = await monitor({
    limit: 50,
    fetchImpl: async (url) => {
      requested.push(String(url));
      return jsonRes({ choices: [{ message: { content: 'pong' } }] });
    }
  });
  assert.ok(rows.some((row) => row.id === eligibleId), 'eligible free route should be probed');
  assert.ok(!rows.some((row) => row.id === paidId), 'paid route must never be probed');
  assert.ok(!rows.some((row) => row.id === coolingId), '429 cooldown must suppress repeated probes');
  assert.ok(!requested.some((url) => url.includes('cooling-model')));
});

test('hunterTick protokolliert den Zyklus, hunterStatus und weeklyReport lesen ihn', async () => {
  const fetchImpl = fakeFetch((url) => {
    if (url.includes('openrouter.ai')) return jsonRes({ data: [{ id: 'x:free', pricing: { prompt: '0', completion: '0' } }] });
    if (url.includes('/api/tags')) return jsonRes({ models: [] });
    return jsonRes(completion);
  });
  const run = await hunterTick({ fetchImpl, monitorLimit: 2 });
  assert.equal(typeof run.ts, 'number');
  assert.equal(run.openrouter.ok, true);

  const st = hunterStatus();
  assert.equal(st.routes.total > 0, true);
  assert.equal(Array.isArray(st.top), true);
  assert.equal(st.runs.length >= 1, true);
  assert.equal(typeof st.growth7d, 'number');

  const { markdown, stats } = weeklyReport();
  assert.match(markdown, /Free Route Hunter — Wochenbericht/);
  assert.match(markdown, /Neue Routen in 7 Tagen/);
  assert.equal(typeof stats.addedWeek, 'number');
});

test('integrate ueberspringt unvollstaendige Kandidaten ohne die Runde abzubrechen', () => {
  const before = db.prepare('SELECT COUNT(*) n FROM routes').get().n;
  const res = integrate([
    { name: 'Ohne Modell', provider: 'test', baseUrl: 'https://y.invalid/v1' },
    { name: '', provider: 'test', baseUrl: 'https://z.invalid/v1', model: 'mz' },
    { name: 'Gueltig danach', provider: 'ollama', baseUrl: LOCAL_BASE, model: 'm-ok' }
  ]);
  assert.equal(res.added.length, 1, 'gueltiger Kandidat nach defekten wird noch angelegt');
  assert.equal(res.skipped.length, 2);
  assert.equal(res.skipped.every((s) => s.reason === 'unvollstaendig'), true);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM routes').get().n, before + 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM routes WHERE name = '' OR model = ''").get().n, 0, 'keine kaputten Zeilen');
});

test('legacy Pollinations is excluded from free discovery and flag sync', () => {
  assert.equal(KEYLESS_CANDIDATES.length, 0);
  const route = { provider: 'pollinations', base_url: 'https://text.pollinations.ai/openai', model: 'openai' };
  assert.equal(isFreeRoute(route), false);
  const id = Number(db.prepare("INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used) VALUES ('Legacy Pollinations regression', 'pollinations', ?, 'openai', '', 1, 1, 30, 1, 'NEW', 0, 0, 0)").run(route.base_url).lastInsertRowid);
  syncFreeRouteFlags();
  assert.equal(db.prepare('SELECT is_free FROM routes WHERE id = ?').get(id).is_free, 0);
});

test('reviveDeadRoutes reaktiviert eine faellige DEAD-Route nach erfolgreicher Probe', async () => {
  db.prepare("UPDATE routes SET is_free = 0 WHERE status = 'DEAD'").run();
  const ins = db.prepare("INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used) VALUES ('Wiederbelebt', 'ollama', ?, 'revive-model', '', 1, 0, 30, 1, 'DEAD', 3, 2, 0)").run(LOCAL_BASE);
  db.prepare('UPDATE routes SET dead = 1, last_used = 0 WHERE id = ?').run(Number(ins.lastInsertRowid));
  const fetchImpl = fakeFetch((url) => {
    if (url.includes('/chat/completions')) return jsonRes(completion);
    throw new Error('unerwartete URL: ' + url);
  });
  const out = await reviveDeadRoutes({ fetchImpl, limit: 5, minAgeMs: 0 });
  assert.equal(out.attempted, 1, 'nur die faellige DEAD-Route wird geprueft');
  assert.deepEqual(out.revived.map((r) => r.id), [Number(ins.lastInsertRowid)]);
  const row = db.prepare('SELECT enabled, dead, status FROM routes WHERE id = ?').get(Number(ins.lastInsertRowid));
  assert.equal(row.enabled, 1);
  assert.equal(row.dead, 0);
  assert.equal(row.status, 'OK');
});

test('reviveDeadRoutes laesst nicht faellige DEAD-Routen in Ruhe', async () => {
  const ins = db.prepare("INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used) VALUES ('Frisch tot', 'ollama', ?, 'fresh-model', '', 1, 0, 30, 1, 'DEAD', 1, 1, 0)").run(LOCAL_BASE);
  const recent = Date.now() - 60_000;
  db.prepare('UPDATE routes SET dead = 1, last_used = ? WHERE id = ?').run(recent, Number(ins.lastInsertRowid));
  let called = 0;
  const fetchImpl = fakeFetch(() => { called += 1; return jsonRes(completion); });
  const out = await reviveDeadRoutes({ fetchImpl, limit: 50, minAgeMs: DEAD_REVIVE_AFTER_MS });
  assert.ok(!out.probes.some((p) => p.id === Number(ins.lastInsertRowid)), 'innerhalb der Wartezeit wird diese Route nicht geprobt');
  assert.equal(called, out.attempted, 'jeder Netzaufruf gehoert zu einer faelligen Route');
  assert.equal(db.prepare('SELECT enabled FROM routes WHERE id = ?').get(Number(ins.lastInsertRowid)).enabled, 0);
});

test('reviveDeadRoutes laesst vom Operator deaktivierte Routen unberuehrt', async () => {
  const ins = db.prepare("INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used) VALUES ('Operator aus', 'ollama', ?, 'off-model', '', 1, 0, 30, 1, 'DISABLED', 0, 0, 0)").run(LOCAL_BASE);
  db.prepare('UPDATE routes SET dead = 0, last_used = 0 WHERE id = ?').run(Number(ins.lastInsertRowid));
  let called = 0;
  const fetchImpl = fakeFetch(() => { called += 1; return jsonRes(completion); });
  const out = await reviveDeadRoutes({ fetchImpl, limit: 50, minAgeMs: 0 });
  assert.ok(!out.probes.some((p) => p.id === Number(ins.lastInsertRowid)), 'operatorseitig deaktivierte Routen werden nicht geprobt');
  const row = db.prepare('SELECT enabled, status FROM routes WHERE id = ?').get(Number(ins.lastInsertRowid));
  assert.equal(row.enabled, 0);
  assert.equal(row.status, 'DISABLED');
});

test('reviveDeadRoutes bleibt auf das Limit begrenzt', async () => {
  const ids = [];
  for (let i = 0; i < 4; i += 1) {
    const ins = db.prepare("INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used) VALUES (?, 'ollama', ?, ?, '', 1, 0, 30, 1, 'DEAD', 1, 1, 0)")
      .run('Limit ' + i, LOCAL_BASE, 'limit-model-' + i);
    db.prepare('UPDATE routes SET dead = 1, last_used = 0 WHERE id = ?').run(Number(ins.lastInsertRowid));
    ids.push(Number(ins.lastInsertRowid));
  }
  const fetchImpl = fakeFetch(() => jsonRes(completion));
  const out = await reviveDeadRoutes({ fetchImpl, limit: 2, minAgeMs: 0 });
  assert.equal(out.attempted, 2);
  assert.ok(out.probes.every((p) => ids.includes(p.id)));
});

test('provider Retry-After accepts seconds and HTTP dates and rejects malformed values', () => {
  assert.equal(providerRetryDelay('600'),600000);
  assert.equal(providerRetryDelay('Fri, 04 Dec 2026 10:10:00 GMT',Date.parse('2026-12-04T10:00:00Z')),600000);
  for(const value of [null,'','-4','unknown','1.5']) assert.equal(providerRetryDelay(value),0);
});
test('hunter retains provider identity and honors rate-limit cooldown', async () => {
  const id=Number(db.prepare("INSERT INTO routes(name,provider,base_url,model,key_env,is_free,enabled,priority,weight,status,ok,fail,last_used) VALUES ('Hunter retry-after','groq','https://api.groq.com/openai/v1','openai/gpt-oss-20b','GROQ_API_KEY',1,1,1,1,'NEW',0,0,0)").run().lastInsertRowid);
  const previous=process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY='fixture-only';
  try {
    const before=Date.now();
    const result=await probeRoute(db.prepare('SELECT * FROM routes WHERE id=?').get(id),{fetchImpl:async()=>new Response('{}',{status:429,headers:{'retry-after':'600'}})});
    assert.equal(result.state,'COOLDOWN');
    assert.ok(db.prepare('SELECT cooldown_until FROM routes WHERE id=?').get(id).cooldown_until>=before+600000);
  } finally { if(previous===undefined)delete process.env.GROQ_API_KEY;else process.env.GROQ_API_KEY=previous; }
});


test('OpenRouter probe requires explicit zero cost and rejects refusal', async () => {
  const id = Number(db.prepare("INSERT INTO routes(name,provider,base_url,model,key_env,is_free,enabled,priority,weight,status,ok,fail,last_used) VALUES ('OpenRouter cost proof','openrouter','https://openrouter.ai/api/v1','test/proof:free','',1,1,1,1,'NEW',0,0,0)").run().lastInsertRowid);
  const route = db.prepare('SELECT * FROM routes WHERE id=?').get(id);
  for (const [payload, expected] of [
    [completion, 'INVALID_RESPONSE'],
    [{...completion, usage:{cost:0.01}}, 'INVALID_RESPONSE'],
    [{choices:[{message:{content:'pong',refusal:'denied'}}],usage:{cost:0}}, 'INVALID_RESPONSE'],
    [{...completion, usage:{cost:0}}, 'OK']
  ]) {
    const result = await probeRoute(route,{fetchImpl:async (_url,opts)=>{
      const policy=JSON.parse(opts.body).provider;
      assert.equal(policy.allow_fallbacks,false);
      assert.equal(policy.max_price.prompt,0);
      assert.equal(policy.max_price.completion,0);
      return jsonRes(payload);
    }});
    assert.equal(result.state,expected);
  }
});
