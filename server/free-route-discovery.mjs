import {declaredCapabilities} from './free-route-capabilities.mjs';
// Discovery is metadata-only. Never infer against unverified prices.
const BASE='https://openrouter.ai/api/v1';
const zero=v=>typeof v==='string'&&/^0(?:\.0+)?$/.test(v);
export function selectFreeModels(payload){
 const rows=Array.isArray(payload?.data)?payload.data:[];
 return [...new Set(rows.filter(m=>typeof m?.id==='string'&&m.id.endsWith(':free')&&zero(m.pricing?.prompt)&&zero(m.pricing?.completion)&&Object.values(m.pricing).every(zero)).map(m=>m.id))].slice(0,40);
}
export async function discoverFreeOpenRouter({fetcher=fetch,timeoutMs=5000}={}){
 const response=await fetcher(BASE+'/models',{redirect:'error',signal:AbortSignal.timeout(Math.max(100,Math.min(10000,timeoutMs)))});
 if(!response.ok)throw new Error('DISCOVERY_HTTP_'+response.status);
 const payload=await response.json();
 return selectFreeModels(payload).map(model=>({...declaredCapabilities(payload.data.find(m=>m.id===model)),route_id:'openrouter::'+model,provider:'openrouter',base_url:BASE,model,key_env:'OPENROUTER_API_KEY',status:'UNVERIFIED',cost_evidence:'catalog_zero',checked_at:Date.now()}));
}
