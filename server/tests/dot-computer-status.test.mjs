import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {dotComputerProjectStatus} from '../dot-computer-status.mjs';

test('presentation is owner-scoped and does not create sessions on a read',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec('CREATE TABLE deep_projects(id INTEGER PRIMARY KEY, owner_user_id INTEGER); INSERT INTO deep_projects VALUES (1,10),(2,NULL); CREATE TABLE deep_project_villas(project_id INTEGER,villa_id INTEGER); INSERT INTO deep_project_villas VALUES (1,17)');
    assert.deepEqual(dotComputerProjectStatus(db,{projectId:1,ownerId:10,env:{}}),{available:false,projectScope:{projectId:1,checkoutConfirmed:false,references:[]},reason:'DISABLED',recordedState:null,recordedAt:null});
    assert.equal(dotComputerProjectStatus(db,{projectId:1,ownerId:20,env:{}}),null);
    assert.equal(dotComputerProjectStatus(db,{projectId:2,ownerId:10,env:{}}),null);
    assert.equal(dotComputerProjectStatus(db,{projectId:1,ownerId:null,env:{}}),null);
    assert.equal(dotComputerProjectStatus(db,{villaId:17,ownerId:10,env:{}}).available,false);
    assert.equal(dotComputerProjectStatus(db,{villaId:17,ownerId:20,env:{}}),null);
    assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='dot_computer_sessions'").get(),undefined);
  }finally{db.close();}
});

test('recorded state cannot be mistaken for a live or provisioned workspace',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec("CREATE TABLE deep_projects(id,owner_user_id); INSERT INTO deep_projects VALUES (1,10); CREATE TABLE dot_computer_sessions(project_id,owner_user_id,state,updated_at,session_id); INSERT INTO dot_computer_sessions VALUES (1,10,'RUNNING',101,'private-handle')");
    const env={VF_DOT_COMPUTER_ENABLED:'1',VF_DOT_COMPUTER_IMAGE:'private-image@sha256:'+'1'.repeat(64)};
    assert.deepEqual(dotComputerProjectStatus(db,{projectId:1,ownerId:10,env}),{available:false,projectScope:{projectId:1,checkoutConfirmed:false,references:[]},reason:'WORKER_NOT_CONNECTED',recordedState:'RUNNING',recordedAt:101});
    assert.equal(dotComputerProjectStatus(db,{projectId:1,ownerId:10,env:{VF_DOT_COMPUTER_ENABLED:'1'}}).reason,'NOT_CONFIGURED');
  }finally{db.close();}
});

test('runtime proof expires and is scoped to session generation, image and owner',async()=>{
  const {createDotComputerLedger}=await import('../dot-computer-ledger.mjs');
  const db=new DatabaseSync(':memory:');
  try{
    db.exec('CREATE TABLE deep_projects(id,owner_user_id); INSERT INTO deep_projects VALUES (1,10)');
    const ledger=createDotComputerLedger(db);
    ledger.ensure(1,10);
    db.exec("UPDATE dot_computer_sessions SET state='RUNNING',generation=1");
    const [request]=ledger.dueChecks(1);
    const image='sha256:'+'1'.repeat(64);
    const env={VF_DOT_COMPUTER_ENABLED:'1',VF_DOT_COMPUTER_IMAGE:image};
    const status=()=>dotComputerProjectStatus(db,{projectId:1,ownerId:10,env});
    ledger.recordCheck(request,image,true,Date.now()-31000);
    assert.equal(status().available,false);
    ledger.recordCheck(request,image,true,Date.now());
    assert.equal(status().available,true);
    assert.equal(ledger.dueChecks(1).length,0);
    env.VF_DOT_COMPUTER_IMAGE='sha256:'+'2'.repeat(64);
    assert.equal(status().available,false);
    env.VF_DOT_COMPUTER_IMAGE=image;
    ledger.recordCheck(request,image,false,Date.now());
    assert.equal(status().available,false);
    db.exec('UPDATE dot_computer_sessions SET generation=2');
    ledger.recordCheck(request,image,true,Date.now());
    assert.equal(status().available,false);
  }finally{db.close();}
});
test('only owner-scoped GitHub references are displayed, never as a verified checkout', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec("CREATE TABLE deep_projects(id INTEGER PRIMARY KEY, owner_user_id INTEGER); INSERT INTO deep_projects VALUES (1,10),(2,20); CREATE TABLE deep_messages(id INTEGER PRIMARY KEY,project_id INTEGER,role TEXT,attachments TEXT)");
    const add = db.prepare('INSERT INTO deep_messages(project_id,role,attachments) VALUES (?,?,?)');
    const attach = url => ({kind:'repo',url});
    add.run(2,'user',JSON.stringify([attach('https://github.com/other/private')]));
    add.run(1,'assistant',JSON.stringify([attach('https://github.com/agent/non-authoritative')]));
    add.run(1,'user','[malformed');
    add.run(1,'user',JSON.stringify([attach('https://github.com/me/demo.git')]));
    const sha = 'a'.repeat(40);
    add.run(1,'user',JSON.stringify([
      attach('https://token@github.com/me/secret'),
      attach('https://github.com/me/other?token=hidden'),
      attach('https://github.com.evil.example/me/other'),
      attach('https://github.com/me/demo/commit/'+sha),
      attach('https://github.com/me/second')
    ]));
    const result = dotComputerProjectStatus(db,{projectId:1,ownerId:10,env:{}});
    assert.deepEqual(result.projectScope,{projectId:1,checkoutConfirmed:false,references:[
      {repository:'me/demo',referencedCommit:sha},{repository:'me/second',referencedCommit:null}
    ]});
    assert.equal(dotComputerProjectStatus(db,{projectId:1,ownerId:20,env:{}}),null);
    assert.ok(!JSON.stringify(result).includes('token'));
    assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='dot_computer_sessions'").get(),undefined);
  } finally { db.close(); }
});
