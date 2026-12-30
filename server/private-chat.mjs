import { chat } from './llm.mjs';

// A private query is deliberately stateless. No project messages, files, tools,
// development actions or external provider fallbacks are part of this path.
export function privatePrompt(body, { force = false } = {}) {
  const value = body?.prompt ?? body?.message ?? '';
  const raw = typeof value === 'string' ? value.trim() : '';
  const prefix = /^(?:\/(?:privat|private)(?:\s|$)|(?:privat|vertraulich|private):\s*)/i;
  const mode = body?.privacy;
  const requested = force || mode === 'local' || [body?.prompt,body?.message].some(v=>typeof v==='string'&&prefix.test(v.trim()));
  if (mode !== undefined && !['local', 'standard'].includes(mode)) {
    return { requested: true, error: 'PRIVATE_MODE_INVALID' };
  }
  if (!requested) return { requested: false };
  if (body?.prompt !== undefined && body?.message !== undefined && body.prompt !== body.message) {
    return { requested: true, error: 'PRIVATE_PROMPT_AMBIGUOUS' };
  }
  if (body?.attachments != null && (!Array.isArray(body.attachments) || body.attachments.length)) {
    return { requested: true, error: 'PRIVATE_TEXT_ONLY' };
  }
  const prompt = raw.replace(prefix, '').trim();
  if (!prompt || prompt.length > 6000) return { requested: true, error: 'PRIVATE_PROMPT_INVALID' };
  return { requested: true, prompt };
}

export async function completePrivateQuery(input, { chatFn = chat, maxTokens } = {}) {
  if (!input?.requested || input.error || typeof input.prompt !== 'string' || !input.prompt) {
    return { status: 400, body: { private: true, error: input?.error || 'PRIVATE_PROMPT_INVALID' } };
  }
  const tokens = Number(maxTokens);
  try {
    const result = await chatFn([{ role: 'user', content: input.prompt }], {
      routeScope: 'privateLocalOnly', strategy: 'LOCAL_FIRST', allowPaidFallback: false,
      priority: 'interactive', maxTokens: Number.isFinite(tokens) ? Math.min(1024, Math.max(64, Math.floor(tokens))) : 512,
      timeoutMs: 30000, totalTimeoutMs: 65000
    });
    const answer = String(result?.content || '').trim();
    if (!answer || result.offline) throw new Error('PRIVATE_MODEL_UNAVAILABLE');
    return { status: 200, body: { private: true, scope: 'hub_loopback', noChatHistory: true,
      text: answer, reply: answer, route: result.route ?? null, model: result.model ?? null, offline: false } };
  } catch {
    // Never pass provider errors or input back through logs or API errors.
    return { status: 503, body: { private: true, scope: 'hub_loopback', offline: true,
      error: 'PRIVATE_MODEL_UNAVAILABLE', reply: 'Kein lokales Modell verfügbar. Die Anfrage wurde nicht an einen Cloud-Anbieter weitergeleitet.' } };
  }
}
