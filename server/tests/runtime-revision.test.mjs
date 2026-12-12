import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {detectRuntimeRevision} from '../runtime-revision.mjs';

test('provenance reports a real clean checkout but not a dirty or missing checkout',()=>{
 const root=mkdtempSync(join(tmpdir(),'vf-revision-'));
 try{
  assert.equal(detectRuntimeRevision({root}),null);
  const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  git('init','-q');
  writeFileSync(join(root,'module.mjs'),'export default 1;');
  git('add','module.mjs');
  git('-c','user.name=Test','-c','user.email=test@example.test','commit','-qm','Initial fixture');
  const head=git('rev-parse','HEAD');
  assert.equal(detectRuntimeRevision({root,env:{...process.env,GIT_DIR:'/nonexistent',GIT_WORK_TREE:'/nonexistent'}}),head);
  writeFileSync(join(root,'untracked-state'),'local data');
  assert.equal(detectRuntimeRevision({root}),head);
  writeFileSync(join(root,'module.mjs'),'export default 2;');
  assert.equal(detectRuntimeRevision({root}),null);
 }finally{rmSync(root,{recursive:true,force:true});}
});
