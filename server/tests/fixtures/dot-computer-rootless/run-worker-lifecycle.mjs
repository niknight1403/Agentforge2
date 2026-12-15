import {dotComputerProjectStatus} from '../../../dot-computer-status.mjs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createDotComputerLedger} from '../../../dot-computer-ledger.mjs';
import {createDotComputerLeases} from '../../../dot-computer-leases.mjs';
import {createDotComputerPodmanWorker} from '../../../dot-computer-podman-worker.mjs';
import {createDotComputerDispatcher} from '../../../dot-computer-dispatcher.mjs';
import {configuredDotComputerProfile, admitDotComputer, DOT_COMPUTER_LIMITS} from '../../../dot-computer-policy.mjs';

const [workspaceRoot,id,image] = process.argv.slice(2);
assert.equal(process.env.GITHUB_ACTIONS,'true');
const env={...process.env,VF_DOT_COMPUTER_ENABLED:'1',VF_DOT_COMPUTER_IMAGE:'sha256:'+image};
const cfg=configuredDotComputerProfile(env);
// This synthetic admission only reserves the test ledger. Start independently
// reads the actual runtime, mount capacity, and in-container resource limits.
const admission=admitDotComputer(cfg,{
  backend:'podman-rootless',rootless:true,cgroupVersion:2,image:cfg.profile.image,imagePreloaded:true,
  networkDisabled:true,readOnlyRoot:true,noHostMountsExceptWorkspace:true,noRuntimeSocket:true,noAmbientSecrets:true,
  enforcedLimits:DOT_COMPUTER_LIMITS
});
const db=new DatabaseSync(':memory:');
try{
  db.exec('CREATE TABLE deep_projects(id INTEGER PRIMARY KEY, owner_user_id INTEGER); INSERT INTO deep_projects VALUES (1,10)');
  const ledger=createDotComputerLedger(db);
  const own=ledger.ensure(1,10).session;
  // Provisioner uses a known test UUID for the actual dedicated mount.
  db.prepare('UPDATE dot_computer_sessions SET session_id=? WHERE session_id=?').run(id,own.id);
  let timestamp=Date.now();
  const leases=createDotComputerLeases(db,{now:()=>timestamp});
  const old=spawn(process.execPath,['-e','setInterval(() => {}, 1000)'],{stdio:'ignore'});
  const oldExit=once(old,'exit');
  const worker=createDotComputerPodmanWorker({ledger,leases,workerId:'ci-dot-worker',workspaceRoot,env,
    fenceWorker:async ({workerId,generation,sessionId})=>{
      if(workerId!=='ci-fence-target')return null;
      old.kill('SIGTERM');
      const [code,signal]=await oldExit;
      return {workerId,generation,sessionId,terminated:code!==null||signal!==null};
    }
  });
  const dispatcher=createDotComputerDispatcher({leases,worker});
  try{
  assert.equal(ledger.request(1,10,'start',{admission}).ok,true);
  const request={projectId:1,ownerId:10,sessionId:id,generation:1};
  assert.equal((await worker.start({...request,ownerId:20})).code,'DOT_COMPUTER_STALE_OPERATION');
  assert.deepEqual(leases.listPendingDispatch(),[{...request,state:'STARTING'}]);
  assert.deepEqual(await dispatcher.tick(),{expired:0,considered:1,completed:1,deferred:0,failed:0});
  assert.equal(ledger.get(1,10).session?.state,'RUNNING');
  assert.deepEqual(await worker.probe({...request,ownerId:20}),{ok:false,code:'DOT_COMPUTER_STALE_OPERATION'});
  assert.deepEqual(await worker.probe({...request,generation:2}),{ok:false,code:'DOT_COMPUTER_STALE_OPERATION'});
  assert.equal(dotComputerProjectStatus(db,{projectId:1,ownerId:10,env}).reason,'ISOLATION_VERIFIED');
  assert.deepEqual(await worker.probe(request),{ok:true,isolated:true});
  console.log('RUNNING_WORKER_PROBE_CONFIRMED');

  assert.equal(ledger.request(1,10,'stop').ok,true);
  assert.equal((await worker.stop(request)).code,'DOT_COMPUTER_STALE_OPERATION');
  assert.deepEqual(leases.listPendingDispatch(),[{...request,generation:2,state:'STOPPING'}]);
  assert.deepEqual(await dispatcher.tick(),{expired:0,considered:1,completed:1,deferred:0,failed:0});
  assert.equal(ledger.get(1,10).session?.state,'STOPPED');
  assert.deepEqual(await worker.probe({...request,generation:2}),{ok:false,code:'DOT_COMPUTER_STALE_OPERATION'});
  console.log('OWNER_BOUND_WORKER_START_STOP_CONFIRMED');

  // Run a real container, then have a test worker claim stop without
  // completing it. Advance the lease clock to exercise quarantine/recovery.
  assert.equal(ledger.request(1,10,'start',{admission}).session?.generation,3);
  assert.equal((await worker.start({...request,generation:3})).session?.state,'RUNNING');
  assert.equal(ledger.request(1,10,'stop').session?.generation,4);
  const oldLease=leases.claim({...request,generation:4,workerId:'ci-fence-target',state:'STOPPING'});
  assert.equal(oldLease.ok,true);
  timestamp+=45_000;
  assert.equal(leases.expireBatch(),1);
  assert.equal((await worker.recover({...request,ownerId:20,generation:4})).ok,false);
  const recovered=await worker.recover({...request,generation:4});
  assert.equal(recovered.session?.state,'STOPPED',JSON.stringify(recovered));
  assert.equal(leases.complete(oldLease.permit,'success').ok,false);
  console.log('FENCED_WORKER_AND_ORPHAN_REMOVAL_CONFIRMED');
  }finally{if(old.exitCode===null&&old.signalCode===null)old.kill('SIGTERM');await oldExit;}
}finally{db.close();}
