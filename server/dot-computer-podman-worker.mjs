import {execFile} from 'node:child_process';
import {realpath,stat,statfs} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {promisify} from 'node:util';
import {DOT_COMPUTER_LIMITS, configuredDotComputerProfile} from './dot-computer-policy.mjs';
import {createDotComputerSessionProbe} from './dot-computer-probe.mjs';

const runFile=promisify(execFile);
const sessionId=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const safePath=/^\/[A-Za-z0-9._/-]+$/;
const error=code=>Object.assign(new Error(code),{code});
const managedLabel='org.agentforge.dot-session';
const generationLabel='org.agentforge.dot-generation';
const init='/usr/local/bin/vf-dot-init';

function containerName(id){
  if(typeof id!=='string'||!sessionId.test(id))throw error('DOT_COMPUTER_ID_INVALID');
  return 'vf-dot-'+id;
}

export async function verifyDotWorkspace(root,id,uid=process.getuid?.()){
  containerName(id);
  if(!Number.isSafeInteger(uid)||uid<1||typeof root!=='string'||!safePath.test(root)||resolve(root)!==root||root==='/')
    throw error('DOT_COMPUTER_WORKSPACE_INVALID');
  const workspace=join(root,id);
  try{
    if(await realpath(root)!==root||await realpath(workspace)!==workspace)
      throw error('DOT_COMPUTER_WORKSPACE_INVALID');
    const [host,mount,capacity]=await Promise.all([stat(root),stat(workspace),statfs(workspace,{bigint:true})]);
    // Reject ordinary host subdirectories even if provisioner calls them a volume.
    if(!host.isDirectory()||!mount.isDirectory()||mount.uid!==uid||mount.dev===host.dev||
      (mount.mode&0o077)!==0||capacity.blocks<1n||capacity.bsize<1n||
      capacity.blocks*capacity.bsize>BigInt(DOT_COMPUTER_LIMITS.workspaceBytes))
      throw error('DOT_COMPUTER_WORKSPACE_QUOTA_UNVERIFIED');
    return workspace;
  }catch(cause){
    if(cause?.code?.startsWith('DOT_COMPUTER_'))throw cause;
    throw error('DOT_COMPUTER_WORKSPACE_INVALID');
  }
}

/**
 * Private worker adapter. A trusted coordinator must already hold the lease
 * and have reserved the matching owner/session/generation in the ledger.
 * Never bind this module directly to HTTP nor run it on the Hub identity.
 */
export function createDotComputerPodmanWorker({ledger,leases,workerId,workspaceRoot,fenceWorker,env=process.env,podmanPath='/usr/bin/podman'}={}){
  const configuration=configuredDotComputerProfile(env);
  if(!ledger?.get||!leases?.claim||!leases?.complete||!leases?.renew||typeof workerId!=='string')throw new TypeError('An owner-scoped ledger and worker lease coordinator are required');
  if(typeof podmanPath!=='string'||!safePath.test(podmanPath)||resolve(podmanPath)!==podmanPath)
    throw new TypeError('An absolute Podman executable is required');

  const ownEnv={PATH:'/usr/bin:/bin',LANG:'C',HOME:env.HOME||''};
  for(const name of ['XDG_RUNTIME_DIR','DBUS_SESSION_BUS_ADDRESS']){
    if(typeof env[name]==='string'&&env[name].length<1024)ownEnv[name]=env[name];
  }
  const run=args=>runFile(podmanPath,args,{env:ownEnv,timeout:15_000,killSignal:'SIGKILL',maxBuffer:256*1024})
    .then(({stdout})=>stdout.trim());
  const isAbsent=async name=>{
    try{await run(['container','exists',name]);return false;}
    catch(cause){if(cause?.code===1)return true;throw error('DOT_COMPUTER_CONTAINER_STATE_UNKNOWN');}
  };
  const labels=async name=>JSON.parse(await run(['inspect','--type','container','--format','{{json .Config.Labels}}',name]));
  const locked=new Set();
  async function handle(request,action){
    const {projectId,ownerId,sessionId:id,generation}=request||{};
    const desired=action==='start'?'STARTING':'STOPPING';
    const current=ledger.get(projectId,ownerId)?.session;
    if(!current||current.id!==id||current.generation!==generation||current.state!==desired)
      return {ok:false,code:'DOT_COMPUTER_STALE_OPERATION'};
    if(configuration.ok!==true)return {ok:false,code:configuration.code};
    const uid=process.getuid?.(),gid=process.getgid?.();
    if(!Number.isSafeInteger(uid)||uid<1||!Number.isSafeInteger(gid)||gid<1)
      return {ok:false,code:'DOT_COMPUTER_SERVICE_MUST_BE_UNPRIVILEGED'};
    const name=containerName(id);
    if(locked.has(id))return {ok:false,code:'DOT_COMPUTER_OPERATION_BUSY'};
    const claim=leases.claim({projectId,ownerId,sessionId:id,generation,workerId,state:desired});
    if(!claim.ok)return claim;
    const permit=claim.permit;
    locked.add(id);
    let created=false;
    let lost=false;
    const heartbeat=setInterval(()=>{
      try{if(!leases.renew(permit).ok)lost=true;}catch{lost=true;}
    },10_000);
    heartbeat.unref?.();
    const requireLease=()=>{
      if(lost||!leases.renew(permit).ok)throw error('DOT_COMPUTER_LEASE_LOST');
    };
    try{
      const info=JSON.parse(await run(['info','--format','json']));
      if(info.host?.security?.rootless!==true||info.host?.cgroupVersion!=='v2')
        throw error('DOT_COMPUTER_ISOLATION_UNVERIFIED');
      if(action==='start'){
        const workspace=await verifyDotWorkspace(workspaceRoot,id,uid);
        if(!await isAbsent(name))throw error('DOT_COMPUTER_CONTAINER_ALREADY_PRESENT');
        // If a run's result is ambiguous do not remove an unknown container;
        // the ERROR ledger entry blocks further allocation pending recovery.
        requireLease();
        await run(['run','--detach','--name',name,'--label',managedLabel+'='+id,
          '--label',generationLabel+'='+generation,'--pull=never','--network=none',
          '--cgroupns=private','--read-only','--read-only-tmpfs=false','--userns=keep-id',
          '--user',uid+':'+gid,'--cap-drop=ALL','--security-opt=no-new-privileges',
          '--pids-limit='+DOT_COMPUTER_LIMITS.pids,'--memory='+DOT_COMPUTER_LIMITS.memoryBytes,
          '--cpus='+DOT_COMPUTER_LIMITS.cpus,'--unsetenv-all','--http-proxy=false',
          '--tmpfs','/tmp:rw,nosuid,nodev,noexec,size=64m,mode=1777',
          '--mount','type=bind,source='+workspace+',target=/workspace','--workdir','/workspace',
          '--entrypoint',init,configuration.profile.image.replace(/^sha256:/,''),'serve',String(DOT_COMPUTER_LIMITS.maxSessionMs/1000)]);
        created=true;
        const marked=await labels(name);
        if(marked?.[managedLabel]!==id||marked?.[generationLabel]!==String(generation))
          throw error('DOT_COMPUTER_LABEL_MISMATCH');
        requireLease();
        const diagnostic=await run(['exec',name,init,'worker-check']);
        if(diagnostic!=='DOT_COMPUTER_WORKER_LIMITS_OK')throw error('DOT_COMPUTER_WORKER_PROBE_FAILED');
      }else if(!await isAbsent(name)){
        const marked=await labels(name), launched=Number(marked?.[generationLabel]);
        if(marked?.[managedLabel]!==id||!Number.isSafeInteger(launched)||launched<1||launched>=generation)
          throw error('DOT_COMPUTER_LABEL_MISMATCH');
        requireLease();
        await run(['rm','--force','--time','2',name]);
        if(!await isAbsent(name))throw error('DOT_COMPUTER_CLEANUP_UNVERIFIED');
      }
      const result=leases.complete(permit,'success');
      if(result?.ok!==true&&created){
        await run(['rm','--force','--time','2',name]);
        if(!await isAbsent(name))throw error('DOT_COMPUTER_CLEANUP_UNVERIFIED');
      }
      return result;
    }catch(cause){
      let code=cause?.code?.startsWith?.('DOT_COMPUTER_')?cause.code:'DOT_COMPUTER_PODMAN_FAILED';
      if(created){
        try{
          const mark=await labels(name);
          if(mark?.[managedLabel]!==id||mark?.[generationLabel]!==String(generation))
            throw error('DOT_COMPUTER_LABEL_MISMATCH');
          await run(['rm','--force','--time','2',name]);
          if(!await isAbsent(name))code='DOT_COMPUTER_CLEANUP_UNVERIFIED';
        }catch{code='DOT_COMPUTER_CLEANUP_UNVERIFIED';}
      }
      leases.complete(permit,'failure');
      return {ok:false,code};
    }finally{clearInterval(heartbeat);locked.delete(id);}
  }
  async function recover(request){
    if(typeof fenceWorker!=='function'||!leases.reserveRecovery||!leases.finishRecovery)
      return {ok:false,code:'DOT_COMPUTER_RECOVERY_FENCER_UNAVAILABLE'};
    if(configuration.ok!==true)return {ok:false,code:configuration.code};
    const uid=process.getuid?.();
    if(!Number.isSafeInteger(uid)||uid<1)return {ok:false,code:'DOT_COMPUTER_SERVICE_MUST_BE_UNPRIVILEGED'};
    const claim=leases.reserveRecovery(request);
    if(!claim.ok)return claim;
    const permit=claim.permit;
    try{
      // The configured deployment supervisor must stop and prevent restarted
      // instances of the exact old worker. Never take this from an API request.
      const fenced=await fenceWorker({workerId:permit.workerId,generation:permit.generation,sessionId:permit.sessionId});
      if(fenced?.workerId!==permit.workerId||fenced?.sessionId!==permit.sessionId||fenced?.generation!==permit.generation||fenced?.terminated!==true)
        return {ok:false,code:'DOT_COMPUTER_WORKER_NOT_FENCED'};
      const info=JSON.parse(await run(['info','--format','json']));
      if(info.host?.security?.rootless!==true||info.host?.cgroupVersion!=='v2')
        return {ok:false,code:'DOT_COMPUTER_ISOLATION_UNVERIFIED'};
      const name=containerName(permit.sessionId);
      if(!await isAbsent(name)){
        const marked=await labels(name),launched=Number(marked?.[generationLabel]);
        if(marked?.[managedLabel]!==permit.sessionId||!Number.isSafeInteger(launched)||launched<1||launched>permit.generation)
          return {ok:false,code:'DOT_COMPUTER_LABEL_MISMATCH'};
        await run(['rm','--force','--time','2',name]);
      }
      if(!await isAbsent(name))return {ok:false,code:'DOT_COMPUTER_CLEANUP_UNVERIFIED'};
      return leases.finishRecovery(permit);
    }catch{
      // Retain the recovery claim and quarantine after an ambiguous failure.
      return {ok:false,code:'DOT_COMPUTER_CLEANUP_UNVERIFIED'};
    }
  }
  const probe=createDotComputerSessionProbe({
    ledger,configuration,
    unprivileged:()=>Number.isSafeInteger(process.getuid?.())&&process.getuid()>0&&
      Number.isSafeInteger(process.getgid?.())&&process.getgid()>0,
    checkRuntime:async()=>{
      const info=JSON.parse(await run(['info','--format','json']));
      return info.host?.security?.rootless===true&&info.host?.cgroupVersion==='v2';
    },
    checkWorkspace:id=>verifyDotWorkspace(workspaceRoot,id),
    inspect:async name=>{
      // Podman Go templates use .ID; "Id" is the JSON field name.
      const fields=(await run(['inspect','--type','container','--format',
        '{{json .ID}} {{json .State.Running}} {{json .Config.Labels}}',name]))
        .match(/^("[a-f0-9]{64}") (true|false) (.*)$/);
      if(!fields)return null;
      const labels=JSON.parse(fields[3]);
      return {id:JSON.parse(fields[1]),running:fields[2]==='true',session:labels?.[managedLabel],generation:labels?.[generationLabel]};
    },
    checkContainer:async id=>await run(['exec',id,init,'worker-check'])==='DOT_COMPUTER_WORKER_LIMITS_OK'
  });
  async function refreshChecks(limit){
    if(!configuration.ok)return;
    for(const request of ledger.dueChecks(limit)){
      const started=Date.now();
      const result=await probe(request);
      ledger.recordCheck(request,configuration.profile.image,result.ok===true && result.isolated===true,started);
    }
  }
  return Object.freeze({refreshChecks,start:request=>handle(request,'start'),stop:request=>handle(request,'stop'),recover,probe});
}
