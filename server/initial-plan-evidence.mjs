import { createHash } from 'node:crypto';

// Routing-policy evidence, not an invoice. Never invent a numeric cost.
const identifier = value => typeof value === 'string' &&
  /^[a-z0-9][a-z0-9._:/@+-]{0,159}$/i.test(value) && !value.includes('://') ? value : null;
const aliases = new Set(['auto','free','local','unknown','openrouter/free','openrouter/auto','kilo-auto/free']);

export function validateCompletionEvidence(value) {
  const provider = identifier(value?.provider);
  const model = identifier(value?.model);
  const rawRouteId = value?.routeId;
  const routeId = typeof rawRouteId === 'string' || (Number.isSafeInteger(rawRouteId) && rawRouteId > 0) ? identifier(String(rawRouteId)) : null;
  if (!provider || ['unknown','offline','free-route-hunter','openai-compatible'].includes(provider.toLowerCase()) ||
      !model || aliases.has(model.toLowerCase()) || !routeId || value?.costTier !== 'free') return null;
  // A test DB may outlive its process. Never promote synthetic responses
  // (including legacy rows that lack a marker) to production plan evidence.
  const testFixture = value.testFixture === true;
  const reserved = provider.toLowerCase() === 'test-provider' ||
    model.toLowerCase() === 'test-model' || routeId.toLowerCase() === 'fixture-route';
  if (Object.hasOwn(value, 'testFixture') && typeof value.testFixture !== 'boolean') return null;
  if (testFixture || reserved) {
    if (!testFixture || process.env.VF_TEST !== '1' || provider !== 'test-provider' ||
        model !== 'test-model' || routeId !== 'fixture-route') return null;
  }
  if (value.reportedCost != null && value.reportedCost !== 0) return null;
  return {provider,model,routeId,costTier:'free',...(testFixture ? {testFixture:true} : {}),...(value.reportedCost === 0 ? {reportedCost:0} : {})};
}

export function evidenceFromCompletion({provider,model,routeId,free,reportedCost}) {
  if (free !== true) return null;
  return validateCompletionEvidence({provider,model,routeId,costTier:'free',reportedCost});
}

const hash = str => createHash('sha256').update(str,'utf8').digest('hex');

export function initializeInitialPlanEvidence(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS deep_initial_plans (
    project_id INTEGER PRIMARY KEY REFERENCES deep_projects(id) ON DELETE CASCADE,
    offline INTEGER NOT NULL CHECK(offline IN (0,1)),
    reply TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    evidence_json TEXT
  )`);
  if (!db.prepare('PRAGMA table_info(deep_initial_plans)').all().some(column=>column.name==='evidence_json')) {
    try { db.exec('ALTER TABLE deep_initial_plans ADD COLUMN evidence_json TEXT'); }
    catch (error) {
      if (!db.prepare('PRAGMA table_info(deep_initial_plans)').all().some(column=>column.name==='evidence_json')) throw error;
    }
  }
}

export function invalidateInitialPlanEvidence(db,projectId,timestamp) {
  // A crash during a new explicit retry must not resurrect old success.
  db.prepare('UPDATE deep_initial_plans SET offline=1,evidence_json=NULL,updated_at=? WHERE project_id=?').run(timestamp,projectId);
}

export function persistInitialPlanEvidence(db,projectId,result,timestamp) {
  if (result.cancelled || !db.prepare('SELECT 1 FROM deep_projects WHERE id=?').get(projectId)) {
    return {pending:false,offline:true,reply:'',evidence:null,cancelled:true};
  }
  const reply=typeof result.reply==='string'?result.reply:'';
  const completion=result.offline===false && reply.trim()?validateCompletionEvidence(result.completionEvidence):null;
  const evidence=completion?{...completion,projectId,receivedAt:timestamp,replySha256:hash(reply)}:null;
  db.prepare(`INSERT INTO deep_initial_plans(project_id,offline,reply,updated_at,evidence_json) VALUES (?,?,?,?,?)
    ON CONFLICT(project_id) DO UPDATE SET offline=excluded.offline,reply=excluded.reply,updated_at=excluded.updated_at,evidence_json=excluded.evidence_json`)
    .run(projectId,evidence?0:1,reply,timestamp,evidence?JSON.stringify(evidence):null);
  return {pending:false,offline:!evidence,reply,evidence};
}

export function readInitialPlanEvidence(db,projectId) {
  const row=db.prepare('SELECT offline,reply,updated_at,evidence_json FROM deep_initial_plans WHERE project_id=?').get(projectId);
  let evidence=null;
  if (row?.offline===0 && row.reply.trim() && typeof row.evidence_json==='string') {
    try {
      const stored=JSON.parse(row.evidence_json);
      const completion=validateCompletionEvidence(stored);
      if (completion && stored.projectId===projectId && Number.isSafeInteger(stored.receivedAt) &&
          stored.receivedAt>0 && stored.receivedAt===row.updated_at && stored.replySha256===hash(row.reply)) {
        evidence={...completion,projectId,receivedAt:stored.receivedAt,replySha256:stored.replySha256};
      }
    } catch { /* Corrupt evidence must never unlock handover. */ }
  }
  return {pending:false,offline:!evidence,reply:row?.reply||'',evidence};
}
