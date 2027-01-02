'use strict';
// Metadata only. A successful response is not proof of account entitlement or inference.
const http = require('node:http');
const PIN = 'e248cbb4c75883a4eec2cbd6f110a7e475499873';
const MAX = 256 * 1024;
const PROVIDERS = new Set(['openrouter','gemini','google','groq','cerebras','sambanova','mistral','github-models','github_models','huggingface','hugging-face','ollama','cloudflare','omniroute','litellm','modal','lightning','lightning-ai','kaggle','zai','typhoon','openai','azure','nvidia','kilo','together','fireworks','deepseek','pollinations','ovh']);
const safeId = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/.test(x) && !/(?:sk-|ghp_|github_pat_|AIza|gsk_|csk_|hf_|ak-|as-)[A-Za-z0-9_-]{8}/.test(x);
const plain = x => x && typeof x === 'object' && !Array.isArray(x);
const base = () => ({ tool:'check_free_routes', schemaVersion:1, contractSourcePin:PIN, readOnly:true, inferencePerformed:false, executionAuthorized:false, state:'unavailable', routes:[], providerInventory:{state:'unavailable',providers:[]}, gpuQuota:{state:'unknown',providers:[{provider:'modal',state:'unknown'},{provider:'lightning-ai',state:'unknown'}]} });
function configured(env) {
  const p = env.VF_FREE_ROUTES_PORT ?? env.CASHMINT_FRH_STATUS_PORT;
  const t = env.VF_FREE_ROUTES_TOKEN ?? env.CASHMINT_FRH_TOKEN;
  if (typeof p !== 'string' || !/^\d{1,5}$/.test(p) || +p < 1 || +p > 65535 || typeof t !== 'string' || !/^[!-~]{1,1024}$/.test(t)) return null;
  return {port:+p,token:t};
}
function readJson(config,path) {
  return new Promise((resolve,reject) => {
    const req=http.request({hostname:'127.0.0.1',port:config.port,path,method:'GET',headers:{accept:'application/json',authorization:`Bearer ${config.token}`,'X-Route-Hunter-Local-Only':'1','X-Route-Hunter-Free-Only':'1'}}, res=>{
      if(res.statusCode!==200){res.destroy();reject(Error('status_unavailable'));return;}
      let n=0; const chunks=[];
      res.on('data', chunk=>{ n+=chunk.length; if(n>MAX){req.destroy();reject(Error('body_limit'));} else chunks.push(chunk); });
      res.on('error',()=>reject(Error('response_unavailable')));res.on('aborted',()=>reject(Error('response_unavailable')));
      res.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{reject(Error('invalid_json'));}});
    });
    const deadline=setTimeout(()=>{req.destroy();reject(Error('timeout'));},3000);
    req.on('close',()=>clearTimeout(deadline));req.on('error',()=>reject(Error('request_unavailable')));req.end();
  });
}
function normalizeStatus(d) {
  if(!plain(d)||d.schemaVersion!==1||d.liveProbePerformed!==false||d.prepaidEnabled!==false||!Array.isArray(d.routes)||d.routes.length>512) throw Error('invalid_status');
  const ids=new Set(),routes=[];
  for(const row of d.routes){
    if(!plain(row)||!safeId(row.id)||ids.has(row.id)||!PROVIDERS.has(row.provider)||![1,2].includes(row.stage)||row.costTier!=='free') throw Error('invalid_route');
    ids.add(row.id);
    const flags=['configured','eligibleLocally','publicOnly','quarantined'];
    if(!flags.every(k=>typeof row[k]==='boolean')) throw Error('invalid_flags');
    const local=row.stage===2&&row.provider==='ollama';
    if(row.stage===2&&typeof row.installedLocally!=='boolean'&&row.installedLocally!==null) throw Error('invalid_inventory');
    const localInventoryVerified=local&&d.localInventoryState==='ok'&&row.installedLocally===true&&row.configured===true&&row.eligibleLocally===true&&row.publicOnly===false&&row.quarantined===false;
    routes.push({routeId:row.id,provider:row.provider,state:localInventoryVerified?'local_inventory_verified':local?'local_unverified':'cloud_candidate_unverified',configured:row.configured,inferenceVerified:false,freeAccountVerified:false,quotaVerified:false,executionAuthorized:false});
  }
  return routes.slice(0,64);
}
const INVENTORY_PROVIDERS = new Set(['openrouter','google','groq','cerebras','sambanova','mistral','huggingface','github-models','ollama']);
const META_STATES = new Set(['catalog_ok','local_inventory_ok','disabled','missing_credential','placeholder_credential','conflicting_credentials','auth_denied','rate_limited','cooldown','unavailable','malformed','service_retired','not_scanned','stale']);
function normalizeProviderInventory(d,now=Date.now()) {
  if(!plain(d)||d.schemaVersion!==1||d.metadataOnly!==true||d.inferenceVerified!==false||!Array.isArray(d.providers)||d.providers.length>64)throw Error('invalid_inventory');
  const checkedAt=d.checkedAt===null?null:typeof d.checkedAt==='string'&&d.checkedAt.length<=40?Date.parse(d.checkedAt):NaN;
  if(checkedAt!==null&&(!Number.isFinite(checkedAt)||checkedAt>now+60_000))throw Error('invalid_timestamp');
  const stale=checkedAt===null||now-checkedAt>15*60_000,seen=new Set(),providers=[];
  for(const row of d.providers){
    if(!plain(row)||!INVENTORY_PROVIDERS.has(row.provider)||seen.has(row.provider)||!META_STATES.has(row.metadataState)||row.executionEligible!==false||row.quotaVerified!==false||row.freeAccountVerified!==false||!Array.isArray(row.models)||row.models.length>512)throw Error('invalid_provider');
    seen.add(row.provider);
    if(!['catalog_ok','local_inventory_ok'].includes(row.metadataState)&&row.models.length)throw Error('unexpected_models');
    const modelIds=new Set(), models=[];
    for(const m of row.models){
      if(!plain(m)||!safeId(m.id)||modelIds.has(m.id)||![true,null].includes(m.catalogPriceZero)||typeof m.installedLocally!=='boolean'||(row.provider==='openrouter'&&(!m.id.endsWith(':free')||m.catalogPriceZero!==true))||(row.provider!=='ollama'&&m.installedLocally))throw Error('invalid_model');
      modelIds.add(m.id);models.push({id:m.id,catalogPriceZero:m.catalogPriceZero,installedLocally:m.installedLocally});
    }
    providers.push({provider:row.provider,state:stale&&['catalog_ok','local_inventory_ok'].includes(row.metadataState)?'stale':row.metadataState,models:stale?[]:models.slice(0,24),freeAccountVerified:false,quotaVerified:false,executionAuthorized:false});
  }
  return {state:stale?'stale':'metadata_only',checkedAt:checkedAt===null?null:new Date(checkedAt).toISOString(),providers};
}
async function checkFreeRoutes({env=process.env}={}) {
  const result=base(), config=configured(env);
  if(!config){result.reason='not_configured';return result;}
  try {result.routes=normalizeStatus(await readJson(config,'/v1/routes/status'));result.state='metadata_only';}
  catch {result.reason='status_unavailable_or_invalid';return result;}
  try {result.providerInventory=normalizeProviderInventory(await readJson(config,'/v1/provider-inventory'));}catch { /* optional newer contract; unknown remains unknown */ }
  return result;
}
function agentSummary(result){
  // The host currently injects at most 2,000 characters of tool output into its prompt.
  // A bounded valid JSON summary keeps the safety state and counts visible.
  const summary={state:result.state,readOnly:true,inferencePerformed:false,executionAuthorized:false,gpuQuota:'unknown',totalRoutes:result.routes.length,localInventoryVerified:result.routes.filter(r=>r.state==='local_inventory_verified').length,providerInventory:result.providerInventory.state,providers:result.providerInventory.providers.map(p=>({provider:p.provider,state:p.state,models:p.models.length})),routes:[]};
  for(const row of [...result.routes].sort((a,b)=>Number(b.state==='local_inventory_verified')-Number(a.state==='local_inventory_verified'))){
    const next={id:row.routeId,provider:row.provider,state:row.state};summary.routes.push(next);if(JSON.stringify(summary).length>1800){summary.routes.pop();break;}
  }
  summary.routesTruncated=summary.routes.length<result.routes.length;
  return summary;
}
module.exports={checkFreeRoutes,normalizeStatus,normalizeProviderInventory,agentSummary,PIN};
