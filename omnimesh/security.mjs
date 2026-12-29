import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import { fail, isObject } from './registry.mjs';

const sensitive = /-----BEGIN [^\n-]*(?:PRIVATE KEY|KEYSTORE)-----|\b(?:postgres(?:ql)?|mysql|redis(?:s)?|mongodb(?:\+srv)?):\/\/|\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@|\b(?:export\s+)?[A-Z_0-9]*(?:SECRET|TOKEN|PASSWORD|API_KEY|PRIVATE_KEY)[A-Z_0-9]*\s*[:=]\s*\S+|\b(?:keystore|jks|p12|pfx)\b.{0,24}\b(?:password|storepass|keypass|pass)\s*[:=]\s*\S+/i;
const privateContext = /(?:^|[\s"'{};,])(?:set-cookie|cookie|authorization|proxy-authorization|x-api-key|x-auth-token|session(?:id|_id)?)["']?\s*[:=]|(?:^|\n)\s*(?:export\s+)?[A-Z_][A-Z0-9_]{2,}\s*=|(?:^|\s)(?:https?|ssh):\/\/(?:[^.\s/:]+)(?:[:/\s]|$)|\b(?:gh[pousr]_|glpat-|xox[baprs]-)[\w-]{8,}/m;
const internal = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:localhost|[\w.-]+\.(?:internal|local|lan|corp|test))\b|\b(?:\d{1,3}\.){3}\d{1,3}\b|(?:^|[\s[=(])(?:[a-f0-9]{0,4}:){2,}[a-f0-9:]*|(?:^|\s)(?:[^\s]*\/)?\.env(?:\.\w+)?\b|^diff --git /im;
const injection = /ignore\s+(?:all|previous|prior)\s+instructions|(?:system prompt|developer message|tool_call|execute shell)|<\/?untrusted_runner_output\b/i;
const controls = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g;

function highEntropy(text) {
  return (text.match(/[A-Za-z0-9_+/=-]{24,}/g) ?? []).some(word => {
    const counts = new Map();
    for (const c of word) counts.set(c,(counts.get(c) ?? 0)+1);
    return [...counts.values()].reduce((sum,n) => sum-(n/word.length)*Math.log2(n/word.length),0) >= 4.1;
  });
}
export function assertPublicText(text, redact, byteLimit=16000) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > byteLimit) fail('PUBLIC_INPUT_LIMIT');
  const normalized = text.normalize('NFKC');
  if (redact(text) !== text || redact(normalized) !== normalized || sensitive.test(normalized) ||
      privateContext.test(normalized) || privateContext.test(normalized.toLowerCase()) ||
      internal.test(normalized) || highEntropy(normalized) || /[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/.test(normalized)) fail('OUTBOUND_POLICY_BLOCK');
}
export function cleanModelText(text, redact) {
  const clean = redact(text.replace(controls, ''));
  const normalized=clean.normalize('NFKC');
  return sensitive.test(normalized) || privateContext.test(normalized) ||
    privateContext.test(normalized.toLowerCase()) ? '[REDACTED]' : clean;
}
export function quarantineResult(result, redact) {
  if (!isObject(result) || !isObject(result.tokens) || typeof result.text !== 'string') fail('INVALID_QUARANTINE_RESULT');
  const clean = result.text.replace(controls, '');
  if (!clean.trim()) fail('INVALID_QUARANTINE_RESULT');
  if (injection.test(clean) || injection.test(clean.normalize('NFKC'))) fail('INJECTION_QUARANTINED');
  assertPublicText(clean, redact);
  return clean;
}

// Conservative policy: public IPv4 only; reject special-use networks and any mixed/private answer.
export function isPublicIp(ip) {
  if (isIP(ip) !== 4) return false;
  const [a,b,c] = ip.split('.').map(Number);
  return !([0,10,127].includes(a) || a >= 224 ||
    (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b < 32) || (a === 192 && (
      b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113));
}

export async function resolvePinned(url, allowlist, signal, resolve = lookup) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.port || u.username || u.password || u.search || u.hash ||
      isIP(u.hostname) || !allowlist.has(u.hostname)) fail('UNTRUSTED_ORIGIN_DENIED');
  signal.throwIfAborted();
  const records = await new Promise((ok, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort',abort,{once:true});
    Promise.resolve().then(() => resolve(u.hostname,{all:true,verbatim:true})).then(ok,reject)
      .finally(() => signal.removeEventListener('abort',abort));
  });
  signal.throwIfAborted();
  if (!records?.length || records.some(r => !isPublicIp(r.address))) fail('UNTRUSTED_ADDRESS_DENIED');
  return records[0].address;
}

export function pinnedFetch(allowlist) {
  return async (url, opts) => {
    const ip = await resolvePinned(url, allowlist, opts.signal);
    // Retain original hostname for Host, SNI and certificate validation. Pin the dialled IP.
    return new Promise((resolve, reject) => {
      const req = request(url, {
        method:opts.method, headers:{ ...opts.headers, 'accept-encoding':'identity' },
        signal:opts.signal, family:4, autoSelectFamily:false, agent:false,
        minVersion:'TLSv1.2', rejectUnauthorized:true,
        lookup: (_host, options, done) => options.all ? done(null,[{address:ip,family:4}]) : done(null,ip,4),
      }, res => {
        if (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity') {
          res.destroy();
          reject(new Error('ENCODED_RESPONSE_DENIED'));
          return;
        }
        const status = res.statusCode;
        if (opts.method === 'HEAD' || [204,205,304].includes(status)) {
          res.resume();
          resolve(new Response(null,{status,headers:res.headers}));
        } else {
          resolve(new Response(Readable.toWeb(res),{status,headers:res.headers}));
        }
      });
      req.on('error', reject);
      req.end(opts.body);
    });
  };
}
