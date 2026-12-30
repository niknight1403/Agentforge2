import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {parseLiveSmokeArgs,verifyLiveLlm} from '../../scripts/live-llm-smoke.mjs';
import {VERSION} from '../version.mjs';

async function fixture(options={}) {
 let healthReads=0,received,chatCalls=0;
 const server=http.createServer((req,res)=>{
  let body='';req.on('data',x=>body+=x);req.on('end',()=>{
   res.setHeader('content-type','application/json');let out;
   if(req.url==='/api/auth/login')out={token:'fixture-session'};
   else if(req.url==='/api/health'){healthReads++;out={ok:true,version:options.version||VERSION,renderCommit:healthReads===1?(options.commitBefore||options.renderCommit||'a'.repeat(40)):(options.commitAfter||options.renderCommit||'a'.repeat(40)),llm:{freeOnly:options.freeOnly!==false,omniRouteOnly:options.omniRouteOnly!==false,openRouterOnly:options.openRouterOnly!==false,lastSuccessfulProvider:options.provider||(options.requireOmniRouteOnly?'omniroute':'openrouter'),lastSuccessfulReplyAt:healthReads===1?1000:options.stale?1000:11000,lastSuccessfulRoute:'Fixture verified route'}};}
   else if(req.url==='/api/master/chat'){
    received=JSON.parse(body);chatCalls++;
    if(options.busyOnce&&chatCalls===1){res.statusCode=409;out={error:'Der Master-Agent bearbeitet gerade eine andere Nachricht.'};}
    else if(options.unavailable){res.statusCode=503;out={code:'LLM_UNAVAILABLE'};}
    else out={ok:true,answer:options.empty?'':'Die Modellverbindung ist geprüft.',steps:options.actions?[{type:'status'}]:[],offline:options.offline===true};
   }else{res.statusCode=404;out={};}res.end(JSON.stringify(out));
  });
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{return await verifyLiveLlm({baseUrl:`http://127.0.0.1:${server.address().port}`,email:'fixture@example.test',password:'fixture-only',clock:()=>10000,expectedVersion:VERSION,expectedCommit:options.expectedCommit,requireOmniRouteOnly:options.requireOmniRouteOnly===true,requireOpenRouterOnly:options.requireOpenRouterOnly===true,retryDelaysMs:options.retryDelaysMs??[0]});}
 finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
}

test('Release gate verifies the deployed version, free-only policy and fresh model evidence over HTTP',async()=>{
 const out=await fixture();assert.equal(out.ok,true);assert.equal(out.version,VERSION);assert.equal(out.route,'Fixture verified route');
});
test('Live release gate pins both health reads to the exact expected build commit',async()=>{
 const commit='b'.repeat(40),out=await fixture({expectedCommit:commit,renderCommit:commit});
 assert.equal(out.renderCommit,commit);
 await assert.rejects(fixture({expectedCommit:commit,commitBefore:'c'.repeat(40)}),/expected commit mismatch/);
 await assert.rejects(fixture({expectedCommit:commit,commitAfter:'c'.repeat(40)}),/expected commit/);
 await assert.rejects(verifyLiveLlm({baseUrl:'https://example.test',email:'fixture',password:'fixture',expectedCommit:'not-a-git-sha'}),/full Git SHA/);
});
test('Live release gate rejects failures instead of passing empty, stale or side-effect responses',async()=>{
 for(const options of [{unavailable:true},{empty:true},{actions:true},{offline:true},{stale:true},{version:'0.0.0'},{freeOnly:false}])await assert.rejects(fixture(options));
});
test('OmniRoute release gate requires strict mode and a fresh OmniRoute provider result',async()=>{
 const verified=await fixture({requireOmniRouteOnly:true});
 assert.equal(verified.provider,'omniroute');
 await assert.rejects(fixture({requireOmniRouteOnly:true,omniRouteOnly:false}),/OmniRoute-only mode/);
 await assert.rejects(fixture({requireOmniRouteOnly:true,provider:'openrouter'}),/did not come from OmniRoute/);
});
test('OpenRouter release gate requires strict mode and a fresh OpenRouter provider result',async()=>{
 const verified=await fixture({requireOpenRouterOnly:true});
 assert.equal(verified.provider,'openrouter');
 await assert.rejects(fixture({requireOpenRouterOnly:true,openRouterOnly:false}),/OpenRouter-only mode/);
 await assert.rejects(fixture({requireOpenRouterOnly:true,provider:'omniroute'}),/did not come from OpenRouter/);
});
test('Release smoke rejects credentials in URLs and non-loopback plaintext endpoints',async()=>{
 for(const baseUrl of ['https://token:secret@example.com','http://example.com','https://example.com/?key=no'])await assert.rejects(verifyLiveLlm({baseUrl,email:'x',password:'y'}));
});

test('Voruebergehende Sperre des Masters wird wiederholt statt das Gate zu falen',async()=>{
 const out=await fixture({busyOnce:true});
 assert.equal(out.ok,true,'409 der ersten Anfrage darf das Gate nicht rot machen');
});
test('Dauerhafte Sperre scheitert weiterhin',async()=>{
 await assert.rejects(fixture({busyOnce:true,retryDelaysMs:[]}));
});

test('Produktnachweis bleibt Standard und wird nur mit dem exakten CLI-Schalter getrennt',()=>{
 assert.deepEqual(parseLiveSmokeArgs([]),{requireProductAcceptance:true});
 assert.deepEqual(parseLiveSmokeArgs(['--llm-only']),{requireProductAcceptance:false});
 for(const args of [['--no-checks'],['--llm-only','--llm-only'],['--llm-only','--unexpected']])assert.throws(()=>parseLiveSmokeArgs(args),/Unsupported/);
});
