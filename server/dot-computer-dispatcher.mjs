/**
 * Private deployment-owned dispatch tick. The verified worker owns all leases
 * and runtime effects. Do not mount this module on the Hub HTTP router or use
 * it with a worker running under the Hub's identity.
 */
export function createDotComputerDispatcher({leases, worker, batchSize=4}={}) {
  if(typeof leases?.listPendingDispatch!=='function'||typeof leases?.expireBatch!=='function'||
      typeof worker?.start!=='function'||typeof worker?.stop!=='function'||
      !Number.isSafeInteger(batchSize)||batchSize<1||batchSize>16)
    throw new TypeError('A verified private worker, lease inventory and bounded batch are required');

  let active=false;
  async function tick() {
    if(active)return {busy:true};
    active=true;
    try {
      // Expired claims move to quarantine, never back into the dispatch list.
      const expired=leases.expireBatch();
      const pending=leases.listPendingDispatch(batchSize);
      const counts={expired,considered:pending.length,completed:0,deferred:0,failed:0};
      for(const row of pending){
        const {sessionId,projectId,ownerId,generation,state}=row;
        if(state!=='STARTING'&&state!=='STOPPING'){counts.failed++;continue;}
        try {
          const method=state==='STARTING'?'start':'stop';
          // The adapter must claim the same owner/project/session/generation.
          // An inventory snapshot does not confer any authorization.
          const result=await worker[method]({sessionId,projectId,ownerId,generation});
          const expected=state==='STARTING'?'RUNNING':'STOPPED';
          if(result?.ok===true&&result.session?.state===expected&&result.session?.generation===generation&&
            result.session?.id===sessionId&&result.session?.projectId===projectId)counts.completed++;
          else if(['DOT_COMPUTER_STALE_OPERATION','DOT_COMPUTER_OPERATION_BUSY','DOT_COMPUTER_RECOVERY_REQUIRED'].includes(result?.code))counts.deferred++;
          else counts.failed++;
        } catch {
          // No blind retry or failure-induced release. Lease reconciliation is authoritative.
          counts.failed++;
        }
      }
      await worker.refreshChecks?.(batchSize);
      return counts;
    }finally{active=false;}
  }
  return Object.freeze({tick});
}
