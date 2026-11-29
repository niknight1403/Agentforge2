import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listLlmRouteProviderPresets, validateLlmRouteInput } from '../llm-route-policy.mjs';

test('allows only canonical HTTPS provider endpoints and provider-specific key aliases', () => {
  assert.deepEqual(validateLlmRouteInput({
    provider: 'groq', baseUrl: 'https://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY'
  }), {
    ok: true, provider: 'groq', baseUrl: 'https://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY'
  });
  assert.equal(validateLlmRouteInput({
    provider: 'gemini-openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyEnv: 'GOOGLE_API_KEY'
  }).ok, true);
  assert.equal(validateLlmRouteInput({
    provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', keyEnv: ''
  }).ok, true);
});

test('provider presets use only endpoints accepted by the route policy', () => {
  const presets = listLlmRouteProviderPresets();
  assert.ok(presets.length > 0);
  assert.ok(presets.every((preset) => preset.provider !== 'modal'));
  for (const preset of presets) {
    const result = validateLlmRouteInput(preset);
    assert.equal(result.ok, true, `${preset.provider}: ${result.error}`);
    assert.equal(result.provider, preset.provider);
    assert.equal(result.baseUrl, preset.baseUrl);
    assert.equal(result.keyEnv, preset.keyEnv);
  }
});

test('rejects non-object route payloads without throwing', () => {
  for (const input of [null, [], 'groq', 4]) {
    assert.deepEqual(validateLlmRouteInput(input), { ok: false, error: 'ROUTE_INPUT_INVALID' });
  }
  assert.equal(validateLlmRouteInput({ provider: ['groq'], baseUrl: 'https://api.groq.com/v1', keyEnv: 'GROQ_API_KEY' }).ok, false);
  assert.equal(validateLlmRouteInput({ provider: 'groq', baseUrl: ['https://api.groq.com/v1'], keyEnv: 'GROQ_API_KEY' }).ok, false);
  assert.equal(validateLlmRouteInput({ provider: 'groq', baseUrl: 'https://api.groq.com/v1', keyEnv: 0 }).ok, false);
});

test('rejects attacker-controlled hosts, protocols, paths, credentials and secret aliases', () => {
  const invalid = [
    { provider: 'groq', baseUrl: 'https://attacker.example/openai/v1', keyEnv: 'GROQ_API_KEY' },
    { provider: 'groq', baseUrl: 'http://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY' },
    { provider: 'groq', baseUrl: 'https://api.groq.com.evil.example/openai/v1', keyEnv: 'GROQ_API_KEY' },
    { provider: 'groq', baseUrl: 'https://user:pass@api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY' },
    { provider: 'groq', baseUrl: 'https://api.groq.com/openai/v1?token=secret', keyEnv: 'GROQ_API_KEY' },
    { provider: 'groq', baseUrl: 'https://api.groq.com/v1', keyEnv: 'OPENAI_API_KEY' },
    { provider: 'openai-compatible', baseUrl: 'https://attacker.example/v1', keyEnv: 'OPENAI_API_KEY' },
    { provider: 'ollama', baseUrl: 'http://192.168.1.20:11434/v1', keyEnv: '' },
    { provider: 'lmstudio', baseUrl: 'http://127.0.0.1:1234/v1', keyEnv: 'ANY_SECRET' }
  ];
  for (const input of invalid) assert.equal(validateLlmRouteInput(input).ok, false, JSON.stringify(input));
});

test('rejects custom Modal endpoints until deployment ownership is independently approved', () => {
  assert.equal(validateLlmRouteInput({
    provider: 'modal', baseUrl: 'https://workspace--app.modal.run/v1', keyEnv: 'MODAL_API_KEY'
  }).error, 'CUSTOM_MODAL_ENDPOINT_REQUIRES_DEPLOYMENT_APPROVAL');
});

test('rejects nonstandard ports on public provider hosts', () => {
  assert.equal(validateLlmRouteInput({
    provider: 'groq', baseUrl: 'https://api.groq.com:8443/openai/v1', keyEnv: 'GROQ_API_KEY'
  }).error, 'ENDPOINT_PORT_NOT_ALLOWED');
});

test('allows the canonical xAI OpenAI-compatible endpoint with its own credential alias', () => {
  assert.deepEqual(validateLlmRouteInput({
    provider: 'xai', baseUrl: 'https://api.x.ai/v1', keyEnv: 'XAI_API_KEY'
  }), {
    ok: true, provider: 'xai', baseUrl: 'https://api.x.ai/v1', keyEnv: 'XAI_API_KEY'
  });
});

test('allows the canonical keyless Pollinations endpoint', () => {
  assert.deepEqual(validateLlmRouteInput({
    provider: 'pollinations', baseUrl: 'https://text.pollinations.ai/openai', keyEnv: ''
  }), {
    ok: true, provider: 'pollinations', baseUrl: 'https://text.pollinations.ai/openai', keyEnv: ''
  });
});
