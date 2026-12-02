// Only explicitly approved, freshly discovered OpenRouter free models may be probed.
import {discoverFreeOpenRouter} from './free-route-discovery.mjs';
export function retryDelay(value,now=Date.now()){
 const seconds=typeof value==='string'&&/^\d+$/.test(value)?Number(value)*1000:Date.parse(value||'')-now;
 return Math.max(1000,Math.min(86400000,Number.isFinite(seconds)&&seconds>0?seconds:900000));
}
export async function probeFreeRoutes({env=process.env,fetcher=fetch,previous=[],clock=Date.now}={}){
 const key=env.OPENROUTER_API_KEY;
 // Explicit operator approval of a free-only account and probe budget.
 if(!key||env.VF_FREE_ROUTE_PROBES!=='true')return {status:'DISABLED',routes:[]};
 const approved=new Set(String(env.VF_FREE_ROUTE_APPROVED_MODELS||'').split(',').map(s=>s.trim()).filter(Boolean));
 const discovered=await discoverFreeOpenRouter({fetcher});
 const routes=[];
 let blockedUntil=Math.max(0,...previous.filter(r=>r.provider==='openrouter').map(r=>Number(r.provider_cooldown_until)||0));
 // One probe per cycle; prefer never checked or oldest checked.
 const candidates=discovered.filter(r=>approved.has(r.model)).sort((a,b)=>(previous.find(r=>r.route_id===a.route_id)?.last_checked||0)-(previous.find(r=>r.route_id===b.route_id)?.last_checked||0));
 for(const route of candidates){
  const old=previous.find(r=>r.route_id===route.route_id);
  if(blockedUntil>clock()||Number(old?.cooldown_until||0)>clock())continue;
  const start=clock();
  const result={...route,status:'unavailable',cost_verified:false,last_checked:start};
  try{
   const res=await fetcher('https://openrouter.ai/api/v1/chat/completions',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({model:route.model,messages:[{role:'user',content:'Reply with OK only.'}],max_tokens:8,stream:false,provider:{max_price:{prompt:0,completion:0,request:0,image:0,audio:0},allow_fallbacks:false}})});
   result.latency_ms=clock()-start;
   if(res.status===429||res.status===402){blockedUntil=clock()+retryDelay(res.headers.get('retry-after'),clock());result.provider_cooldown_until=blockedUntil;result.cooldown_until=blockedUntil;result.status='quarantined';await res.body?.cancel();}
   else if(!res.ok){result.error='HTTP_'+res.status;result.cooldown_until=clock()+900000;await res.body?.cancel();}
   else{
    const data=await res.json();
    if(data.error||!/^OK[.!]?$/i.test(String(data.choices?.[0]?.message?.content||'').trim())||data.usage?.cost!==0)throw new Error('UNVERIFIED_RESPONSE');
    result.status='healthy';result.cost_verified=true;result.verified_until=clock()+300000;
   }
  }catch{result.status='quarantined';result.error='PROBE_FAILED';result.cooldown_until=clock()+900000;}
  routes.push(result);break;
 }
 return {status:routes.length?'PROBED':'NO_ELIGIBLE_ROUTE',routes,provider_cooldown_until:blockedUntil};
}
