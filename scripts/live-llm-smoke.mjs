/** Release gate against the deployed configuration, never a rule-based answer. */
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyProductAcceptance} from './lib/product-release-gate.mjs';
import {VERSION} from '../server/version.mjs';

export async function verifyLiveLlm({baseUrl,email,password,expectedVersion=VERSION,expectedCommit,fetchImpl=fetch,clock=Date.now,timeoutMs=300000,requireProductAcceptance=false,requireOmniRouteOnly=false,requireOpenRouterOnly=false,preferredVillaId,retryDelaysMs=[5000,15000,30000,45000,60000]}={}) {
  const url=new URL(baseUrl);
  if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||!['https:','http:'].includes(url.protocol)||url.protocol==='http:'&&!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('Smoke endpoint must be an HTTPS origin or loopback fixture.');
  if(!email||!password)throw Error('Production smoke credentials are not configured.');
  if(expectedCommit&& !/^[a-f0-9]{40}$/i.test(expectedCommit))throw Error('Live LLM smoke: expected commit must be a full Git SHA.');
  const signal=AbortSignal.timeout(Math.max(1000,Math.min(600000,Number(timeoutMs)||300000)));
  async function request(path,body,token) {
    const response=await fetchImpl(url.origin+path,{method:body?'POST':'GET',redirect:'error',headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{}),signal});
    if(!response.ok){
      let detail;try{detail=await response.json();}catch{}
      const code=String(detail?.code||'').match(/^[A-Z_]{1,60}$/)?.[0];
      const reset=Number.isSafeInteger(detail?.resetsAt)?` resetsAt=${new Date(detail.resetsAt).toISOString()}`:'';
      throw Error(`Live LLM smoke ${path}: HTTP ${response.status}${code?' '+code:''}${reset}`);
    }
    try{return await response.json();}catch{throw Error(`Live LLM smoke ${path}: invalid JSON`);}
  }
  // 409 heisst "Master bearbeitet gerade eine andere Nachricht", 429/503 heisst
  // "gerade kein Modell frei". Beides ist voruebergehend und darf ein Release-Gate
  // nicht rot machen; ein dauerhafter Fehler scheitert weiterhin.
  async function requestWithRetry(path,body,token){
    for(let attempt=0;;attempt+=1){
      try{return await request(path,body,token);}
      catch(error){
        const transient=/HTTP (409|429|503)\b/.test(String(error?.message||''));
        if(!transient||attempt>=retryDelaysMs.length||signal.aborted)throw error;
        await new Promise(resolve=>setTimeout(resolve,Math.max(0,retryDelaysMs[attempt])));
      }
    }
  }
  const login=await request('/api/auth/login',{email,password});
  if(typeof login.token!=='string'||!login.token)throw Error('Live LLM smoke: login returned no session.');
  const before=await request('/api/health',null,login.token);
  if(before.ok!==true||before.version!==expectedVersion||before.llm?.freeOnly!==true||(expectedCommit&&before.renderCommit!==expectedCommit))throw Error('Live LLM smoke: production version, free-only policy or expected commit mismatch.');
  if(requireOmniRouteOnly&&before.llm?.omniRouteOnly!==true)throw Error('Live LLM smoke: OmniRoute-only mode is not enabled.');
  if(requireOpenRouterOnly&&before.llm?.openRouterOnly!==true)throw Error('Live LLM smoke: OpenRouter-only mode is not enabled.');
  const started=clock();
  const out=await requestWithRetry('/api/master/chat',{message:'Antworte ausschließlich mit einem kurzen Satz, dass die Modellverbindung geprüft ist. Ändere keine Einstellungen und führe keine Aktionen aus.',requestId:randomUUID()},login.token);
  if(out.ok!==true||out.offline===true||typeof out.answer!=='string'||out.answer.trim().length<12||!Array.isArray(out.steps)||out.steps.length){
    const reasons=[];
    if(out.ok!==true)reasons.push('NOT_OK');
    if(out.offline===true)reasons.push('OFFLINE');
    if(typeof out.answer!=='string')reasons.push('ANSWER_NOT_STRING');
    else if(out.answer.trim().length<12)reasons.push('ANSWER_TOO_SHORT');
    if(!Array.isArray(out.steps))reasons.push('STEPS_NOT_ARRAY');
    else if(out.steps.length)reasons.push('UNEXPECTED_STEPS');
    throw Error('Live LLM smoke: no verified answer without side effects. '+reasons.join(','));
  }
  const after=await request('/api/health',null,login.token);
  const replyAt=Number(after.llm?.lastSuccessfulReplyAt)||0;
  if(after.ok!==true||after.version!==expectedVersion||after.llm?.freeOnly!==true||(expectedCommit&&after.renderCommit!==expectedCommit)||replyAt<started-5000||replyAt<=Number(before.llm?.lastSuccessfulReplyAt||0)||!after.llm?.lastSuccessfulRoute)throw Error('Live LLM smoke: no fresh model-reply evidence for the expected commit.');
  if(requireOmniRouteOnly&&after.llm?.lastSuccessfulProvider!=='omniroute')throw Error('Live LLM smoke: fresh reply did not come from OmniRoute.');
  if(requireOpenRouterOnly&&after.llm?.lastSuccessfulProvider!=='openrouter')throw Error('Live LLM smoke: fresh reply did not come from OpenRouter.');
  let product;
  if(requireProductAcceptance)product=await verifyProductAcceptance({preferredVillaId,requestJson:path=>request(path,null,login.token),download:async path=>{
    const response=await fetchImpl(url.origin+path,{headers:{authorization:'Bearer '+login.token},signal,redirect:'error'});
    if(!response.ok)throw Error('PRODUCT_DOWNLOAD_HTTP_'+response.status);
    const reader=response.body.getReader(),parts=[];let size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>50*1024*1024)throw Error('PRODUCT_ARCHIVE_TOO_LARGE');parts.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
    return Buffer.concat(parts);
  }});
  return {ok:true,version:after.version,provider:after.llm?.lastSuccessfulProvider||null,route:String(after.llm.lastSuccessfulRoute).slice(0,120),latencyMs:clock()-started,...(expectedCommit?{renderCommit:after.renderCommit}:{}),...(product?{product}:{})};
}

export function parseLiveSmokeArgs(args) {
  if (args.length === 0) return { requireProductAcceptance: true };
  if (args.length === 1 && args[0] === '--llm-only') return { requireProductAcceptance: false };
  throw Error('Unsupported live smoke arguments');
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try{console.log('LIVE_LLM_VERIFIED',JSON.stringify(await verifyLiveLlm({baseUrl:process.env.VF_SMOKE_BASE_URL,email:process.env.VF_ADMIN_EMAIL,password:process.env.VF_ADMIN_PASSWORD,requireOmniRouteOnly:process.env.VF_SMOKE_REQUIRE_OMNIROUTE==='1',requireOpenRouterOnly:process.env.VF_SMOKE_REQUIRE_OPENROUTER_ONLY==='1',expectedCommit:process.env.VF_SMOKE_EXPECTED_COMMIT||undefined,...parseLiveSmokeArgs(process.argv.slice(2)),preferredVillaId:process.env.VF_RELEASE_VILLA_ID})));}
  catch(error){console.error(String(error?.message||'Live LLM smoke failed'));process.exitCode=1;}
}
