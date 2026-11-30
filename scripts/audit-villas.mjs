import {aggregateAuditCheckCounts} from './villa-audit-diagnostics.mjs';
/** Authenticated read-only production audit; outputs findings, never raw prompts or credentials. */
import {writeFileSync,mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assessVillaConfiguration,aggregateProductBlockers} from '../server/villa-configuration.mjs';
const auditStages = new Map([
 ['/api/auth/login','authentication'], ['/api/health','health'],
 ['/api/villas','Villa inventory'], ['/api/control/catalog','control catalog'],
 ['/api/tools','tool inventory'], ['/api/llm/status','LLM status'], ['/api/mcp','capability audit']
]);
const auditFailures = new WeakMap();
export function formatAuditFailure(error) {
 const failure = error && typeof error === 'object' ? auditFailures.get(error) : undefined;
 if (failure) return 'Audit blocked at '+failure.stage+': HTTP '+failure.status+'.';
 const safe = ['Audit requires an HTTPS origin.','Audit credentials missing.','Audit login did not return a session.','Audit response too large.','Villa inventory invalid or exceeds bounded audit capacity.','Tool inventory invalid.','Invalid Villa ID.'];
 return safe.includes(error?.message) ? error.message : 'Villa audit could not complete. No credentials or raw response were logged.';
}
export async function auditLiveVillas({baseUrl,email,password,fetchImpl=fetch}={}){
 const u=new URL(baseUrl);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/')throw Error('Audit requires an HTTPS origin.');
 if(!email||!password)throw Error('Audit credentials missing.');
 const overall=AbortSignal.timeout(300000);let token;
 async function request(path,body){
  const r=await fetchImpl(u.origin+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.any([overall,AbortSignal.timeout(15000)])});
  if(!r.ok){const error=new Error('Audit endpoint failed.');error.status=r.status;const stage=auditStages.get(path);if(stage&&Number.isInteger(r.status)&&r.status>=100&&r.status<=599)auditFailures.set(error,{stage,status:r.status});throw error;}
  const text=await r.text();if(text.length>12*1024*1024)throw Error('Audit response too large.');return JSON.parse(text);
 }
 token=(await request('/api/auth/login',{email,password})).token;if(!token)throw Error('Audit login did not return a session.');
 const health=await request('/api/health'),listed=await request('/api/villas');
 const villas=Array.isArray(listed)?listed:listed.villas;if(!Array.isArray(villas)||villas.length>500)throw Error('Villa inventory invalid or exceeds bounded audit capacity.');
 const catalog=await request('/api/control/catalog'),rawTools=await request('/api/tools'),tools=Array.isArray(rawTools)?rawTools:rawTools.tools;
 if(!Array.isArray(tools))throw Error('Tool inventory invalid.');
 const routes=await request('/api/llm/status'),reports=[];
 let media=[];
 if(villas.length){try{const out=await request('/api/mcp',{jsonrpc:'2.0',id:'capability-audit',method:'tools/call',params:{name:'media_capabilities',arguments:{villa_id:Number(villas[0].id)}}});const data=JSON.parse(out.result?.content?.[0]?.text||'null');if(Array.isArray(data))media=data.map(c=>({id:c.id,status:c.status,executionVerified:false}));}catch{}}
 for(const v of villas){
  const id=Number(v.id);if(!Number.isSafeInteger(id)||id<1)throw Error('Invalid Villa ID.');
  let stage='detail';
  try{
   const detail=await request('/api/villas/'+id);stage='product';
   const product=await request('/api/villas/'+id+'/product');stage='evolution';
   const evolution=await request('/api/evolution/villas/'+id);
   const missionAvailable=(evolution.proposals||[]).some(p=>p.kind==='prompt_agent'&&p.status==='ready');
   const report=assessVillaConfiguration({villa:detail.villa,agents:detail.agents,taskCounts:detail.taskCounts,tools,product,missionAvailable});
   report.capabilityAutopilot=detail.capabilityAutopilot?{enabled:detail.capabilityAutopilot.enabled,runsWithVilla:detail.capabilityAutopilot.runsWithVilla,requestCount:detail.capabilityAutopilot.requests?.length||0}:null;
   reports.push(report);
  }catch(error){
   const httpStatus=Number.isInteger(error?.status)&&error.status>=100&&error.status<=599?error.status:null;
   reports.push({villaId:id,status:'unavailable',checks:[{code:'audit_fetch_'+stage,status:'blocked',...(httpStatus===null?{}:{httpStatus}),detail:'Villa-Daten konnten in einer Pruefstufe nicht vollstaendig gelesen werden.',nextStep:'Berechtigung, Endpoint und Erreichbarkeit fuer die ausgewiesene Pruefstufe pruefen.'}]});
  }
 }
 return {schemaVersion:1,generatedAt:new Date().toISOString(),source:{kind:'production-http',version:health.version,testFixture:health.testFixture===true,capabilityAutopilotAvailable:health.capabilities?.includes('capability-autopilot-v1')===true},readOnly:true,complete:reports.length===villas.length&&!reports.some(v=>v.status==='unavailable'),summary:{total:villas.length,passed:reports.filter(v=>v.status==='passed').length,needsReview:reports.filter(v=>v.status==='needs_review').length,blocked:reports.filter(v=>v.status==='blocked').length,unavailable:reports.filter(v=>v.status==='unavailable').length},integrations:{media,mediaInspection:media.length?'configuration_only':'unavailable',packs:(catalog.packs?.tools||[]).map(p=>({id:p.id,enabled:p.enabled,effective:p.effective})),skills:(catalog.skills||[]).map(s=>({id:s.id,enabled:!!s.enabled})),connectors:(catalog.connectors||[]).map(c=>({id:c.id,enabled:!!c.enabled,status:c.last_status,executionVerified:false})),llm:{configured:(routes.routes||[]).filter(r=>r.configured).length,eligible:(routes.routes||[]).filter(r=>r.eligible).length,freeOnly:routes.freeOnly,realAnswerVerified:false}},villas:reports,productAcceptanceBlockers:aggregateProductBlockers(reports)};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const path=resolve(process.env.VF_AUDIT_OUTPUT||'artifacts/villa-configuration/report.json');
 try{const report=await auditLiveVillas({baseUrl:process.env.VF_AUDIT_BASE_URL||'https://hub.cybersarah-ki.com',email:process.env.VF_ADMIN_EMAIL,password:process.env.VF_ADMIN_PASSWORD});mkdirSync(dirname(path),{recursive:true});writeFileSync(path,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({source:report.source,summary:report.summary,complete:report.complete,productAcceptanceBlockers:report.productAcceptanceBlockers,checkCounts:aggregateAuditCheckCounts(report)}));process.exitCode=report.complete&&!report.summary.blocked&&!report.summary.needsReview&&!report.source.testFixture?0:1;}
 catch(error){console.error(formatAuditFailure(error));process.exitCode=2;}
}
