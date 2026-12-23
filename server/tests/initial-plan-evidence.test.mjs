import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {evidenceFromCompletion,initializeInitialPlanEvidence,invalidateInitialPlanEvidence,persistInitialPlanEvidence,readInitialPlanEvidence} from '../initial-plan-evidence.mjs';
const completionEvidence={provider:'openrouter',model:'test/concrete-model:free',routeId:'route-42',costTier:'free'};
const plan={offline:false,reply:'A concrete plan for an isolated local test.',completionEvidence};
function withDb(run){
 const dir=mkdtempSync(join(tmpdir(),'initial-plan-evidence-'));
 const file=join(dir,'fixture.sqlite');
 const db=new DatabaseSync(file);
 db.exec('PRAGMA foreign_keys=ON; CREATE TABLE deep_projects(id INTEGER PRIMARY KEY); INSERT INTO deep_projects VALUES (17),(18)');
 try{return run(db,file)}finally{db.close();rmSync(dir,{recursive:true,force:true})}
}
test('legacy success cannot unlock a provenance-free initial plan',()=>withDb(db=>{
 db.exec("CREATE TABLE deep_initial_plans(project_id INTEGER PRIMARY KEY,offline INTEGER NOT NULL,reply TEXT NOT NULL,updated_at INTEGER NOT NULL); INSERT INTO deep_initial_plans VALUES (17,0,'legacy plan',1234)");
 initializeInitialPlanEvidence(db);initializeInitialPlanEvidence(db);
 assert.deepEqual(readInitialPlanEvidence(db,17),{pending:false,offline:true,reply:'legacy plan',evidence:null});
}));
test('evidence requires concrete provider/model and free policy without inventing billed cost',()=>{
 const base={provider:'openrouter',model:'test/concrete-model:free',routeId:'route-42',free:true};
 assert.deepEqual(evidenceFromCompletion(base),completionEvidence);
 assert.deepEqual(evidenceFromCompletion({...base,reportedCost:0}),{...completionEvidence,reportedCost:0});
 for(const diff of [{free:false},{model:'auto'},{model:'openrouter/free'},{provider:'free-route-hunter'},{provider:'unknown'},{provider:'https://example.invalid'},{routeId:null},{routeId:true},{model:''},{reportedCost:.01},{reportedCost:'0'},{reportedCost:NaN}])assert.equal(evidenceFromCompletion({...base,...diff}),null,JSON.stringify(diff));
});
test('unproven, paid, failed, blank and orphan results cannot unlock handover',()=>withDb(db=>{
 initializeInitialPlanEvidence(db);
 for(const result of [{offline:false,reply:'Unproven response'},{...plan,completionEvidence:{...completionEvidence,costTier:'paid'}},{...plan,completionEvidence:{...completionEvidence,reportedCost:1}},{...plan,offline:true},{...plan,reply:' '}]){
   assert.equal(persistInitialPlanEvidence(db,17,result,1000).offline,true);
   assert.equal(readInitialPlanEvidence(db,17).evidence,null);
 }
 assert.equal(persistInitialPlanEvidence(db,999,plan,1000).cancelled,true);
}));
test('two real SQLite process restarts preserve project scope; explicit retry invalidates old success',()=>withDb((db,file)=>{
 initializeInitialPlanEvidence(db);
 const confirmed=persistInitialPlanEvidence(db,17,plan,2000);
 assert.equal(confirmed.offline,false);
 assert.match(confirmed.evidence.replySha256,/^[a-f0-9]{64}$/);
 assert.equal(confirmed.evidence.provider,'openrouter');
 assert.equal(confirmed.evidence.model,'test/concrete-model:free');
 assert.equal(Object.hasOwn(confirmed.evidence,'reportedCost'),false);
 db.prepare('INSERT INTO deep_initial_plans SELECT 18,offline,reply,updated_at,evidence_json FROM deep_initial_plans WHERE project_id=17').run();
 assert.equal(readInitialPlanEvidence(db,18).offline,true);
 const moduleUrl=new URL('../initial-plan-evidence.mjs',import.meta.url).href;
 const script=`
 import assert from 'node:assert/strict';
 import {DatabaseSync} from 'node:sqlite';
 import {initializeInitialPlanEvidence,readInitialPlanEvidence} from ${JSON.stringify(moduleUrl)};
 const db=new DatabaseSync(process.argv[1]);
 initializeInitialPlanEvidence(db);
 const plan=readInitialPlanEvidence(db,17);
 assert.equal(plan.offline,process.argv[2]==='invalid');
 assert.equal(Boolean(plan.evidence),process.argv[2]!=='invalid');
 assert.equal(readInitialPlanEvidence(db,18).offline,true);
 db.close();`;
 for(let n=0;n<2;n++)execFileSync(process.execPath,['--input-type=module','-e',script,file,'valid']);
 invalidateInitialPlanEvidence(db,17,2001);
 execFileSync(process.execPath,['--input-type=module','-e',script,file,'invalid']);
}));
test('corrupt or changed plan, digest and timestamp fail closed',()=>withDb(db=>{
 initializeInitialPlanEvidence(db);
 persistInitialPlanEvidence(db,17,plan,2000);
 db.prepare('UPDATE deep_initial_plans SET reply=? WHERE project_id=17').run('changed text');
 assert.equal(readInitialPlanEvidence(db,17).offline,true);
 persistInitialPlanEvidence(db,17,plan,2000);
 db.exec('UPDATE deep_initial_plans SET updated_at=2001 WHERE project_id=17');
 assert.equal(readInitialPlanEvidence(db,17).offline,true);
 persistInitialPlanEvidence(db,17,plan,2000);
 db.exec("UPDATE deep_initial_plans SET evidence_json='invalid' WHERE project_id=17");
 assert.equal(readInitialPlanEvidence(db,17).offline,true);
}));

test('CI plan evidence cannot unlock handover in a non-test process, including legacy rows', () => withDb((db, file) => {
  initializeInitialPlanEvidence(db);
  const moduleUrl = new URL('../initial-plan-evidence.mjs', import.meta.url).href;
  const script = `
    import assert from 'node:assert/strict';
    import { DatabaseSync } from 'node:sqlite';
    import { persistInitialPlanEvidence, readInitialPlanEvidence } from ${JSON.stringify(moduleUrl)};
    const db = new DatabaseSync(process.argv[1]);
    if (process.argv[2] === 'write') {
      const fixture = {provider:'test-provider', model:'test-model', routeId:'fixture-route', costTier:'free', testFixture:true};
      const saved = persistInitialPlanEvidence(db, 17, {offline:false, reply:'Test plan', completionEvidence:fixture}, 2000);
      assert.equal(saved.evidence.testFixture, true);
      assert.deepEqual(readInitialPlanEvidence(db, 17).evidence, saved.evidence);
    } else {
      const result = readInitialPlanEvidence(db, 17);
      assert.equal(result.offline, true);
      assert.equal(result.evidence, null);
    }
    db.close();
  `;
  const run = (action, vfTest) => execFileSync(process.execPath, ['--input-type=module', '-e', script, file, action], {
    env: { ...process.env, VF_TEST: vfTest }, timeout: 10000
  });
  run('write', '1');
  run('read', '0');
  const row = db.prepare('SELECT evidence_json FROM deep_initial_plans WHERE project_id=17').get();
  const legacy = JSON.parse(row.evidence_json);
  assert.equal(legacy.testFixture, true);
  delete legacy.testFixture;
  db.prepare('UPDATE deep_initial_plans SET evidence_json=? WHERE project_id=17').run(JSON.stringify(legacy));
  run('read', '0');
  run('read', '1');
}));
