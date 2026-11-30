import {request} from 'node:https';
import {isIP} from 'node:net';
import {validateRemoteEndpoint} from './mcp-transport-policy.mjs';
import {loadCatalog} from '../scripts/validate/mcp-catalog.mjs';

// Deployment-owned address allowlist; never derive trust from DNS alone.
export function pinnedMcpOptions(providerId, addresses, allowedAddresses){
 const provider=loadCatalog().providers.find(p=>p.id===providerId);
 if(!provider) throw new Error('Unknown MCP provider');
 const host=new URL(provider.url).hostname;
 const endpoint=validateRemoteEndpoint({url:provider.url,resolvedAddresses:addresses},{allowedHosts:[host],allowedResolvedAddresses:allowedAddresses});
 const address=endpoint.pinnedAddresses[0];
 return {url:endpoint.url,options:{agent:false,servername:host,rejectUnauthorized:true,lookup(name,options,callback){
  if(name!==host) return callback(new Error('MCP host mismatch'));
  if(options?.all) return callback(null,[{address,family:isIP(address)}]);
  callback(null,address,isIP(address));
 }}};
}
export function postMcpProbe({providerId,addresses,allowedAddresses,payload,sessionId,protocolVersion,closeSession=false,env=process.env}){
 const provider=loadCatalog().providers.find(p=>p.id===providerId);
 if(!provider) throw new Error('Unknown MCP provider');
 if(closeSession&&!sessionId) throw new Error('Session required for cleanup');
 if(!closeSession&&!['initialize','notifications/initialized','tools/list'].includes(payload?.method)) throw new Error('Probe method not allowed');
 const key=provider.envRefs.find(k=>typeof env[k]==='string'&&env[k].trim());
 if(provider.auth==='bearer'&&!key) return Promise.resolve({status:'disabled',reason:'missing_token'});
 const token=key?env[key].trim():null;
 if(token&&!/^[\x21-\x7e]{1,8192}$/.test(token)) return Promise.resolve({status:'disabled',reason:'invalid_token'});
 const {url,options}=pinnedMcpOptions(providerId,addresses,allowedAddresses);
 for(const value of [sessionId,protocolVersion]) if(value!==undefined&&(typeof value!=='string'||! /^[\x21-\x7e]{1,256}$/.test(value))) throw new Error('Invalid MCP session metadata');
 const body=closeSession?'':JSON.stringify(payload);
 if(Buffer.byteLength(body)>65536) throw new Error('Probe too large');
 return new Promise((resolve,reject)=>{
  const req=request(url,{...options,method:closeSession?'DELETE':'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream','Content-Length':Buffer.byteLength(body),...(sessionId?{'Mcp-Session-Id':sessionId}:{}),...(protocolVersion?{'MCP-Protocol-Version':protocolVersion}:{}),...(token?{Authorization:'Bearer '+token}: {})}},res=>{
   if(closeSession&&[404,405].includes(res.statusCode)){res.resume();resolve({status:'cleanup_unavailable'});return;}
   if(res.statusCode<200||res.statusCode>=300){res.destroy();reject(new Error('MCP HTTP '+res.statusCode));return;}
   const chunks=[];let size=0;
   res.on('data',chunk=>{size+=chunk.length;if(size>1048576){req.destroy(new Error('MCP response too large'));return;}chunks.push(chunk);});
   res.on('error',()=>reject(new Error('MCP response failed')));
   res.on('end',()=>resolve({status:'received',body:Buffer.concat(chunks).toString('utf8'),sessionId:res.headers['mcp-session-id'],contentType:res.headers['content-type']}));
  });
  const timer=setTimeout(()=>req.destroy(new Error('MCP deadline exceeded')),15000);
  req.on('close',()=>clearTimeout(timer));
  req.on('error',()=>reject(new Error('MCP HTTPS probe failed')));
  req.end(body);
 });
}
