import test from 'node:test';
import assert from 'node:assert/strict';
import {probeFreeRoutes,retryDelay} from '../free-route-health.mjs';
test('disabled probes never contact providers',async()=>{
 assert.equal((await probeFreeRoutes({env:{},fetcher:()=>{throw Error('unexpected network')}})).status,'DISABLED');
});
test('retry delay handles seconds and dates',()=>{
 assert.equal(retryDelay('60',0),60000);
 assert.equal(retryDelay('Thu, 01 Jan 1970 00:01:00 GMT',0),60000);
});
test('provider cooldown blocks inference',async()=>{
 let calls=0;
 const result=await probeFreeRoutes({env:{OPENROUTER_API_KEY:'test',VF_FREE_ROUTE_PROBES:'true',VF_FREE_ROUTE_APPROVED_MODELS:'a:free'},clock:()=>1000,previous:[{provider:'openrouter',provider_cooldown_until:2000}],fetcher:async()=>{calls++;return {ok:true,json:async()=>({data:[{id:'a:free',pricing:{prompt:'0',completion:'0'}}]})}}});
 assert.equal(calls,1);assert.equal(result.routes.length,0);
});
