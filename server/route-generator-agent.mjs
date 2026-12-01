// Read-only discovery of explicitly configured, operator-approved model servers.
const loopback = new Set(['localhost','127.0.0.1','[::1]']);
export function discoverConfiguredRoutes(env=process.env) {
 const approved=new Set(String(env.VF_SELF_HOSTED_ALLOWED_HOSTS||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean));
 const definitions=[
 ['Oracle','VF_LLM_ORACLE_URL','VF_LLM_ORACLE_MODEL','VF_LLM_ORACLE_API_KEY','openai'],
 ['Hetzner','VF_LLM_HETZNER_URL','VF_LLM_HETZNER_MODEL','VF_LLM_HETZNER_API_KEY','openai'],
 ['Ollama','VF_LOCAL_LLM_URL','VF_LOCAL_LLM_MODEL','OLLAMA_API_KEY','ollama'],
 ['LM Studio','VF_LOCAL_LLM_SECONDARY_URL','VF_LOCAL_LLM_SECONDARY_MODEL',null,'openai']
 ];
 return definitions.flatMap(([name,source,modelKey,keyKey,protocol])=>{
  try {
   const url=new URL(env[source]);
   if(url.username||url.password||url.search||url.hash)return [];
   if(!['http:','https:'].includes(url.protocol))return [];
   if(!loopback.has(url.hostname)&&!(url.protocol==='https:'&&approved.has(url.hostname)))return [];
   const base_url=url.href.replace(/\/+$/,'');
   const probe_url=protocol==='ollama'?base_url.replace(/\/v1$/,'')+'/api/tags':base_url.replace(/\/v1$/,'')+'/v1/models';
   return [{name,source,base_url,probe_url,model:env[modelKey]||'auto',key_env:keyKey&&env[keyKey]?keyKey:''}];
  }catch{return [];}
 });
}
export async function probeConfiguredRoutes({env=process.env,fetcher=fetch,timeoutMs=2500}={}) {
 const timeout=Math.max(100,Math.min(10000,Number(timeoutMs)||2500));
 return Promise.all(discoverConfiguredRoutes(env).map(async route=>{
  try {
   const headers=route.key_env?{Authorization:'Bearer '+env[route.key_env]}:{};
   const response=await fetcher(route.probe_url,{method:'GET',headers,signal:AbortSignal.timeout(timeout),redirect:'error'});
   const result={name:route.name,configured:true,reachable:response.ok,status:response.status};
   await response.body?.cancel();
   return result;
  }catch{return {name:route.name,configured:true,reachable:false,status:null};}
 }));
}
