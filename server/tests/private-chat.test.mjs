import './_env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { createUser, createSession } from '../auth.mjs';
import { db, now } from '../db.mjs';
import '../deepagent.mjs';
import { initBillingStore } from '../billing.mjs';
import { privatePrompt, completePrivateQuery } from '../private-chat.mjs';
import { isPrivateLocalRoute } from '../llm-config.mjs';

const sample = 'Private synthetic question about the weather.';

test('private mode is explicit; malformed mode, empty prompt and attachments fail closed', async () => {
  assert.deepEqual(privatePrompt({message:'hello'}),{requested:false});
  for (const prefix of ['/privat ', '/private ', 'Privat: ', 'vertraulich: ']) {
    assert.deepEqual(privatePrompt({message:prefix+sample}),{requested:true,prompt:sample});
  }
  assert.deepEqual(privatePrompt({prompt:sample,privacy:'local'}),{requested:true,prompt:sample});
  for(const input of [{message:'/privat'},{message:sample,privacy:'typo'}, {message:'/privat '+sample,attachments:[{}]}, {prompt:'ordinary',message:'/privat '+sample}]){
    const r=await completePrivateQuery(privatePrompt(input),{chatFn:()=>assert.fail('provider called')});
    assert.equal(r.status,400);
  }
  const r=await completePrivateQuery(privatePrompt({message:'/privat '+sample}),{chatFn:async(msg,opts)=>{
    assert.deepEqual(msg,[{role:'user',content:sample}]);
    assert.equal(opts.routeScope,'privateLocalOnly'); assert.equal(opts.allowPaidFallback,false);
    throw Error('SENSITIVE_INTERNAL_ERROR');
  }});
  assert.equal(r.status,503); assert.ok(!JSON.stringify(r.body).includes('SENSITIVE_INTERNAL_ERROR'));
});

test('only numeric loopback + explicit local runtime can receive private input',()=>{
  for(const provider of ['ollama','lmstudio','llamacpp']) assert.equal(isPrivateLocalRoute({provider,base_url:'http://127.0.0.1:1234/v1'}),true);
  for(const [provider,base_url] of [['ollama','https://remote.example/v1'],['ollama','http://localhost:11434/v1'],['openai-compatible','http://127.0.0.1:1234/v1'],['ollama','http://127.0.0.1:11434/v1?x=y'],['ollama','http://user:pass@127.0.0.1:11434/v1'],['vercel-ai-gateway','http://127.0.0.1:1234/v1']]) assert.equal(isPrivateLocalRoute({provider,base_url}),false);
});

async function localRuntime(t, name, status, calls) {
  const s=createServer(async(req,res)=>{
    if(req.url==='/v1/models') {res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({data:[{id:name}]}));}
    if(req.url!=='/v1/chat/completions'){res.writeHead(404);return res.end();}
    let body=''; for await(const chunk of req)body+=chunk;
    calls.push({name,body:JSON.parse(body)});
    const code=status();res.writeHead(code,{'content-type':'application/json'});
    res.end(JSON.stringify(code===200?{model:name,choices:[{message:{content:'Local fixture reply'}}],usage:{total_tokens:12}}:{error:'unavailable'}));
  });
  await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve)); t.after(()=>new Promise(resolve=>s.close(resolve)));
  return `http://127.0.0.1:${s.address().port}/v1`;
}

test('authenticated private HTTP path falls back only to local runtime, never stores project text or starts development',async(t)=>{
  const calls=[];
  const primary=await localRuntime(t,'ollama-fixture',()=>503,calls);
  const secondary=await localRuntime(t,'studio-fixture',()=>503,calls);
  let thirdStatus=200;
  const third=await localRuntime(t,'llama-cpp-fixture',()=>thirdStatus,calls);
  const forbidden=await localRuntime(t,'forbidden-gateway',()=>200,calls);
  const u=createUser({email:'private-local@example.invalid',password:'test-only-password',role:'user'});
  const token=createSession(u.id); const ts=now();
  initBillingStore();
  db.prepare('INSERT INTO billing_customers(user_id,stripe_customer_id,created_at,updated_at) VALUES (?,?,?,?)').run(u.id,'customer-fixture',ts,ts);
  db.prepare('INSERT INTO billing_subscriptions(stripe_subscription_id,user_id,stripe_customer_id,status,updated_at) VALUES (?,?,?,?,?)').run('subscription-fixture',u.id,'customer-fixture','active',ts);
  const projectId=Number(db.prepare('INSERT INTO deep_projects(title,idea,status,created_at,updated_at,owner_user_id) VALUES (?,?,?,?,?,?)').run('Fixture','project context must not be sent','ACTIVE',ts,ts,u.id).lastInsertRowid);
  db.prepare('INSERT INTO routes(name,provider,base_url,model,key_env,is_free,enabled,priority,weight,status,ok,fail,last_used) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run('Forbidden Local Gateway','openai-compatible',forbidden,'auto','',1,1,1,1,'NEW',0,0,0);
  const child=spawn(process.execPath,['server/server.mjs'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',VF_RESUME:'0',VF_LLM_FREE_ONLY:'1',VF_LOCAL_LLM_URL:primary,VF_LOCAL_LLM_MODEL:'auto',VF_LOCAL_LLM_SECONDARY_URL:secondary,VF_LOCAL_LLM_SECONDARY_MODEL:'auto',VF_LOCAL_LLM_TERTIARY_URL:third,VF_LOCAL_LLM_TERTIARY_MODEL:'auto',STRIPE_METER_EVENT_NAME:'private-fixture-meter'},stdio:['ignore','pipe','pipe']});
  let port,output=''; child.stdout.on('data',c=>{output=(output+c).slice(-4096);const m=/Hub laeuft auf http:\/\/127\.0\.0\.1:(\d+)/.exec(output);if(m)port=m[1];});child.stderr.resume();
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await new Promise(r=>child.once('exit',r));}});
  for(let n=0;n<150&&!port;n++){if(child.exitCode!==null)break;await new Promise(r=>setTimeout(r,100));} assert.ok(port,'test hub started');
  const base='http://127.0.0.1:'+port, headers={'content-type':'application/json',authorization:'Bearer '+token};
  const send=(path,body,h=headers)=>fetch(base+path,{method:'POST',headers:h,body:JSON.stringify(body)});
  assert.equal((await send('/api/private/chat',{prompt:sample},{'content-type':'application/json'})).status,401);
  assert.equal((await send('/api/private/chat',{prompt:sample,attachments:[{}]})).status,400);
  const before=db.prepare('SELECT COUNT(*) AS n FROM deep_messages WHERE project_id=?').get(projectId).n;
  const r=await send('/api/deep/projects/'+projectId+'/chat',{message:'/privat '+sample});
  assert.equal(r.status,200); const payload=await r.json(); assert.equal(payload.reply,'Local fixture reply'); assert.equal(payload.private,true);assert.equal(payload.development,null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM deep_messages WHERE project_id=?').get(projectId).n,before);
  await new Promise(r=>setTimeout(r,100));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM billing_usage_outbox WHERE user_id=?').get(u.id).n,0,'private inference is never sent to Stripe metering');
  assert.ok(db.prepare('SELECT tokens_used FROM users WHERE id=?').get(u.id).tokens_used>0,'resource quota is still tracked');
  assert.deepEqual(calls.map(x=>x.name),['ollama-fixture','studio-fixture','llama-cpp-fixture']);
  for(const call of calls)assert.deepEqual(call.body.messages,[{role:'user',content:sample}]);
  thirdStatus=503;
  const failure=await send('/api/nexussphere/complete',{prompt:sample,privacy:'local'}); assert.equal(failure.status,503);
  assert.equal((await failure.json()).error,'PRIVATE_MODEL_UNAVAILABLE');assert.ok(calls.every(c=>c.name!=='forbidden-gateway'));
});
