import { createHash } from 'node:crypto';

export const ADVISOR_TRIGGERS = Object.freeze(['PRE_PLAN_ARCHITECTURE','SAME_ERROR_TWICE','CRITICAL_SECURITY_PATH','PRE_MERGE_FINAL_GATE']);

export function errorFingerprint(command, exitCode, stderr) {
  if (typeof command !== 'string' || !Number.isInteger(exitCode) || typeof stderr !== 'string') throw new TypeError('Invalid failure evidence');
  return createHash('sha256').update(JSON.stringify([command, exitCode, stderr.trim().slice(-4096)])).digest('hex');
}

export function retryDecision(previousFingerprints, fingerprint) {
  if (!Array.isArray(previousFingerprints) || !/^[a-f0-9]{64}$/.test(fingerprint)) throw new TypeError('Invalid retry state');
  const count = previousFingerprints.filter(value => value === fingerprint).length;
  return count >= 2 ? 'ESCALATE_TO_TIER_3' : previousFingerprints.length >= 2 ? 'STOP_RETRY_BUDGET' : 'RETRY';
}

export function advisorDecision(trigger, callsUsed) {
  if (!Number.isInteger(callsUsed) || callsUsed < 0) throw new TypeError('Invalid advisor budget');
  return ADVISOR_TRIGGERS.includes(trigger) && callsUsed < 3;
}
