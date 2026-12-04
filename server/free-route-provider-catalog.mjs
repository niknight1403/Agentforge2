// Fixed destinations: external catalog entries cannot redirect credentials.
import {declaredCapabilities} from './free-route-capabilities.mjs';
export const providers=Object.freeze([
 ['gemini','https://generativelanguage.googleapis.com/v1beta/openai','GEMINI_API_KEY'],
 ['groq','https://api.groq.com/openai/v1','GROQ_API_KEY'],
 ['github','https://models.github.ai/inference','GITHUB_MODELS_TOKEN'],
 ['mistral','https://api.mistral.ai/v1','MISTRAL_API_KEY'],
 ['nvidia','https://integrate.api.nvidia.com/v1','NVIDIA_API_KEY'],
 ['huggingface','https://router.huggingface.co/v1','HF_TOKEN'],
 ['cerebras','https://api.cerebras.ai/v1','CEREBRAS_API_KEY'],
 ['sambanova','https://api.sambanova.ai/v1','SAMBANOVA_API_KEY'],
 ['cohere','https://api.cohere.ai/compatibility/v1','COHERE_API_KEY']
].map(([provider,base_url,key_env])=>Object.freeze({provider,base_url,key_env})));
export async function discoverProviderCatalog({env=process.env,fetcher=fetch}={}){
 const results=[];
 for(const p of providers){
  if(!env[p.key_env]){results.push({provider:p.provider,status:'MISSING_KEY',routes:[]});continue;}
  try{
   const response=await fetcher(p.base_url+'/models',{headers:{Authorization:'Bearer '+env[p.key_env]},redirect:'error',signal:AbortSignal.timeout(5000)});
   if(!response.ok){results.push({provider:p.provider,status:'HTTP_'+response.status,routes:[]});continue;}
   const data=await response.json();
   const rows=Array.isArray(data.data)?data.data:[];
   const routes=rows.filter(m=>typeof m?.id==='string'&&m.id.length<=256).slice(0,40).map(m=>({...p,...declaredCapabilities(m),model:m.id,route_id:p.provider+'::'+m.id,status:'UNVERIFIED',cost_verified:false}));
   results.push({provider:p.provider,status:'DISCOVERED',routes});
  }catch{results.push({provider:p.provider,status:'DISCOVERY_FAILED',routes:[]});}
 }
 return results;
}
