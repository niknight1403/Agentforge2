import {loadCatalog} from '../scripts/validate/mcp-catalog.mjs';
export function resolveMcpProvider(provider,env=process.env){
 const key=provider.envRefs.find(name=>typeof env[name]==='string'&&env[name].trim().length>0);
 const missing=provider.auth==='bearer'&&!key;
 return {id:provider.id,status:'disabled',reason:missing?'missing_token':'pending_verification',credentialEnv:key??null};
}
export function listExternalMcpProviderStatus(env=process.env){
 return loadCatalog().providers.map(provider=>resolveMcpProvider(provider,env));
}

// Explicit operator-owned IP approvals are required; discovery never enables tools.
export async function checkExternalMcpProviders({env=process.env,approvedAddresses={},resolveAddresses,probe}={}){
 const {lookup}=await import('node:dns/promises');
 const resolve=resolveAddresses??(async host=>(await lookup(host,{all:true})).map(x=>x.address));
 const run=probe??(await import('./mcp-external-probe-handshake.mjs')).probeExternalMcp;
 return Promise.all(loadCatalog().providers.map(async provider=>{
  const state=resolveMcpProvider(provider,env);
  if(state.reason==='missing_token') return state;
  const allowedAddresses=Object.hasOwn(approvedAddresses,provider.id)?approvedAddresses[provider.id]:[];
  if(!Array.isArray(allowedAddresses)||!allowedAddresses.length) return {...state,reason:'missing_address_approval'};
  let timer;
  try {
   const addresses=await Promise.race([resolve(new URL(provider.url).hostname),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('DNS deadline')),5000);})]);
   const result=await run({providerId:provider.id,addresses,allowedAddresses,env});
   return {...state,reason:result.status==='verified_discovery'?'pending_cost_and_tool_approval':'probe_not_verified',discovery:result.status==='verified_discovery'?'verified':'unverified'};
  } catch {return {...state,reason:'probe_failed'};}
  finally {clearTimeout(timer);}
 }));
}

export function readApprovedMcpAddresses(env=process.env){
 const result=Object.create(null);
 for(const id of ['deepwiki','github','context7']){
  const value=env['VF_MCP_'+id.toUpperCase()+'_APPROVED_IPS'];
  if(typeof value==='string'&&value.trim()) result[id]=value.split(',').map(x=>x.trim()).filter(Boolean);
 }
 return result;
}
