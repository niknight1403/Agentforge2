/** One-shot live prompt-to-product proof. Fail closed; never synthesize success. */
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {VERSION} from '../server/version.mjs';

export function requireFreeRoutes(status){
 if(status?.freeOnly!==true)throw Error('PAID_ROUTES_NOT_DISABLED');
 if(!Array.isArray(status.routes)||!status.routes.some(r=>r.eligible===true&&r.isFree===true))throw Error('NO_ELIGIBLE_FREE_LLM_ROUTE');
 return true;
}
export function validateEvidence(evidence,id){
 if(evidence?.verified!==true||evidence.downloadAvailable!==true)throw Error('PRODUCT_NOT_VERIFIED');
 const a=evidence.artifact;
 if(!a||a.url!=='/api/villas/'+id+'/build/download'||!/^[a-f0-9]{64}$/i.test(a.sha256||'')||!Number.isSafeInteger(a.sizeBytes)||a.sizeBytes<22||a.sizeBytes>64*1024*1024)throw Error('INVALID_ARTIFACT_EVIDENCE');
 return a;
}
const checkStates=new Set(['passed','failed','missing','environment','blocked','stale','running','pending','skipped','unknown']);
const deliveryCodes=new Set(['NO_VERIFIED_BUILD','PRODUCT_VERIFICATION_INCOMPLETE','PRODUCT_VERIFICATION_MISSING','ARTIFACT_MISSING','ARTIFACT_INVALID_SIZE','ARTIFACT_CHANGED_DURING_READ','ARTIFACT_READ_OR_INTEGRITY_FAILED']);
function summarizeFailure(evidence,product){
 const summary={deliveryBlockers:Array.isArray(evidence?.blockers)?evidence.blockers.filter(c=>deliveryCodes.has(c)).slice(0,8):[]};
 if(!product)return summary;
 summary.productVerified=product.verified===true;
 if(Number.isSafeInteger(product.unfinishedTasks)&&product.unfinishedTasks>=0)summary.unfinishedTasks=product.unfinishedTasks;
 if(Array.isArray(product.blockers))summary.productBlockerCount=product.blockers.length;
 const checks=product.readiness?.checks;
 summary.checks={};
 for(const name of ['build','tests','smoke','quality']){
  const status=checks?.[name]?.status;
  if(checkStates.has(status))summary.checks[name]=status;
 }
 return summary;
}
// Only scheduler facts for the proof's own Villa; never log raw payloads, other
// Villa IDs, task text, credentials, or arbitrary server error strings.
function summarizeScheduler(scheduler,id){
 if(!scheduler||!['active','queue','retrying','resuming'].every(key=>Array.isArray(scheduler[key])))return null;
 const state=scheduler.retrying.includes(id)?'retrying':scheduler.active.includes(id)?'active':scheduler.resuming.includes(id)?'resuming':scheduler.queue.includes(id)?'queued':'not_scheduled';
 const out={state};
 if(Number.isSafeInteger(scheduler.slots)&&scheduler.slots>0&&scheduler.slots<=2)out.slots=scheduler.slots;
 out.activeCount=scheduler.active.length;
 out.retryingCount=scheduler.retrying.length;
 const index=scheduler.queue.indexOf(id);
 if(index>=0)out.queuePosition=index+1;
 const retry=scheduler.retryDetails?.[id];
 if(state==='retrying'&&retry){
  if(['MODEL_UNAVAILABLE','TRANSIENT_FAILURE','PRODUCT_INCOMPLETE'].includes(retry.reason))out.retryReason=retry.reason;
  if(Number.isSafeInteger(retry.attempt)&&retry.attempt>0)out.retryAttempt=retry.attempt;
 }
 return out;
}
export async function liveProof({baseUrl='https://hub.cybersarah-ki.com',email,password,expectedVersion,proofAttempt=1,fetchImpl=fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms)),polls=48}={}){
 const report={result:'INCOMPLETE',phase:'PREFLIGHT',projectId:0,villaId:0,blockers:[]};
 let diagnostics=null;
 try{
  if(!email||!password)throw Error('ADMIN_CREDENTIALS_MISSING');
  if(!Number.isSafeInteger(proofAttempt)||proofAttempt<1||proofAttempt>2)throw Error('INVALID_PROOF_ATTEMPT');
  const origin=new URL(baseUrl);
  if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw Error('INVALID_HUB_ORIGIN');
  let token='';
  async function api(path,body=null,timeout=30000){
   const r=await fetchImpl(origin.origin+path,{method:body===null?'GET':'POST',
    headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
    ...(body===null?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(timeout),redirect:'error'});
   if(!r.ok)throw Error('HUB_HTTP_'+r.status+'_'+path.replace(/[0-9]+/g,'id'));
   return r.json();
  }
  report.phase='HEALTH';
  const health=await api('/api/health');
  if(health.ok!==true)throw Error('HUB_UNHEALTHY');
  if(expectedVersion&&health.version!==expectedVersion)throw Error('HUB_VERSION_MISMATCH');
  report.phase='AUTH';
  const login=await api('/api/auth/login',{email,password});
  if(!login?.token)throw Error('HUB_LOGIN_FAILED');
  token=login.token;
  report.phase='FREE_ONLY';
  requireFreeRoutes(await api('/api/llm/status'));
  report.phase='AUTO_CREATE';
  const idea='Entwickle MiniTasks Live, eine sehr kleine mobile Aufgabenlisten-Web-App ohne externe Dienste, Accounts oder kostenpflichtige Abhaengigkeiten. Verwende HTML, CSS und JavaScript mit localStorage. Funktionen: Aufgabe hinzufuegen, erledigen, loeschen, nach Neuladen behalten. Erstelle echte automatisierte Tests, einen funktionierenden Web-Build, Smoke-Test und geprueften ZIP-Download. Entwickle und teste in einer neuen Villa; kein vorhandenes Projekt veraendern. Referenz '+String(process.env.GITHUB_RUN_ID||'live')+'-'+String(process.env.GITHUB_RUN_ATTEMPT||'1')+'-'+String(proofAttempt);
  const project=await api('/api/deep/projects',{idea},240000);
  report.projectId=Number(project?.id||0);
  if(project?.intent!=='AUTO_BUILD'||!report.projectId)throw Error('PROMPT_NOT_AUTO_DISPATCHED');
  report.phase='WAIT_FOR_HANDOVER';
  let development=project.development;
  for(let attempt=0;development?.pending===true && attempt<48;attempt++){
   await sleep(2500);
   const detail=await api('/api/deep/projects/'+report.projectId);
   development=detail.development;
  }
  if(development?.pending===true)throw Error('VILLA_HANDOVER_TIMEOUT');
  report.villaId=Number(development?.villaId||0);
  if(!Number.isSafeInteger(report.villaId)||report.villaId<1||development?.ok!==true)throw Error('VILLA_NOT_STARTED_'+String(development?.code||'UNKNOWN').replace(/[^A-Za-z0-9_-]/g,''));
  report.handover={started:development.started===true,queued:development.queued===true};
  report.phase='WAIT_FOR_PRODUCT';
  let evidence;
  diagnostics=async()=>{
   let product;
   try{product=await api('/api/villas/'+report.villaId+'/product',null,5000);}catch{}
   const summary=summarizeFailure(evidence,product);
   try{
    const scheduler=summarizeScheduler(await api('/api/scheduler',null,5000),report.villaId);
    if(scheduler)summary.scheduler=scheduler;
   }catch{}
   try{
    const detail=await api('/api/villas/'+report.villaId,null,5000);
    if(['RUNNING','WAITING_FOR_MODEL','PAUSED','FAILED','COMPLETED','NEW','IDLE'].includes(detail?.villa?.status))summary.villaStatus=detail.villa.status;
    const counts={};
    for(const key of ['pending','ready','running','done','failed']){
     const value=detail?.taskCounts?.[key];
     if(Number.isSafeInteger(value)&&value>=0)counts[key]=value;
    }
    if(Object.keys(counts).length)summary.taskCounts=counts;
   }catch{}
   return summary;
  };
  for(let i=0;i<polls;i++){
   evidence=await api('/api/villas/'+report.villaId+'/delivery-evidence',null,60000);
   if(evidence?.verified===true&&evidence.downloadAvailable===true)break;
   const build=await api('/api/villas/'+report.villaId+'/build');
   report.buildStatus=String(build?.status||'none');
   if(build?.status==='failed')throw Error('AUTONOMOUS_BUILD_FAILED');
   if(build?.status==='unverified')throw Error('BUILD_UNVERIFIED');
   await sleep(15000);
  }
  if(evidence?.verified!==true)throw Error('AUTONOMOUS_PRODUCT_TIMEOUT');
  report.phase='VERIFY_DOWNLOAD';
  const a=validateEvidence(evidence,report.villaId);
  const r=await fetchImpl(origin.origin+a.url,{headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(120000),redirect:'error'});
  if(!r.ok)throw Error('DOWNLOAD_HTTP_'+r.status);
  if(Number(r.headers.get('content-length')||0)>64*1024*1024)throw Error('OVERSIZE_DOWNLOAD');
  const bytes=Buffer.from(await r.arrayBuffer());
  if(bytes.length!==a.sizeBytes||createHash('sha256').update(bytes).digest('hex')!==a.sha256.toLowerCase())throw Error('DOWNLOAD_HASH_MISMATCH');
  if(expectedVersion){
   const finalHealth=await api('/api/health');
   if(finalHealth.ok!==true||finalHealth.version!==expectedVersion)throw Error('HUB_VERSION_CHANGED');
   requireFreeRoutes(await api('/api/llm/status'));
  }
  report.result='COMPLETE';report.phase='DELIVERED_VERIFIED';
  report.artifact={name:a.name,sizeBytes:bytes.length,sha256:a.sha256,url:a.url};
 }catch(error){
  report.blockers=[String(error?.message||error).slice(0,200)];
  if(diagnostics&&report.phase==='WAIT_FOR_PRODUCT')report.diagnostics=await diagnostics();
 }
 return report;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const report=await liveProof({baseUrl:process.env.VF_HUB_URL||undefined,email:process.env.VF_ADMIN_EMAIL,password:process.env.VF_ADMIN_PASSWORD,expectedVersion:VERSION,proofAttempt:Number(process.env.VF_E2E_PROOF_ATTEMPT||1)});
 writeFileSync(process.env.VF_E2E_REPORT_PATH||'product-factory-e2e-report.json',JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report));
 if(report.result!=='COMPLETE')process.exitCode=1;
}
