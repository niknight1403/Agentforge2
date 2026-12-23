import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fail, isObject, MeshError } from './registry.mjs';

const LEGACY = '2025-11-25';
const MODERN = '2026-07-28';
const info = { name: 'agentforge2-omnimesh', version: '1.0.0' };
const supported = new Set([LEGACY, '2025-06-18', '2024-11-05']);

function parse(text) {
  try { return JSON.parse(text); } catch { fail('MALFORMED_JSON'); }
}
function rpcResult(data, id) {
  if (!isObject(data) || data.jsonrpc !== '2.0' || data.id !== id ||
      Object.hasOwn(data, 'error') || !isObject(data.result)) fail('MCP_PROTOCOL_ERROR');
  return data.result;
}
function retryAfter(header) {
  if (!header) return 0;
  const seconds = Number(header);
  const millis = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(millis) ? Math.min(86_400_000, Math.max(0, millis)) : 0;
}

async function body(response, limit, rpcId) {
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    fail('RESPONSE_LIMIT');
  }
  if (!response.body) fail('INVALID_RESPONSE');
  const reader = response.body.getReader();
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  const sse = rpcId !== undefined && /^text\/event-stream(?:;|$)/i.test(response.headers.get('content-type') ?? '');
  let buffer = '';
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) fail('RESPONSE_LIMIT');
      buffer += utf8.decode(value, { stream: true });
      if (sse) {
        let boundary;
        while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
          const event = buffer.slice(0, boundary.index);
          buffer = buffer.slice(boundary.index + boundary[0].length);
          const data = event.split(/\r?\n/).filter(line => line.startsWith('data:'))
            .map(line => line.slice(5).replace(/^ /, '')).join('\n');
          if (data) {
            const message = parse(data);
            if (message?.id === rpcId) return message;
          }
        }
      }
    }
    if (sse) fail('MCP_PROTOCOL_ERROR');
    return parse(buffer + utf8.decode());
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function rpcMessage(id, method, params) {
  return { jsonrpc: '2.0', ...(id === undefined ? {} : { id }), method, ...(params ? { params } : {}) };
}

async function stdio(route, signal, limit, operation) {
  const cwd = await mkdtemp(join(tmpdir(),'omnimesh-'));
  try {
    signal.throwIfAborted();
    return await stdioSession(route,signal,limit,operation,cwd);
  } finally {
    await rm(cwd,{recursive:true,force:true});
  }
}

async function stdioSession(route, signal, limit, operation, cwd) {
  const [bin, ...args] = route.command;
  const child = spawn(bin, args, { cwd, shell: false, env: Object.create(null), stdio: ['pipe', 'pipe', 'ignore'] });
  const iterator = child.stdout[Symbol.asyncIterator]();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let buffer = '';
  const stop = () => child.kill('SIGKILL');
  const closed = new Promise(resolve => child.once('close', resolve));
  child.on('error', () => {});
  child.stdin.on('error', () => {});
  signal.addEventListener('abort', stop, { once: true });
  if (signal.aborted) stop();
  try {
    return await operation(async (id, method, params) => {
      signal.throwIfAborted();
      child.stdin.write(JSON.stringify(rpcMessage(id, method, params)) + '\n');
      if (id === undefined) return;
      for (;;) {
        let end;
        while ((end = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 1);
          if (!line.trim()) continue;
          const parsed = parse(line);
          if (parsed?.id === id) return rpcResult(parsed, id);
        }
        const { value, done } = await iterator.next();
        if (done) fail('MCP_STDIO_CLOSED');
        bytes += value.length;
        if (bytes > limit) fail('RESPONSE_LIMIT');
        buffer += decoder.decode(value, { stream: true });
      }
    });
  } finally {
    signal.removeEventListener('abort', stop);
    child.stdin.destroy();
    stop();
    await closed;
  }
}

function toolOutput(value, mcp) {
  if (!isObject(value) || value.isError === true) fail('TOOL_FAILED');
  if (mcp) {
    if ((value.resultType && value.resultType !== 'complete') || !Array.isArray(value.content) ||
        value.content.length > 32 || !value.content.every(x => isObject(x) && x.type === 'text' && typeof x.text === 'string')) fail('INVALID_TOOL_RESPONSE');
    return { content: value.content.map(({text}) => ({type:'text', text})) };
  }
  if (!Object.hasOwn(value, 'result') || !(typeof value.result === 'string' || isObject(value.result) || Array.isArray(value.result))) fail('INVALID_TOOL_RESPONSE');
  return value.result;
}

function modelOutput(route, data) {
  if (!isObject(data)) fail('INVALID_MODEL_RESPONSE');
  const ollama = route.kind.startsWith('ollama_');
  const gpu = route.kind === 'gpu_worker';
  if (route.trust_level !== 'trusted') {
    if (!gpu || Object.keys(data).some(k=>!['text','challenge','usage'].includes(k)) ||
        !isObject(data.challenge) || Object.keys(data.challenge).length!==2 ||
        typeof data.challenge.nonce!=='string' || !Number.isSafeInteger(data.challenge.timestamp_ms) ||
        (Object.hasOwn(data,'usage') && (!isObject(data.usage) ||
          Object.entries(data.usage).some(([k,n])=>!['prompt_tokens','completion_tokens'].includes(k) ||
            !Number.isSafeInteger(n) || n<0)))) fail('INVALID_QUARANTINE_RESULT');
  }
  if (data.error || (!gpu && !ollama && (data.choices?.[0]?.error ||
      data.choices?.[0]?.message?.refusal || data.choices?.[0]?.message?.tool_calls ||
      ['length','content_filter','tool_calls','error'].includes(data.choices?.[0]?.finish_reason)))) fail('INVALID_MODEL_RESPONSE');
  const text = ollama ? data.message?.content : gpu ? data.text : data.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim() || (ollama && data.done !== true)) fail('INVALID_MODEL_RESPONSE');
  const used = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
  return { text, ...(gpu && data.challenge ? { challenge:data.challenge } : {}), tokens: {
    input: used(ollama ? data.prompt_eval_count : data.usage?.prompt_tokens),
    output: used(ollama ? data.eval_count : data.usage?.completion_tokens),
  }};
}

export async function exchange(route, op, args, signal, fetcher = fetch, onStatus = () => {}) {
  const limit = Math.min(route.response_bytes ?? 262144, route.trust_level === 'trusted' ? 1048576 : 65536);
  async function send(url, { method = 'POST', payload, headers = {}, rpcId, noBody = false } = {}) {
    if (new URL(url).origin !== new URL(route.url).origin) fail('ORIGIN_MISMATCH');
    if (payload && Buffer.byteLength(JSON.stringify(payload)) > 131072) fail('REQUEST_LIMIT');
    const response = await fetcher(url, { method, signal, redirect:'error', credentials:'omit', headers: {
      ...(route.auth ? { authorization: 'Bearer ' + route.auth } : {}),
      ...(payload ? { 'content-type':'application/json' } : {}),
      ...headers,
    }, ...(payload ? { body: JSON.stringify(payload) } : {})});
    onStatus(response.status);
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      const { status } = response;
      throw new MeshError('HTTP_ERROR', { status, retryAfter: retryAfter(response.headers.get('retry-after')),
        retryable: status === 408 || status === 429 || status >= 500 });
    }
    if (noBody) {
      await response.body?.cancel();
      return response.headers;
    }
    return { data: await body(response, limit, rpcId), headers:response.headers };
  }

  if (route.kind === 'mcp_stdio_or_http') {
    const runLegacy = async (rpc, onInit = () => {}) => {
      const init = await rpc(1, 'initialize', { protocolVersion:LEGACY, capabilities:{}, clientInfo:info });
      if (!supported.has(init.protocolVersion) || !isObject(init.capabilities?.tools)) fail('MCP_PROTOCOL_ERROR');
      onInit(init.protocolVersion);
      await rpc(undefined, 'notifications/initialized');
      if (op === 'probe') return { ok:true };
      return toolOutput(await rpc(2, 'tools/call', { name:args.tool, arguments:args.arguments }), true);
    };
    if (route.transport === 'stdio') return stdio(route, signal, limit, runLegacy);
    let version = route.mcp_version ?? LEGACY;
    let session;
    const rpc = async (id, method, params) => {
      const headers = { accept:'application/json, text/event-stream', 'mcp-protocol-version':version,
        ...(session ? { 'mcp-session-id':session } : {}) };
      if (version === MODERN) {
        headers['mcp-method'] = method;
        if (params?.name) headers['mcp-name'] = params.name;
        params = { ...params, _meta: { 'io.modelcontextprotocol/clientInfo':info,'io.modelcontextprotocol/protocolVersion':version } };
      }
      const result = await send(route.url, { payload:rpcMessage(id,method,params), headers, rpcId:id, noBody:id === undefined });
      if (id === undefined) return;
      if (method === 'initialize') {
        session = result.headers.get('mcp-session-id');
        if (session && (!/^[\x21-\x7e]+$/.test(session) || session.length > 256)) fail('MCP_PROTOCOL_ERROR');
      }
      return rpcResult(result.data, id);
    };
    if (version === MODERN) {
      if (op === 'probe') {
        const discover = await rpc(1, 'server/discover');
        if (!discover.supportedVersions?.includes(MODERN) || !isObject(discover.capabilities?.tools)) fail('MCP_PROTOCOL_ERROR');
        return {ok:true};
      }
      return toolOutput(await rpc(2, 'tools/call', {name:args.tool, arguments:args.arguments}), true);
    }
    try {
      return await runLegacy(rpc, v => { version = v; });
    } finally {
      if (session && !signal.aborted) {
        await send(route.url, { method:'DELETE', headers:{ 'mcp-session-id':session, 'mcp-protocol-version':version }, noBody:true })
          .catch(() => {});
      }
    }
  }

  const ollama = route.kind.startsWith('ollama_');
  if (op === 'probe') {
    if (ollama) {
      const {data} = await send(new URL('/api/tags', route.url), { method:'GET' });
      if (!Array.isArray(data?.models) || !data.models.some(m => [m?.name,m?.model].includes(route.model))) fail('MODEL_NOT_READY');
    } else if (route.health_path) await send(new URL(route.health_path,route.url), { method:'GET', noBody:true });
    else await send(route.url, { method:'HEAD', noBody:true });
    return { ok:true };
  }
  if (op === 'tool') {
    const { data } = await send(route.url, { payload:{ tool:args.tool, arguments:args.arguments, idempotency_key:args.key } });
    return toolOutput(data, false);
  }
  const { prompt, maxTokens, challenge } = args;
  const messages = [{ role:'user', content:prompt }];
  const payload = ollama ? { model:route.model, messages, stream:false, options:{ num_predict:maxTokens } } :
    route.kind === 'gpu_worker' ? { prompt, max_tokens:maxTokens, ...(challenge ? {challenge} : {}), ...(route.model ? {model:route.model} : {}) } :
    { model:route.model, messages, max_tokens:maxTokens, stream:false };
  const { data } = await send(ollama ? new URL('/api/chat',route.url) : route.url, {payload});
  return modelOutput(route, data);
}
