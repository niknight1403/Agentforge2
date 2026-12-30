import {test} from 'node:test';import assert from 'node:assert/strict';import {tmpdir} from 'node:os';import {realpathSync} from 'node:fs';import {projectExecution} from '../project-execution.mjs';
const image='node@sha256:'+'a'.repeat(64);
test('sandbox binds only workspace and excludes network, host env and privileges',()=>{
 const out=projectExecution(tmpdir(),'node',['test.js'],{mode:'docker',image});
 for(const flag of ['--pull=never','--network=none','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges'])assert.ok(out.args.includes(flag));
 assert.equal(out.binary,'docker');assert.match(out.args.find(x=>x.startsWith('--user=')),/^--user=[1-9][0-9]*:[1-9][0-9]*$/);assert.deepEqual(out.cleanup.args,['rm','--force',out.args[out.args.indexOf('--name')+1]]);assert.ok(out.args.includes('type=bind,source='+realpathSync(tmpdir())+',target=/workspace'));assert.deepEqual(out.args.slice(-3),[image,'node','test.js']);
 assert.ok(!out.args.some(x=>/docker.sock|privileged|GITHUB_TOKEN|--env-file/.test(x)));
});
test('immutable local Docker image IDs are accepted while mutable tags stay forbidden',()=>{
 const local='sha256:'+'b'.repeat(64);const out=projectExecution(tmpdir(),'cargo',['--version'],{mode:'docker',image:local});
 assert.deepEqual(out.args.slice(-3),[local,'cargo','--version']);
 assert.throws(()=>projectExecution(tmpdir(),'cargo',[],{mode:'docker',image:'villaforge-project-sandbox:release'}),/PINNED_IMAGE/);
});
test('invalid or unpinned sandbox configurations fail instead of running on host',()=>{
 assert.throws(()=>projectExecution(tmpdir(),'node',[],{mode:'docker',image:'node:latest'}),/PINNED_IMAGE/);
 assert.throws(()=>projectExecution('/','node',[],{mode:'docker',image}),/WORKSPACE/);
 assert.throws(()=>projectExecution(tmpdir(),'node',[],{mode:'unknown'}),/MODE_INVALID/);
});
test('legacy host mode remains explicit until sandbox deployment is verified',()=>assert.deepEqual(projectExecution('/unused','node',['x'],{mode:'host'}),{binary:'node',args:['x']}));
test('production fails closed when no project sandbox is configured',()=>{
 const beforeNode=process.env.NODE_ENV,beforeSandbox=process.env.VF_PROJECT_SANDBOX;
 try{
  process.env.NODE_ENV='production';delete process.env.VF_PROJECT_SANDBOX;
  assert.throws(()=>projectExecution('/unused','node',['x']),/PROJECT_SANDBOX_REQUIRED/);
 }finally{
  if(beforeNode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=beforeNode;
  if(beforeSandbox===undefined)delete process.env.VF_PROJECT_SANDBOX;else process.env.VF_PROJECT_SANDBOX=beforeSandbox;
 }
});
test('Render runtime fails closed even if NODE_ENV is absent',()=>{
 const beforeNode=process.env.NODE_ENV,beforeSandbox=process.env.VF_PROJECT_SANDBOX,beforeRender=process.env.RENDER;
 try{
  process.env.NODE_ENV='';process.env.RENDER='true';delete process.env.VF_PROJECT_SANDBOX;
  assert.throws(()=>projectExecution('/unused','node',['x']),/PROJECT_SANDBOX_REQUIRED/);
 }finally{
  if(beforeNode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=beforeNode;
  if(beforeSandbox===undefined)delete process.env.VF_PROJECT_SANDBOX;else process.env.VF_PROJECT_SANDBOX=beforeSandbox;
  if(beforeRender===undefined)delete process.env.RENDER;else process.env.RENDER=beforeRender;
 }
});

test('shared npm cache is never mounted implicitly; only an explicit per-job cache is mounted',()=>{
 const before=process.env.VF_NPM_CACHE_DIR;
 try{
  process.env.VF_NPM_CACHE_DIR=tmpdir();
  const isolated=projectExecution(tmpdir(),'node',['test.js'],{mode:'docker',image});
  assert.ok(!isolated.args.some(x=>String(x).includes('target=/npm-cache')));
  const perJob=projectExecution(tmpdir(),'node',['test.js'],{mode:'docker',image,npmCachePath:tmpdir()});
  assert.ok(perJob.args.includes('type=bind,source='+realpathSync(tmpdir())+',target=/npm-cache'));
 }finally{if(before===undefined)delete process.env.VF_NPM_CACHE_DIR;else process.env.VF_NPM_CACHE_DIR=before;}
});

test('Rust sandbox uses configured dedicated image and rejects mutable tags',()=>{
 const previous=process.env.VF_PROJECT_SANDBOX_RUST_IMAGE;
 try {
  const image='sha256:'+'c'.repeat(64);
  process.env.VF_PROJECT_SANDBOX_RUST_IMAGE=image;
  assert.deepEqual(projectExecution(tmpdir(),'cargo',['test'],{mode:'docker'}).args.slice(-3),[image,'cargo','test']);
  process.env.VF_PROJECT_SANDBOX_RUST_IMAGE='rust:latest';
  assert.throws(()=>projectExecution(tmpdir(),'cargo',['test'],{mode:'docker'}),/PINNED_IMAGE/);
 } finally {if(previous===undefined)delete process.env.VF_PROJECT_SANDBOX_RUST_IMAGE;else process.env.VF_PROJECT_SANDBOX_RUST_IMAGE=previous;}
});
