import {configuredDotComputerProfile} from './dot-computer-policy.mjs';

const states = new Set(['STOPPED','STARTING','RUNNING','PAUSING','PAUSED','STOPPING','RESETTING','DESTROYING','ERROR']);
const validId = id => Number.isSafeInteger(id) && id > 0;

const hasSessionTable = db => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='dot_computer_sessions'").get());

/** A workspace survives stop/pause. Delete only after the private worker has completed destruction.
 * Call under the same BEGIN IMMEDIATE that removes the project.
 */
export function dotComputerProjectDeletionBlocked(db, projectId) {
  return validId(projectId) && hasSessionTable(db) && Boolean(db.prepare(
    "SELECT 1 FROM dot_computer_sessions WHERE project_id=? AND state <> 'DESTROYED' LIMIT 1"
  ).get(projectId));
}

/** Presentation snapshot. No migrations, sessions created, or subprocesses. */
export function dotComputerProjectStatus(db,{projectId,villaId,ownerId,env=process.env}={}) {
  if(!validId(ownerId) || (validId(projectId)===validId(villaId)))return null;
  const project = validId(projectId)
    ? db.prepare('SELECT id FROM deep_projects WHERE id=? AND owner_user_id=?').get(projectId,ownerId)
    : db.prepare('SELECT p.id FROM deep_projects p JOIN deep_project_villas v ON v.project_id=p.id WHERE v.villa_id=? AND p.owner_user_id=?').get(villaId,ownerId);
  if(!project)return null;
  const config=configuredDotComputerProfile(env);
  const reason=config.ok?'WORKER_NOT_CONNECTED':config.code==='DOT_COMPUTER_DISABLED'?'DISABLED':'NOT_CONFIGURED';
  const last=hasSessionTable(db)?db.prepare("SELECT state,updated_at AS updatedAt FROM dot_computer_sessions WHERE project_id=? AND owner_user_id=? AND state <> 'DESTROYED'").get(project.id,ownerId):null;
  if(config.ok && last?.state==='RUNNING' && db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='dot_runtime_checks'").get()){
    const check=db.prepare(`SELECT c.checked_at AS checkedAt FROM dot_runtime_checks c
      JOIN dot_computer_sessions s ON s.session_id=c.session_id AND s.generation=c.generation
      WHERE s.project_id=? AND s.owner_user_id=? AND s.state='RUNNING' AND c.image=?`).get(project.id,ownerId,config.profile.image);
    const age=Date.now()-check?.checkedAt;
    if(age>=0 && age<30000)return {available:true,reason:'ISOLATION_VERIFIED',checkedAt:check.checkedAt,recordedState:'RUNNING',recordedAt:last.updatedAt};
  }
  // A durable row is not a heartbeat. Don't advertise a live desktop, and
  // don't serialize runtime handles, paths, command output or image details.
  return {
    available:false,
    reason,
    recordedState: states.has(last?.state)?last.state:null,
    recordedAt:Number.isSafeInteger(last?.updatedAt)&&last.updatedAt>0 ? last.updatedAt : null
  };
}
