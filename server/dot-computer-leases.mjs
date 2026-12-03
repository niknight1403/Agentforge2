import {createHash,randomBytes} from 'node:crypto';
import {applyDotComputerOutcome} from './dot-computer-policy.mjs';

const pending=new Set(['STARTING','STOPPING']);
const fail=code=>({ok:false,code});
const key=value=>typeof value==='string' && /^[a-zA-Z0-9:-]{1,96}$/.test(value);
const id=value=>Number.isSafeInteger(value)&&value>0;
const hash=token=>createHash('sha256').update(token).digest('hex');

/** Private worker leases. Expiry requires cleanup, never blind redispatch. */
export function createDotComputerLeases(db,{now=Date.now,ttlMs=45_000}={}){
  if(!Number.isSafeInteger(ttlMs)||ttlMs<1_000||ttlMs>60_000)throw new TypeError('Invalid Dot worker lease TTL');
  db.exec("CREATE TABLE IF NOT EXISTS dot_computer_worker_leases ("+
    "session_id TEXT PRIMARY KEY, generation INTEGER NOT NULL, owner_user_id INTEGER NOT NULL,"+
    "project_id INTEGER NOT NULL, worker_id TEXT NOT NULL, token_hash TEXT NOT NULL,"+
    "expires_at INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('ACTIVE','QUARANTINED')));"+
    "CREATE TABLE IF NOT EXISTS dot_computer_recovery_claims (session_id TEXT PRIMARY KEY, generation INTEGER NOT NULL, token_hash TEXT NOT NULL)");
  const session=db.prepare("SELECT s.session_id AS id,s.state,s.generation,s.project_id AS projectId,s.owner_user_id AS ownerId FROM dot_computer_sessions s JOIN deep_projects p ON p.id=s.project_id AND p.owner_user_id=s.owner_user_id WHERE s.session_id=? AND s.project_id=? AND s.owner_user_id=?");
  const read=db.prepare('SELECT * FROM dot_computer_worker_leases WHERE session_id=?');
  const pendingDispatch=db.prepare(`SELECT s.session_id AS sessionId,s.project_id AS projectId,
    s.owner_user_id AS ownerId,s.generation,s.state
    FROM dot_computer_sessions s
    JOIN deep_projects p ON p.id=s.project_id AND p.owner_user_id=s.owner_user_id
    WHERE s.state IN ('STARTING','STOPPING') AND s.generation>0
      AND NOT EXISTS (SELECT 1 FROM dot_computer_worker_leases l WHERE l.session_id=s.session_id)
    ORDER BY s.updated_at,s.session_id LIMIT ?`);
  const matchesScope=(lease,projectId,ownerId)=>lease?.project_id===projectId&&lease?.owner_user_id===ownerId;
  const quarantine=db.prepare("UPDATE dot_computer_worker_leases SET status='QUARANTINED' WHERE session_id=? AND generation=?");
  const transition=db.prepare('UPDATE dot_computer_sessions SET state=?,updated_at=? WHERE session_id=? AND generation=? AND state=?');
  const tx=work=>{
    db.exec('BEGIN IMMEDIATE');
    try{const out=work();db.exec('COMMIT');return out;}
    catch(cause){db.exec('ROLLBACK');throw cause;}
  };
  function expire(lease,t){
    if(lease.status!=='ACTIVE'||lease.expires_at>t)return false;
    quarantine.run(lease.session_id,lease.generation);
    for(const state of pending)transition.run('ERROR',t,lease.session_id,lease.generation,state);
    return true;
  }
  function check(permit,t){
    if(!permit||!key(permit.sessionId)||!key(permit.workerId)||!id(permit.projectId)||!id(permit.ownerId)||!id(permit.generation)||typeof permit.token!=='string'||!/^[0-9a-f]{48}$/.test(permit.token))return null;
    const lease=read.get(permit.sessionId);
    if(!lease||lease.worker_id!==permit.workerId||lease.token_hash!==hash(permit.token)||
      lease.generation!==permit.generation||lease.owner_user_id!==permit.ownerId||lease.project_id!==permit.projectId||
      expire(lease,t)||lease.status!=='ACTIVE')return null;
    const row=session.get(permit.sessionId,permit.projectId,permit.ownerId);
    return row?.generation===permit.generation&&pending.has(row.state)?row:null;
  }
  return Object.freeze({
    // Trusted deployment inventory only. This snapshot confers no lease;
    // a worker must still prove the exact generation with claim().
    listPendingDispatch(limit=16){
      if(!Number.isSafeInteger(limit)||limit<1||limit>64)throw new RangeError('Invalid Dot dispatch batch size');
      return pendingDispatch.all(limit).map(row=>({...row}));
    },
    claim({sessionId,projectId,ownerId,generation,workerId,state}={}){
      return tx(()=>{
        if(!key(sessionId)||!key(workerId)||!id(projectId)||!id(ownerId)||!id(generation)||!pending.has(state))return fail('DOT_COMPUTER_STALE_OPERATION');
        const t=now();
        const row=session.get(sessionId,projectId,ownerId);
        if(!row||row.generation!==generation||row.state!==state)return fail('DOT_COMPUTER_STALE_OPERATION');
        const old=read.get(sessionId);
        if(old){
          if(expire(old,t)||old.status==='QUARANTINED')return fail('DOT_COMPUTER_RECOVERY_REQUIRED');
          return fail('DOT_COMPUTER_OPERATION_BUSY');
        }
        const token=randomBytes(24).toString('hex');
        db.prepare("INSERT INTO dot_computer_worker_leases VALUES (?,?,?,?,?,?,?,'ACTIVE')")
          .run(sessionId,generation,ownerId,projectId,workerId,hash(token),t+ttlMs);
        return {ok:true,permit:{sessionId,projectId,ownerId,generation,workerId,token}};
      });
    },
    renew(permit){
      return tx(()=>{
        const t=now();
        if(!check(permit,t))return fail('DOT_COMPUTER_LEASE_LOST');
        db.prepare('UPDATE dot_computer_worker_leases SET expires_at=? WHERE session_id=?')
          .run(t+ttlMs,permit.sessionId);
        return {ok:true};
      });
    },
    complete(permit,result){
      return tx(()=>{
        const t=now(),row=check(permit,t);
        if(!row)return fail('DOT_COMPUTER_LEASE_LOST');
        const out=applyDotComputerOutcome(row,permit.generation,result);
        if(!out.ok)return out;
        if(!transition.run(out.session.state,t,row.id,row.generation,row.state).changes)
          return fail('DOT_COMPUTER_LEASE_LOST');
        // Failure may mean container state is unknown, so retain quarantine.
        if(result==='failure')quarantine.run(row.id,row.generation);
        else db.prepare('DELETE FROM dot_computer_worker_leases WHERE session_id=?').run(row.id);
        return {ok:true,session:{...out.session,id:row.id,projectId:row.projectId,updatedAt:t}};
      });
    },
    reserveRecovery({sessionId,projectId,ownerId,generation}={}){
      return tx(()=>{
        if(!key(sessionId)||!id(projectId)||!id(ownerId)||!id(generation))return fail('DOT_COMPUTER_STALE_OPERATION');
        const row=session.get(sessionId,projectId,ownerId),lease=read.get(sessionId);
        if(row?.state!=='ERROR'||row.generation!==generation||lease?.status!=='QUARANTINED'||lease.generation!==generation||!matchesScope(lease,projectId,ownerId))
          return fail('DOT_COMPUTER_RECOVERY_NOT_ALLOWED');
        const token=randomBytes(24).toString('hex');
        const result=db.prepare('INSERT OR IGNORE INTO dot_computer_recovery_claims VALUES (?,?,?)')
          .run(sessionId,generation,hash(token));
        if(!result.changes)return fail('DOT_COMPUTER_RECOVERY_BUSY');
        return {ok:true,permit:{sessionId,projectId,ownerId,generation,workerId:lease.worker_id,token}};
      });
    },
    // Private only. Called by the recovery worker after fencing and Podman absence proof.
    finishRecovery(permit){
      return tx(()=>{
        if(!permit||!key(permit.sessionId)||!id(permit.projectId)||!id(permit.ownerId)||
          !id(permit.generation)||typeof permit.token!=='string'||!/^[0-9a-f]{48}$/.test(permit.token))
          return fail('DOT_COMPUTER_RECOVERY_NOT_ALLOWED');
        const row=session.get(permit.sessionId,permit.projectId,permit.ownerId);
        const lease=read.get(permit.sessionId);
        const claim=db.prepare('SELECT generation,token_hash FROM dot_computer_recovery_claims WHERE session_id=?').get(permit.sessionId);
        if(row?.state!=='ERROR'||row.generation!==permit.generation||lease?.status!=='QUARANTINED'||
          lease.generation!==permit.generation||!matchesScope(lease,permit.projectId,permit.ownerId)||lease.worker_id!==permit.workerId||claim?.generation!==permit.generation||
          claim.token_hash!==hash(permit.token))return fail('DOT_COMPUTER_RECOVERY_NOT_ALLOWED');
        const t=now();
        if(!transition.run('STOPPED',t,row.id,row.generation,'ERROR').changes)
          return fail('DOT_COMPUTER_RECOVERY_NOT_ALLOWED');
        db.prepare('DELETE FROM dot_computer_worker_leases WHERE session_id=?').run(row.id);
        db.prepare('DELETE FROM dot_computer_recovery_claims WHERE session_id=?').run(row.id);
        return {ok:true,session:{id:row.id,projectId:row.projectId,state:'STOPPED',generation:row.generation,updatedAt:t}};
      });
    },
    expireBatch(){
      return tx(()=>{
        const t=now(),expired=db.prepare("SELECT * FROM dot_computer_worker_leases WHERE status='ACTIVE' AND expires_at<=? ORDER BY expires_at LIMIT 100").all(t);
        return expired.filter(lease=>expire(lease,t)).length;
      });
    }
  });
}
