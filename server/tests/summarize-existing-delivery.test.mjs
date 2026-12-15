import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {measureLocalFile,summarizeExistingDelivery} from '../../scripts/summarize-existing-delivery.mjs';

const revision='1'.repeat(40);
const bytes=Buffer.from('test-only archive bytes; not production');
const sha256=createHash('sha256').update(bytes).digest('hex');
const report={kind:'EXISTING_DELIVERY_AUDIT',releaseEligible:false,newExecution:false,
  revision,projectId:17,villaId:27,phase:'EXISTING_ARTIFACT_VERIFIED',result:'AUDIT_PASSED',blockers:[],
  artifact:{url:'/api/villas/27/build/download',sizeBytes:bytes.length,sha256}};

test('reachability is not authentication, worker execution or delivery',()=>{
  const summary=summarizeExistingDelivery({...report,projectId:0,phase:'AUTH',result:'INCOMPLETE'},revision);
  assert.equal(summary.reachability,'reported_for_revision');
  assert.equal(summary.authentication,'not_verified');
  assert.equal(summary.workerExecution,'not_verified');
  assert.equal(summary.delivery,'not_verified');
  assert.equal(summary.releaseEligible,false);
});

test('wrong revision, project or proof type cannot advance any gate',()=>{
  for(const sample of [{...report,projectId:18},{...report,revision:'2'.repeat(40)},{...report,newExecution:true},{...report,releaseEligible:true}]){
    const summary=summarizeExistingDelivery(sample,revision);
    assert.equal(summary.reachability,'not_verified');
    assert.equal(summary.delivery,'not_verified');
    assert.equal(summary.releaseEligible,false);
  }
  assert.throws(()=>summarizeExistingDelivery(report,'short'),/EXPECTED_REVISION_REQUIRED/);
});

test('independent downloaded bytes corroborate delivery but never certify a new run',t=>{
  const dir=mkdtempSync(join(tmpdir(),'existing-delivery-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const archive=join(dir,'fixture.zip');
  writeFileSync(archive,bytes);
  assert.equal(summarizeExistingDelivery(report,revision).delivery,'reported_existing_artifact');
  const evidence=measureLocalFile(archive,1024);
  const summary=summarizeExistingDelivery(report,revision,evidence);
  assert.equal(summary.delivery,'existing_artifact_bytes_match');
  assert.equal(summary.authentication,'reported_for_revision');
  assert.equal(summary.workerExecution,'not_verified');
  assert.equal(summary.releaseEligible,false);
  writeFileSync(archive,Buffer.alloc(bytes.length,88));
  assert.equal(summarizeExistingDelivery(report,revision,measureLocalFile(archive,1024)).delivery,'integrity_mismatch');
  assert.throws(()=>measureLocalFile(archive,2),/FILE_OUT_OF_SCOPE/);
  const link=join(dir,'link');
  symlinkSync(archive,link);
  assert.throws(()=>measureLocalFile(link,1024));
});

test('unknown blocker strings and URL contents do not enter a summary',()=>{
  const bad={...report,blockers:['private-data'],artifact:{...report.artifact,url:'https://invalid.test/private-data'}};
  const summary=summarizeExistingDelivery(bad,revision);
  assert.equal(summary.delivery,'not_verified');
  assert.doesNotMatch(JSON.stringify(summary),/private-data|invalid\.test/);
  assert.equal(summarizeExistingDelivery({...bad,blockers:[]},revision).reason,'ARTIFACT_METADATA_INVALID');
});
