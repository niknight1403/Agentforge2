#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { openSync,fstatSync,readSync,closeSync,constants } from 'node:fs';
import { selectedInput } from './inputs.mjs';
import { createMesh } from './mesh.mjs';
import { replayFrom, scanText } from './audit.mjs';
import { MeshError, fail } from './registry.mjs';

function read(path,limit=1048576) {
  const fd=path==='-' ? 0 : openSync(path,constants.O_RDONLY|constants.O_NONBLOCK);
  try {
    if (fd!==0 && !fstatSync(fd).isFile()) fail('EXPECTED_REGULAR_FILE');
    const buffer=Buffer.alloc(limit+1);
    let used=0;
    while (used<buffer.length) {
      const n=readSync(fd,buffer,used,buffer.length-used,null);
      if (!n) break;
      used+=n;
    }
    if (used>limit) fail('INPUT_LIMIT');
    return new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,used));
  } finally { if (fd!==0) closeSync(fd); }
}

async function main() {
  const { values }=parseArgs({options:{
    routes:{type:'string',default:fileURLToPath(new URL('./routes.example.json',import.meta.url))},
    root:{type:'string'}, file:{type:'string',multiple:true},
    request:{type:'string'}, replay:{type:'string'}, 'dry-run':{type:'boolean'}, probe:{type:'boolean'},
    'scan-text':{type:'string'}, help:{type:'boolean'},
  }});
  if (values.help) {
    console.log('OmniMesh | --routes FILE [--request JSONFILE|- | --probe] [--dry-run] [--replay FIXTURES] [--root DIR --file REL ...] | --scan-text FILE|-');
    return;
  }
  if (values['scan-text']) {
    const secrets=Object.entries(process.env)
      .filter(([k])=>/TOKEN|PASSWORD|SECRET|API_KEY|PRIVATE_KEY|CREDENTIAL/i.test(k)).map(([,v])=>v);
    const result=scanText(read(values['scan-text'],2097152),{secrets});
    console.log(JSON.stringify(result));
    if (!result.passed) process.exitCode=2;
    return;
  }
  if (Boolean(values.probe) === Boolean(values.request)) fail('SELECT_ONE_ACTION');
  const raw=JSON.parse(read(values.routes,262144));
  let req=values.probe ? {mode:'probe'} : JSON.parse(read(values.request));
  if (values.root || values.file) req=selectedInput(req,values.root,values.file);
  const replayFixtures=values.replay !== undefined ? JSON.parse(read(values.replay)) : undefined;
  if (values.replay !== undefined && (!replayFixtures || typeof replayFixtures!=='object' ||
      Array.isArray(replayFixtures))) fail('INVALID_REPLAY');
  const replay=replayFixtures ? replayFrom(replayFixtures) : undefined;
  const env={...process.env};
  if (replay && Array.isArray(raw)) {
    for (const r of raw) {
      if (r?.trust_level!=='trusted' || !/^[A-Z][A-Z0-9_]{2,79}$/.test(r?.endpoint_env ?? '')) continue;
      delete env[r.endpoint_env];
      if (!Object.keys(replayFixtures).some(k=>k.startsWith(r.id+':'))) continue;
      env[r.endpoint_env]=r.transport==='stdio' ? '["/unreachable/fixture-only"]' : 'http://127.0.0.1:1';
      if (/^[A-Z][A-Z0-9_]{2,79}$/.test(r.auth_env ?? '')) env[r.auth_env]='offline-fixture-marker';
    }
    env.ALLOW_UNTRUSTED_RUNNERS='false';
  }
  const mesh=createMesh(raw,{env,replay,log:e=>console.error(JSON.stringify(e))});
  const result=await mesh.run(req,{dryRun:values['dry-run']});
  console.log(JSON.stringify({...result, replay:Boolean(replay)}));
  if (result.results?.some(x=>!x.ok) || result.healthy === false) process.exitCode=2;
}
main().catch(error=>{
  console.error(JSON.stringify({error:error instanceof MeshError ? error.code : 'CLI_INPUT_OR_RUNTIME_ERROR'}));
  process.exitCode=1;
});
