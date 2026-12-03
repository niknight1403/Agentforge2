import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createDotComputerLedger} from '../../../dot-computer-ledger.mjs';
import {createDotComputerLeases} from '../../../dot-computer-leases.mjs';
import {createDotComputerPodmanWorker} from '../../../dot-computer-podman-worker.mjs';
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
  const leases=createDotComputerLeases(db);
  const worker=createDotComputerPodmanWorker({ledger,leases,workerId:'ci-dot-worker',workspaceRoot,env});
  assert.equal(ledger.request(1,10,'start',{admission}).ok,true);
  const request={projectId:1,ownerId:10,sessionId:id,generation:1};
  assert.equal((await worker.start({...request,ownerId:20})).code,'DOT_COMPUTER_STALE_OPERATION');
  const started=await worker.start(request);
  assert.equal(started.session?.state,'RUNNING',JSON.stringify(started));
  assert.equal(ledger.request(1,10,'stop').ok,true);
  assert.equal((await worker.stop(request)).code,'DOT_COMPUTER_STALE_OPERATION');
  const stopped=await worker.stop({...request,generation:2});
  assert.equal(stopped.session?.state,'STOPPED',JSON.stringify(stopped));
  console.log('OWNER_BOUND_WORKER_START_STOP_CONFIRMED');
}finally{db.close();}
