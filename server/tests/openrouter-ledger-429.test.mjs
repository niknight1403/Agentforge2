import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';

process.env.VF_ROUTE_LEDGER = '1';
process.env.LLM_LOCAL_ONLY = '0';
process.env.VF_OPENROUTER_ONLY = '1';
process.env.VF_LLM_FREE_ONLY = '1';
process.env.VF_ROUTE_LEDGER_STATE = join(process.env.VF_WORKSPACE, 'openrouter-route-ledger.json');
process.env.OPENROUTER_API_KEY = 'fixture-openrouter-ledger-key';

const { db } = await import('../db.mjs');
const { chat } = await import('../llm.mjs');
const { routeAdmission } = await import('../route-selection.mjs');

const models = [
  'prime-intellect/intellect-4:free',
  'recursive/flint-v1.1:free'
];

test('Ledger aktiviert: OpenRouter-Free-429 sperrt nur das Modell und faellt auf zweite Free-Route zurueck', async () => {
  assert.equal(routeAdmission.enabled, true);
  assert.equal(routeAdmission.localOnly, false);

  const originalFetch = globalThis.fetch;
  const seen = [];
  db.exec('DELETE FROM routes');
  db.prepare('DELETE FROM secrets WHERE name=?').run('OPENROUTER_API_KEY');
  const add = db.prepare(
    "INSERT INTO routes(name,provider,base_url,model,key_env,is_free,enabled,priority,weight,status,ok,fail,last_used) VALUES (?,?,?,?,?,1,1,?,1,'NEW',0,0,0)"
  );
  const firstId = Number(add.run(
    'OpenRouter ledger free 1', 'openrouter', 'https://openrouter.ai/api/v1', models[0], 'OPENROUTER_API_KEY', 1
  ).lastInsertRowid);
  const secondId = Number(add.run(
    'OpenRouter ledger free 2', 'openrouter', 'https://openrouter.ai/api/v1', models[1], 'OPENROUTER_API_KEY', 2
  ).lastInsertRowid);

  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    seen.push(body.model);
    if (body.model === models[0]) {
      return new Response(JSON.stringify({ error: { message: 'free-model quota exhausted' } }), {
        status: 429,
        headers: { 'content-type': 'application/json', 'retry-after': '120' }
      });
    }
    return new Response(JSON.stringify({
      choices: [{ message: { content: 'Second free route answered' } }],
      model: body.model,
      usage: { total_tokens: 4 }
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  try {
    const out = await chat([{ role: 'user', content: 'fixture' }], { strategy: 'FALLBACK' });
    assert.equal(out.content, 'Second free route answered');
    assert.deepEqual(seen, models, 'The ledger must not turn one model 429 into an account-wide block');

    const status = routeAdmission.status();
    const first = status.find((route) => route.id === String(firstId));
    const second = status.find((route) => route.id === String(secondId));
    assert.equal(first?.cooldownReason, 'model_rate_limit');
    assert.ok(first?.cooldownMs > 0, 'The 429 route should receive a model-specific cooldown');
    assert.equal(second?.usable, true, 'The other free model must remain usable after the first succeeds');
    assert.equal(routeAdmission.ledger.get(String(secondId))?.successes, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
