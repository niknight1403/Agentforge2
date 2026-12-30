const PROVIDERS = Object.freeze({
  groq: { hosts: ['api.groq.com'], keyEnvs: ['GROQ_API_KEY', 'GROQ_API_KEY_2', 'GROQ_API_KEY_3', 'GROQ_API_KEY_4', 'GROQ_API_KEY_5'] },
  cerebras: { hosts: ['api.cerebras.ai'], keyEnvs: ['CEREBRAS_API_KEY'] },
  gemini: { hosts: ['generativelanguage.googleapis.com'], keyEnvs: ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GEMINI_API_KEY_2', 'GEMINI_API_KEY_3'] },
  'gemini-openai': { hosts: ['generativelanguage.googleapis.com'], keyEnvs: ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GEMINI_API_KEY_2', 'GEMINI_API_KEY_3'] },
  mistral: { hosts: ['api.mistral.ai'], keyEnvs: ['MISTRAL_API_KEY'] },
  openrouter: { hosts: ['openrouter.ai'], keyEnvs: ['OPENROUTER_API_KEY'] },
  omniroute: { hosts: [], keyEnvs: ['OMNIROUTE_API_KEY'] },
  huggingface: { hosts: ['router.huggingface.co'], keyEnvs: ['HF_TOKEN', 'HUGGINGFACE_API_KEY'] },
  xai: { hosts: ['api.x.ai'], keyEnvs: ['XAI_API_KEY'] },
  fal: { hosts: ['fal.run'], keyEnvs: ['FAL_KEY'] },
  sambanova: { hosts: ['api.sambanova.ai'], keyEnvs: ['SAMBANOVA_API_KEY'] },
  nvidia: { hosts: ['integrate.api.nvidia.com'], keyEnvs: ['NVIDIA_API_KEY'] },
  zhipu: { hosts: ['open.bigmodel.cn'], keyEnvs: ['ZHIPU_API_KEY'] },
  chutes: { hosts: ['llm.chutes.ai'], keyEnvs: ['CHUTES_API_KEY'] },
  hyperbolic: { hosts: ['api.hyperbolic.xyz'], keyEnvs: ['HYPERBOLIC_API_KEY'] },
  together: { hosts: ['api.together.xyz'], keyEnvs: ['TOGETHER_API_KEY'] },
  modal: { hosts: [], keyEnvs: ['MODAL_API_KEY'] },
  ollama: { hosts: ['ollama.cybersarah-ki.com'], keyEnvs: ['OLLAMA_API_KEY'] },
  pollinations: { hosts: ['text.pollinations.ai'], keyEnvs: [] },
  lmstudio: { hosts: [], keyEnvs: [] }
});

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const FREE_GROQ_MODELS = new Set([
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b'
]);

function normalizedBase(raw) {
  try {
    const url = new URL(String(raw || ''));
    return url.origin + url.pathname.replace(/\/+$/, '');
  } catch { return ''; }
}

function isExactOmniRouteBase(raw, expected) {
  try {
    const url = new URL(String(raw || ''));
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.search && !url.hash &&
      ['/v1', '/v1/'].includes(url.pathname) && url.origin + '/v1' === expected;
  } catch { return false; }
}

/** The remote OmniRoute endpoint must be an explicitly configured HTTPS /v1 URL. */
export function omniRouteBaseUrl(env = process.env) {
  const raw = String(env.VF_OMNIROUTE_BASE_URL || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash ||
        !['/v1', '/v1/'].includes(url.pathname)) return '';
    return url.origin + '/v1';
  } catch { return ''; }
}

/** Only model IDs with an explicit API-key provider and renewable free tier pass. */
export function isAllowedOmniRouteFreeModel(model) {
  const id = String(model || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._:/-]{1,199}$/.test(id)) return false;
  const slash = id.indexOf('/');
  if (slash < 1 || slash === id.length - 1) return false;
  const provider = id.slice(0, slash);
  const modelId = id.slice(slash + 1);
  if (provider === 'openrouter') return modelId.endsWith(':free') && modelId.length > 5;
  if (provider === 'groq') return FREE_GROQ_MODELS.has(modelId);
  if (provider === 'gemini') return modelId === 'gemini-3.1-flash-lite';
  return false;
}

/** Exact IDs are operator-reviewed against OmniRoute /v1/models and this allowlist. */
export function omniRouteFreeModels(env = process.env) {
  return [...new Set(String(env.VF_OMNIROUTE_FREE_MODELS || '').split(',')
    .map(value => value.trim().toLowerCase())
    .filter(isAllowedOmniRouteFreeModel))].slice(0, 10);
}

export function isFreeOmniRouteRoute(route, env = process.env) {
  const baseUrl = omniRouteBaseUrl(env);
  const provider = String(route?.provider || '').toLowerCase();
  return !!baseUrl && ['omniroute', 'openai-compatible'].includes(provider) &&
    isExactOmniRouteBase(route?.base_url, baseUrl) && route?.key_env === 'OMNIROUTE_API_KEY' &&
    omniRouteFreeModels(env).includes(String(route?.model || '').trim().toLowerCase());
}

export function validateLlmRouteInput(input = {}, env = process.env) {
  let provider = String(input.provider || '').trim().toLowerCase();
  if (provider !== 'openai-compatible' && !Object.hasOwn(PROVIDERS, provider)) return { ok: false, error: 'PROVIDER_NOT_ALLOWED' };

  const raw = String(input.baseUrl || '').trim();
  if (!raw || raw.length > 2048) return { ok: false, error: 'ENDPOINT_INVALID' };
  let url;
  try { url = new URL(raw); } catch { return { ok: false, error: 'ENDPOINT_INVALID' }; }
  if (url.username || url.password || url.search || url.hash) return { ok: false, error: 'ENDPOINT_INVALID' };

  // Generic routes may resolve only to a canonical provider or the configured OmniRoute gateway.
  if (provider === 'openai-compatible') {
    const host = url.hostname.toLowerCase();
    if (omniRouteBaseUrl(env) && normalizedBase(url.toString()) === omniRouteBaseUrl(env)) provider = 'omniroute';
    else if (host === 'api.groq.com') provider = 'groq';
    else if (host === 'generativelanguage.googleapis.com') provider = 'gemini-openai';
    else return { ok: false, error: 'PROVIDER_NOT_ALLOWED' };
  }

  if (provider === 'omniroute') {
    const expected = omniRouteBaseUrl(env);
    if (!expected) return { ok: false, error: 'OMNIROUTE_BASE_URL_NOT_CONFIGURED' };
    if (normalizedBase(url.toString()) !== expected) return { ok: false, error: 'OMNIROUTE_ENDPOINT_MISMATCH' };
    const keyEnv = String(input.keyEnv || '').trim();
    if (keyEnv !== 'OMNIROUTE_API_KEY') return { ok: false, error: 'OMNIROUTE_KEY_ENV_REQUIRED' };
    const model = String(input.model || '').trim().toLowerCase();
    if (!isAllowedOmniRouteFreeModel(model) || !omniRouteFreeModels(env).includes(model)) {
      return { ok: false, error: 'OMNIROUTE_MODEL_NOT_ALLOWLISTED_FREE_API_KEY' };
    }
    return { ok: true, provider, baseUrl: expected, keyEnv };
  }

  const policy = PROVIDERS[provider];
  // Modal endpoints remain categorically blocked until deployment ownership is independently approved.
  if (provider === 'modal') return { ok: false, error: 'CUSTOM_MODAL_ENDPOINT_REQUIRES_DEPLOYMENT_APPROVAL' };

  const host = url.hostname.toLowerCase();
  const local = ['ollama', 'lmstudio'].includes(provider) && LOOPBACK.has(host);
  if (!local && url.port) return { ok: false, error: 'ENDPOINT_PORT_NOT_ALLOWED' };
  if (local) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, error: 'ENDPOINT_NOT_ALLOWED' };
  } else {
    if (url.protocol !== 'https:' || !policy.hosts.includes(host)) return { ok: false, error: 'ENDPOINT_NOT_ALLOWED' };
  }

  const keyEnv = String(input.keyEnv || '').trim();
  if (keyEnv && !policy.keyEnvs.includes(keyEnv)) return { ok: false, error: 'KEY_ENV_NOT_ALLOWED' };
  if (provider === 'lmstudio' && keyEnv) return { ok: false, error: 'KEY_ENV_NOT_ALLOWED' };

  const path = url.pathname.replace(/\/+$/, '');
  const allowedPaths = {
    groq: ['/openai/v1', '/v1'], cerebras: ['/v1'], gemini: ['/v1beta/openai'],
    'gemini-openai': ['/v1beta/openai'], mistral: ['/v1'], openrouter: ['/api/v1'],
    huggingface: ['/v1'], xai: ['/v1'], fal: ['/openrouter/router/openai/v1'],
    sambanova: ['/v1'], nvidia: ['/v1'], zhipu: ['/api/paas/v4'],
    chutes: ['/v1'], hyperbolic: ['/v1'], together: ['/v1'],
    ollama: ['/v1'], pollinations: ['/openai'], lmstudio: ['/v1']
  };
  if (provider !== 'modal' && !(allowedPaths[provider] || []).includes(path)) return { ok: false, error: 'ENDPOINT_PATH_NOT_ALLOWED' };
  return { ok: true, provider, baseUrl: url.toString().replace(/\/$/, ''), keyEnv };
}
