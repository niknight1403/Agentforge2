import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,copyFileSync,readFileSync,writeFileSync,statSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
// Pfadrobust: Der Test muss vom Repo-Root aus funktionieren, egal aus welchem
// Verzeichnis node --test gestartet wird.
const ROOT=resolve(import.meta.dirname,'../..');
const script=join(ROOT,'deploy.sh');
function fixture(fn){const dir=mkdtempSync(join(tmpdir(),'vf-deploy-'));copyFileSync(join(ROOT,'.env.example'),join(dir,'.env.example'));try{fn(dir);}finally{rmSync(dir,{recursive:true,force:true});}}
function run(dir,code){return spawnSync('bash',['-c','source "$1"; cd "$2"; '+code,'deploy-test',script,dir],{encoding:'utf8',env:{PATH:process.env.PATH}});}
const values=dir=>Object.fromEntries(readFileSync(join(dir,'.env'),'utf8').split('\n').filter(l=>l&&!l.startsWith('#')).map(l=>{const i=l.indexOf('=');return[l.slice(0,i),l.slice(i+1)];}));
test('Deployment provisioning preserves credentials, is private and never executes dotenv text',()=>fixture(dir=>{
 let r=run(dir,'provision_env');assert.equal(r.status,0,r.stderr);const first=values(dir);
 for(const k of ['VF_ADMIN_PASSWORD','POSTGRES_PASSWORD','REDIS_PASSWORD','WEBHOOK_INTERNAL_TOKEN'])assert.match(first[k],/^[a-f0-9]{64}$/);
 assert.equal(statSync(join(dir,'.env')).mode&0o777,0o600);
 assert.ok(first.REDIS_URL.includes(first.REDIS_PASSWORD));assert.ok(first.DATABASE_URL.includes(first.POSTGRES_PASSWORD));
 writeFileSync(join(dir,'.env'),readFileSync(join(dir,'.env'),'utf8')+'\nUNTRUSTED=$(touch injected)\n');
 r=run(dir,'provision_env');assert.equal(r.status,0,r.stderr);assert.deepEqual(values(dir),{...first,UNTRUSTED:'$(touch injected)'});
 assert.throws(()=>statSync(join(dir,'injected')));
}));
test('Old env files gain missing settings without resetting database passwords',()=>fixture(dir=>{
 writeFileSync(join(dir,'.env'),"POSTGRES_PASSWORD='a+b/c'\nVF_ADMIN_PASSWORD=\"\"\n");
 const r=run(dir,'provision_env');assert.equal(r.status,0,r.stderr);const v=values(dir);assert.equal(v.POSTGRES_PASSWORD,"'a+b/c'");assert.ok(v.DATABASE_URL.includes('a%2Bb%2Fc'));assert.equal(v.HTTP_PORT,'80');assert.match(v.VF_ADMIN_PASSWORD,/^[a-f0-9]{64}$/);
}));
test('Ambiguous env duplicates fail without changing the original file',()=>fixture(dir=>{
 const input='REDIS_PASSWORD=a\nREDIS_PASSWORD=b\n';writeFileSync(join(dir,'.env'),input);
 const r=run(dir,'provision_env');assert.notEqual(r.status,0);assert.equal(readFileSync(join(dir,'.env'),'utf8'),input);
}));
test('OOM repair changes populated settings once; unknown errors do not claim repair',()=>fixture(dir=>{
 const r=run(dir,`provision_env; compose(){ echo fixture-id; }; docker_fixture(){ echo true; }; DOCKER=(docker_fixture); heal_service hub 'Container OOM'; [[ $(env_value NODE_OPTIONS) == --max-old-space-size=256 ]]; if heal_service hub 'Heap out of memory'; then exit 8; fi; if heal_service postgres 'password authentication failed'; then exit 9; fi`);
 assert.equal(r.status,0,r.stderr);
}));

test('Production deploy targets Render, preserves user villa selection and verifies the exact commit',()=>{
 const workflow=readFileSync(join(ROOT,'.github/workflows/hub-deploy.yml'),'utf8');
 assert.ok(!workflow.includes('node server/scripts/focus-test-villa.mjs'));
 assert.ok(workflow.includes("'server/**'"));
 assert.ok(workflow.includes('RENDER_BASE_URL: https://agentforge2-hub.onrender.com'));
 assert.ok(workflow.includes('EXPECTED_COMMIT: ${{ github.sha }}'));
 assert.ok(workflow.includes('npm run check:all'));
 assert.ok(workflow.includes('node scripts/verify-native-web-hosting.mjs'));
 assert.ok(!workflow.includes('systemctl restart "$UNIT"'));
});

test('Release APK and web artifacts are withheld until the exact-commit live gate passes',()=>{
 const workflow=readFileSync(join(ROOT,'.github/workflows/build-apk.yml'),'utf8');
 const acceptance=readFileSync(join(ROOT,'.github/workflows/free-llm-acceptance.yml'),'utf8');
 const alternate=readFileSync(join(ROOT,'.github/workflows/agentforge2-release-apk.yml'),'utf8');
 const liveGate=workflow.indexOf('- name: Produktive kostenlose LLM-Kette prüfen');
 const publicationSteps=[
  workflow.indexOf('- name: Release-Artefakte mit Build-Provenienz attestieren'),
  workflow.indexOf('- name: APK als Artefakt hochladen'),
  workflow.indexOf('- name: Web-Paket als Artefakt hochladen'),
 ];
 assert.ok(liveGate>=0&&publicationSteps.every(index=>index>liveGate),{liveGate,publicationSteps});
 assert.ok(workflow.includes('VF_SMOKE_EXPECTED_COMMIT: ${{ steps.build-meta.outputs.build_sha }}'));
 assert.ok(acceptance.includes('VF_SMOKE_EXPECTED_COMMIT: ${{ github.event.workflow_run.head_sha || github.sha }}'));
 assert.ok(acceptance.includes("VF_SMOKE_REQUIRE_OPENROUTER_ONLY: '1'"));
 const alternateLiveGate=alternate.indexOf('- name: Verify fresh OpenRouter-only production LLM response for the exact commit');
 const alternateSigning=alternate.indexOf('- name: Build signed APK and verify pinned certificate');
 assert.ok(alternateLiveGate>=0&&alternateSigning>alternateLiveGate,{alternateLiveGate,alternateSigning});
 assert.ok(alternate.includes('VF_SMOKE_EXPECTED_COMMIT: ${{ github.sha }}'));
 assert.ok(alternate.includes("VF_SMOKE_REQUIRE_OPENROUTER_ONLY: '1'"));
});

test('Render is the main-branch Hub deploy; retired VM patch workflows cannot deploy',()=>{
 const paths=['hub-deploy.yml','llm-cascade-deploy.yml','agentforge-resilience-deploy.yml','autopilot-deploy.yml'];
 for(const [index,path] of paths.entries()){
  const workflow=readFileSync(join(ROOT,'.github/workflows',path),'utf8');
  assert.ok(workflow.includes('group: agentforge2-render-main'));
  assert.ok(workflow.includes('cancel-in-progress: false'));
  if(index>0){
   assert.ok(workflow.includes('workflow_dispatch:'));
   assert.ok(!/^  push:/m.test(workflow));
   for(const legacy of ['ORACLE_SSH_KEY','StrictHostKeyChecking=no','92.5.177.159','hub.cybersarah-ki.com'])assert.ok(!workflow.includes(legacy));
   assert.ok(workflow.includes('exit 1'));
  }
 }
});

test('Production fails closed for untrusted project execution and enforces OpenRouter-only mode',()=>{
 const dockerfile=readFileSync(join(ROOT,'Dockerfile.agentforge'),'utf8');
 const execution=readFileSync(join(ROOT,'server/project-execution.mjs'),'utf8');
 const server=readFileSync(join(ROOT,'server/server.mjs'),'utf8');
 assert.match(dockerfile,/NODE_ENV=production/);
 assert.match(dockerfile,/VF_PROJECT_SANDBOX=required/);
 assert.match(dockerfile,/VF_OPENROUTER_ONLY=1/);
 assert.ok(execution.includes("process.env.RENDER==='true'"));
 assert.ok(server.includes('renderCommit: RENDER_COMMIT'));
});
