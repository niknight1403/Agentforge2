const sessionId=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const containerId=/^[a-f0-9]{64}$/;
const num=value=>Number.isSafeInteger(value)&&value>0;
const unavailable=code=>({ok:false,code});

/**
 * Private point-in-time proof only. No public admission, lifecycle mutation,
 * workspace file access, or health claim inferred from a ledger row.
 */
export function createDotComputerSessionProbe({
  ledger,configuration,unprivileged,checkRuntime,checkWorkspace,inspect,checkContainer
}={}){
  if(typeof ledger?.get!=='function'||[unprivileged,checkRuntime,checkWorkspace,inspect,checkContainer].some(x=>typeof x!=='function'))
    throw new TypeError('An owner-bound ledger and trusted worker probe dependencies are required');
  return async ({projectId,ownerId,sessionId:id,generation}={})=>{
    if(!num(projectId)||!num(ownerId)||!num(generation)||typeof id!=='string'||!sessionId.test(id))
      return unavailable('DOT_COMPUTER_STALE_OPERATION');
    const matches=()=>{
      const s=ledger.get(projectId,ownerId)?.session;
      return s?.id===id&&s.generation===generation&&s.state==='RUNNING';
    };
    const valid=s=>s?.running===true&&typeof s.id==='string'&&containerId.test(s.id)&&
      s.session===id&&s.generation===String(generation);
    try{
      if(!matches())return unavailable('DOT_COMPUTER_STALE_OPERATION');
      if(configuration?.ok!==true)return unavailable(configuration?.code??'DOT_COMPUTER_DISABLED');
      if(!unprivileged())return unavailable('DOT_COMPUTER_SERVICE_MUST_BE_UNPRIVILEGED');
      if(await checkRuntime()!==true)return unavailable('DOT_COMPUTER_ISOLATION_UNVERIFIED');
      const workspace=await checkWorkspace(id);
      const before=await inspect('vf-dot-'+id);
      if(!valid(before)||!matches())return unavailable('DOT_COMPUTER_RUNTIME_UNVERIFIED');
      // Bind the in-container check to immutable identity rather than a name.
      if(await checkContainer(before.id)!==true)return unavailable('DOT_COMPUTER_WORKER_PROBE_FAILED');
      const after=await inspect('vf-dot-'+id);
      if(!valid(after)||after.id!==before.id||await checkWorkspace(id)!==workspace||!matches())
        return unavailable('DOT_COMPUTER_RUNTIME_UNVERIFIED');
      return {ok:true,isolated:true};
    }catch{
      // Do not return adapter errors, paths, output, or runtime identifiers.
      return unavailable('DOT_COMPUTER_RUNTIME_UNVERIFIED');
    }
  };
}
