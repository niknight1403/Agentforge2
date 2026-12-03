import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createDotComputerSystemdFence} from '../../../dot-computer-systemd-fence.mjs';

const [invocationId,sessionId,generation]=process.argv.slice(2);
assert.equal(process.env.GITHUB_ACTIONS,'true');
const workerId='systemd:'+invocationId;
const request={workerId,sessionId,generation:Number(generation)};
const run=promisify(execFile);
const entries=[];
const fence=createDotComputerSystemdFence({call:async (binary,args,options)=>{
  try{
    const out=await run(binary,args,options);
    entries.push({command:args[2], ...(args[2]==='show'?{state:out.stdout.trim()}: {})});
    return out;
  }catch(error){entries.push({command:args[2],code:error.code,detail:String(error.stderr||'').trim().slice(0,250)});throw error;}
}});
assert.equal(await fence({...request,workerId:'systemd:'+'f'.repeat(32)}),null);
const result=await fence(request);
if(!result) console.error('SYSTEMD_FENCE_DIAGNOSTICS',JSON.stringify(entries));
assert.deepEqual(result,{...request,terminated:true});
console.log('DEDICATED_SYSTEMD_FENCE_CONFIRMED');
