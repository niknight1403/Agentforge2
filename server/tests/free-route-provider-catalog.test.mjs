import test from 'node:test';
import assert from 'node:assert/strict';
import {discoverProviderCatalog} from '../free-route-provider-catalog.mjs';
test('only configured provider is queried; discovery cannot activate paid models',async()=>{
 let calls=0;
 const results=await discoverProviderCatalog({env:{GROQ_API_KEY:'test-key'},fetcher:async(url,opts)=>{
 calls++;assert.equal(url,'https://api.groq.com/openai/v1/models');assert.equal(opts.redirect,'error');
 return {ok:true,json:async()=>({data:[{id:'model',base_url:'https://untrusted.invalid',cost_verified:true}]})};
 }});
 assert.equal(calls,1);
 const route=results.find(r=>r.provider==='groq').routes[0];
 assert.equal(route.cost_verified,false);assert.equal(route.status,'UNVERIFIED');assert.equal(route.base_url,'https://api.groq.com/openai/v1');
});
