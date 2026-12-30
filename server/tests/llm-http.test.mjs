import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
process.env.VF_DB=join(mkdtempSync(join(tmpdir(),'llm-http-')),'db');
process.env.VF_ROUTE_LEDGER='0';
process.env.LLM_LOCAL_ONLY='0';
const {db}=await import('../db.mjs');
const {chat}=await import('../llm.mjs');
const servers=[];
after(()=>servers.forEach(s=>s.close()));
async function listen(handler){const s=http.createServer(handler);servers.push(s);await new Promise(r=>s.listen(0,'127.0.0.1',r));return `http://127.0.0.1:${s.address().port}/v1`;}
const send=(res,status,data,retryAfter='180')=>{res.writeHead(status,{'content-type':'application/json','retry-after':retryAfter});res.end(JSON.stringify(data));};
test('Reale HTTP-Kaskade: 429 -> lokale Modell-Erkennung -> Chat; Retry-After bleibt erhalten',async()=>{
 let calls=0,model;
 const primary=await listen((_,r)=>{calls++;send(r,429,{error:'rate limited'},'3600');});
 const local=await listen((req,res)=>{
  if(req.url==='/v1/models')return send(res,200,{data:[{id:'installed-model'}]});
  let body='';req.on('data',c=>body+=c);req.on('end',()=>{model=JSON.parse(body).model;send(res,200,{choices:[{message:{content:'Fixture model response'}}],model,usage:{total_tokens:4}});});
 });
 db.exec('DELETE FROM routes');
 db.prepare('INSERT INTO routes(name,provider,base_url,model,priority) VALUES (?,?,?,?,?)').run('Test primary','gemini',primary,'cloud-model',1);
 db.prepare('UPDATE routes SET fail=49 WHERE name=?').run('Test primary');
 db.prepare('INSERT INTO routes(name,provider,base_url,model,priority) VALUES (?,?,?,?,?)').run('Test local','ollama',local,'auto',2);
 const out=await chat([{role:'user',content:'test'}]);assert.equal(out.offline,false);assert.equal(model,'installed-model');assert.equal(out.content,'Fixture model response');assert.equal(calls,1);
 const row=db.prepare('SELECT cooldown_until,fail,enabled FROM routes WHERE name=?').get('Test primary');assert.ok(row.cooldown_until>Date.now()+3590000);assert.equal(row.fail,50);assert.equal(row.enabled,1,'Temporary quota errors must not permanently disable a route');
 await chat([{role:'user',content:'again'}]);assert.equal(calls,1,'Cooldown darf nicht sofort erneut versucht werden');
});

test('Rate-limited credentials do not open the circuit for another configured credential',async()=>{
 let rejected=0,accepted=0;
 const endpoint=await listen((req,res)=>{
  req.resume();
  if(req.headers.authorization==='Bearer fixture-blocked'){rejected++;return send(res,429,{error:'quota'});}
  accepted++;return send(res,200,{choices:[{message:{content:'Configured healthy credential works'}}]});
 });
 db.exec('DELETE FROM routes');
 db.prepare('INSERT OR REPLACE INTO secrets(name,value,updated_at) VALUES (?,?,0)').run('CIRCUIT_BAD_FIXTURE','fixture-blocked');
 db.prepare('INSERT OR REPLACE INTO secrets(name,value,updated_at) VALUES (?,?,0)').run('CIRCUIT_GOOD_FIXTURE','fixture-healthy');
 const add=db.prepare('INSERT INTO routes(name,provider,base_url,model,key_env,priority) VALUES (?,?,?,?,?,?)');
 add.run('Quota exhausted','groq',endpoint,'one','CIRCUIT_BAD_FIXTURE',1);
 add.run('Independent credential','groq',endpoint,'two','CIRCUIT_GOOD_FIXTURE',2);
 const old=process.env.VF_LLM_FREE_ONLY;process.env.VF_LLM_FREE_ONLY='0';
 try{
  const outputs=await Promise.all(Array.from({length:3},()=>chat([{role:'user',content:'fixture'}],{strategy:'FALLBACK'})));
  assert.equal(outputs.length,3);assert.ok(outputs.every(x=>x.content==='Configured healthy credential works'));
  assert.ok(rejected>=1 && rejected<=3,'The blocked credential must be tried, but repeated calls may be correctly suppressed');
  assert.equal(accepted,3,'An independent healthy credential must complete every request');
 }finally{if(old===undefined)delete process.env.VF_LLM_FREE_ONLY;else process.env.VF_LLM_FREE_ONLY=old;}
});

test('Cerebras-shaped route: Bearer from secrets, /chat/completions, 429 failover to next route',async()=>{
 // Local stub stands in for https://api.cerebras.ai/v1/chat/completions: the
 // policy-validated baseUrl is joined with /chat/completions in llm.mjs, so
 // the stub captures the exact URL path + Authorization header shape.
 let cerebrasCalls=0,seen={};
 const cerebras=await listen((req,res)=>{
   let body='';req.on('data',c=>body+=c);req.on('end',()=>{
     cerebrasCalls++;seen={url:req.url,auth:req.headers.authorization,body:JSON.parse(body||'{}')};
     send(res,429,{error:'rate limited'});
   });
 });
 let fallbackCalls=0,fallbackModel;
 const fallback=await listen((req,res)=>{
  if(req.url==='/v1/models')return send(res,200,{data:[{id:'installed-local-model'}]});
  fallbackCalls++;fallbackModel=req.headers.authorization;
  let body='';req.on('data',c=>body+=c);req.on('end',()=>{
    const payload=JSON.parse(body||'{}');
    send(res,200,{choices:[{message:{content:'Fallback after Cerebras 429'}}],model:payload.model||'installed-local-model',usage:{total_tokens:4}});
  });
 });
 db.exec('DELETE FROM routes');
 db.prepare('INSERT OR REPLACE INTO secrets(name,value,updated_at) VALUES (?,?,0)').run('CEREBRAS_API_KEY','fixture-cerebras-key');
 const add=db.prepare('INSERT INTO routes(name,provider,base_url,model,key_env,priority,weight,status) VALUES (?,?,?,?,?,?,1,\'NEW\')');
 add.run('Cerebras GPT-OSS 120B','cerebras',cerebras,'gpt-oss-120b','CEREBRAS_API_KEY',2);
 add.run('Fallback local','ollama',fallback,'auto','',3);
 const old=process.env.VF_LLM_FREE_ONLY;process.env.VF_LLM_FREE_ONLY='0';
 try{
  const out=await chat([{role:'user',content:'fixture'}],{strategy:'FALLBACK'});
  assert.equal(out.content,'Fallback after Cerebras 429');
  assert.equal(cerebrasCalls,1);assert.equal(fallbackCalls,1);
  assert.equal(seen.url,'/v1/chat/completions');
  assert.equal(seen.auth,'Bearer fixture-cerebras-key');
  assert.equal(seen.body.model,'gpt-oss-120b');
 }finally{if(old===undefined)delete process.env.VF_LLM_FREE_ONLY;else process.env.VF_LLM_FREE_ONLY=old;}
});

test('Local discovery and completion share a single provider deadline',async()=>{
 const endpoint=await listen((req,res)=>{
  req.resume();
  setTimeout(()=>send(res,200,req.url.endsWith('/models')?{data:[{id:'deadline-fixture'}]}:{choices:[{message:{content:'too late'}}]}),130);
 });
 db.exec('DELETE FROM routes');db.prepare('INSERT INTO routes(name,provider,base_url,model,priority) VALUES (?,?,?,?,?)').run('Shared deadline','ollama',endpoint,'auto',1);
 // Both fixture responses need 130ms: an incorrect fresh 200ms completion deadline
 // would succeed; a shared deadline must reject with TIMEOUT. Avoid flaky
 // wall-clock limits when CI is running hundreds of tests concurrently.
 await assert.rejects(chat([{role:'user',content:'fixture'}],{timeoutMs:200}),e=>e.code==='LLM_UNAVAILABLE'&&e.attempts[0].code==='TIMEOUT');
});

test('A provider failure cannot shorten a cooldown persisted while the request was in flight',async()=>{
 let persisted;
 const endpoint=await listen((req,res)=>{
  req.resume();
  persisted=Date.now()+3600000;
  db.prepare('UPDATE routes SET cooldown_until=? WHERE name=?').run(persisted,'Concurrent cooldown fixture');
  send(res,429,{error:'quota'},'120');
 });
 db.exec('DELETE FROM routes');
 db.prepare('INSERT INTO routes(name,provider,base_url,model,priority) VALUES (?,?,?,?,?)').run('Concurrent cooldown fixture','gemini',endpoint,'cloud-model',1);
 await assert.rejects(chat([{role:'user',content:'fixture'}]),e=>e.code==='LLM_UNAVAILABLE');
 assert.ok(persisted>0,'Provider must have received the request');
 assert.equal(db.prepare('SELECT cooldown_until FROM routes WHERE name=?').get('Concurrent cooldown fixture').cooldown_until,persisted);
});

test('OpenRouter-only requests pin an exact free model, set a zero price ceiling, and disable upstream provider fallbacks',async()=>{
 const envKeys=['VF_OPENROUTER_ONLY','VF_LLM_FREE_ONLY','OPENROUTER_API_KEY'];
 const previous=new Map(envKeys.map(key=>[key,process.env[key]]));
 const originalFetch=globalThis.fetch;
 let captured;
 process.env.VF_OPENROUTER_ONLY='1';process.env.VF_LLM_FREE_ONLY='1';process.env.OPENROUTER_API_KEY='fixture-openrouter-key';
 db.exec('DELETE FROM routes');
 db.prepare('INSERT INTO routes(name,provider,base_url,model,key_env,is_free,enabled,priority,weight,status,ok,fail,last_used) VALUES (?,?,?,?,?,1,1,1,1,\'NEW\',0,0,0)')
  .run('OpenRouter exact free','openrouter','https://openrouter.ai/api/v1','prime-intellect/intellect-4:free','OPENROUTER_API_KEY');
 globalThis.fetch=async(url,init)=>{
  captured={url:String(url),authorization:init.headers.Authorization,body:JSON.parse(init.body)};
  return new Response(JSON.stringify({choices:[{message:{content:'Verified free OpenRouter answer'}}],model:'prime-intellect/intellect-4:free',usage:{total_tokens:4}}),{status:200,headers:{'content-type':'application/json'}});
 };
 try{
  const out=await chat([{role:'user',content:'fixture'}],{strategy:'FALLBACK'});
  assert.equal(out.content,'Verified free OpenRouter answer');
  assert.equal(captured.url,'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(captured.authorization,'Bearer fixture-openrouter-key');
  assert.deepEqual(captured.body.provider,{allow_fallbacks:false,max_price:{prompt:0,completion:0,request:0,image:0}});
  assert.equal(captured.body.plugins,undefined);
 }finally{
  globalThis.fetch=originalFetch;
 for(const [key,value] of previous){if(value==null)delete process.env[key];else process.env[key]=value;}
 }
});

test('OpenRouter Free-Modelle verbrauchen dasselbe kontoweite RPM-Fenster',async()=>{
 const envKeys=['VF_OPENROUTER_ONLY','VF_LLM_FREE_ONLY','VF_RPM_OPENROUTER','OPENROUTER_API_KEY'];
 const previous=new Map(envKeys.map(key=>[key,process.env[key]]));
 const originalFetch=globalThis.fetch;
 const models=['prime-intellect/intellect-4:free','recursive/flint-v1.1:free'];
 const seen=[];
 process.env.VF_OPENROUTER_ONLY='1';process.env.VF_LLM_FREE_ONLY='1';process.env.VF_RPM_OPENROUTER='1';
 process.env.OPENROUTER_API_KEY='fixture-openrouter-shared-rpm-key';
 db.exec('DELETE FROM routes');
 db.prepare('DELETE FROM secrets WHERE name=?').run('OPENROUTER_API_KEY');
 const add=db.prepare('INSERT INTO routes(name,provider,base_url,model,key_env,is_free,enabled,priority,weight,status,ok,fail,last_used) VALUES (?,?,?,?,?,1,1,?,1,\'NEW\',0,0,0)');
 models.forEach((model,index)=>add.run(`OpenRouter shared RPM ${index+1}`,'openrouter','https://openrouter.ai/api/v1',model,'OPENROUTER_API_KEY',index+1));
 globalThis.fetch=async(_url,init)=>{
  const model=JSON.parse(init.body).model;seen.push(model);
  return new Response(JSON.stringify({choices:[{message:{content:'First request used the shared bucket'}}],model,usage:{total_tokens:4}}),{status:200,headers:{'content-type':'application/json'}});
 };
 try{
  const first=await chat([{role:'user',content:'fixture'}],{strategy:'FALLBACK'});
  assert.equal(first.content,'First request used the shared bucket');
  await assert.rejects(chat([{role:'user',content:'fixture'}],{strategy:'FALLBACK'}),error=>
   error.code==='LLM_UNAVAILABLE'&&error.attempts.length===2&&error.attempts.every(attempt=>attempt.code==='BUSY'));
  assert.deepEqual(seen,[models[0]],'The second model must share the first model’s account RPM bucket and be blocked before HTTP');
 }finally{
  globalThis.fetch=originalFetch;
  for(const [key,value] of previous){if(value==null)delete process.env[key];else process.env[key]=value;}
 }
});

test('OpenRouter free models continue after three model-specific 429s without breaking the shared account RPM bucket',async()=>{
 const envKeys=['VF_OPENROUTER_ONLY','VF_LLM_FREE_ONLY','OPENROUTER_API_KEY'];
 const previous=new Map(envKeys.map(key=>[key,process.env[key]]));
 const originalFetch=globalThis.fetch;
 const models=['prime-intellect/intellect-4:free','recursive/flint-v1.1:free','scaledown/toolcall:free','liquid/lfm-3-1.7b:free'];
 const seen=[];
 process.env.VF_OPENROUTER_ONLY='1';process.env.VF_LLM_FREE_ONLY='1';process.env.OPENROUTER_API_KEY='fixture-openrouter-cascade-key';
 db.exec('DELETE FROM routes');
 const add=db.prepare('INSERT INTO routes(name,provider,base_url,model,key_env,is_free,enabled,priority,weight,status,ok,fail,last_used) VALUES (?,?,?,?,?,1,1,?,1,\'NEW\',0,0,0)');
 models.forEach((model,index)=>add.run(`OpenRouter free ${index+1}`,'openrouter','https://openrouter.ai/api/v1',model,'OPENROUTER_API_KEY',index+1));
 globalThis.fetch=async(_url,init)=>{
  const body=JSON.parse(init.body);seen.push(body.model);
  if(body.model!==models[3])return new Response(JSON.stringify({error:{message:'quota exhausted'}}),{status:429,headers:{'content-type':'application/json','retry-after':'120'}});
  return new Response(JSON.stringify({choices:[{message:{content:'Fourth free model answered'}}],model:body.model,usage:{total_tokens:4}}),{status:200,headers:{'content-type':'application/json'}});
 };
 try{
  const out=await chat([{role:'user',content:'fixture'}],{strategy:'FALLBACK'});
  assert.equal(out.content,'Fourth free model answered');
  assert.deepEqual(seen,models,'A quota 429 must cool only that exact free model, not the account circuit');
 }finally{
  globalThis.fetch=originalFetch;
  for(const [key,value] of previous){if(value==null)delete process.env[key];else process.env[key]=value;}
 }
});
