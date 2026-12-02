import test from 'node:test';
import {createServer} from 'node:http';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {discoverConfiguredRoutes,probeConfiguredRoutes} from '../route-generator-agent.mjs';
test('remote routes require explicit HTTPS host approval',()=>{
 const env={VF_LLM_ORACLE_URL:'https://oracle.example.com/v1'};
 assert.deepEqual(discoverConfiguredRoutes(env),[]);
 assert.equal(discoverConfiguredRoutes({...env,VF_SELF_HOSTED_ALLOWED_HOSTS:'oracle.example.com'})[0].probe_url,'https://oracle.example.com/v1/models');
 assert.deepEqual(discoverConfiguredRoutes({...env,VF_LLM_ORACLE_URL:'http://oracle.example.com/v1',VF_SELF_HOSTED_ALLOWED_HOSTS:'oracle.example.com'}),[]);
});
test('local provider probes use the correct endpoint',()=>{
 const routes=discoverConfiguredRoutes({VF_LOCAL_LLM_URL:'http://127.0.0.1:11434/v1',VF_LOCAL_LLM_SECONDARY_URL:'http://localhost:1234/v1'});
 assert.deepEqual(routes.map(r=>r.probe_url),['http://127.0.0.1:11434/api/tags','http://localhost:1234/v1/models']);
});
test('embedded credentials and query strings are rejected',()=>{
 for(const url of ['https://u:p@oracle.example.com/v1','https://oracle.example.com/v1?token=x']){
  assert.deepEqual(discoverConfiguredRoutes({VF_LLM_ORACLE_URL:url,VF_SELF_HOSTED_ALLOWED_HOSTS:'oracle.example.com'}),[]);
 }
});
test('read-only probe rejects redirects and reports failure without secret output',async()=>{
 let observed;
 const results=await probeConfiguredRoutes({env:{VF_LOCAL_LLM_URL:'http://localhost:11434/v1',OLLAMA_API_KEY:'test-only'},fetcher:async(url,options)=>{
  observed=options;throw new Error('test-only');
 }});
 assert.equal(observed.method,'GET');assert.equal(observed.redirect,'error');
 assert.deepEqual(results,[{name:'Ollama',configured:true,reachable:false,status:null}]);
});

test('real loopback HTTP probe succeeds and refuses redirects',async(t)=>{
 const requests=[];let redirect=false;
 const server=createServer((req,res)=>{requests.push({path:req.url,method:req.method});if(redirect){res.writeHead(302,{Location:'/unexpected'});res.end();}else{res.writeHead(200,{'Content-Type':'application/json'});res.end('{"models":[]}');}});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
 const env={VF_LOCAL_LLM_URL:'http://127.0.0.1:'+server.address().port+'/v1'};
 assert.deepEqual(await probeConfiguredRoutes({env}),[{name:'Ollama',configured:true,reachable:true,status:200}]);
 redirect=true;
 assert.deepEqual(await probeConfiguredRoutes({env}),[{name:'Ollama',configured:true,reachable:false,status:null}]);
 assert.deepEqual(requests,[{path:'/api/tags',method:'GET'},{path:'/api/tags',method:'GET'}]);
});
