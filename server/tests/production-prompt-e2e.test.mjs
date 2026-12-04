import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requireFreeRoutes,validateEvidence,liveProof} from '../../scripts/verify-live-prompt-product.mjs';
test('never start a production job when paid routes are enabled',()=>{
 assert.throws(()=>requireFreeRoutes({freeOnly:false,routes:[{eligible:true,isFree:true}]}),/PAID_ROUTES/);
 assert.throws(()=>requireFreeRoutes({freeOnly:true,routes:[]}),/NO_ELIGIBLE/);
 assert.equal(requireFreeRoutes({freeOnly:true,routes:[{eligible:true,isFree:true}]}),true);
});
test('only real verified artifacts are accepted for release proof',()=>{
 const valid={verified:true,downloadAvailable:true,artifact:{name:'app.zip',url:'/api/villas/8/build/download',sha256:'f'.repeat(64),sizeBytes:200}};
 assert.equal(validateEvidence(valid,8).sizeBytes,200);
 assert.throws(()=>validateEvidence({...valid,verified:false},8),/PRODUCT_NOT_VERIFIED/);
 assert.throws(()=>validateEvidence({...valid,artifact:{...valid.artifact,sha256:'fake'}},8),/INVALID_ARTIFACT_EVIDENCE/);
 assert.throws(()=>validateEvidence(valid,9),/INVALID_ARTIFACT_EVIDENCE/);
});
test('missing credentials fail before any live HTTP request',async()=>{
 const r=await liveProof({email:'',password:'',fetchImpl:()=>{throw Error('unexpected fetch');}});
 assert.equal(r.result,'INCOMPLETE');
 assert.equal(r.phase,'PREFLIGHT');
 assert.deepEqual(r.blockers,['ADMIN_CREDENTIALS_MISSING']);
});
test('live proof stops before project creation when only paid models are available',async()=>{
 let created=false;
 const result=await liveProof({email:'unit@example.test',password:'fixture',fetchImpl:async(url)=>{
  const p=new URL(url).pathname;
  if(p==='/api/health')return new Response(JSON.stringify({ok:true}));
  if(p==='/api/auth/login')return new Response(JSON.stringify({token:'fake-test-token'}));
  if(p==='/api/llm/status')return new Response(JSON.stringify({freeOnly:false,routes:[]}));
  if(p==='/api/deep/projects'){created=true;return new Response('{}');}
  throw Error('Unknown path');
 }});
 assert.equal(created,false);
 assert.deepEqual(result.blockers,['PAID_ROUTES_NOT_DISABLED']);
});
test('pending handover polls the original project and preserves its failure reason',async()=>{
 const paths=[];
 const responses=[{ok:true},{token:'test'},{freeOnly:true,routes:[{eligible:true,isFree:true}]},{id:18,intent:'AUTO_BUILD',development:{pending:true,ok:true}},{development:{pending:false,ok:false,code:'LLM_UNAVAILABLE'}}];
 const result=await liveProof({email:'unit@example.test',password:'fixture',sleep:async()=>{},fetchImpl:async url=>{
  paths.push(new URL(url).pathname);
  return Response.json(responses.shift());
 }});
 assert.deepEqual(result.blockers,['VILLA_NOT_STARTED_LLM_UNAVAILABLE']);
 assert.deepEqual(paths.slice(3),['/api/deep/projects','/api/deep/projects/18']);
});
test('product failure reports only allowlisted diagnostics without changing the result',async()=>{
 const payloads={
  '/api/health':{ok:true},
  '/api/auth/login':{token:'private-test-bearer'},
  '/api/llm/status':{freeOnly:true,routes:[{eligible:true,isFree:true}]},
  '/api/deep/projects':{id:18,intent:'AUTO_BUILD',development:{ok:true,villaId:8,started:false,queued:true}},
  '/api/scheduler':{slots:2,active:[17],queue:[99,8],retrying:[23],resuming:[],retryDetails:{23:{reason:'DO_NOT_LOG'}},ranking:[{name:'raw private scheduler details'}]},
  '/api/villas/8':{villa:{status:'RUNNING',name:'raw private name'},taskCounts:{pending:2,done:0,other:'DO_NOT_LOG'},tasks:[{description:'raw private task'}]},
  '/api/villas/8/delivery-evidence':{verified:false,blockers:['NO_VERIFIED_BUILD','DO_NOT_LOG']},
  '/api/villas/8/build':{status:'none'},
  '/api/villas/8/product':{verified:false,unfinishedTasks:2,blockers:['raw private details'],readiness:{
   checks:{build:{status:'passed',output:'never publish build output'},tests:{status:'environment'},smoke:{status:'DO_NOT_LOG'}}
  }}
 };
 const result=await liveProof({email:'unit@example.test',password:'fixture',polls:1,sleep:async()=>{},
  fetchImpl:async url=>Response.json(payloads[new URL(url).pathname])});
 assert.equal(result.result,'INCOMPLETE');
 assert.deepEqual(result.blockers,['AUTONOMOUS_PRODUCT_TIMEOUT']);
 assert.deepEqual(result.diagnostics,{deliveryBlockers:['NO_VERIFIED_BUILD'],productVerified:false,
  unfinishedTasks:2,productBlockerCount:1,checks:{build:'passed',tests:'environment'},
  scheduler:{state:'queued',slots:2,activeCount:1,retryingCount:1,queuePosition:2},
  villaStatus:'RUNNING',taskCounts:{pending:2,done:0}});
 assert.deepEqual(result.handover,{started:false,queued:true});
 assert.doesNotMatch(JSON.stringify(result),/raw private|never publish|DO_NOT_LOG|private-test-bearer/);
});

test('proof refuses to create a Villa against an older deployed version',async()=>{
 const paths=[];
 const result=await liveProof({email:'unit@example.test',password:'fixture',expectedVersion:'1.70.0',fetchImpl:async url=>{
  paths.push(new URL(url).pathname);
  return Response.json({ok:true,version:'1.69.0'});
 }});
 assert.equal(result.result,'INCOMPLETE');
 assert.deepEqual(result.blockers,['HUB_VERSION_MISMATCH']);
 assert.deepEqual(paths,['/api/health']);
});

test('independent proof attempts send distinct project prompts',async()=>{
 const ideas=[];
 for(const proofAttempt of [1,2]){
  const result=await liveProof({email:'unit@example.test',password:'fixture',proofAttempt,fetchImpl:async(url,options)=>{
   const path=new URL(url).pathname;
   if(path==='/api/health')return Response.json({ok:true});
   if(path==='/api/auth/login')return Response.json({token:'fixture'});
   if(path==='/api/llm/status')return Response.json({freeOnly:true,routes:[{eligible:true,isFree:true}]});
   if(path==='/api/deep/projects'){ideas.push(JSON.parse(options.body).idea);return Response.json({});}
   throw Error('unexpected path');
  }});
  assert.deepEqual(result.blockers,['PROMPT_NOT_AUTO_DISPATCHED']);
 }
 assert.equal(ideas.length,2);
 assert.notEqual(ideas[0],ideas[1]);
});
