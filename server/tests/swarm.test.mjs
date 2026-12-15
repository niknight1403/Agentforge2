import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'swarm-'));
process.env.VF_DB = join(tmp, 'test.db');
process.env.VF_WORKSPACE = join(tmp, 'workspace');
const agents = await import('../agents.mjs');
const { db } = await import('../db.mjs');
agents._setPlanningChat(async () => ({ content: JSON.stringify({ summary: 'Swarm test', tasks: [{ title: 'Bootstrap', description: 'Accept: ready', role: 'CODER' }] }) }));

test('swarm validates execution contracts and rejects invalid role or oversized plans', () => {
  assert.throws(() => agents.normalizeSwarmBlueprint([{ title: 'x', goal: 'y', acceptance: 'z', role: 'ROOT' }]), /nicht delegierbar/);
  assert.throws(() => agents.normalizeSwarmBlueprint(Array.from({ length: 21 }, (_, i) => ({ title: `t${i}`, goal: 'g', acceptance: 'a', role: 'CODER' }))), /1 bis 20/);
  assert.throws(() => agents.normalizeSwarmBlueprint([{ title: 'x', goal: 'y', role: 'CODER' }]), /Abnahmekriterium/);
});

test('swarm atomically creates role-bound agents and tasks within villa capacity', async () => {
  const villa = await agents.createVilla({ name: 'Swarm', idea: 'A verified app', agentCount: 2 });
  db.prepare('UPDATE villas SET max_agents=4 WHERE id=?').run(villa.villaId);
  const args = { tasks: [
    { title: 'API bauen', goal: 'Implementiere Endpoint und Speicher', role: 'CODER', acceptance: 'Integrationstest belegt HTTP 200 und Persistenz', constraints: 'Keine Secrets im Quelltext', priority: 1 },
    { title: 'API prüfen', goal: 'Teste Endpoint einschließlich Fehlerfall', role: 'TESTER', acceptance: 'Test schlägt bei ungültigem Input erwartungsgemäß fehl', priority: 2 }
  ] };
  const failed = await agents.runTool({ villaId: villa.villaId, agentId: villa.rootId }, 'swarm_dispatch', args);
  assert.match(String(failed), /zurückgerollt/);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM tasks WHERE villa_id=? AND title IN (?,?)').get(villa.villaId, 'API bauen', 'API prüfen').c, 0);
  db.prepare('UPDATE villas SET max_agents=6 WHERE id=?').run(villa.villaId);
  const out = await agents.runTool({ villaId: villa.villaId, agentId: villa.rootId }, 'swarm_dispatch', args);
  assert.match(String(out), /^\{/, String(out));
  const result = JSON.parse(out);
  assert.equal(result.dispatched, 2);
  const rows = db.prepare('SELECT t.title,t.description,t.agent_id,a.role FROM tasks t JOIN agents a ON a.id=t.agent_id WHERE t.villa_id=? AND t.title IN (?,?) ORDER BY t.priority').all(villa.villaId, 'API bauen', 'API prüfen');
  assert.deepEqual(rows.map(r => r.role), ['CODER', 'TESTER']);
  assert.ok(rows.every(r => r.description.includes('Akzeptanz:') && r.description.includes('Liefervertrag:')));
  assert.equal(new Set(rows.map(r => r.agent_id)).size, 2);
});


test('builder roles bind to real agents and bounded tasks with role-specific tools', async () => {
  const roles = ['AGENT_BUILDER','AUTOPILOT_BUILDER','TOOL_BUILDER','ROUTE_BUILDER','MULTI_OPTIMIZER'];
  const villa = await agents.createVilla({ name: 'Builder', idea: 'Build and verify a useful app', agentCount: 2 });
  const tasks = roles.map(role => ({ role, title: `${role} implementieren`, goal: 'Implementiere eine konkrete Projektfunktion', acceptance: 'Projektdateien und Tests belegen das Ergebnis' }));
  const result = JSON.parse(await agents.runTool({ villaId: villa.villaId, agentId: villa.rootId }, 'swarm_dispatch', { tasks }));
  assert.equal(result.dispatched, 5);
  const rows = db.prepare('SELECT a.role,a.system_prompt,t.description,t.status FROM tasks t JOIN agents a ON a.id=t.agent_id WHERE t.villa_id=? AND a.role IN (?,?,?,?,?)').all(villa.villaId, ...roles);
  assert.equal(rows.length, 5);
  for (const row of rows) {
    assert.ok(roles.includes(row.role));
    assert.match(row.system_prompt, /project_run/);
    assert.match(row.description, /Akzeptanz:/);
    assert.equal(row.status, 'PENDING');
  }
  assert.match(agents.buildSystemPrompt('ROUTE_BUILDER'), /Free-Only/);
  assert.match(agents.buildSystemPrompt('TOOL_BUILDER'), /Berechtigungs-/);
  for (const role of roles) assert.equal(agents.guessRole({title: 'Aufgabe', description: `Rolle: ${role}.`}), role);
  assert.equal(agents.guessRole({title:'Autopilot-Builder entwickeln',description:''}), 'AUTOPILOT_BUILDER');
});

test('twenty role-bound tasks dispatch atomically without bypassing villa capacity', async () => {
  const villa = await agents.createVilla({ name: 'Twenty agents', idea: 'Verified bounded swarm', agentCount: 2 });
  const roles = ['PLANNER','RESEARCHER','ARCHITECT','CODER','REVIEWER','TESTER','DOCUMENTER','CRITIC','INTEGRATOR','OPTIMIZER']; roles.push(...roles);
  const tasks = roles.map((role, i) => ({ role, title: 'Twenty swarm task ' + i, goal: 'Deliver a concrete artifact', acceptance: 'Provide a test result' }));
  assert.equal(agents.normalizeSwarmBlueprint(tasks).length, 20);
  const count = () => db.prepare("SELECT COUNT(*) c FROM tasks WHERE villa_id=? AND title LIKE 'Twenty swarm task %'").get(villa.villaId).c;
  const agentCount = () => db.prepare('SELECT COUNT(*) c FROM agents WHERE villa_id=?').get(villa.villaId).c;
  const before = agentCount();
  db.prepare('UPDATE villas SET max_agents=? WHERE id=?').run(before, villa.villaId);
  assert.match(String(await agents.runTool({ villaId: villa.villaId, agentId: villa.rootId }, 'swarm_dispatch', { tasks })), /zurückgerollt/);
  assert.equal(count(), 0);
  assert.equal(agentCount(), before);
  db.prepare('UPDATE villas SET max_agents=? WHERE id=?').run(before + 20, villa.villaId);
  const result = JSON.parse(await agents.runTool({ villaId: villa.villaId, agentId: villa.rootId }, 'swarm_dispatch', { tasks }));
  assert.equal(result.dispatched, 20);
  assert.equal(new Set(result.assignments.map(x => x.agentId)).size, 20);
  assert.deepEqual(result.assignments.map(x => x.role), roles);
  assert.equal(count(), 20);
  assert.ok(agentCount() <= before + 20);
});
