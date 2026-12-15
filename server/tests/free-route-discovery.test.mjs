import test from 'node:test';
import assert from 'node:assert/strict';
import {selectFreeModels,discoverFreeOpenRouter} from '../free-route-discovery.mjs';
test('rejects paid, unknown and ancillary charges',()=>{
 const model=(id,pricing)=>({id,pricing});
 assert.deepEqual(selectFreeModels({data:[model('a:free',{prompt:'0',completion:'0.0'}),model('b:free',{prompt:'0',completion:'0',request:'1'}),model('c:free',{prompt:'0'}),model('d',{prompt:'0',completion:'0'})]}),['a:free']);
});
test('discovery never sends credentials or inference',async()=>{
 const routes=await discoverFreeOpenRouter({fetcher:async(url,opts)=>{
 assert.equal(url,'https://openrouter.ai/api/v1/models');assert.equal(opts.redirect,'error');assert.equal(opts.headers,undefined);
 return {ok:true,json:async()=>({data:[{id:'a:free',pricing:{prompt:'0',completion:'0'}}]})};
 }});
 assert.equal(routes[0].status,'UNVERIFIED');
});

test('conflicting duplicate model prices never qualify a free route', () => {
 const free = { id: 'vendor/ambiguous:free', pricing: { prompt: '0', completion: '0' } };
 const uncertain = { id: free.id, pricing: { prompt: '0', completion: null } };
 const explicitlyFree = { id: 'vendor/clear:free', pricing: { prompt: 0, completion: '0.00', request: 0 } };
 for (const pair of [[free, uncertain], [uncertain, free]]) {
  assert.deepEqual(selectFreeModels({ data: [...pair, explicitlyFree] }), [explicitlyFree.id]);
 }
});

test('missing or nonzero reported inference cost is not proof of a free route', async () => {
 const { probeFreeRoutes } = await import('../free-route-health.mjs');
 for (const usage of [undefined, {}, { cost: '0' }, { cost: 0.0001 }, { cost: 0 }]) {
  const calls = [];
  const result = await probeFreeRoutes({
   env: { OPENROUTER_API_KEY: 'synthetic-test', VF_FREE_ROUTE_PROBES: 'true', VF_FREE_ROUTE_APPROVED_MODELS: 'verified:free' },
   clock: () => 10,
   fetcher: async (url, opts) => {
    calls.push(url);
    if (calls.length === 1) return Response.json({ data: [{ id: 'verified:free', pricing: { prompt: '0', completion: '0' } }] });
    const body = JSON.parse(opts.body);
    assert.deepEqual(Object.values(body.provider.max_price), [0, 0, 0, 0, 0]);
    assert.equal(body.provider.allow_fallbacks, false);
    return Response.json({ choices: [{ message: { content: 'OK' } }], usage });
   },
  });
  assert.equal(calls.length, 2);
  assert.equal(result.routes[0].cost_verified, usage?.cost === 0);
  assert.equal(result.routes[0].status, usage?.cost === 0 ? 'healthy' : 'quarantined');
 }
});
