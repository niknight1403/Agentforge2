import assert from 'node:assert/strict';
import {createDotComputerSystemdFence} from '../../../dot-computer-systemd-fence.mjs';

const [invocationId,sessionId,generation]=process.argv.slice(2);
assert.equal(process.env.GITHUB_ACTIONS,'true');
const workerId='systemd:'+invocationId;
const request={workerId,sessionId,generation:Number(generation)};
const fence=createDotComputerSystemdFence();
assert.equal(await fence({...request,workerId:'systemd:'+'f'.repeat(32)}),null);
const result=await fence(request);
assert.deepEqual(result,{...request,terminated:true});
console.log('DEDICATED_SYSTEMD_FENCE_CONFIRMED');
