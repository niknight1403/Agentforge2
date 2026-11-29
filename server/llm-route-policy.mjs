const PROVIDERS = Object.freeze({
  groq: { hosts: ['api.groq.com'], keyEnvs: ['GROQ_API_KEY'] },
  cerebras: { hosts: ['api.cerebras.ai'], keyEnvs: ['CEREBRAS_API_KEY'] },
  gemini: { hosts: ['generativelanguage.googleapis.com'], keyEnvs: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'] },
  'gemini-openai': { hosts: ['generativelanguage.googleapis.com'], keyEnvs: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'] },
  mistral: { hosts: ['api.mistral.ai'], keyEnvs: ['MISTRAL_API_KEY'] },
  openrouter: { hosts: ['openrouter.ai'], keyEnvs: ['OPENROUTER_API_KEY'] },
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

const ROUTE_PROVIDER_PRESETS = Object.freeze([
  { provider: 'groq', label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY' },
  { provider: 'cerebras', label: 'Cerebras', baseUrl: 'https://api.cerebras.ai/v1', keyEnv: 'CEREBRAS_API_KEY' },
  { provider: 'gemini-openai', label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyEnv: 'GEMINI_API_KEY' },
  { provider: 'mistral', label: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', keyEnv: 'MISTRAL_API_KEY' },
  { provider: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyEnv: 'OPENROUTER_API_KEY' },
  { provider: 'huggingface', label: 'Hugging Face', baseUrl: 'https://router.huggingface.co/v1', keyEnv: 'HUGGINGFACE_API_KEY' },
  { provider: 'xai', label: 'xAI', baseUrl: 'https://api.x.ai/v1', keyEnv: 'XAI_API_KEY' },
  { provider: 'fal', label: 'Fal.ai', baseUrl: 'https://fal.run/openrouter/router/openai/v1', keyEnv: 'FAL_KEY' },
  { provider: 'sambanova', label: 'SambaNova', baseUrl: 'https://api.sambanova.ai/v1', keyEnv: 'SAMBANOVA_API_KEY' },
  { provider: 'nvidia', label: 'NVIDIA NIM', baseUrl: 'https://integrate.api.nvidia.com/v1', keyEnv: 'NVIDIA_API_KEY' },
  { provider: 'zhipu', label: 'Zhipu', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', keyEnv: 'ZHIPU_API_KEY' },
  { provider: 'chutes', label: 'Chutes', baseUrl: 'https://llm.chutes.ai/v1', keyEnv: 'CHUTES_API_KEY' },
  { provider: 'hyperbolic', label: 'Hyperbolic', baseUrl: 'https://api.hyperbolic.xyz/v1', keyEnv: 'HYPERBOLIC_API_KEY' },
  { provider: 'together', label: 'Together AI', baseUrl: 'https://api.together.xyz/v1', keyEnv: 'TOGETHER_API_KEY' },
  { provider: 'pollinations', label: 'Pollinations', baseUrl: 'https://text.pollinations.ai/openai', keyEnv: '' },
  { provider: 'ollama', label: 'Ollama (localhost)', baseUrl: 'http://127.0.0.1:11434/v1', keyEnv: '' },
  { provider: 'lmstudio', label: 'LM Studio (localhost)', baseUrl: 'http://127.0.0.1:1234/v1', keyEnv: '' },
]);

export function listLlmRouteProviderPresets() {
  return ROUTE_PROVIDER_PRESETS.map((preset) => ({ ...preset }));
}

export function validateLlmRouteInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'ROUTE_INPUT_INVALID' };
  }
  if (typeof input.provider !== 'string') return { ok: false, error: 'PROVIDER_NOT_ALLOWED' };
  const provider = input.provider.trim().toLowerCase();
  const policy = PROVIDERS[provider];
  if (!policy) return { ok: false, error: 'PROVIDER_NOT_ALLOWED' };

  if (typeof input.baseUrl !== 'string') return { ok: false, error: 'ENDPOINT_INVALID' };
  const raw = input.baseUrl.trim();
  if (!raw || raw.length > 2048) return { ok: false, error: 'ENDPOINT_INVALID' };
  let url;
  try { url = new URL(raw); } catch { return { ok: false, error: 'ENDPOINT_INVALID' }; }
  if (url.username || url.password || url.search || url.hash) return { ok: false, error: 'ENDPOINT_INVALID' };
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

  if (input.keyEnv != null && typeof input.keyEnv !== 'string') return { ok: false, error: 'KEY_ENV_NOT_ALLOWED' };
  const keyEnv = (input.keyEnv || '').trim();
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
