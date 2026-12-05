import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createDotComputerDispatcher} from '../dot-computer-dispatcher.mjs';
import {createDotComputerLedger} from '../dot-computer-ledger.mjs';
import {createDotComputerLeases} from '../dot-computer-leases.mjs';
import {configuredDotComputerProfile,admitDotComputer,DOT_COMPUTER_LIMITS} from '../dot-computer-policy.mjs';

test('private dispatcher serializes generation-bound work and quarantines an expired lease', async () => {
  const db=new DatabaseSync(':memory:');
  try{
    db.exec('CREATE TABLE deep_projects(id INTEGER PRIMARY KEY, owner_user_id INTEGER); INSERT INTO deep_projects VALUES (1,10),(2,20),(3,30)');
    let now=1000;
    const ledger=createDotComputerLedger(db),leases=createDotComputerLeases(db,{now:()=>now,ttlMs:1000});
    const each=[1,2,3].map(p=>ledger.ensure(p,p*10).session);
    const image='sha256:'+'1'.repeat(64);
    const profile=configuredDotComputerProfile({VF_DOT_COMPUTER_ENABLED:'1',VF_DOT_COMPUTER_IMAGE:image});
    const admission=admitDotComputer(profile,{backend:'podman-rootless',rootless:true,cgroupVersion:2,image,imagePreloaded:true,
      networkDisabled:true,readOnlyRoot:true,noHostMountsExceptWorkspace:true,noRuntimeSocket:true,noAmbientSecrets:true,enforcedLimits:DOT_COMPUTER_LIMITS});
    for(const id of [1,2,3])assert.ok(ledger.request(id,id*10,'start',{admission}).ok);
    // Expired operation will be quarantined, an ownership-changed project will be invisible.
    const orphan=leases.claim({sessionId:each[1].id,projectId:2,ownerId:20,generation:1,state:'STARTING',workerId:'departed'});
    assert.ok(orphan.ok);
    db.exec('UPDATE deep_projects SET owner_user_id=31 WHERE id=3;');
    now+=1000;
    let release;
    const blocked=new Promise(resolve=>{release=resolve;});
    const started=[];
    const resultFor=(operation,state)=>leases.complete(
      leases.claim({...operation,state,workerId:'fixture'}).permit,'success');
    const worker={
      async start(operation){started.push(operation);await blocked;return resultFor(operation,'STARTING');},
      async stop(operation){return resultFor(operation,'STOPPING');}
    };
    const dispatcher=createDotComputerDispatcher({leases,worker,batchSize:2});
    const first=dispatcher.tick();
    assert.deepEqual(await dispatcher.tick(),{busy:true});
    release();
    assert.deepEqual(await first,{expired:1,considered:1,completed:1,deferred:0,failed:0});
    assert.deepEqual(started,[{sessionId:each[0].id,projectId:1,ownerId:10,generation:1}]);
    assert.equal(ledger.get(2,20).session.state,'ERROR');
    assert.equal(leases.complete(orphan.permit,'success').ok,false);
    assert.ok(ledger.request(1,10,'stop').ok);
    assert.deepEqual(await dispatcher.tick(),{expired:0,considered:1,completed:1,deferred:0,failed:0});
    assert.equal(ledger.get(1,10).session.state,'STOPPED');
  }finally{db.close();}
});
