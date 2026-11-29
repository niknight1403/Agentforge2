import {test} from 'node:test';
import assert from 'node:assert/strict';
import {probeExternalMcp,parseProbeReply} from '../mcp-external-probe-handshake.mjs';
const reply=(id,result)=>({status:'received',contentType:'application/json',body:JSON.stringify({jsonrpc:'2.0',id,result})});
test('handshake propagates negotiated metadata',async()=>{
 const calls=[];
 const result=await probeExternalMcp({},async req=>{
  calls.push(req);
  if(req.closeSession) return {status:'received'};
  if(req.payload.method==='initialize') return {...reply(1,{protocolVersion:'2025-03-26',capabilities:{tools:{}}}),sessionId:'fixture-session'};
  if(req.payload.method==='notifications/initialized') return {status:'received'};
  return reply(2,{tools:[{name:'read'}]});
 });
 assert.deepEqual(result,{status:'verified_discovery',toolCount:1,protocolVersion:'2025-03-26'});
 assert.deepEqual(calls.map(c=>c.closeSession?'cleanup':c.payload.method),['initialize','notifications/initialized','tools/list','cleanup']);
 assert.equal(calls[2].sessionId,'fixture-session');
 assert.equal(calls[2].protocolVersion,'2025-03-26');
});
test('SSE response matches request ID',()=>{
 assert.deepEqual(parseProbeReply({contentType:'text/event-stream',body:'data: {"jsonrpc":"2.0","id":2,"result":{"tools":[]}}\n\n'},2),{tools:[]});
 assert.throws(()=>parseProbeReply(reply(3,{}),2));
});
test('missing credentials stop handshake immediately',async()=>{
 let count=0;
 const result=await probeExternalMcp({},async()=>{count++;return {status:'disabled',reason:'missing_token'};});
 assert.equal(count,1);assert.equal(result.reason,'missing_token');
});
test('unsupported capabilities fail closed',async()=>{
 await assert.rejects(probeExternalMcp({},async()=>reply(1,{protocolVersion:'2025-03-26',capabilities:{}})),/Unsupported/);
});

test('invalid initialize response still cleans up assigned session',async()=>{
 let cleaned=false;
 await assert.rejects(probeExternalMcp({},async req=>{
  if(req.closeSession){cleaned=true;assert.equal(req.sessionId,'fixture-session');return {status:'received'};}
  return {...reply(1,{protocolVersion:'invalid',capabilities:{}}),sessionId:'fixture-session'};
 }),/Unsupported/);
 assert.equal(cleaned,true);
});

test('successful discovery fails closed when cleanup fails',async()=>{
 await assert.rejects(probeExternalMcp({},async req=>{
  if(req.closeSession) throw new Error('fixture');
  if(req.payload.method==='initialize') return {...reply(1,{protocolVersion:'2025-03-26',capabilities:{tools:{}}}),sessionId:'fixture-session'};
  if(req.payload.method==='notifications/initialized') return {status:'received'};
  return reply(2,{tools:[]});
 }),/cleanup unconfirmed/);
});
