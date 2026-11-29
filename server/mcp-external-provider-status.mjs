import {loadCatalog} from '../scripts/validate/mcp-catalog.mjs';
export function resolveMcpProvider(provider,env=process.env){
 const key=provider.envRefs.find(name=>typeof env[name]==='string'&&env[name].trim().length>0);
 const missing=provider.auth==='bearer'&&!key;
 return {id:provider.id,status:'disabled',reason:missing?'missing_token':'pending_verification',credentialEnv:key??null};
}
export function listExternalMcpProviderStatus(env=process.env){
 return loadCatalog().providers.map(provider=>resolveMcpProvider(provider,env));
}
