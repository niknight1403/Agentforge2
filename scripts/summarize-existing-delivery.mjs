/** Local, read-only view over the existing MiniTasks-17 audit. Never authorizes release. */
import {createHash} from 'node:crypto';
import {closeSync, constants, fstatSync, openSync, readSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const PHASES = ['PREFLIGHT','HEALTH','AUTH','FREE_ONLY','LOAD_MINITASKS','WAIT_FOR_PRODUCT','VERIFY_DOWNLOAD','EXISTING_ARTIFACT_VERIFIED'];
const MAX_REPORT = 1024 * 1024;
const MAX_PRODUCT = 64 * 1024 * 1024;
const revisionPattern = /^[a-f0-9]{40}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const projectId = 17;

function unknown(reason) {
  return {
    reason,
    reachability: 'not_verified',
    authentication: 'not_verified',
    workerExecution: 'not_verified',
    delivery: 'not_verified',
    releaseEligible: false,
  };
}

export function summarizeExistingDelivery(report, expectedRevision, downloaded = null) {
  if (typeof expectedRevision !== 'string' || !revisionPattern.test(expectedRevision)) throw Error('EXPECTED_REVISION_REQUIRED');
  if (report?.kind !== 'EXISTING_DELIVERY_AUDIT' || report.releaseEligible !== false || report.newExecution !== false) {
    return unknown('UNSUPPORTED_AUDIT_SCOPE');
  }
  const phase = PHASES.indexOf(report.phase);
  if (phase < 0 || !['INCOMPLETE','AUDIT_PASSED'].includes(report.result) || (report.result === 'AUDIT_PASSED' && phase !== 7)) return unknown('UNRECOGNIZED_REPORT');
  if (report.revision !== expectedRevision) return unknown('RUNTIME_REVISION_NOT_CONFIRMED');
  if (!(report.projectId === projectId || (phase < 4 && report.projectId === 0))) return unknown('PROJECT_SCOPE_MISMATCH');
  const result = unknown('AUDIT_ONLY');
  if (phase >= 2) result.reachability = 'reported_for_revision';
  if (phase >= 3) result.authentication = 'reported_for_revision';
  // A scheduler row, a successful login and an existing download cannot
  // prove this audit created or executed a new worker job.
  if (report.result !== 'AUDIT_PASSED' || phase !== 7 || (!Array.isArray(report.blockers) || report.blockers.length !== 0) ||
      !Number.isSafeInteger(report.villaId) || report.villaId <= 0) return result;
  const artifact = report.artifact;
  if (!artifact || artifact.url !== '/api/villas/' + report.villaId + '/build/download' ||
      !digestPattern.test(artifact.sha256 || '') || !Number.isSafeInteger(artifact.sizeBytes) ||
      artifact.sizeBytes < 22 || artifact.sizeBytes > MAX_PRODUCT) return {...result, reason:'ARTIFACT_METADATA_INVALID'};
  if (downloaded === null) return {...result, delivery:'reported_existing_artifact'};
  if (downloaded.sizeBytes !== artifact.sizeBytes || downloaded.sha256 !== artifact.sha256) {
    return {...result, reason:'DOWNLOAD_INTEGRITY_MISMATCH', delivery:'integrity_mismatch'};
  }
  return {...result, delivery:'existing_artifact_bytes_match'};
}

/** Read regular local files only, with bounded allocation and no filename output. */
export function measureLocalFile(filename, limit, collect = false) {
  const fd = openSync(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > limit) throw Error('FILE_OUT_OF_SCOPE');
    const hash = createHash('sha256');
    const chunks = [];
    const buffer = Buffer.alloc(65536);
    let sizeBytes = 0;
    for (;;) {
      const n = readSync(fd, buffer, 0, buffer.length, null);
      if (n === 0) break;
      sizeBytes += n;
      if (sizeBytes > limit) throw Error('FILE_OUT_OF_SCOPE');
      const chunk = buffer.subarray(0,n);
      hash.update(chunk);
      if (collect) chunks.push(Buffer.from(chunk));
    }
    const after = fstatSync(fd);
    if (sizeBytes !== stat.size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) throw Error('FILE_CHANGED');
    return {sizeBytes, sha256:hash.digest('hex'), ...(collect ? {text:Buffer.concat(chunks).toString('utf8')} : {})};
  } finally { closeSync(fd); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [reportPath, revision, archive, ...extra] = process.argv.slice(2);
    if (!reportPath || !revision || extra.length) throw Error('USAGE');
    const report = JSON.parse(measureLocalFile(reportPath, MAX_REPORT, true).text);
    const downloaded = archive ? measureLocalFile(archive, MAX_PRODUCT) : null;
    const summary = summarizeExistingDelivery(report, revision, downloaded);
    console.log(JSON.stringify(summary, null, 2));
    if (summary.delivery !== 'existing_artifact_bytes_match') process.exitCode = 1;
  } catch {
    console.error('Invalid input. Usage: node scripts/summarize-existing-delivery.mjs AUDIT_JSON EXPECTED_COMMIT [DOWNLOADED_ARCHIVE]');
    process.exitCode = 2;
  }
}
