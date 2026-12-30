// Compatibility with Ollama's native API. Never forward provider credentials.
export function nativeOrigin(route){
 if(route.provider!=='ollama'||route.key_env)return null;
 try{
  const u=new URL(route.base_url);
  if(u.protocol==='http:'&&['127.0.0.1','[::1]'].includes(u.hostname)&&!u.username&&!u.password&&!u.search&&!u.hash&&/^\/v1\/?$/.test(u.pathname))return u.origin;
 }catch{}
 return null;
}
export function localChatModel(ids){
 return ids.find(id=>typeof id==='string'&&/^[a-z0-9][a-z0-9._:/-]{0,159}$/i.test(id)&&!/:\/\/|embed|rerank|:cloud|-cloud|^cloud\//i.test(id));
}
export async function nativeTags(origin,signal){
 const res=await fetch(origin+'/api/tags',{redirect:'error',signal});
 if(!res.ok){await res.body?.cancel();throw Object.assign(Error('Ollama tags unavailable'),{status:res.status});}
 const data=await res.json();
 return localChatModel((data.models||[]).map(m=>m.name||m.model));
}
export async function nativeChat(origin,body,signal){
 const res=await fetch(origin+'/api/chat',{method:'POST',redirect:'error',signal,headers:{'Content-Type':'application/json'},
 body:JSON.stringify({model:body.model,messages:body.messages,stream:false,options:{num_predict:body.max_tokens,temperature:body.temperature},...(body.response_format?{format:'json'}:{})})});
 if(!res.ok)return res;
 const data=await res.json();
 if(data.error||data.done!==true||typeof data.message?.content!=='string'||!data.message.content.trim()||!localChatModel([data.model]))throw Object.assign(Error('Invalid native Ollama response'),{code:'INVALID_RESPONSE'});
 return Response.json({model:data.model,choices:[{message:{role:'assistant',content:data.message.content}}],usage:{prompt_tokens:data.prompt_eval_count||0,completion_tokens:data.eval_count||0}});
}
