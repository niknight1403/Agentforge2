import {randomUUID} from 'node:crypto';
import {requestDotComputerTransition, applyDotComputerOutcome, isDotComputerAdmission} from './dot-computer-policy.mjs';

const ACTIVE = ['STARTING','RUNNING','PAUSING','STOPPING','RESETTING','DESTROYING','ERROR'];
const activeSql = ACTIVE.map(x=>"'"+x+"'").join(',');
const notFound=()=>({ok:false,code:'DOT_COMPUTER_NOT_FOUND'});
const validId=id=>Number.isSafeInteger(id)&&id>0;

/** Durable state only. Creating a record never starts compute. */
export function createDotComputerLedger(db,{now=Date.now}={}) {
  db.exec("CREATE TABLE IF NOT EXISTS dot_computer_sessions ("+
    "session_id TEXT PRIMARY KEY, project_id INTEGER NOT NULL, owner_user_id INTEGER NOT NULL,"+
    "state TEXT NOT NULL, generation INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);"+
    "CREATE UNIQUE INDEX IF NOT EXISTS dot_session_project ON dot_computer_sessions(project_id) WHERE state <> 'DESTROYED';"+
    "CREATE UNIQUE INDEX IF NOT EXISTS dot_session_owner_active ON dot_computer_sessions(owner_user_id) WHERE state IN ("+activeSql+");");
  db.exec(`CREATE TABLE IF NOT EXISTS dot_runtime_checks(
    session_id TEXT PRIMARY KEY,generation INTEGER NOT NULL,image TEXT NOT NULL,checked_at INTEGER NOT NULL)`);
  const owner=db.prepare('SELECT 1 FROM deep_projects WHERE id=? AND owner_user_id=?');
  const scope=(p,o)=>validId(p)&&validId(o)&&Boolean(owner.get(p,o));
  const select=db.prepare("SELECT session_id AS id,project_id AS projectId,state,generation,updated_at AS updatedAt FROM dot_computer_sessions WHERE project_id=? AND owner_user_id=? AND state <> 'DESTROYED'");
  const statement=db.prepare("UPDATE dot_computer_sessions SET state=?,generation=?,updated_at=? WHERE session_id=? AND project_id=? AND owner_user_id=? AND state=? AND generation=?");
  const tx=work=>{
    db.exec('BEGIN IMMEDIATE');
    try{const result=work();db.exec('COMMIT');return result;}
    catch(error){db.exec('ROLLBACK');throw error;}
  };
  const existing=(p,o)=>scope(p,o)?select.get(p,o):undefined;
  const workerLease=id=>{
    if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='dot_computer_worker_leases'").get())return null;
    return db.prepare('SELECT status FROM dot_computer_worker_leases WHERE session_id=?').get(id)?.status ?? null;
  };
  const save=(current,next,p,o)=>{
    const updatedAt=now();
    if(!statement.run(next.state,next.generation,updatedAt,current.id,p,o,current.state,current.generation).changes)
      return {ok:false,code:'DOT_COMPUTER_STALE_OUTCOME'};
    return {ok:true,session:{...current,...next,updatedAt}};
  };
  return Object.freeze({
    dueChecks(limit){
      return db.prepare(`SELECT s.session_id sessionId,s.generation,s.project_id projectId,s.owner_user_id ownerId
        FROM dot_computer_sessions s JOIN deep_projects p ON p.id=s.project_id AND p.owner_user_id=s.owner_user_id
        LEFT JOIN dot_runtime_checks c ON c.session_id=s.session_id AND c.generation=s.generation
        WHERE s.state='RUNNING' AND (c.checked_at IS NULL OR c.checked_at<? OR c.checked_at>?)
        ORDER BY coalesce(c.checked_at,0) LIMIT ?`).all(now()-10000,now(),limit);
    },
    recordCheck(request,image,ok,started){
      const {sessionId,projectId,ownerId,generation}=request;
      const current=existing(projectId,ownerId);
      if(!current || current.id!==sessionId || current.generation!==generation || current.state!=='RUNNING')return;
      db.prepare(`INSERT INTO dot_runtime_checks VALUES (?,?,?,?)
        ON CONFLICT(session_id) DO UPDATE SET generation=excluded.generation,image=excluded.image,checked_at=excluded.checked_at
        WHERE excluded.checked_at>=dot_runtime_checks.checked_at`).run(sessionId,generation,ok?image:'',started);
    },
    get(p,o){
      const session=existing(p,o);
      return session?{ok:true,session}:notFound();
    },
    ensure(p,o){
      return tx(()=>{
        if(!scope(p,o))return notFound();
        if(!select.get(p,o))db.prepare("INSERT INTO dot_computer_sessions(session_id,project_id,owner_user_id,state,updated_at) VALUES (?,?,?,'STOPPED',?)").run(randomUUID(),p,o,now());
        return {ok:true,session:select.get(p,o)};
      });
    },
    request(p,o,operation,{admission,confirmDestructive=false}={}){
      return tx(()=>{
        const row=existing(p,o);
        if(!row)return notFound();
        if(workerLease(row.id)==='QUARANTINED')return {ok:false,code:'DOT_COMPUTER_RECOVERY_REQUIRED'};
        if(operation==='start'&&!isDotComputerAdmission(admission))return {ok:false,code:'DOT_COMPUTER_ADMISSION_REQUIRED'};
        if((operation==='reset'||operation==='destroy')&&confirmDestructive!==true)return {ok:false,code:'DOT_COMPUTER_CONFIRMATION_REQUIRED'};
        const next=requestDotComputerTransition(row,operation);
        if(!next.ok)return next;
        if(ACTIVE.includes(next.session.state)&&!ACTIVE.includes(row.state)&&
          db.prepare("SELECT 1 FROM dot_computer_sessions WHERE owner_user_id=? AND state IN ("+activeSql+")").get(o))
          return {ok:false,code:'DOT_COMPUTER_OWNER_AT_CAPACITY'};
        return save(row,next.session,p,o);
      });
    },
    // Trusted-worker callback only: do not expose this as a user endpoint.
    workerOutcome(p,o,sessionId,generation,result){
      return tx(()=>{
        const row=existing(p,o);
        if(!row||row.id!==sessionId)return notFound();
        if(workerLease(row.id))return {ok:false,code:'DOT_COMPUTER_WORKER_LEASE_REQUIRED'};
        const next=applyDotComputerOutcome(row,generation,result);
        return next.ok?save(row,next.session,p,o):next;
      });
    }
  });
}
