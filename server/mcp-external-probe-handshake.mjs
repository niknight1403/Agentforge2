import {postMcpProbe} from './mcp-external-https-probe.mjs';
export function parseProbeReply(reply,id){
 const type=String(reply.contentType??'').split(';')[0].trim();
 let messages;
 if(type==='application/json') messages=[JSON.parse(reply.body)];
 else if(type==='text/event-stream') messages=reply.body.split(/\r?\n\r?\n/).flatMap(event=>{
  const data=event.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n');
  return data?[JSON.parse(data)]:[];
 });
 else throw new Error('Unsupported MCP response format');
 const matches=messages.filter(m=>m?.jsonrpc==='2.0'&&m.id===id);
 if(matches.length!==1||matches[0].error||!matches[0].result) throw new Error('Invalid MCP response');
 return matches[0].result;
}
export async function probeExternalMcp(options,send=postMcpProbe){
 const call=(method,id,params,metadata={})=>send({...options,...metadata,payload:{jsonrpc:'2.0',method,...(id===undefined?{}:{id}),...(params===undefined?{}:{params})}});
 const initial=await call('initialize',1,{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'VillaForge probe',version:'1'}});
 if(initial.status==='disabled') return initial;
 const metadata={sessionId:initial.sessionId};
 let verified=false;
 try {
 const result=parseProbeReply(initial,1);
 if(!['2025-03-26','2025-06-18','2025-11-25'].includes(result.protocolVersion)||!result.capabilities?.tools) throw new Error('Unsupported MCP capabilities');
 metadata.protocolVersion=result.protocolVersion;
 const notification=await call('notifications/initialized',undefined,undefined,metadata);
 if(notification.status!=='received') throw new Error('MCP notification failed');
 const tools=parseProbeReply(await call('tools/list',2,{},metadata),2).tools;
 if(!Array.isArray(tools)||tools.length>500||tools.some(t=>typeof t?.name!=='string')) throw new Error('Invalid MCP tool list');
 verified=true;
 return {status:'verified_discovery',toolCount:tools.length,protocolVersion:result.protocolVersion};
 } finally {
 if(metadata.sessionId){
  const cleanup=await Promise.resolve().then(()=>send({...options,...metadata,closeSession:true})).catch(()=>null);
  if(verified&&cleanup?.status!=='received') throw new Error('MCP session cleanup unconfirmed');
 }
 }
}
