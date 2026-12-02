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
