import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.VF_DB = join(mkdtempSync(join(tmpdir(), 'vf-free-routes-')), 'test.db');
const { db } = await import('../db.mjs');
const { scanFreeRoutes, freeRouteCycleStatus } = await import('../free-route-cycle.mjs');

test('scanner registers only official-catalog models with explicit zero input and output prices', async () => {
  const initialRoutes = db.prepare('SELECT COUNT(*) AS count FROM routes').get().count;
  const result = await scanFreeRoutes({
    clock: () => 500,
    fetchFn: async (url) => {
      assert.equal(url, 'https://openrouter.ai/api/v1/models');
      return new Response(JSON.stringify({ data: [
        { id: 'vendor/free-coder:free', pricing: { prompt: '0', completion: '0' } },
        { id: 'vendor/paid:free', pricing: { prompt: '0', completion: '0.000001' } },
        { id: 'vendor/no-price:free', pricing: {} },
        { id: 'https://evil.example/model:free', pricing: { prompt: '0', completion: '0' } }
      ] }), { status: 200 });
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.discovered, 1);
  const route = db.prepare("SELECT * FROM routes WHERE model='vendor/free-coder:free'").get();
  assert.equal(route.provider, 'openrouter');
  assert.equal(route.is_free, 1);
  assert.equal(route.key_env, 'OPENROUTER_API_KEY');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM routes').get().count, initialRoutes + 1);
  assert.equal(freeRouteCycleStatus().summary.discoveredModels, 1);
  await scanFreeRoutes({ fetchFn: async () => new Response(JSON.stringify({ data: [] }), { status: 200 }) });
  assert.equal(db.prepare("SELECT enabled FROM routes WHERE model='vendor/free-coder:free'").get().enabled, 0);
  await scanFreeRoutes({ fetchFn: async () => new Response(JSON.stringify({ data: [
    { id: 'vendor/free-coder:free', pricing: { prompt: '0', completion: '0' } }
  ] }), { status: 200 }) });
  assert.equal(db.prepare("SELECT enabled FROM routes WHERE model='vendor/free-coder:free'").get().enabled, 1);
});

test('scan errors are recorded and do not create routes', async () => {
  const initialRoutes = db.prepare('SELECT COUNT(*) AS count FROM routes').get().count;
  const out = await scanFreeRoutes({ fetchFn: async () => new Response('unavailable', { status: 503 }) });
  assert.equal(out.ok, false);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM routes').get().count, initialRoutes);
  assert.equal(freeRouteCycleStatus().latestScan.status, 'ERROR');
});

test('scanner finds free models beyond 500 paid entries and rejects missing prices', async () => {
  const data = Array.from({length: 500}, (_, i) => ({id: `vendor/paid-${i}:free`, pricing: {prompt: '0', completion: '0.01'}}));
  data.push({id:'vendor/null-price:free',pricing:{prompt:null,completion:''}}, {id:'vendor/late-free:free',pricing:{prompt:'0',completion:'0'}});
  const result = await scanFreeRoutes({fetchFn: async () => new Response(JSON.stringify({data}))});
  assert.equal(result.ok,true);
  assert.equal(result.catalogCount,502);
  assert.equal(result.freeCount,1);
  assert.equal(db.prepare("SELECT enabled FROM routes WHERE model='vendor/late-free:free'").get().enabled,1);
  const malformed = await scanFreeRoutes({fetchFn: async () => new Response('{}')});
  assert.equal(malformed.ok,false);
  assert.equal(db.prepare("SELECT enabled FROM routes WHERE model='vendor/late-free:free'").get().enabled,1);
});

test('large catalogs are discovered over multiple scans without disabling models beyond the batch limit', async () => {
  const data = Array.from({length: 105}, (_, i) => ({id: `batch/model-${i}:free`, pricing: {prompt:'0', completion:'0'}}));
  const fetchFn = async () => new Response(JSON.stringify({data}));
  const first = await scanFreeRoutes({fetchFn});
  assert.equal(first.freeCount, 105);
  assert.equal(first.discovered, 100);
  const second = await scanFreeRoutes({fetchFn});
  assert.equal(second.discovered, 5);
  const third = await scanFreeRoutes({fetchFn});
  assert.equal(third.discovered, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM routes WHERE model LIKE 'batch/%' AND enabled=1").get().n, 105);
  data.splice(104, 1);
  await scanFreeRoutes({fetchFn});
  assert.equal(db.prepare("SELECT enabled FROM routes WHERE model='batch/model-104:free'").get().enabled, 0);
});

 test('catalog disappearance never overwrites operator-disabled routes or unrelated endpoints', async () => {
  const model='vendor/operator-disabled:free';
  const present=()=>new Response(JSON.stringify({data:[{id:model,pricing:{prompt:'0',completion:'0'}}]}));
  await scanFreeRoutes({fetchFn:async()=>present()});
  db.prepare("UPDATE routes SET enabled=0,status='DISABLED' WHERE model=?").run(model);
  db.prepare("INSERT INTO routes(name,provider,base_url,model,enabled,status) VALUES(?,?,?,?,1,'OK')").run('Other endpoint','openrouter','https://other.example/v1',model);
  await scanFreeRoutes({fetchFn:async()=>new Response(JSON.stringify({data:[]}))});
  await scanFreeRoutes({fetchFn:async()=>present()});
  const rows=db.prepare('SELECT base_url,enabled,status FROM routes WHERE model=? ORDER BY base_url').all(model);
  assert.deepEqual(rows.map(x=>[x.base_url,x.enabled,x.status]),[['https://openrouter.ai/api/v1',0,'DISABLED'],['https://other.example/v1',1,'OK']]);
 });

test('free discovery refuses nonzero or unknown ancillary prices', async () => {
  const data = [
    {id:'cost/paid-request:free',pricing:{prompt:'0',completion:'0',request:'0.01'}},
    {id:'cost/paid-image:free',pricing:{prompt:'0',completion:'0',image:'0.001'}},
    {id:'cost/unknown-tool:free',pricing:{prompt:'0',completion:'0',web_search:null}},
    {id:'cost/zero:free',pricing:{prompt:'0',completion:'0',request:'0.000',image:0}}
  ];
  const out = await scanFreeRoutes({fetchFn:async(url,options)=>{
    assert.equal(options.redirect,'error');
    return Response.json({data});
  }});
  assert.equal(out.freeCount,1);
  assert.deepEqual(db.prepare("SELECT model FROM routes WHERE model LIKE 'cost/%'").all().map(row=>row.model),['cost/zero:free']);
});

test('scan disables an existing discovered model when the catalog contradicts its zero price', async () => {
  const model = 'contract/duplicate-price:free';
  const zero = { id: model, pricing: { prompt: '0', completion: '0' } };
  const unknown = { id: model, pricing: { prompt: '0', completion: '0', request: null } };
  const scan = (data) => scanFreeRoutes({ fetchFn: async () => Response.json({ data }) });
  assert.equal((await scan([zero])).freeCount, 1);
  assert.equal((await scan([zero, unknown])).freeCount, 0);
  assert.equal(db.prepare('SELECT enabled FROM routes WHERE model=?').get(model).enabled, 0);
});
