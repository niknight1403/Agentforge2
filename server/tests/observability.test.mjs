import './_env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { db } = await import('../db.mjs');
const {
  initObservabilityStore,
  tokenBudgetStatus,
  recordLlmUsage,
  recordHttpRequest,
  httpMetrics,
} = await import('../observability.mjs');

// dollarsPer1k()/tokenCap()/costCap() lesen process.env bei jedem Aufruf.
const RATE = '0.50'; // VF_LLM_ESTIMATED_COST_PER_1K_USD
const COST_CAP = '100'; // gross, damit Token-Tests nicht am Kosten-Cap scheitern
const TOKEN_BUDGET = '1000000';

function setBudget({ token = TOKEN_BUDGET, cost = COST_CAP, rate = RATE } = {}) {
  process.env.VF_GLOBAL_DAILY_TOKEN_BUDGET = String(token);
  process.env.VF_GLOBAL_DAILY_COST_USD = String(cost);
  process.env.VF_LLM_ESTIMATED_COST_PER_1K_USD = String(rate);
}

function resetUsage() {
  initObservabilityStore();
  db.exec('DELETE FROM llm_usage');
}

function usageRows() {
  // node:sqlite liefert Null-Prototyp-Objekte -> in plain Objects kopieren,
  // sonst schlaegt deepStrictEqual an der Prototyp-Pruefung fehl.
  return db
    .prepare('SELECT tokens, estimated_cost_usd AS cost FROM llm_usage ORDER BY id')
    .all()
    .map((r) => ({ tokens: r.tokens, cost: r.cost }));
}

test('initObservabilityStore is idempotent and preserves existing rows', () => {
  setBudget();
  resetUsage();
  initObservabilityStore();
  initObservabilityStore();

  recordLlmUsage({ tokens: 100, provider: 'paid', model: 'gpt', latencyMs: 5, isFree: false });
  const before = usageRows();
  assert.equal(before.length, 1);

  // Wiederholtes Initialisieren darf weder fehlschlagen noch Daten loeschen.
  initObservabilityStore();
  initObservabilityStore();
  assert.deepEqual(usageRows(), before);
  assert.equal(tokenBudgetStatus().tokens, 100);
});


test('recordLlmUsage: free usage costs 0 USD and does not consume the token budget', () => {
  setBudget();
  resetUsage();

  const status = recordLlmUsage({
    tokens: 5000,
    provider: 'free',
    model: 'local',
    latencyMs: 10,
    isFree: true,
  });

  // Persistiert mit 0 Kosten; tokenBudgetStatus summiert nur
  // estimated_cost_usd > 0 -> freie Nutzung loest keinen Kill-Switch aus.
  assert.deepEqual(usageRows(), [{ tokens: 5000, cost: 0 }]);
  assert.equal(status.costUsd, 0);
  assert.equal(status.tokens, 0);
  assert.equal(status.tokenRemaining, 1_000_000);
  assert.equal(status.costRemainingUsd, 100);
  assert.equal(status.tokenAllowed, true);
  assert.equal(status.paidRoutesAllowed, true);
  assert.equal(status.killSwitch, false);
});

test('recordLlmUsage: paid usage costs tokens * VF_LLM_ESTIMATED_COST_PER_1K_USD / 1000', () => {
  setBudget();
  resetUsage();

  // 2000 * 0.50 / 1000 = 1.00 USD
  let status = recordLlmUsage({
    tokens: 2000,
    provider: 'paid',
    model: 'gpt',
    latencyMs: 12,
    isFree: false,
  });
  assert.deepEqual(usageRows(), [{ tokens: 2000, cost: 1 }]);
  assert.equal(status.tokens, 2000);
  assert.equal(status.costUsd, 1);
  assert.equal(status.tokenLimit, 1_000_000);
  assert.equal(status.costLimitUsd, 100);
  assert.equal(status.tokenRemaining, 1_000_000 - 2000);
  assert.equal(status.costRemainingUsd, 99);
  assert.equal(status.killSwitch, false);
  assert.equal(status.paidRoutesAllowed, true);

  // Summierung ueber mehrere Buchungen: +1000 Token = +0.50 USD.
  status = recordLlmUsage({
    tokens: 1000,
    provider: 'paid',
    model: 'gpt',
    latencyMs: 8,
    isFree: false,
  });
  assert.equal(status.tokens, 3000);
  assert.equal(status.costUsd, 1.5);
  assert.equal(status.tokenRemaining, 1_000_000 - 3000);
  assert.equal(status.costRemainingUsd, 98.5);

  // Freie Nutzung dazwischen veraendert weder Token- noch Kostensumme.
  recordLlmUsage({ tokens: 9999, provider: 'free', model: 'local', latencyMs: 1, isFree: true });
  status = tokenBudgetStatus();
  assert.equal(status.tokens, 3000);
  assert.equal(status.costUsd, 1.5);
});

test('tokenBudgetStatus: killSwitch, remaining and resetsAt when VF_GLOBAL_DAILY_TOKEN_BUDGET is exceeded', () => {
  setBudget({ token: 100 });
  resetUsage();

  // Unter dem Limit: noch erlaubt, Rest exakt berechnet.
  let status = recordLlmUsage({
    tokens: 60,
    provider: 'paid',
    model: 'gpt',
    latencyMs: 5,
    isFree: false,
  });
  assert.equal(status.tokens, 60);
  assert.equal(status.tokenLimit, 100);
  assert.equal(status.tokenRemaining, 40);
  assert.equal(status.tokenAllowed, true);
  assert.equal(status.paidRoutesAllowed, true);
  assert.equal(status.killSwitch, false);

  // resetsAt ist der naechste UTC-Tagesanfang (heute 00:00 UTC + 24h).
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  assert.equal(status.resetsAt, dayStart.getTime() + 86_400_000);
  assert.ok(status.resetsAt > Date.now());

  // Ueberschreiten (60 + 50 = 110 >= 100): Kill-Switch an.
  status = recordLlmUsage({
    tokens: 50,
    provider: 'paid',
    model: 'gpt',
    latencyMs: 5,
    isFree: false,
  });
  assert.equal(status.tokens, 110);
  assert.equal(status.tokenRemaining, 0);
  assert.equal(status.tokenAllowed, false);
  assert.equal(status.paidRoutesAllowed, false);
  assert.equal(status.killSwitch, true);
});

test('httpMetrics: empty state is zero', () => {
  // Laeuft vor dem Metrik-Test (Top-Level-Tests laufen sequenziell; kein
  // anderer Test in dieser Datei ruft recordHttpRequest auf).
  assert.deepEqual(httpMetrics(), {
    requests24h: 0,
    errors24h: 0,
    avgLatencyMs: 0,
    p50LatencyMs: 0,
    p95LatencyMs: 0,
    sampledInMemory: true,
  });
});

test('recordHttpRequest normalises paths and httpMetrics aggregates deterministic values', () => {
  /* Pfadnormalisierung: recordHttpRequest ersetzt numerische Segmente durch
     ':id' ('/api/villas/123/x' -> '/api/villas/:id/x') und entfernt den
     Query-String. Der normalisierte Pfad ist intern (requests-Array) und
     wird von httpMetrics() nicht exportiert; der Test uebt die
     Normalisierung daher mit genau den betroffenen Pfaden aus und prueft
     das beobachtbare Verhalten: jeder Aufruf zaehlt genau einmal. */
  recordHttpRequest('GET', '/api/villas/123/x?foo=bar&limit=5', 200, 10);
  recordHttpRequest('GET', '/api/villas/456/tasks?limit=5', 200, 20);
  recordHttpRequest('POST', '/api/villas/789/tasks', 500, 30);
  recordHttpRequest('GET', '/api/villas/42', 200, 40);
  recordHttpRequest('GET', '/api/villas/999/x?debug=1', 503, 100);

  const metrics = httpMetrics();
  // ms = [10, 20, 30, 40, 100]; Status >= 500: 500 und 503.
  assert.equal(metrics.requests24h, 5);
  assert.equal(metrics.errors24h, 2);
  assert.equal(metrics.avgLatencyMs, 40); // 200 / 5
  assert.equal(metrics.p50LatencyMs, 30); // ceil(0.5*5)-1 -> Index 2
  assert.equal(metrics.p95LatencyMs, 100); // ceil(0.95*5)-1 -> Index 4
  assert.equal(metrics.sampledInMemory, true);
});
