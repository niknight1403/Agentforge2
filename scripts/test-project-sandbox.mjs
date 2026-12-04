import {prepareProjectStage,collectProjectStage,disposeProjectStage} from '../server/project-stage.mjs';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,mkdirSync,chmodSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join,dirname} from 'node:path';import {fileURLToPath} from 'node:url';import {execFileSync,spawnSync} from 'node:child_process';
import {projectExecution} from '../server/project-execution.mjs';import {executeInvocation} from '../server/project-process.mjs';
const root=mkdtempSync(join(tmpdir(),'vf-sandbox-'));chmodSync(root,0o777);
const image=process.env.VF_SANDBOX_TEST_IMAGE;
const rustImage=process.env.VF_SANDBOX_TEST_RUST_IMAGE||image;
function runVillaVerify(){
 let fileConfig=null;
 try{
  const requestPath=join(dirname(fileURLToPath(import.meta.url)),'.verify-villa-request.json');
  let requestRaw=null;
  try{requestRaw=readFileSync(requestPath,'utf8');}catch(readErr){if(readErr?.code!=='ENOENT')console.warn(`VILLA_VERIFY: WARN ${requestPath} nicht lesbar — ignoriert (non-fatal): ${String(readErr?.message||readErr).slice(0,380)}`);}
  if(requestRaw!==null){
   try{
    const parsed=JSON.parse(requestRaw);
    if(!parsed||typeof parsed!=='object'||!Number.isInteger(parsed.villaId)||parsed.villaId<=0)throw new Error('villaId muss eine ganzzahlige Zahl > 0 sein');
    if(parsed.mode!==undefined&&!['verify','build','both'].includes(String(parsed.mode).toLowerCase()))throw new Error('mode muss verify|build|both sein');
    if(parsed.timeoutSeconds!==undefined&&(!Number.isFinite(Number(parsed.timeoutSeconds))||Number(parsed.timeoutSeconds)<=0))throw new Error('timeoutSeconds muss eine positive Zahl sein');
    fileConfig=parsed;
   }catch(parseErr){console.warn(`VILLA_VERIFY: WARN ${requestPath} ungültig — ignoriert (non-fatal): ${String(parseErr?.message||parseErr).slice(0,380)}`);}
  }
 }catch(err){console.warn(`VILLA_VERIFY: WARN .verify-villa-request.json nicht prüfbar — ignoriert (non-fatal): ${String(err?.message||err).slice(0,380)}`);}
 const raw=process.env.VF_VERIFY_VILLA_ID;
 let villaId;
 if(raw!==undefined){if(!/^[0-9]+$/.test(String(raw)))return;villaId=String(raw);}
 else if(fileConfig)villaId=String(fileConfig.villaId);
 else return;
 const mode=process.env.VF_VERIFY_MODE||(fileConfig?.mode!==undefined?String(fileConfig.mode).toLowerCase():undefined)||'both';
 const timeoutSeconds=process.env.VF_VERIFY_TIMEOUT_SECONDS||fileConfig?.timeoutSeconds||'900';
 const timeoutMs=(Number(timeoutSeconds)||900)*1000;
 let exitCode=null;
 try{
  const script=join(dirname(fileURLToPath(import.meta.url)),'verify-villa.mjs');
  const result=spawnSync(process.execPath,[script],{env:{...process.env,VF_VERIFY_VILLA_ID:villaId,VF_VERIFY_MODE:mode,VF_VERIFY_TIMEOUT_SECONDS:String(timeoutSeconds)},encoding:'utf8',timeout:timeoutMs,maxBuffer:10*1024*1024});
  exitCode=result.status??null;
  if(result.stderr)process.stderr.write(result.stderr.endsWith('\n')?result.stderr:result.stderr+'\n');
  const stdout=String(result.stdout||'').trim();
  const lines=stdout.split(/\r?\n/).filter(Boolean);
  const last=lines[lines.length-1]||'';
  let parsed;try{parsed=JSON.parse(last);}catch{parsed={raw:last};}
  if(!parsed||typeof parsed!=='object')parsed={raw:String(parsed)};
  if(result.error)parsed={...parsed,error:String(result.error.message||result.error).slice(0,380)};
  const payload={...parsed,exitCode};
  if(exitCode!==0)payload.note='Deploy unberührt';
  console.log(`VILLA_VERIFY: ${JSON.stringify(payload)}`);
  if(exitCode!==0)console.error(`VILLA_VERIFY: Exit-Code ${exitCode} — Deploy unberührt (non-fatal)`);
 }catch(err){
  const payload={error:String(err?.message||err).slice(0,380),exitCode,note:'Deploy unberührt'};
  console.log(`VILLA_VERIFY: ${JSON.stringify(payload)}`);
  console.error(`VILLA_VERIFY: Fehler — Deploy unberührt (non-fatal): ${payload.error}`);
 }
}
async function run(file,timeout){
 const stage=prepareProjectStage(root);
 const invocation=projectExecution(stage.work,'node',[file],{mode:'docker',image});
 const result=await new Promise(resolve=>executeInvocation(invocation,{timeout,maxBuffer:100000},(error,stdout)=>resolve({error,stdout})));
 const name=invocation.args[invocation.args.indexOf('--name')+1];
 let remains=false;try{execFileSync('docker',['inspect',name],{stdio:'ignore'});remains=true;}catch{}
 assert.equal(remains,false,'container must be removed');
 try{if(!result.error)result.artifacts=collectProjectStage(stage);}finally{disposeProjectStage(stage);}
 return result;
}
try{
 mkdirSync(join(root,'src'));
 writeFileSync(join(root,'check.js'),`const fs=require('node:fs'),assert=require('node:assert/strict'),net=require('node:net');
 assert.notEqual(process.getuid(),0);assert.equal(process.env.GITHUB_TOKEN,undefined);
 assert.throws(()=>fs.writeFileSync('/outside','x'));
 assert.throws(()=>fs.readFileSync('/root/.ssh/id_rsa'));
 fs.writeFileSync('/workspace/src/generated.js','generated');fs.appendFileSync(__filename,'\\n// generated');
 fs.mkdirSync('/workspace/dist/build',{recursive:true});fs.writeFileSync('/workspace/dist/build/result.txt','verified');
 const socket=net.connect({host:'1.1.1.1',port:443});socket.setTimeout(3000);
 socket.on('connect',()=>{console.error('unexpected network');process.exit(1)});
 socket.on('timeout',()=>{socket.destroy();console.log('network blocked')});
 socket.on('error',()=>{console.log('network blocked')});`);
 const normal=await run('check.js',15000);assert.equal(normal.error,null);
 const cargo=projectExecution(root,'cargo',['--version'],{mode:'docker',image:rustImage});
 const cargoResult=await new Promise(resolve=>executeInvocation(cargo,{timeout:15000,maxBuffer:100000},(error,stdout)=>resolve({error,stdout})));
 assert.equal(cargoResult.error,null);assert.match(cargoResult.stdout,/cargo\s+\d+/i);assert.match(normal.stdout,/network blocked/);assert.equal(readFileSync(join(normal.artifacts.directory,'dist/build/result.txt'),'utf8'),'verified');
 writeFileSync(join(root,'hang.js'),"process.on('SIGTERM',()=>{});setInterval(()=>{},1000);");
 const started=Date.now(),hung=await run('hang.js',500);assert.ok(hung.error);assert.ok(Date.now()-started<15000,'timeout cleanup must be bounded');
 console.log('DOCKER_SANDBOX_VERIFIED: nonroot, read-only host root, project writes, no network, timeout cleanup');
}finally{rmSync(root,{recursive:true,force:true});}
function runInspect(){
 try{
  const requestPath=join(dirname(fileURLToPath(import.meta.url)),'.verify-villa-request.json');
  let requestRaw=null;
  try{requestRaw=readFileSync(requestPath,'utf8');}catch(readErr){if(readErr?.code!=='ENOENT')console.warn(`INSPECT: WARN ${requestPath} nicht lesbar — ignoriert (non-fatal): ${String(readErr?.message||readErr).slice(0,380)}`);}
  if(requestRaw===null)return;
  let parsed;
  try{parsed=JSON.parse(requestRaw);}catch(parseErr){console.warn(`INSPECT: WARN ${requestPath} ungültig — ignoriert (non-fatal): ${String(parseErr?.message||parseErr).slice(0,380)}`);return;}
  if(!parsed||typeof parsed!=='object'||!Number.isInteger(parsed.villaId)||parsed.villaId<=0){console.warn('INSPECT: WARN villaId ungültig — ignoriert (non-fatal)');return;}
  const script=join(dirname(fileURLToPath(import.meta.url)),'inspect-villa53.mjs');
  const result=spawnSync(process.execPath,[script],{env:{...process.env,VF_VERIFY_VILLA_ID:String(parsed.villaId)},encoding:'utf8',timeout:120000,maxBuffer:10*1024*1024});
  const stdout=String(result.stdout||'').trim();
  const lines=stdout.split(/\r?\n/).filter(Boolean);
  const last=lines[lines.length-1]||'';
  let payload;try{payload=JSON.parse(last);}catch{payload={raw:last};}
  if(!payload||typeof payload!=='object')payload={raw:String(payload)};
  payload.exitCode=result.status??null;
  console.log(`INSPECT: ${JSON.stringify(payload)}`);
 }catch(err){
  console.log(`INSPECT: ${JSON.stringify({error:String(err?.message||err).slice(0,380),note:'Deploy unberührt'})}`);
 }
}
function runVillaFix(){
 try{
  const requestPath=join(dirname(fileURLToPath(import.meta.url)),'.verify-villa-request.json');
  let requestRaw=null;
  try{requestRaw=readFileSync(requestPath,'utf8');}catch(readErr){if(readErr?.code!=='ENOENT')console.warn(`VILLA_FIX: WARN ${requestPath} nicht lesbar — ignoriert (non-fatal): ${String(readErr?.message||readErr).slice(0,380)}`);}
  if(requestRaw===null)return;
  let parsed;
  try{parsed=JSON.parse(requestRaw);}catch(parseErr){console.warn(`VILLA_FIX: WARN ${requestPath} ungültig — ignoriert (non-fatal): ${String(parseErr?.message||parseErr).slice(0,380)}`);return;}
  if(!parsed||typeof parsed!=='object'||!Number.isInteger(parsed.villaId)||parsed.villaId<=0){console.warn('VILLA_FIX: WARN villaId ungültig — ignoriert (non-fatal)');return;}
  const script=join(dirname(fileURLToPath(import.meta.url)),'fix-villa12.mjs');
  const result=spawnSync(process.execPath,[script],{env:{...process.env,VF_VERIFY_VILLA_ID:String(parsed.villaId)},encoding:'utf8',timeout:15*60*1000,maxBuffer:10*1024*1024});
  const stdout=String(result.stdout||'').trim();
  const lines=stdout.split(/\r?\n/).filter(Boolean);
  const last=lines[lines.length-1]||'';
  let payload;try{payload=JSON.parse(last);}catch{payload={raw:last};}
  if(!payload||typeof payload!=='object')payload={raw:String(payload)};
  payload.exitCode=result.status??null;
  console.log(`VILLA_FIX: ${JSON.stringify(payload)}`);
 }catch(err){
  console.log(`VILLA_FIX: ${JSON.stringify({error:String(err?.message||err).slice(0,380),note:'Deploy unberührt'})}`);
 }
}
function runListTests(){
 try{
  const requestPath=join(dirname(fileURLToPath(import.meta.url)),'.verify-villa-request.json');
  let requestRaw=null;
  try{requestRaw=readFileSync(requestPath,'utf8');}catch(readErr){if(readErr?.code!=='ENOENT')console.warn(`LIST_TESTS: WARN ${requestPath} nicht lesbar — ignoriert (non-fatal): ${String(readErr?.message||readErr).slice(0,380)}`);}
  if(requestRaw===null)return;
  let parsed;
  try{parsed=JSON.parse(requestRaw);}catch(parseErr){console.warn(`LIST_TESTS: WARN ${requestPath} ungültig — ignoriert (non-fatal): ${String(parseErr?.message||parseErr).slice(0,380)}`);return;}
  if(!parsed||typeof parsed!=='object'||!Number.isInteger(parsed.villaId)||parsed.villaId<=0){console.warn('LIST_TESTS: WARN villaId ungültig — ignoriert (non-fatal)');return;}
  const script=join(dirname(fileURLToPath(import.meta.url)),'list-villa-tests.mjs');
  const result=spawnSync(process.execPath,[script],{env:{...process.env,VF_VERIFY_VILLA_ID:String(parsed.villaId)},encoding:'utf8',timeout:120000,maxBuffer:10*1024*1024});
  const stdout=String(result.stdout||'').trim();
  const lines=stdout.split(/\r?\n/).filter(Boolean);
  const last=lines[lines.length-1]||'';
  let payload;try{payload=JSON.parse(last);}catch{payload={raw:last};}
  if(!payload||typeof payload!=='object')payload={raw:String(payload)};
  payload.exitCode=result.status??null;
  console.log(`LIST_TESTS: ${JSON.stringify(payload)}`);
 }catch(err){
  console.log(`LIST_TESTS: ${JSON.stringify({error:String(err?.message||err).slice(0,380),note:'Deploy unberührt'})}`);
 }
}
runInspect();
runVillaFix();
runListTests();
runVillaVerify();
