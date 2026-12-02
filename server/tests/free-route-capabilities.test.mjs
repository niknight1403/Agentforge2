import test from 'node:test';
import assert from 'node:assert/strict';
import {declaredCapabilities,rankVerifiedRoutes} from '../free-route-capabilities.mjs';
test('unknown capabilities remain unknown',()=>assert.deepEqual(declaredCapabilities({id:'vision-tools'}),{context_length:null,supports_tools:false,supports_vision:false}));
test('declared metadata is parsed strictly',()=>assert.deepEqual(declaredCapabilities({context_length:32768,supported_parameters:['tools'],architecture:{input_modalities:['text','image']}}),{context_length:32768,supports_tools:true,supports_vision:true}));
test('preferred routes cannot bypass verification or requirements',()=>{
 const base={status:'healthy',cost_verified:true,verified_until:100,context_length:32768,tools_verified:true,latency_ms:20};
 const rows=[{...base,route_id:'a'},{...base,route_id:'b',cost_verified:false},{...base,route_id:'c',tools_verified:false},{...base,route_id:'d',verified_until:1}];
 assert.deepEqual(rankVerifiedRoutes(rows,{now:2,requiresTools:true,preferredRouteId:'b'}).map(r=>r.route_id),['a']);
});
test('ranking supports latency, context and preferred route',()=>{
 const base={status:'healthy',cost_verified:true,verified_until:100};
 const rows=[{...base,route_id:'fast',latency_ms:10,context_length:4096},{...base,route_id:'large',latency_ms:100,context_length:65536}];
 for(const [mode,expected] of [['latency','fast'],['context','large'],['balanced','large']])assert.equal(rankVerifiedRoutes(rows,{now:2,priorityMode:mode})[0].route_id,expected);
 assert.equal(rankVerifiedRoutes(rows,{now:2,preferredRouteId:'large'})[0].route_id,'large');
});
