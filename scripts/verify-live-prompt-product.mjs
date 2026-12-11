/** Read-only integrity audit of an existing MiniTasks delivery; never starts a run. */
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
const MAX_ARCHIVE_BYTES=64*1024*1024;
async function verifyDownload(response,artifact){
 const declared=response.headers.get('content-length');
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)!==artifact.sizeBytes))throw Error('DOWNLOAD_SIZE_MISMATCH');
 if(!response.body)throw Error('DOWNLOAD_BODY_MISSING');
 const hash=createHash('sha256');
 const reader=response.body.getReader();
 let size=0;
 let completed=false;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done){completed=true;break;}
   size+=value.byteLength;
   if(size>artifact.sizeBytes||size>MAX_ARCHIVE_BYTES)throw Error('OVERSIZE_DOWNLOAD');
   hash.update(value);
  }
 }finally{
  if(!completed)await reader.cancel().catch(()=>{});
  reader.releaseLock();
 }
 if(size!==artifact.sizeBytes||hash.digest('hex')!==artifact.sha256.toLowerCase())throw Error('DOWNLOAD_HASH_MISMATCH');
 return size;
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
export async function liveProof({baseUrl='https://hub.cybersarah-ki.com',email,password,expectedVersion,expectedRevision,proofAttempt=1,fetchImpl=fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms)),polls=48}={}){
 const report={kind:'EXISTING_DELIVERY_AUDIT',newExecution:false,releaseEligible:false,result:'INCOMPLETE',phase:'PREFLIGHT',projectId:0,villaId:0,blockers:[]};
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
  if(health.testFixture===true)throw Error('HUB_FIXTURE_NOT_ALLOWED');
  if(expectedVersion&&health.version!==expectedVersion)throw Error('HUB_VERSION_MISMATCH');
  if(expectedRevision&&(!/^[a-f0-9]{40}$/.test(expectedRevision)||health.revision!==expectedRevision))throw Error('HUB_REVISION_MISMATCH');
  if(expectedRevision)report.revision=expectedRevision;
  report.phase='AUTH';
  const login=await api('/api/auth/login',{email,password});
  if(!login?.token)throw Error('HUB_LOGIN_FAILED');
  token=login.token;
  report.phase='FREE_ONLY';
  requireFreeRoutes(await api('/api/llm/status'));
  report.phase='LOAD_MINITASKS';
  report.projectId=17;
  const detail=await api('/api/deep/projects/'+report.projectId);
  if(detail?.project?.id!==report.projectId)throw Error('MINITASKS_PROJECT_MISMATCH');
  const villaId=detail.project.villa_id;
  if(!Number.isSafeInteger(villaId)||villaId<1)throw Error('MINITASKS_VILLA_NOT_LINKED');
  if(detail.development?.villaId!==villaId)throw Error('MINITASKS_VILLA_MISMATCH');
  report.villaId=villaId;
  report.proofAttempt=proofAttempt;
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
  const size=await verifyDownload(r,a);
  if(expectedVersion||expectedRevision){
   const finalHealth=await api('/api/health');
   if(finalHealth.ok!==true||finalHealth.testFixture===true||(expectedVersion&&finalHealth.version!==expectedVersion))throw Error('HUB_VERSION_CHANGED');
   if(expectedRevision&&finalHealth.revision!==expectedRevision)throw Error('HUB_REVISION_CHANGED');
   requireFreeRoutes(await api('/api/llm/status'));
  }
  report.result='AUDIT_PASSED';report.phase='EXISTING_ARTIFACT_VERIFIED';
  report.artifact={sizeBytes:size,sha256:a.sha256.toLowerCase(),url:a.url};
 }catch(error){
  report.blockers=[String(error?.message||error).slice(0,200)];
  if(diagnostics&&report.phase==='WAIT_FOR_PRODUCT')report.diagnostics=await diagnostics();
 }
 return report;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const report=await liveProof({baseUrl:process.env.VF_HUB_URL||undefined,email:process.env.VF_ADMIN_EMAIL,password:process.env.VF_ADMIN_PASSWORD,expectedVersion:VERSION,expectedRevision:process.env.VF_EXPECTED_REVISION,proofAttempt:Number(process.env.VF_E2E_PROOF_ATTEMPT||1)});
 writeFileSync(process.env.VF_E2E_REPORT_PATH||'product-factory-e2e-report.json',JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report));
 if(report.result!=='AUDIT_PASSED')process.exitCode=1;
}
