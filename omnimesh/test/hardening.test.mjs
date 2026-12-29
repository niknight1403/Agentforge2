import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, symlinkSync, linkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { selectedInput } from '../inputs.mjs';
import { createMesh } from '../mesh.mjs';
import { MeshError, makeRedactor, parseRegistry } from '../registry.mjs';
import { assertPublicText } from '../security.mjs';
import { exchange } from '../transports.mjs';

const route=(id,fields={})=>({id,kind:'llm_api',model:'fixture',endpoint_env:id.toUpperCase()+'_URL',
  capabilities:['text'],max_concurrency:2,timeout_ms:1000,cost_tier:'free',trust_level:'trusted',...fields});
const prompt={mode:'cascade',prompt:'A short public test'};
const response=text=>({text,tokens:{input:1,output:1}});
const temporary=t=>{
  const dir=mkdtempSync(join(tmpdir(),'omni-regression-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
};
const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../cli.mjs',import.meta.url)),...args],
  {encoding:'utf8',env:{},timeout:5000});

test('no eligible routes cannot produce a green CLI probe',()=>{
  const result=cli('--probe');
  assert.equal(result.status,2);
  assert.deepEqual(JSON.parse(result.stdout).results,[]);
  assert.equal(JSON.parse(result.stdout).healthy,false);
});

test('probe requires explicit positive adapter evidence and all eligible routes',async()=>{
  for (const [value,expected] of [[undefined,false],[{ok:false},false],[{ok:true},true]]) {
    const m=createMesh([route('a')],{env:{A_URL:'https://a.example'},replay:()=>value});
    const result=await m.run({mode:'probe'});
    assert.equal(result.healthy,expected);
    assert.equal(result.results[0].ok,expected);
  }
});

test('a malformed replay file never degrades into a live request',t=>{
  const file=join(temporary(t),'bad.json');
  for(const text of ['false','null','0','[]']) {
    writeFileSync(file,text);
    const result=cli('--probe','--replay',file);
    assert.equal(result.status,1);
    assert.equal(JSON.parse(result.stderr).error,'INVALID_REPLAY');
  }
});

test('same endpoint and payload are tried once even when route aliases exist',async()=>{
  for (const status of [401,403,429,503]) {
    const attempts=[];
    const m=createMesh([route('a'),route('b'),route('c')],{
      env:{A_URL:'https://a.example',B_URL:'https://a.example/',C_URL:'https://c.example'},
      replay:r=>{
        attempts.push(r.id);
        if(r.id!=='c') throw new MeshError('HTTP_ERROR',{status});
        return response('alternative');
      },
    });
    assert.equal((await m.run(prompt)).routeId,'c');
    assert.deepEqual(attempts,['a','c']);
  }
});

test('a renamed failure domain cannot make a duplicate endpoint an independent judge',async()=>{
  let calls=0;
  const m=createMesh([route('a'),route('b'),route('judge',{failure_domain:'different',capabilities:['verify']})],
    {env:{A_URL:'https://a.example',B_URL:'https://b.example',JUDGE_URL:'https://a.example'},replay:()=>{calls++;}});
  await assert.rejects(m.run({...prompt,mode:'ensemble_verify'}),{code:'ENSEMBLE_NEEDS_INDEPENDENT_JUDGE'});
  assert.equal(calls,0);
});

test('circuit transition produces a redacted alert and invalid usage cannot credit budget',async()=>{
  const logs=[];
  const m=createMesh([route('a',{failure_threshold:1,token_budget:1000})],{
    env:{A_URL:'https://a.example'},now:()=>1000,log:e=>logs.push(e),
    replay:()=>({text:'unusable',tokens:{input:-10,output:1}}),
  });
  await assert.rejects(m.run(prompt),{code:'NO_ROUTE_SUCCEEDED'});
  assert.equal(logs[0].alert.type,'route_quarantined');
  assert.equal(logs[0].alert.retry_at_ms,31000);
  assert.equal(logs[0].outcome,'INVALID_TOKEN_USAGE');
  assert.equal(JSON.stringify(logs).includes(prompt.prompt),false);
  assert.equal(m.metrics()[0].input_tokens,0);
  assert.ok(m.metrics()[0].remaining_token_estimate<1000);
});

test('GPU wire format rejects unexpected fields, wrong challenge shape and invalid usage',async()=>{
  const [gpu]=parseRegistry([route('gpu',{kind:'gpu_worker',trust_level:'untrusted_quarantine'})],
    {GPU_URL:'https://gpu.example'});
  const challenge={nonce:'fixture',timestamp_ms:1000};
  const call=extra=>exchange(gpu,'model',{prompt:'normal',maxTokens:10,challenge},AbortSignal.timeout(1000),
    async()=>Response.json({text:'safe',challenge,...extra}));
  for (const extra of [{tool_call:{}},{usage:{prompt_tokens:'1'}},{usage:{billing:10}},
    {challenge:{...challenge,extra:true}},{challenge:{nonce:'fixture'}}]) {
    await assert.rejects(call(extra),{code:'INVALID_QUARANTINE_RESULT'});
  }
  assert.equal((await call({usage:{completion_tokens:2}})).text,'safe');
});

test('cookies, hidden controls, single-label hosts, and env fragments stay local',()=>{
  const redact=makeRedactor([],{});
  for (const value of ['Cookie: sid=opaque','X-Api-Key: example','SESSIONID=abcdef',
    'https://intranet/report','public\u200btext','APP_MODE=debug','gho_'+'z'.repeat(18)]) {
    assert.throws(()=>assertPublicText(value,redact),{code:'OUTBOUND_POLICY_BLOCK'});
  }
});

test('selected repository inputs exclude paths and reject links, configs and sensitive content',t=>{
  const root=temporary(t);
  const req={mode:'fan_out_map_reduce'};
  writeFileSync(join(root,'readme.md'),'A public page');
  writeFileSync(join(root,'notes.txt'),'Second page');
  const data=selectedInput(req,root,['readme.md','notes.txt'],{});
  assert.deepEqual(data.prompt.split('\n').map(line=>JSON.parse(line).content),['A public page','Second page']);
  assert.ok(!data.prompt.includes(root) && !data.prompt.includes('readme.md'));
  symlinkSync(join(root,'notes.txt'),join(root,'link.txt'));
  for(const file of ['../outside.md','/outside.md','link.txt','config.js','.env','tokens.txt']) {
    assert.throws(()=>selectedInput(req,root,[file],{}),{code:'FILE_POLICY'});
  }
  linkSync(join(root,'readme.md'),join(root,'copy.md'));
  assert.throws(()=>selectedInput(req,root,['copy.md'],{}),{code:'FILE_POLICY'});
  writeFileSync(join(root,'notes.txt'),'Cookie: session=opaque');
  assert.throws(()=>selectedInput(req,root,['notes.txt'],{}),{code:'OUTBOUND_POLICY_BLOCK'});
});

test('selected file map/reduce processes actual loopback requests and returns ordered synthesis',async t=>{
  const root=temporary(t);
  writeFileSync(join(root,'part.md'),'🌳'.repeat(70));
  const indices=[];
  const api=createServer(async (req,res)=>{
    const parts=[];
    for await(const part of req) parts.push(part);
    const message=JSON.parse(Buffer.concat(parts)).messages[0].content;
    const input=JSON.parse(message.slice(message.indexOf('\n')+1));
    if (!input.results) indices.push(input.index);
    const content=input.results?.join(' ') ?? String(input.index);
    res.writeHead(200,{'content-type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{content}}]}));
  });
  api.listen(0,'127.0.0.1');
  await once(api,'listening');
  t.after(()=>{api.close();api.closeAllConnections();});
  const m=createMesh([route('a')],{env:{A_URL:'http://127.0.0.1:'+api.address().port}});
  const req=selectedInput({mode:'fan_out_map_reduce',chunkBytes:128},root,['part.md'],{});
  const result=await m.run(req);
  assert.deepEqual(indices.sort(),[0,1,2]);
  assert.equal(result.result.text,'0 1 2');
});

test('HTTP 200 containing errors, tool requests or truncated completions is not text evidence',async()=>{
  const [api]=parseRegistry([route('a')],{A_URL:'https://a.example'});
  const choice={message:{content:'draft'}};
  const records=[];
  const request=data=>exchange(api,'model',{prompt:'one',maxTokens:10},AbortSignal.timeout(1000),
    async()=>Response.json(data),status=>records.push(status));
  for (const data of [{error:{},choices:[choice]},{choices:[{...choice,finish_reason:'length'}]},
    {choices:[{message:{content:'text',tool_calls:[{}]}}]},{choices:[{message:{content:{}}}]}]) {
    await assert.rejects(request(data),{code:'INVALID_MODEL_RESPONSE'});
  }
  assert.equal((await request({choices:[choice]})).text,'draft');
  assert.deepEqual(records,[200,200,200,200,200]);
});
