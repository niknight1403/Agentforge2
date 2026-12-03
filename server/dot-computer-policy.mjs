/**
 * @typedef {'STOPPED'|'STARTING'|'RUNNING'|'PAUSING'|'PAUSED'|'STOPPING'|'RESETTING'|'DESTROYING'|'DESTROYED'|'ERROR'} DotComputerState
 * @typedef {{state:DotComputerState,generation:number}} DotComputerLifecycle
 * Admission/state policy only. This module never executes or provisions a
 * container. Runtime evidence must be supplied by a trusted worker, not HTTP inputs.
 */
export const DOT_COMPUTER_LIMITS = Object.freeze({
  cpus: 1,
  memoryBytes: 1024 ** 3,
  workspaceBytes: 512 * 1024 ** 2,
  pids: 128,
  maxCommandMs: 120_000,
  maxOutputBytes: 256 * 1024,
  idleMs: 15 * 60_000,
  maxSessionMs: 60 * 60_000,
  maxActivePerOwner: 1
});

const IMMUTABLE_IMAGE = /^(?:[a-zA-Z0-9][a-zA-Z0-9._/:-]*@)?sha256:[a-f0-9]{64}$/;
export function configuredDotComputerProfile(env = process.env) {
  if (env.VF_DOT_COMPUTER_ENABLED !== '1') return {ok:false,code:'DOT_COMPUTER_DISABLED'};
  const image = env.VF_DOT_COMPUTER_IMAGE;
  if (typeof image !== 'string' || image.length > 255 || !IMMUTABLE_IMAGE.test(image)) {
    return {ok:false,code:'DOT_COMPUTER_PINNED_IMAGE_REQUIRED'};
  }
  return {ok:true,profile:Object.freeze({
    backend:'podman-rootless',
    image,
    network:'none',
    limits:DOT_COMPUTER_LIMITS
  })};
}

const verifiedAdmissions = new WeakSet();
export const isDotComputerAdmission = value => Boolean(value && verifiedAdmissions.has(value));

export function admitDotComputer(profileResult, workerEvidence) {
  if (profileResult?.ok !== true) return {ok:false,code:profileResult?.code || 'DOT_COMPUTER_DISABLED'};
  const profile = profileResult.profile;
  const e = workerEvidence;
  if (profile?.backend !== 'podman-rootless' || profile.network !== 'none' || profile.limits !== DOT_COMPUTER_LIMITS || typeof profile.image !== 'string' || !IMMUTABLE_IMAGE.test(profile.image)) {
    return {ok:false,code:'DOT_COMPUTER_PROFILE_INVALID'};
  }
  if (e?.backend !== profile.backend || e.rootless !== true || e.cgroupVersion !== 2) {
    return {ok:false,code:'DOT_COMPUTER_ISOLATION_UNVERIFIED'};
  }
  if (e.image !== profile.image || e.imagePreloaded !== true) {
    return {ok:false,code:'DOT_COMPUTER_IMAGE_UNVERIFIED'};
  }
  if (e.networkDisabled !== true || e.readOnlyRoot !== true || e.noHostMountsExceptWorkspace !== true ||
      e.noRuntimeSocket !== true || e.noAmbientSecrets !== true) {
    return {ok:false,code:'DOT_COMPUTER_BOUNDARY_UNVERIFIED'};
  }
  for (const key of ['cpus','memoryBytes','workspaceBytes','pids']) {
    const active = e.enforcedLimits?.[key];
    if (!Number.isSafeInteger(active) || active < 1 || active > profile.limits[key]) {
      return {ok:false,code:'DOT_COMPUTER_RESOURCE_LIMIT_UNVERIFIED'};
    }
  }
  const permit=Object.freeze({ok:true,backend:profile.backend,network:profile.network});
  verifiedAdmissions.add(permit);
  return permit;
}

const requests = Object.freeze({
  start:{allowed:['STOPPED','PAUSED'],pending:'STARTING'},
  pause:{allowed:['RUNNING'],pending:'PAUSING'},
  stop:{allowed:['RUNNING','PAUSED','ERROR'],pending:'STOPPING'},
  reset:{allowed:['STOPPED','PAUSED'],pending:'RESETTING'},
  destroy:{allowed:['STOPPED','PAUSED','ERROR'],pending:'DESTROYING'}
});
const completions = Object.freeze({
  STARTING:'RUNNING', PAUSING:'PAUSED', STOPPING:'STOPPED', RESETTING:'STOPPED', DESTROYING:'DESTROYED'
});

/** @param {DotComputerLifecycle} session */
export function requestDotComputerTransition(session, operation) {
  const validOperation = typeof operation === 'string' && Object.hasOwn(requests, operation);
  const rule = validOperation ? requests[operation] : null;
  if (!rule?.allowed.includes(session?.state) || !Number.isSafeInteger(session?.generation) ||
      session.generation < 0 || session.generation === Number.MAX_SAFE_INTEGER) {
    return {ok:false,code:'DOT_COMPUTER_TRANSITION_NOT_ALLOWED'};
  }
  return {ok:true,session:{state:rule.pending,generation:session.generation+1}};
}

/** @param {DotComputerLifecycle} session */
export function applyDotComputerOutcome(session, generation, result) {
  if (!Number.isSafeInteger(generation) || generation<1 || session?.generation!==generation ||
      !Object.hasOwn(completions, session?.state ?? '')) {
    return {ok:false,code:'DOT_COMPUTER_STALE_OUTCOME'};
  }
  if (result !== 'success' && result !== 'failure') return {ok:false,code:'DOT_COMPUTER_OUTCOME_INVALID'};
  return {ok:true,session:{state:result==='success'?completions[session.state]:'ERROR',generation}};
}
