import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyProductAcceptance} from '../../scripts/lib/product-release-gate.mjs';
process.env.VF_DB=':memory:';
const {createCascade}=await import('../llm-cascade.mjs');

test('only proven initial plans stop the cascade, ordinary chat is unchanged',async()=>{
 const accepted=[];
 const routes=[1,2].map(id=>({id,priority:id,name:'local'+id,provider:'ollama',
  base_url:'http://127.0.0.1:'+(11433+id)+'/v1',model:'qwen2.5:3b',key_env:''}));
 const run=createCascade({routes:()=>routes,key:()=>'',success:r=>accepted.push(r.id),
  call:async r=>({content:'Plan '+r.id,completionEvidence:r.id===1?null:
   {provider:'ollama',model:r.model,routeId:r.id,costTier:'free'}})});
 await run([],{requirePlanEvidence:true});
 assert.deepEqual(accepted,[2]);
 await run([]);
 assert.deepEqual(accepted,[2,1]);
});

test('missing evidence on all routes fails closed',async()=>{
 const run=createCascade({routes:()=>[{id:1,name:'local',provider:'ollama',model:'qwen2.5:3b',
  base_url:'http://127.0.0.1:11434/v1'}],key:()=>'',call:async()=>({content:'unproven'})});
 await assert.rejects(run([],{requirePlanEvidence:true}),e=>e.code==='LLM_UNAVAILABLE');
});

const api={
 requestJson:async path=>{
  if(path==='/api/villas')return Array.from({length:11},(_,i)=>({id:i+1,tasks_done:11-i}));
  if(path.endsWith('/product'))return {verified:/villas\/(1|11)\//.test(path),blockers:[]};
  return path.includes('/11/')?{status:'ready',artifactType:'deliverable',artifact:'output.txt'}:{status:'ready'};
 },
 download:async path=>Buffer.from(path.includes('/11/')?'Test document for the eleventh villa':'invalid')
};
test('automatic selection can find a valid download after ten other candidates',async()=>{
 assert.equal((await verifyProductAcceptance(api)).villaId,11);
});
test('explicit selection never substitutes another villa',async()=>{
 await assert.rejects(verifyProductAcceptance({...api,preferredVillaId:1}),/PRODUCT_ARCHIVE_INVALID/);
 await assert.rejects(verifyProductAcceptance({...api,preferredVillaId:2}),/PRODUCT_ACCEPTANCE_MISSING/);
});
