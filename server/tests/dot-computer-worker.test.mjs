import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,symlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifyDotWorkspace,createDotComputerPodmanWorker} from '../dot-computer-podman-worker.mjs';
const id='e9f5edf0-90dc-4afb-b357-6a405d007ec8';

test('workspace selection rejects a normal directory and a symbolic link',async()=>{
  const uid=process.getuid?.();
  const root=await mkdtemp(join(tmpdir(),'dot-worker-test-'));
  const child=join(root,id);
  try{
    await mkdir(child,{mode:0o700});
    await assert.rejects(verifyDotWorkspace(root,id,uid),{code:uid>0?'DOT_COMPUTER_WORKSPACE_QUOTA_UNVERIFIED':'DOT_COMPUTER_WORKSPACE_INVALID'});
    await rm(child,{recursive:true});
    await symlink(root,child,'dir');
    await assert.rejects(verifyDotWorkspace(root,id,uid),{code:'DOT_COMPUTER_WORKSPACE_INVALID'});
    await assert.rejects(verifyDotWorkspace(root,'../unknown',uid),{code:'DOT_COMPUTER_ID_INVALID'});
  }finally{await rm(root,{recursive:true,force:true});}
});

test('wrong owner or generation cannot reach the runtime; disabled mode cannot launch',async()=>{
  let completions=0;
  const ledger={
    get(p,o){return p===1&&o===10?{session:{id,state:'STARTING',generation:2}}:undefined;},
    workerOutcome(){completions++;}
  };
  const unexpected=()=>{completions++;throw new Error('test should not reach lease storage');};
  const leases={claim:unexpected,renew:unexpected,complete:unexpected};
  const worker=createDotComputerPodmanWorker({ledger,leases,workerId:'ci-worker',env:{},podmanPath:'/system/not-a-container-runtime'});
  const request={projectId:1,ownerId:10,sessionId:id,generation:2};
  for(const candidate of [{...request,ownerId:20},{...request,generation:1}]){
    assert.equal((await worker.start(candidate)).code,'DOT_COMPUTER_STALE_OPERATION');
  }
  assert.equal((await worker.start(request)).code,'DOT_COMPUTER_DISABLED');
  assert.equal(completions,0);
});
