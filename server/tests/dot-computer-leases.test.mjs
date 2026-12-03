import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createDotComputerLeases} from '../dot-computer-leases.mjs';
import {createDotComputerLedger} from '../dot-computer-ledger.mjs';
import {DOT_COMPUTER_LIMITS,admitDotComputer,configuredDotComputerProfile} from '../dot-computer-policy.mjs';

function setup(){
  let t=10_000;
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE deep_projects(id INTEGER PRIMARY KEY, owner_user_id INTEGER); INSERT INTO deep_projects VALUES (1,10),(2,10)');
  const ledger=createDotComputerLedger(db);
  const a=ledger.ensure(1,10).session;ledger.ensure(2,10);
  const image='sha256:'+'1'.repeat(64);
  const profile=configuredDotComputerProfile({VF_DOT_COMPUTER_ENABLED:'1',VF_DOT_COMPUTER_IMAGE:image});
  const admission=admitDotComputer(profile,{backend:'podman-rootless',rootless:true,cgroupVersion:2,image,imagePreloaded:true,
    networkDisabled:true,readOnlyRoot:true,noHostMountsExceptWorkspace:true,noRuntimeSocket:true,noAmbientSecrets:true,enforcedLimits:DOT_COMPUTER_LIMITS});
  assert.equal(ledger.request(1,10,'start',{admission}).ok,true);
  const leases=createDotComputerLeases(db,{now:()=>t,ttlMs:1000});
  const claim={sessionId:a.id,projectId:1,ownerId:10,generation:1,workerId:'worker-a',state:'STARTING'};
  return {db,ledger,leases,claim,move:n=>{t+=n;},admission};
}

test('lease allows one worker, rejects other owners and checks the exact token',()=>{
  const {db,ledger,leases,claim,move}=setup();
  try{
    assert.equal(leases.claim({...claim,ownerId:20}).code,'DOT_COMPUTER_STALE_OPERATION');
    const {permit}=leases.claim(claim);
    assert.ok(permit);
    assert.equal(leases.claim({...claim,workerId:'worker-b'}).code,'DOT_COMPUTER_OPERATION_BUSY');
    assert.equal(ledger.workerOutcome(1,10,claim.sessionId,1,'success').code,'DOT_COMPUTER_WORKER_LEASE_REQUIRED');
    assert.equal(leases.complete({...permit,token:'a'.repeat(48)},'success').code,'DOT_COMPUTER_LEASE_LOST');
    move(700);
    assert.equal(leases.renew(permit).ok,true);
    move(600);
    assert.equal(leases.complete(permit,'success').session.state,'RUNNING');
    assert.equal(leases.renew(permit).code,'DOT_COMPUTER_LEASE_LOST');
  }finally{db.close();}
});

test('expired lease quarantines the workspace and holds capacity instead of accepting a stale result',()=>{
  const {db,ledger,leases,claim,move,admission}=setup();
  try{
    const {permit}=leases.claim(claim);
    move(1000);
    assert.equal(leases.expireBatch(),1);
    assert.equal(leases.expireBatch(),0);
    assert.equal(ledger.get(1,10).session.state,'ERROR');
    assert.equal(leases.complete(permit,'success').code,'DOT_COMPUTER_LEASE_LOST');
    assert.equal(ledger.request(1,10,'stop').code,'DOT_COMPUTER_RECOVERY_REQUIRED');
    assert.equal(ledger.request(2,10,'start',{admission}).code,'DOT_COMPUTER_OWNER_AT_CAPACITY');
  }finally{db.close();}
});

test('recovery cannot access another owner, accept another token or release capacity before confirmation',()=>{
  const {db,ledger,leases,claim,move,admission}=setup();
  try{
    leases.claim(claim);move(1000);leases.expireBatch();
    assert.equal(leases.reserveRecovery({...claim,ownerId:20}).code,'DOT_COMPUTER_RECOVERY_NOT_ALLOWED');
    const {permit}=leases.reserveRecovery(claim);
    assert.ok(permit);
    assert.equal(leases.reserveRecovery(claim).code,'DOT_COMPUTER_RECOVERY_BUSY');
    assert.equal(leases.finishRecovery({...permit,token:'a'.repeat(48)}).code,'DOT_COMPUTER_RECOVERY_NOT_ALLOWED');
    assert.equal(ledger.request(2,10,'start',{admission}).code,'DOT_COMPUTER_OWNER_AT_CAPACITY');
    assert.equal(leases.finishRecovery(permit).session.state,'STOPPED');
    assert.equal(leases.finishRecovery(permit).ok,false);
    assert.equal(ledger.request(2,10,'start',{admission}).ok,true);
  }finally{db.close();}
});

test('private dispatch lists bounded pending transitions but never active or quarantined leases',()=>{
  const {db,ledger,leases,claim,move,admission}=setup();
  try{
    db.exec('INSERT INTO deep_projects VALUES (3,30),(4,40)');
    ledger.ensure(3,30);
    assert.ok(ledger.request(3,30,'start',{admission}).ok);
    ledger.ensure(4,40);
    assert.ok(ledger.request(4,40,'start',{admission}).ok);
    db.exec('UPDATE deep_projects SET owner_user_id=41 WHERE id=4');
    const {workerId,...expected}=claim;
    assert.equal(leases.listPendingDispatch(1).length,1);
    assert.throws(()=>leases.listPendingDispatch(65),RangeError);
    const visible=leases.listPendingDispatch();
    assert.equal(visible.length,2);
    assert.deepEqual(visible.find(item=>item.projectId===1),expected);
    assert.deepEqual(visible.map(item=>item.projectId).sort(),[1,3]);
    const {permit}=leases.claim({...expected,workerId});
    assert.ok(permit);
    assert.deepEqual(leases.listPendingDispatch().map(item=>item.projectId),[3]);
    move(1000);
    // Expired but not reconciled is still unsafe to dispatch.
    assert.deepEqual(leases.listPendingDispatch().map(item=>item.projectId),[3]);
    assert.equal(leases.expireBatch(),1);
    assert.deepEqual(leases.listPendingDispatch().map(item=>item.projectId),[3]);
    assert.equal(leases.claim(claim).ok,false);
  }finally{db.close();}
});

test('recovery cannot consume a stored lease from a different owner scope',()=>{
  const {db,leases,claim,move}=setup();
  try{
    assert.ok(leases.claim(claim).ok);
    move(1000);
    assert.equal(leases.expireBatch(),1);
    db.exec('UPDATE dot_computer_worker_leases SET owner_user_id=99');
    assert.equal(leases.reserveRecovery(claim).code,'DOT_COMPUTER_RECOVERY_NOT_ALLOWED');
    db.exec('UPDATE dot_computer_worker_leases SET owner_user_id=10');
    const recovery=leases.reserveRecovery(claim);
    assert.ok(recovery.ok);
    db.exec('UPDATE dot_computer_worker_leases SET project_id=2');
    assert.equal(leases.finishRecovery(recovery.permit).code,'DOT_COMPUTER_RECOVERY_NOT_ALLOWED');
  }finally{db.close();}
});
