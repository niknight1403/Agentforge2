import {declaredCapabilities} from './free-route-capabilities.mjs';
// Discovery is metadata-only. Never infer against unverified prices.
const BASE='https://openrouter.ai/api/v1';
const MODEL_ID = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{1,159}$/;
const explicitZero = value => value === 0 || (typeof value === 'string' && /^0(?:\.0+)?$/.test(value.trim()));

/** Shared policy for metadata-only probes and the persistent route catalog. */
export function selectFreeOpenRouterRows(rows) {
 const accepted = new Map();
 const conflicting = new Set();
 for (const row of rows) {
  const id = typeof row?.id === 'string' ? row.id.trim() : '';
  if (!MODEL_ID.test(id) || /^https?:\/\//i.test(id) || !id.toLowerCase().endsWith(':free')) continue;
  const price = row.pricing;
  const valid = price && typeof price === 'object' && !Array.isArray(price)
    && explicitZero(price.prompt) && explicitZero(price.completion) && Object.values(price).every(explicitZero);
  if (!valid) {
   conflicting.add(id);
   accepted.delete(id);
  } else if (!conflicting.has(id) && !accepted.has(id)) {
   accepted.set(id, {...row, id});
  }
 }
 return [...accepted.values()];
}

export function selectFreeModels(payload){
 const rows=Array.isArray(payload?.data)?payload.data:[];
 return selectFreeOpenRouterRows(rows).slice(0,40).map(row=>row.id);
}
export async function discoverFreeOpenRouter({fetcher=fetch,timeoutMs=5000}={}){
 const response=await fetcher(BASE+'/models',{redirect:'error',signal:AbortSignal.timeout(Math.max(100,Math.min(10000,timeoutMs)))});
 if(!response.ok)throw new Error('DISCOVERY_HTTP_'+response.status);
 const payload=await response.json();
 if (!Array.isArray(payload?.data)) throw new Error('INVALID_MODEL_CATALOG');
 return selectFreeOpenRouterRows(payload.data).slice(0,40).map(row=>({...declaredCapabilities(row),route_id:'openrouter::'+row.id,provider:'openrouter',base_url:BASE,model:row.id,key_env:'OPENROUTER_API_KEY',status:'UNVERIFIED',cost_evidence:'catalog_zero',checked_at:Date.now()}));
}
