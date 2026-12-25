import { createHash } from 'node:crypto';
import { fail, MeshError } from './registry.mjs';

const signatures = [
  ['private_key', /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/],
  ['api_key', /\b(?:sk-[\w-]{16,}|(?:gh[pousr]_|github_pat_)[\w-]{20,}|AIza[\w-]{20,})\b/],
  ['bearer', /\bBearer\s+[A-Za-z0-9._~+/-]{12,}/i],
  ['credential_url', /[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/i],
  ['secret_assignment', /(?:^|[\s+])(?:export\s+)?[A-Z_0-9]*(?:API_KEY|SECRET|TOKEN|PASSWORD|PRIVATE_KEY)[A-Z_0-9]*\s*=\s*['"]?[^\s'"\r\n]{8,}/m],
  ['unresolved_stub', /__OMNIMESH_SECRET_\d+__/],
];
export function scanText(content, { secrets=[], entropy=true }={}) {
  if (typeof content !== 'string' || Buffer.byteLength(content)>2097152) fail('SCAN_LIMIT');
  const findings=signatures.flatMap(([rule,pattern])=> {
    const m=pattern.exec(content);
    return m ? [{ rule, offset:m.index }] : [];
  });
  for (const secret of secrets) {
    if (typeof secret !== 'string' || secret.length<6) continue;
    const offset=content.indexOf(secret);
    if (offset!==-1) findings.push({rule:'known_secret',offset});
  }
  if (entropy) {
    for (const match of content.matchAll(/[A-Za-z0-9_+/=-]{24,}/g)) {
      if (/^[0-9a-f]{24,}$/i.test(match[0])) continue; // SHA/checksum telemetry
      const chars=new Map();
      for (const c of match[0]) chars.set(c,(chars.get(c)??0)+1);
      const n=match[0].length;
      const bits=[...chars.values()].reduce((sum,k)=>sum-(k/n)*Math.log2(k/n),0);
      if (bits>=4.8) { findings.push({rule:'high_entropy',offset:match.index}); break; }
    }
  }
  return {passed:findings.length===0,findings};
}

// For authenticated callers. A nonce does not authenticate a caller by itself.
export class ReplayGuard {
  #seen = new Map();
  constructor({ ttlMs=300000, skewMs=30000, maxEntries=10000 }={}) {
    if (![ttlMs,skewMs,maxEntries].every(n=>Number.isSafeInteger(n)&&n>0) ||
        ttlMs>3600000 || skewMs>120000 || maxEntries>100000) fail('INVALID_REPLAY_CONFIG');
    Object.assign(this,{ttlMs,skewMs,maxEntries});
    Object.freeze(this);
  }
  record({ nonce,timestampMs,scope }, now=Date.now()) {
    if (typeof nonce!=='string' || !/^[\w-]{16,128}$/.test(nonce) ||
        typeof scope!=='string' || scope.length<1 || scope.length>128 ||
        !Number.isSafeInteger(timestampMs) || !Number.isSafeInteger(now) ||
        timestampMs>now+this.skewMs || timestampMs<=now-this.ttlMs) fail('REPLAY_WINDOW');
    for (const [k,v] of this.#seen) if (v<=now) this.#seen.delete(k);
    const key=createHash('sha256').update(JSON.stringify([scope,nonce])).digest('hex');
    if (this.#seen.has(key)) fail('REPLAY_DUPLICATE');
    // Do not evict still-valid nonces: fail closed until entries expire.
    if (this.#seen.size>=this.maxEntries) fail('REPLAY_CAPACITY');
    this.#seen.set(key,Math.max(now,timestampMs)+this.ttlMs);
  }
}

export function replayFrom(fixtures) {
  const calls=new Map();
  return async (route,op) => {
    const key=route.id+':'+op;
    const i=calls.get(key)??0;
    calls.set(key,i+1);
    const f=Object.hasOwn(fixtures,key) ? fixtures[key]?.[i] : undefined;
    if (!f) fail('FIXTURE_MISSING');
    if (f.error) throw new MeshError(f.error,{status:f.status,retryable:f.retryable===true});
    return structuredClone(f.value);
  };
}
