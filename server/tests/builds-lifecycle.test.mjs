import {TMP} from './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
process.env.VF_TEST_BUILD_ROOT = join(TMP, 'build-output');
const {detectProject,isStaleBuild,maybeAutoBuild}=await import('../builds.mjs');

function fixture(fn){
  const root=mkdtempSync(join(tmpdir(),'vf-lifecycle-'));
  try{fn(root);}finally{rmSync(root,{recursive:true,force:true});}
}

test('detectProject classifies Android projects by marker files',()=>{
  fixture((root)=>{
    mkdirSync(join(root,'app'),{recursive:true});
    writeFileSync(join(root,'app','build.gradle'),'');
    assert.equal(detectProject(root),'android-cloud');
  });
  fixture((root)=>{
    mkdirSync(join(root,'app'),{recursive:true});
    writeFileSync(join(root,'app','build.gradle.kts'),'');
    assert.equal(detectProject(root),'android-cloud');
  });
  fixture((root)=>{
    writeFileSync(join(root,'gradlew'),'');
    assert.equal(detectProject(root),'android');
  });
});

test('detectProject returns node for package.json and generic for an index.html-only directory',()=>{
  fixture((root)=>{
    writeFileSync(join(root,'package.json'),JSON.stringify({name:'x',dependencies:{}}));
    assert.equal(detectProject(root),'node');
    rmSync(join(root,'package.json'));
    writeFileSync(join(root,'index.html'),'<h1>villa</h1>');
    assert.equal(detectProject(root),'generic');
  });
});

test('detectProject returns empty for an empty directory and a missing path',()=>{
  fixture((root)=>{
    assert.equal(detectProject(root),'generic');
    assert.equal(detectProject(join(root,'missing')),'empty');
  });
});

test('isStaleBuild is false for non-running records',()=>{
  assert.equal(isStaleBuild({status:'none'}),false);
  assert.equal(isStaleBuild({status:'ready',startedAt:Date.now()-60*60000}),false);
  assert.equal(isStaleBuild(null),false);
  assert.equal(isStaleBuild(undefined),false);
});

test('isStaleBuild is true for a running record without startedAt',()=>{
  assert.equal(isStaleBuild({status:'running'}),true);
  assert.equal(isStaleBuild({status:'running',startedAt:0}),true);
  assert.equal(isStaleBuild({status:'running',startedAt:''}),true);
  assert.equal(isStaleBuild({status:'running',startedAt:'not-a-date'}),true);
});

test('isStaleBuild is true after 21 minutes and false while fresh',()=>{
  const now=Date.now();
  const stale=now-21*60*1000;
  assert.equal(isStaleBuild({status:'running',startedAt:stale},now),true);
  assert.equal(isStaleBuild({status:'running',startedAt:new Date(stale).toISOString()},now),true);
  assert.equal(isStaleBuild({status:'running',startedAt:now},now),false);
  assert.equal(isStaleBuild({status:'running',startedAt:now-19*60*1000},now),false);
});

test('maybeAutoBuild returns false below the maturity threshold and for a missing villa',async()=>{
  assert.equal(maybeAutoBuild(999999999),false);
  const {db,now}=await import('../db.mjs');
  const t=now();
  const id=Number(db.prepare('INSERT INTO villas (name,idea,status,autonomy,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('LifecycleLowScore','i','RUNNING',1,t,t).lastInsertRowid);
  // Frische Villa ohne erledigte Aufgaben: maturity-Score 0 < 65, daher kein Buildstart.
  assert.equal(maybeAutoBuild(id),false);
});

test('verified idle web villa is packaged without another council proposal or maturity score', async () => {
  const {db,now}=await import('../db.mjs');
  const {ownProjectDir,verifyProjectRuntime}=await import('../project-verification.mjs');
  const {maybeAutoBuildVerifiedWeb,buildStatus}=await import('../builds.mjs');
  const {deliveryEvidence}=await import('../delivery-evidence.mjs');
  const id=Number(db.prepare("INSERT INTO villas (name,idea,status,autonomy,created_at,updated_at) VALUES (?,?,?,1,?,?)").run('Test-App','Eine statische Web-App','PAUSED',now(),now()).lastInsertRowid);
  const root=ownProjectDir(id);
  mkdirSync(root,{recursive:true});
  writeFileSync(join(root,'index.html'),'<html lang="de"><title>Aufgaben</title><main>Meine Liste</main></html>');
  writeFileSync(join(root,'package.json'),JSON.stringify({scripts:{build:'node check.mjs',test:'node check.mjs',smoke:'node check.mjs'}}));
  writeFileSync(join(root,'check.mjs'),"import assert from 'node:assert/strict'; import {readFileSync} from 'node:fs'; assert.match(readFileSync('index.html','utf8'), /Meine Liste/);");
  assert.equal(maybeAutoBuildVerifiedWeb(),null);
  const verification=await verifyProjectRuntime(id);
  assert.equal(verification.ok,true,JSON.stringify(verification));
  assert.equal(maybeAutoBuildVerifiedWeb({isRunning:candidate=>candidate===id}),null);
  assert.equal(maybeAutoBuildVerifiedWeb(),id);
  assert.equal(maybeAutoBuildVerifiedWeb(),null);
  for(let i=0;i<100 && buildStatus(id).status==='running';i++) await new Promise(resolve=>setTimeout(resolve,50));
  const evidence=await deliveryEvidence(id);
  assert.equal(evidence.verified,true,JSON.stringify(buildStatus(id)));
  assert.match(evidence.artifact.sha256,/^[a-f0-9]{64}$/);
  assert.equal(maybeAutoBuildVerifiedWeb(),null);
});
