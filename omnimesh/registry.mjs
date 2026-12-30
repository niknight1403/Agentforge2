import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';

const schema = JSON.parse(readFileSync(new URL('./routes.schema.json', import.meta.url), 'utf8'));
export const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const modelKinds = new Set(['llm_api', 'ollama_remote', 'ollama_local', 'gpu_worker']);

export class MeshError extends Error {
  constructor(code, { status, retryAfter = 0, retryable = false } = {}) {
    super(code);
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
    this.retryable = retryable;
  }
}
export const fail = code => { throw new MeshError(code); };

// Closed schema subset; no external schema resolution.
function matches(s, v) {
  if (s.enum && !s.enum.includes(v)) return false;
  switch (s.type) {
    case 'object':
      return isObject(v) && s.required.every(k => Object.hasOwn(v, k)) &&
        Object.keys(v).every(k => Object.hasOwn(s.properties, k) && matches(s.properties[k], v[k]));
    case 'array':
      return Array.isArray(v) && v.length >= s.minItems && v.length <= s.maxItems &&
        (!s.uniqueItems || new Set(v).size === v.length) && v.every(x => matches(s.items, x));
    case 'integer':
      return Number.isSafeInteger(v) && v >= s.minimum && v <= s.maximum;
    case 'string':
      return typeof v === 'string' && v.length >= (s.minLength ?? 0) && v.length <= (s.maxLength ?? 256) &&
        (!s.pattern || new RegExp(s.pattern).test(v));
    default:
      return Boolean(s.enum);
  }
}

function endpointUrl(value, route) {
  let parsed;
  try { parsed = new URL(value); } catch { fail('BAD_ENDPOINT'); }
  const local = ['127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (parsed.username || parsed.password || parsed.search || parsed.hash ||
      (!local && parsed.protocol !== 'https:') || (local && !['http:', 'https:'].includes(parsed.protocol)) ||
      ((route.kind === 'ollama_local' || (route.kind === 'gpu_worker' && route.trust_level === 'trusted')) && !local) ||
      (route.trust_level !== 'trusted' && local)) fail('BAD_ENDPOINT');
  return parsed.href;
}

export function loadRegistry(path, env) {
  return parseRegistry(JSON.parse(readFileSync(path, 'utf8')), env);
}

export function parseRegistry(raw, env = process.env) {
  if (!matches(schema, raw)) fail('INVALID_REGISTRY');
  if (new Set(raw.map(r => r.id)).size !== raw.length) fail('DUPLICATE_ROUTE');
  return raw.map(r => {
    const stdio = r.transport === 'stdio';
    const untrusted = r.trust_level !== 'trusted';
    if (r.health_path && !['llm_api','tool_runner','gpu_worker'].includes(r.kind)) fail('INVALID_ROUTE_POLICY');
    if (r.mcp_version === '2026-07-28' && stdio) fail('INVALID_ROUTE_POLICY');
    if ((r.kind !== 'mcp_stdio_or_http' && (r.transport || r.mcp_version)) ||
        (['ollama_local', 'ollama_remote', 'llm_api'].includes(r.kind) && !r.model) ||
        (modelKinds.has(r.kind) ? Boolean(r.tools) : !r.tools) ||
        (untrusted && (r.kind !== 'gpu_worker' || r.auth_env || r.capabilities.some(c => !['text','summarize','draft'].includes(c)))) || (stdio && r.auth_env) ||
        (r.kind === 'ollama_local' && (r.auth_env || r.cost_tier !== 'local')) ||
        (r.cost_tier === 'local' && !stdio && r.kind !== 'ollama_local')) fail('INVALID_ROUTE_POLICY');

    const value = env[r.endpoint_env];
    const auth = r.auth_env ? env[r.auth_env] : undefined;
    if (auth && (auth.length > 4096 || /[^\x21-\x7e]/.test(auth))) fail('INVALID_AUTH');
    let command;
    let url;
    if (value && stdio) {
      try { command = JSON.parse(value); } catch { fail('BAD_STDIO_COMMAND'); }
      if (!Array.isArray(command) || !command.length || command.length > 16 ||
          !command.every(s => typeof s === 'string' && s.length > 0 && s.length <= 2048 && !s.includes('\0')) ||
          !isAbsolute(command[0])) fail('BAD_STDIO_COMMAND');
    } else if (value) {
      url = endpointUrl(value, r);
    }
    const route = structuredClone(r);
    Object.defineProperties(route, {
      url: { value: url },
      command: { value: command && Object.freeze(command) },
      auth: { value: auth },
      configured: { value: Boolean(value && (!r.auth_env || auth)), enumerable: true },
    });
    Object.freeze(route.capabilities);
    if (route.tools) Object.freeze(route.tools);
    return Object.freeze(route);
  });
}

export function makeRedactor(routes, env) {
  const values = [...new Set([...routes.map(r => r.auth),
    ...Object.entries(env).filter(([k]) => /SECRET|TOKEN|PASSWORD|PASSPHRASE|API_KEY|PRIVATE_KEY|CREDENTIAL/i.test(k)).map(([,v]) => v)]
    .filter(v => typeof v === 'string' && v.length > 0))].sort((a,b) => b.length-a.length);
  const marker = '[REDACTED]';
  const pattern = values.length ? new RegExp(values.map(v => [...v].map(c =>
    '\\u{' + c.codePointAt(0).toString(16) + '}').join('')).join('|'), 'gu') : null;
  return input => {
    const text = pattern ? input.replace(pattern, marker) : input;
    return text.replace(/\b(?:Bearer\s+[A-Za-z0-9._~+/-]+=*|(?:sk-|ghp_|github_pat_|AIza)[A-Za-z0-9_-]{12,})\b/gi, marker)
      .replace(/-----BEGIN [^-]+PRIVATE KEY-----[\s\S]*?-----END [^-]+PRIVATE KEY-----/g, marker);
  };
}

export function cleanJson(value, redact, depth = 0) {
  if (depth > 20) fail('INVALID_PAYLOAD');
  if (typeof value === 'string') return redact(value);
  if (value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return value;
  if (Array.isArray(value)) return value.map(v => cleanJson(v, redact, depth + 1));
  if (!isObject(value) || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) fail('INVALID_PAYLOAD');
  const output = Object.create(null);
  for (const [k,v] of Object.entries(value).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)) {
    if (/^(?:__proto__|prototype|constructor)$/i.test(k)) fail('INVALID_PAYLOAD');
    const key = redact(k);
    if (Object.hasOwn(output, key)) fail('INVALID_PAYLOAD');
    output[key] = /^(?:authorization|cookie|set-cookie|session|session[_-]?id|password|secret|token|access[_-]?token|api[_-]?key|client[_-]?secret|private[_-]?key)$/i.test(k)
      ? '[REDACTED]' : cleanJson(v, redact, depth + 1);
  }
  return output;
}
