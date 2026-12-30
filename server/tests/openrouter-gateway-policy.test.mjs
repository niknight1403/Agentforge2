import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OPENROUTER_BASE_URL, isOpenRouterFreeGatewayRoute, verifiedOpenRouterFreeModels } from '../llm-route-policy.mjs';
import { cascadeDefaults, routeAllowedByCostPolicy } from '../llm-config.mjs';
import { createCascade } from '../llm-cascade.mjs';

const approvedModel = 'prime-intellect/intellect-4:free';
const approvedRoute = {
  id: 901,
  name: `OpenRouter ${approvedModel}`,
  provider: 'openrouter',
  base_url: OPENROUTER_BASE_URL,
  model: approvedModel,
  key_env: 'OPENROUTER_API_KEY',
  enabled: 1,
  priority: 1
};

test('OpenRouter gateway allowlist contains only exact catalog-verified free model IDs', () => {
  const models = verifiedOpenRouterFreeModels();
  assert.equal(models.length, 12);
  assert.equal(new Set(models).size, models.length);
  assert.ok(models.every(model => model.endsWith(':free')));
  assert.equal(isOpenRouterFreeGatewayRoute(approvedRoute), true);
  for (const candidate of [
    { ...approvedRoute, model: approvedModel.toUpperCase() },
    { ...approvedRoute, model: `${approvedModel} ` },
    { ...approvedRoute, model: ` ${approvedModel}` },
    { ...approvedRoute, model: 'openrouter/free' },
    { ...approvedRoute, model: 'not-listed/model:free' },
    { ...approvedRoute, model: 'anthropic/claude' },
    { ...approvedRoute, base_url: 'https://other.example/api/v1' },
    { ...approvedRoute, base_url: `${OPENROUTER_BASE_URL}?x=1` },
    { ...approvedRoute, base_url: 'http://openrouter.ai/api/v1' },
    { ...approvedRoute, key_env: 'GROQ_API_KEY' },
    { ...approvedRoute, provider: 'omniroute' }
  ]) assert.equal(isOpenRouterFreeGatewayRoute(candidate), false);
});

test('OpenRouter-only policy denies every route outside the exact gateway allowlist even with free-only disabled', () => {
  const env = { VF_OPENROUTER_ONLY: '1', VF_LLM_FREE_ONLY: '0' };
  const otherFree = { ...approvedRoute, model: 'made-up/model:free' };
  const alias = { ...approvedRoute, model: 'openrouter/free' };
  const paid = { ...approvedRoute, model: 'anthropic/claude' };
  const groq = { provider: 'groq', base_url: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', key_env: 'GROQ_API_KEY' };
  const local = { provider: 'ollama', base_url: 'http://127.0.0.1:11434/v1', model: 'auto', key_env: '' };
  const hunter = { provider: 'free-route-hunter', base_url: 'https://router.example/v1', model: 'auto', key_env: '' };
  assert.equal(routeAllowedByCostPolicy(approvedRoute, { freeOnlyMode: false, env }), true);
  for (const route of [otherFree, alias, paid, groq, local, hunter]) {
    assert.equal(routeAllowedByCostPolicy(route, { freeOnlyMode: false, env }), false, route.provider + '/' + route.model);
  }
  const routes = cascadeDefaults(env);
  assert.deepEqual(routes.map(route => route.model), verifiedOpenRouterFreeModels());
  assert.ok(routes.every(route => route.provider === 'openrouter' && route.base_url === OPENROUTER_BASE_URL && route.key_env === 'OPENROUTER_API_KEY'));
});

test('Runtime cascade remains OpenRouter-only even when paid fallback is requested', async () => {
  const oldOnly = process.env.VF_OPENROUTER_ONLY;
  const oldFree = process.env.VF_LLM_FREE_ONLY;
  process.env.VF_OPENROUTER_ONLY = '1';
  process.env.VF_LLM_FREE_ONLY = '0';
  const calls = [];
  try {
    const run = createCascade({
      routes: () => [
        { ...approvedRoute, id: 902, model: 'not-listed/model:free' },
        { ...approvedRoute, id: 903, model: 'anthropic/claude' },
        { ...approvedRoute, id: 904, provider: 'groq', base_url: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', key_env: 'GROQ_API_KEY' },
        { ...approvedRoute, id: 905 }
      ],
      key: () => 'fixture-only',
      freeOnly: () => false,
      call: async route => { calls.push(route.model); return { content: 'free route verified' }; }
    });
    const out = await run([], { allowPaidFallback: true });
    assert.equal(out.content, 'free route verified');
    assert.deepEqual(calls, [approvedModel]);
  } finally {
    if (oldOnly == null) delete process.env.VF_OPENROUTER_ONLY; else process.env.VF_OPENROUTER_ONLY = oldOnly;
    if (oldFree == null) delete process.env.VF_LLM_FREE_ONLY; else process.env.VF_LLM_FREE_ONLY = oldFree;
  }
});
