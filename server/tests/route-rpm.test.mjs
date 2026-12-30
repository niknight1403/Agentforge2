import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { routeRpm } from '../llm.mjs';

test('RPM budgets are selected by provider identity, not display name', () => {
  const keys = ['VF_RPM_GROQ', 'VF_RPM_XAI', 'VF_RPM_GEMINI', 'VF_RPM_DEFAULT'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    process.env.VF_RPM_GROQ = '17';
    process.env.VF_RPM_XAI = '4';
    process.env.VF_RPM_GEMINI = '7';
    process.env.VF_RPM_DEFAULT = '31';
    assert.equal(routeRpm({ name: 'My renamed endpoint', provider: 'openai-compatible', base_url: 'https://api.groq.com/openai/v1' }), 17);
    assert.equal(routeRpm({ name: 'Custom xAI alias', provider: 'xai', base_url: 'https://api.x.ai/v1' }), 4);
    assert.equal(routeRpm({ name: 'Gemini proxy name', provider: 'gemini-openai', base_url: 'https://generativelanguage.googleapis.com/v1beta/openai' }), 7);
    assert.equal(routeRpm({ name: 'Unclassified route', provider: 'openai-compatible', base_url: 'https://example.com/v1' }), 31);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test('additional provider RPM overrides are bounded and do not enable paid routes', async () => {
 const {routeProvider,isFreeRoute}=await import('../llm-config.mjs');
 const route={provider:'openai-compatible',base_url:'https://api.sambanova.ai/v1',model:'test'};
 const previous=process.env.VF_RPM_SAMBANOVA;
 try {
  assert.equal(routeProvider(route),'sambanova');
  assert.equal(isFreeRoute(route),false);
  process.env.VF_RPM_SAMBANOVA='900';
  assert.equal(routeRpm(route),600);
  process.env.VF_RPM_SAMBANOVA='0';
  assert.equal(routeRpm(route),6);
 } finally {if(previous===undefined)delete process.env.VF_RPM_SAMBANOVA;else process.env.VF_RPM_SAMBANOVA=previous;}
});

test('Kontingent-Schluessel: modellweite Anbieter trennen Modelle, kontoweite teilen einen Topf', async () => {
  const { providerCircuitKey, providerRateLimitKey, routeLimitScope } = await import('../llm.mjs');
  const groq = (model) => ({ provider: 'groq', base_url: 'https://api.groq.com/openai/v1', model, key_env: 'GROQ_API_KEY' });
  assert.equal(routeLimitScope(groq('openai/gpt-oss-120b')), 'model');
  assert.notEqual(providerCircuitKey(groq('openai/gpt-oss-120b')), providerCircuitKey(groq('openai/gpt-oss-20b')));
  const openrouter = (model) => ({ provider: 'openrouter', base_url: 'https://openrouter.ai/api/v1', model, key_env: 'OPENROUTER_API_KEY' });
  const openrouterFreeA = openrouter('prime-intellect/intellect-4:free');
  const openrouterFreeB = openrouter('recursive/flint-v1.1:free');
  assert.equal(routeLimitScope(openrouter('openrouter/free')), 'account');
  assert.notEqual(providerCircuitKey(openrouterFreeA), providerCircuitKey(openrouterFreeB),'A 429 for one allowlisted free model must not open another model circuit');
  assert.equal(providerRateLimitKey(openrouterFreeA), providerRateLimitKey(openrouterFreeB),'OpenRouter free RPM remains account-wide');
  assert.equal(providerCircuitKey(openrouter('not-allowlisted:free')),providerCircuitKey(openrouter('other-not-allowlisted:free')),'Unallowlisted aliases do not enter the circuit carve-out');
});
