import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { planManifestWithAI } from '../fullstack/ai-planner.mjs';
import { runFullstackBuild } from '../fullstack/engine.mjs';

const REQUEST = 'Baue eine Verwaltung für seltene Leihgeräte und Rückgaben.';
const SPEC = {
  name: 'Leihgeräte-Verwaltung',
  entities: [{
    key: 'equipment', label: 'Leihgerät',
    fields: [
      { name: 'name', type: 'string', required: true, max: 120 },
      { name: 'condition', type: 'enum', values: ['good', 'repair'], default: 'good' },
    ],
  }],
};
const fakeGenerate = async () => ({ content: JSON.stringify(SPEC) });

 test('KI-Plan wird validiert, erhält feste Rollen/Rechte und baut unbekannte Domäne verifiziert', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fs-ai-'));
  const aiPlanner = (request, options) => planManifestWithAI(request, { ...options, generate: fakeGenerate });
  const result = await runFullstackBuild({ request: REQUEST, outDir: join(dir, 'app'), aiPlan: true, aiPlanner, commit: false });
  assert.equal(result.ok, true, JSON.stringify(result.failure || {}).slice(0, 500));
  assert.equal(result.planningMode, 'ai');
  assert.equal(result.verification.testsFailed, 0);
  const blueprint = JSON.parse(readFileSync(join(result.root, 'project_manifest.json'), 'utf8'));
  assert.deepEqual(blueprint.roles, ['Admin', 'Manager', 'User']);
  assert.deepEqual(blueprint.entities.map(entity => entity.model), ['Equipment']);
  assert.equal(blueprint.entities[0].table, 'equipments');
  const routes = blueprint.routes.filter(route => route.entity === 'Equipment');
  assert.deepEqual(routes.find(route => route.action === 'create').roles, ['Manager', 'Admin']);
  assert.deepEqual(routes.find(route => route.action === 'delete').roles, ['Admin']);
  assert.equal(routes.find(route => route.action === 'list').access, 'authenticated');
});

test('KI-Plan lehnt ungültige und nicht erlaubte Felder fail-closed ab', async () => {
  await assert.rejects(
    planManifestWithAI(REQUEST, { generate: async () => ({ content: JSON.stringify({ ...SPEC, entities: [{ ...SPEC.entities[0], fields: [{ name: 'password', type: 'string' }] }] }) }) }),
    error => error.code === 'FULLSTACK_AI_SPEC_INVALID',
  );
  await assert.rejects(
    planManifestWithAI(REQUEST, { generate: async () => ({ content: JSON.stringify({ ...SPEC, roles: ['Owner'] }) }) }),
    error => error.code === 'FULLSTACK_AI_SPEC_INVALID',
  );
  await assert.rejects(
    planManifestWithAI(REQUEST, { generate: async () => ({ content: JSON.stringify({ ...SPEC, entities: [{ ...SPEC.entities[0], route: '/api/pwn' }] }) }) }),
    error => error.code === 'FULLSTACK_AI_SPEC_INVALID',
  );
});

test('Pluralisierung und Tabellenpfade bleiben stabil', async () => {
  const result = await planManifestWithAI(REQUEST, {
    generate: async () => ({ content: JSON.stringify({ entities: [
      { key: 'category', label: 'Kategorie', fields: [{ name: 'name', type: 'string' }] },
      { key: 'status', label: 'Status', fields: [{ name: 'label', type: 'string' }] },
    ] }) }),
  });
  assert.deepEqual(result.entities.map(entity => entity.table), ['categories', 'statuses']);
  assert.equal(result.routes.some(route => route.path === '/api/categories'), true);
});
