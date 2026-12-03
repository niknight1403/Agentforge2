import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  DOT_COMPUTER_LIMITS, configuredDotComputerProfile, admitDotComputer,
  requestDotComputerTransition, applyDotComputerOutcome
} from '../dot-computer-policy.mjs';

const image='localhost/agentforge-dot@sha256:'+'1'.repeat(64);
const profile=()=>configuredDotComputerProfile({VF_DOT_COMPUTER_ENABLED:'1',VF_DOT_COMPUTER_IMAGE:image});
const proof=()=>({
  backend:'podman-rootless',rootless:true,cgroupVersion:2,image,imagePreloaded:true,
  networkDisabled:true,readOnlyRoot:true,noHostMountsExceptWorkspace:true,noRuntimeSocket:true,noAmbientSecrets:true,
  enforcedLimits:{...DOT_COMPUTER_LIMITS}
});
test('Dot Computer is off by default and rejects a tag or mutable image',()=>{
  assert.equal(configuredDotComputerProfile({}).code,'DOT_COMPUTER_DISABLED');
  assert.equal(configuredDotComputerProfile({VF_DOT_COMPUTER_ENABLED:'1',VF_DOT_COMPUTER_IMAGE:'example/dot:latest'}).code,'DOT_COMPUTER_PINNED_IMAGE_REQUIRED');
  assert.equal(profile().profile.network,'none');
});
test('a configured image is not equivalent to a verified worker',()=>{
  assert.equal(admitDotComputer(profile(),null).code,'DOT_COMPUTER_ISOLATION_UNVERIFIED');
  for(const item of [{rootless:false},{cgroupVersion:1}]){
    assert.equal(admitDotComputer(profile(),{...proof(),...item}).code,'DOT_COMPUTER_ISOLATION_UNVERIFIED');
  }
  assert.equal(admitDotComputer(profile(),{...proof(),imagePreloaded:false}).code,'DOT_COMPUTER_IMAGE_UNVERIFIED');
});
test('missing isolation or a missing/excessive resource cap fails closed',()=>{
  for(const guard of ['networkDisabled','readOnlyRoot','noHostMountsExceptWorkspace','noRuntimeSocket','noAmbientSecrets']){
    assert.equal(admitDotComputer(profile(),{...proof(),[guard]:false}).code,'DOT_COMPUTER_BOUNDARY_UNVERIFIED');
  }
  for(const key of ['cpus','workspaceBytes','memoryBytes','pids']){
    assert.equal(admitDotComputer(profile(),{...proof(),enforcedLimits:{...DOT_COMPUTER_LIMITS,[key]:DOT_COMPUTER_LIMITS[key]+1}}).code,'DOT_COMPUTER_RESOURCE_LIMIT_UNVERIFIED');
  }
  assert.deepEqual(admitDotComputer(profile(),proof()),{ok:true,backend:'podman-rootless',network:'none'});
});
test('lifecycle waits for worker evidence and rejects stale outcomes',()=>{
  const stopped={state:'STOPPED',generation:0};
  const started=requestDotComputerTransition(stopped,'start').session;
  assert.equal(started.state,'STARTING');
  assert.equal(requestDotComputerTransition(started,'start').ok,false);
  assert.equal(applyDotComputerOutcome(started,0,'success').ok,false);
  const active=applyDotComputerOutcome(started,1,'success').session;
  assert.equal(active.state,'RUNNING');
  assert.equal(requestDotComputerTransition(active,'reset').ok,false);
  assert.equal(requestDotComputerTransition(active,'destroy').ok,false);
  const pausing=requestDotComputerTransition(active,'pause').session;
  const paused=applyDotComputerOutcome(pausing,2,'success').session;
  const resetting=requestDotComputerTransition(paused,'reset').session;
  assert.equal(applyDotComputerOutcome(resetting,2,'success').ok,false);
  assert.equal(applyDotComputerOutcome(resetting,3,'failure').session.state,'ERROR');
  const cleared=applyDotComputerOutcome(resetting,3,'success').session;
  const destroying=requestDotComputerTransition(cleared,'destroy').session;
  const gone=applyDotComputerOutcome(destroying,4,'success').session;
  assert.equal(gone.state,'DESTROYED');
  assert.equal(requestDotComputerTransition(gone,'start').ok,false);
});

test('ledger enforces ownership and rejects stale worker confirmations after restart',async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {createDotComputerLedger}=await import('../dot-computer-ledger.mjs');
  const {mkdtempSync,rmSync}=await import('node:fs');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const work=mkdtempSync(join(tmpdir(),'vf-dot-ledger-'));
  const file=join(work,'ledger.sqlite');
  let db=new DatabaseSync(file);
  try{
    db.exec('CREATE TABLE deep_projects(id INTEGER PRIMARY KEY, owner_user_id INTEGER); INSERT INTO deep_projects VALUES (1,10),(2,10),(3,20),(4,NULL)');
    const ledger=createDotComputerLedger(db);
    assert.equal(ledger.ensure(1,20).code,'DOT_COMPUTER_NOT_FOUND');
    assert.equal(ledger.ensure(4,10).code,'DOT_COMPUTER_NOT_FOUND');
    const first=ledger.ensure(1,10).session;
    const second=ledger.ensure(2,10).session;
    assert.equal(ledger.ensure(1,10).session.id,first.id);
    assert.equal(ledger.request(1,10,'start').code,'DOT_COMPUTER_ADMISSION_REQUIRED');
    assert.equal(ledger.request(1,10,'start',{admission:{ok:true}}).code,'DOT_COMPUTER_ADMISSION_REQUIRED');
    assert.equal(ledger.request(1,10,'destroy').code,'DOT_COMPUTER_CONFIRMATION_REQUIRED');
    const admission=admitDotComputer(profile(),proof());
    assert.equal(ledger.request(1,10,'start',{admission}).session.state,'STARTING');
    assert.equal(ledger.request(2,10,'start',{admission}).code,'DOT_COMPUTER_OWNER_AT_CAPACITY');
    db.close();
    db=new DatabaseSync(file);
    const reopened=createDotComputerLedger(db);
    assert.equal(reopened.get(1,10).session.state,'STARTING');
    assert.equal(reopened.workerOutcome(1,10,second.id,1,'success').ok,false);
    assert.equal(reopened.workerOutcome(1,10,first.id,0,'success').ok,false);
    assert.equal(reopened.workerOutcome(1,10,first.id,1,'failure').session.state,'ERROR');
    assert.equal(reopened.request(2,10,'start',{admission}).code,'DOT_COMPUTER_OWNER_AT_CAPACITY');
    assert.equal(reopened.request(1,10,'stop').session.generation,2);
    assert.equal(reopened.workerOutcome(1,10,first.id,2,'success').session.state,'STOPPED');
    assert.equal(reopened.request(2,10,'start',{admission}).ok,true);
  }finally{db.close();rmSync(work,{recursive:true,force:true});}
});
