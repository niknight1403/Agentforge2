import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createDotComputerSessionProbe} from '../dot-computer-probe.mjs';
import {createDotComputerLedger} from '../dot-computer-ledger.mjs';
import {configuredDotComputerProfile,admitDotComputer,DOT_COMPUTER_LIMITS} from '../dot-computer-policy.mjs';

function fixture(overrides={}){
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE deep_projects(id INTEGER PRIMARY KEY,owner_user_id INTEGER); INSERT INTO deep_projects VALUES(1,10)');
  const ledger=createDotComputerLedger(db);
  const image='sha256:'+'1'.repeat(64);
  const configuration=configuredDotComputerProfile({VF_DOT_COMPUTER_ENABLED:'1',VF_DOT_COMPUTER_IMAGE:image});
  const admission=admitDotComputer(configuration,{backend:'podman-rootless',rootless:true,cgroupVersion:2,image,imagePreloaded:true,
    networkDisabled:true,readOnlyRoot:true,noHostMountsExceptWorkspace:true,noRuntimeSocket:true,noAmbientSecrets:true,enforcedLimits:DOT_COMPUTER_LIMITS});
  const sessionId=ledger.ensure(1,10).session.id;
  const req={projectId:1,ownerId:10,sessionId,generation:1};
  assert.ok(ledger.request(1,10,'start',{admission}).ok);
  assert.ok(ledger.workerOutcome(1,10,sessionId,1,'success').ok);
  const container={id:'a'.repeat(64),running:true,session:sessionId,generation:'1'};
  const calls=[];
  const base={
    configuration,ledger,unprivileged:()=>true,
    checkRuntime:async()=>{calls.push('runtime');return true;},
    checkWorkspace:async id=>{calls.push('workspace');assert.equal(id,sessionId);return '/fixture';},
    inspect:async name=>{calls.push('inspect');assert.equal(name,'vf-dot-'+sessionId);return container;},
    checkContainer:async id=>{calls.push('check');assert.equal(id,container.id);return true;}
  };
  return {db,ledger,req,container,calls,probe:createDotComputerSessionProbe({...base,...overrides}),base};
}
test('a live probe checks real binding before and after the in-container measure without writing the ledger',async()=>{
  const {db,ledger,req,calls,probe}=fixture();
  try{
    const before=ledger.get(1,10);
    for(const bad of [{...req,ownerId:20},{...req,generation:2},{...req,sessionId:'../wrong'}])
      assert.deepEqual(await probe(bad),{ok:false,code:'DOT_COMPUTER_STALE_OPERATION'});
    assert.deepEqual(calls,[]);
    assert.deepEqual(await probe(req),{ok:true,isolated:true});
    assert.deepEqual(calls,['runtime','workspace','inspect','check','inspect','workspace']);
    assert.deepEqual(ledger.get(1,10),before);
  }finally{db.close();}
});
test('false isolation, absence or an unexpectedly stopped container cannot count as running',async()=>{
  const a=fixture({checkRuntime:async()=>false});
  try{assert.deepEqual(await a.probe(a.req),{ok:false,code:'DOT_COMPUTER_ISOLATION_UNVERIFIED'});}
  finally{a.db.close();}
  const b=fixture();
  try{
    b.container.running=false;
    assert.deepEqual(await b.probe(b.req),{ok:false,code:'DOT_COMPUTER_RUNTIME_UNVERIFIED'});
    assert.ok(!b.calls.includes('check'));
  }finally{b.db.close();}
});
test('replacement during inspection or a stale DB generation fails closed',async()=>{
  const {db,ledger,req,container,base}=fixture();
  try{
    let inspections=0;
    const replaced=createDotComputerSessionProbe({...base,inspect:async()=>++inspections===1?container:{...container,id:'b'.repeat(64)}});
    assert.deepEqual(await replaced(req),{ok:false,code:'DOT_COMPUTER_RUNTIME_UNVERIFIED'});
    const transitioned=createDotComputerSessionProbe({...base,checkContainer:async()=>{
      assert.ok(ledger.request(1,10,'stop').ok);
      return true;
    }});
    assert.deepEqual(await transitioned(req),{ok:false,code:'DOT_COMPUTER_RUNTIME_UNVERIFIED'});
  }finally{db.close();}
});
