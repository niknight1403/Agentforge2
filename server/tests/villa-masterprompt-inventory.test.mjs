import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const readJson = path => JSON.parse(read(path));
const required = [
  '## 1. Mission & Systemziel',
  '## 2. Verbindliche Architektur & Tech-Stack',
  '## 3. Kernfunktionen & Domain-Logik',
  '## 4. Sicherheits-, Fehler- & LLM-Routing-Regeln',
  '## 5. Autonomer Ausführungsplan (Phasen 1–6)',
  '## 6. Definition of Done (Technische Abnahmekriterien)',
];

function assertPrompt(name, prompt) {
  assert.equal(typeof prompt, 'string', name);
  const lines = prompt.replace(/\r\n/g, '\n').split('\n');
  const positions = required.map(title => lines.indexOf(title));
  for (let i = 0; i < required.length; i++) {
    assert.ok(positions[i] >= 0, `${name}: missing ${required[i]}`);
    assert.equal(lines.lastIndexOf(required[i]), positions[i], `${name}: duplicate ${required[i]}`);
    const next = positions[i + 1] ?? lines.length;
    assert.ok(next > positions[i] && lines.slice(positions[i] + 1, next).join('\n').trim().length >= 35,
      `${name}: empty or out-of-order ${required[i]}`);
  }
}

test('all tracked operations Villa payloads retain their public fields and six mission sections', () => {
  const operationPaths = readdirSync(new URL('ops/', root)).filter(name => name.endsWith('-villa.json')).sort();
  assert.ok(operationPaths.includes('agi-villa.json') && operationPaths.includes('cybersarah-villa.json'));
  for (const name of operationPaths) {
    const villa = readJson('ops/' + name);
    assert.deepEqual(Object.keys(villa).sort(), ['agentCount', 'idea', 'mode', 'name'], name);
    assertPrompt(villa.name, villa.idea);
  }
});

test('all factory seed agents preserve their schema and carry individual complete missions', () => {
  const { agents } = readJson('hub-snapshot/factory-seed.json');
  assert.ok(agents.length >= 3);
  assert.equal(new Set(agents.map(agent => agent.mission)).size, agents.length);
  for (const agent of agents) {
    assert.deepEqual(Object.keys(agent).sort(), ['autonomy', 'idea', 'mission', 'name', 'tasks']);
    assert.ok(Array.isArray(agent.tasks) && agent.tasks.length > 0);
    assertPrompt(agent.name, agent.mission);
  }
});

test('Free Route Hunter bootstrap embeds the six-part masterprompt', () => {
  // Extract literal strings; never execute the workflow or contact the Hub.
  const source = read('.github/workflows/free-route-villa-create.yml');
  const literalLines = source.slice(source.indexOf('IDEA ='), source.indexOf('con = sqlite3.connect'))
    .split('\n').map(line => line.match(/^\s*("(?:[^"\\]|\\.)*")\s*(?:% SRC)?,\s*$/)?.[1]).filter(Boolean);
  assertPrompt('Free Route Hunter', literalLines.map(line => JSON.parse(line)).join('\n'));
});

test('current prompt documents meet the same six-section and storage-length contract', async () => {
  const { parseVillaMasterprompt, VILLA_MASTERPROMPT_MAX_LENGTH } = await import('../villa-masterprompt-contract.mjs');
  const current = [
    'deepagent-product-first-v1.md',
    'nexussphere-production-completion.md',
    'nexussphere-villa38-engineering-v3.md',
    'villa-3-revenue-engine-v3.md',
    'auto-monetize-suite.md',
    'ai-music-forge.md',
  ];
  for (const name of current) {
    const prompt = read('villa-prompts/' + name);
    assert.ok(prompt.length <= VILLA_MASTERPROMPT_MAX_LENGTH, `${name}: document must fit the mission prompt store`);
    assertPrompt(name, prompt);
    assert.ok(parseVillaMasterprompt(prompt), `${name}: runtime prompt parser rejected template`);
  }
});
