import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  isAllowedOmniRouteFreeModel,
  isFreeOmniRouteRoute,
  omniRouteBaseUrl,
  omniRouteFreeModels,
  validateLlmRouteInput
} from '../llm-route-policy.mjs';
import { cascadeDefaults, routeAllowedByCostPolicy } from '../llm-config.mjs';
import { createCascade } from '../llm-cascade.mjs';

const base = 'https://omniroute.example/v1';
const env = {
  VF_OMNIROUTE_BASE_URL: base,
  VF_OMNIROUTE_FREE_MODELS: 'openrouter/openai/gpt-oss-20b:free,groq/openai/gpt-oss-120b,gemini/gemini-3.1-flash-lite,anthropic/claude-4,auto'
};
const route = {
  id: 700,
  name: 'Cascade: OmniRoute openrouter/openai/gpt-oss-20b:free',
  provider: 'omniroute',
  base_url: base,
  model: 'openrouter/openai/gpt-oss-20b:free',
  key_env: 'OMNIROUTE_API_KEY',
  enabled: 1,
  priority: 2
};

test('OmniRoute accepts only explicitly allowlisted API-key free models on its configured HTTPS /v1 endpoint', () => {
  assert.equal(omniRouteBaseUrl(env), base);
  assert.deepEqual(omniRouteFreeModels(env), [
    'openrouter/openai/gpt-oss-20b:free',
    'groq/openai/gpt-oss-120b',
    'gemini/gemini-3.1-flash-lite'
  ]);
  assert.equal(isAllowedOmniRouteFreeModel('openrouter/openai/gpt-oss-20b:free'), true);
  assert.equal(isAllowedOmniRouteFreeModel('openrouter/openai/gpt-oss-20b'), false);
  assert.equal(isAllowedOmniRouteFreeModel('anthropic/claude-4'), false);
  assert.equal(isAllowedOmniRouteFreeModel('auto'), false);
  assert.equal(isFreeOmniRouteRoute(route, env), true);
  assert.equal(isFreeOmniRouteRoute({ ...route, base_url: `${base}?token=ignored` }, env), false);
  assert.deepEqual(validateLlmRouteInput({
    provider: route.provider, baseUrl: route.base_url, model: route.model, keyEnv: route.key_env
  }, env), { ok: true, provider: 'omniroute', baseUrl: base, keyEnv: 'OMNIROUTE_API_KEY' });
  assert.equal(validateLlmRouteInput({
    provider: 'openai-compatible', baseUrl: base, model: route.model, keyEnv: route.key_env
  }, env).provider, 'omniroute');
});

test('OmniRoute rejects unconfigured, mismatched, keyless, paid and OAuth/cookie-style routes', () => {
  assert.equal(omniRouteBaseUrl({ VF_OMNIROUTE_BASE_URL: 'http://omniroute.example/v1' }), '');
  assert.equal(validateLlmRouteInput({
    provider: 'omniroute', baseUrl: 'https://other.example/v1', model: route.model, keyEnv: route.key_env
  }, env).error, 'OMNIROUTE_ENDPOINT_MISMATCH');
  assert.equal(validateLlmRouteInput({
    provider: 'omniroute', baseUrl: base, model: route.model, keyEnv: ''
  }, env).error, 'OMNIROUTE_KEY_ENV_REQUIRED');
  for (const model of ['anthropic/claude-4', 'openrouter/openai/gpt-oss-20b', 'auto', 'local']) {
    assert.equal(validateLlmRouteInput({
      provider: 'omniroute', baseUrl: base, model, keyEnv: 'OMNIROUTE_API_KEY'
    }, env).ok, false, model);
  }
  assert.equal(isFreeOmniRouteRoute({ ...route, model: 'anthropic/claude-4' }, env), false);
});

test('Admin route activation forwards the stored model into the OmniRoute allowlist validator', () => {
  const source = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.ok(source.includes('validateLlmRouteInput({ provider: existingRoute.provider, baseUrl: existingRoute.base_url, model: existingRoute.model, keyEnv: existingRoute.key_env })'));
  assert.equal(validateLlmRouteInput({
    provider: route.provider, baseUrl: route.base_url, model: route.model, keyEnv: route.key_env
  }, env).ok, true);
});

test('configured OmniRoute defaults include only safe model IDs from /v1/models allowlist', () => {
  const routes = cascadeDefaults(env).filter(item => item.provider === 'omniroute');
  assert.deepEqual(routes.map(item => item.model), omniRouteFreeModels(env));
  assert.ok(routes.every(item => item.base_url === base && item.key_env === 'OMNIROUTE_API_KEY'));
});

test('OmniRoute-only policy excludes direct, local, paid and central-router routes even if free-only is disabled', () => {
  const strictEnv = { ...env, VF_OMNIROUTE_ONLY: '1', VF_LLM_FREE_ONLY: '0' };
  const directGroq = { provider: 'groq', base_url: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', key_env: 'GROQ_API_KEY' };
  const directGemini = { provider: 'gemini', base_url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.1-flash-lite', key_env: 'GEMINI_API_KEY' };
  const local = { provider: 'ollama', base_url: 'http://127.0.0.1:11434/v1', model: 'auto', key_env: '' };
  const paid = { provider: 'openrouter', base_url: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-4', key_env: 'OPENROUTER_API_KEY' };
  const central = { id: -1, provider: 'free-route-hunter', base_url: 'https://router.example/v1', model: 'auto', key_env: '' };
  assert.equal(routeAllowedByCostPolicy(route, { freeOnlyMode: false, env: strictEnv }), true);
  for (const candidate of [directGroq, directGemini, local, paid, central]) {
    assert.equal(routeAllowedByCostPolicy(candidate, { freeOnlyMode: false, env: strictEnv }), false, candidate.provider);
  }
});

test('runtime cascade fails closed to OmniRoute-only routes, even with paid fallback enabled', async () => {
  const keys = ['VF_OMNIROUTE_BASE_URL', 'VF_OMNIROUTE_FREE_MODELS', 'VF_OMNIROUTE_ONLY', 'VF_LLM_FREE_ONLY'];
  const previous = new Map(keys.map(key => [key, process.env[key]]));
  Object.assign(process.env, {
    VF_OMNIROUTE_BASE_URL: base,
    VF_OMNIROUTE_FREE_MODELS: route.model,
    VF_OMNIROUTE_ONLY: '1',
    VF_LLM_FREE_ONLY: '0'
  });
  const directGroq = { id: 701, name: 'Groq', provider: 'groq', base_url: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', key_env: 'GROQ_API_KEY', enabled: 1, priority: 1 };
  const local = { id: 702, name: 'Ollama', provider: 'ollama', base_url: 'http://127.0.0.1:11434/v1', model: 'auto', key_env: '', enabled: 1, priority: 3 };
  const seen = [];
  try {
    const run = createCascade({
      routes: () => [directGroq, local, route],
      key: () => 'test-only-gateway-key',
      freeOnly: () => false,
      call: async candidate => { seen.push(candidate.provider); return { content: 'ok' }; }
    });
    const result = await run([], { allowPaidFallback: true });
    assert.equal(result.content, 'ok');
    assert.deepEqual(seen, ['omniroute']);
  } finally {
    for (const [key, value] of previous) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
