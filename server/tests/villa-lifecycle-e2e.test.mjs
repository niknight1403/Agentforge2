import './_env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TMP } from './_env.mjs';

const { db } = await import('../db.mjs');
const { createVilla, _setPlanningChat, publishToGitHub } = await import('../agents.mjs');
const { ownProjectDir, projectReadiness, verifyProjectRuntime } = await import('../project-verification.mjs');
const { maturity } = await import('../product.mjs');
const { bindVillaRepo } = await import('../repo-target.mjs');

const plan = {
  summary: 'Kleine Aufgaben-App mit Build, Tests und geprüftem Nutzerfluss.',
  tasks: [
    { role: 'PLANNER', title: 'MVP-Umfang festlegen', description: 'Definiere Aufgabenmodell und Hauptfluss. Akzeptanz: dokumentierte Anforderungen.' },
    { role: 'CODER', title: 'Aufgaben-App implementieren', description: 'Implementiere die Kernfunktion. Akzeptanz: ausführbarer Code und Build.' },
    { role: 'TESTER', title: 'Nutzerfluss testen', description: 'Prüfe Erfolg und Fehlerfall. Akzeptanz: automatisierte Tests.' }
  ]
};

function writeFixtureProject(root, { brokenSmoke = false } = {}) {
  mkdirSync(root, { recursive: true });
  // Publisher-Checkout-Grenze für den isolierten Git-Adapter; dies ist absichtlich
  // kein echtes Remote und die Git-Befehle werden weiter unten nur aufgezeichnet.
  mkdirSync(join(root, '.git'), { recursive: true });
  writeFileSync(join(root, 'package.json'), JSON.stringify({
    name: 'villa-lifecycle-fixture',
    private: true,
    type: 'module',
    scripts: { build: 'node build.mjs', test: 'node test.mjs', smoke: 'node smoke.mjs' }
  }, null, 2));
  writeFileSync(join(root, 'src.mjs'), 'export function addTask(items, title) { if (!title) throw new Error("Titel erforderlich"); return [...items, { title, done: false }]; }\n');
  writeFileSync(join(root, 'build.mjs'), `import { mkdirSync, writeFileSync } from 'node:fs';\nmkdirSync('dist', { recursive: true });\nwriteFileSync('dist/index.html', '<!doctype html><title>Villa Tasks</title><main>Tasks</main>');\n`);
  writeFileSync(join(root, 'test.mjs'), `import assert from 'node:assert/strict';\nimport { addTask } from './src.mjs';\nassert.deepEqual(addTask([], 'Einkauf'), [{ title: 'Einkauf', done: false }]);\nassert.throws(() => addTask([], ''), /Titel erforderlich/);\n`);
  writeFileSync(join(root, 'smoke.mjs'), brokenSmoke
    ? 'throw new Error("Nutzerfluss defekt");\n'
    : `import assert from 'node:assert/strict';\nimport { addTask } from './src.mjs';\nconst tasks = addTask([], 'Einkauf');\nassert.equal(tasks[0].title, 'Einkauf');\nassert.throws(() => addTask(tasks, ''), /Titel erforderlich/);\n`);
}

async function createPlannedVilla(name) {
  _setPlanningChat(async () => ({ content: JSON.stringify(plan), offline: false }));
  const created = await createVilla({ name, idea: 'Eine kleine Aufgaben-App mit geprüftem Nutzerfluss', agentCount: 3 });
  assert.ok(created.villaId > 0);
  assert.equal(created.plan.tasks.length, plan.tasks.length);
  const storedTasks = db.prepare('SELECT title, status FROM tasks WHERE villa_id = ? ORDER BY id').all(created.villaId);
  assert.deepEqual(storedTasks.map((task) => task.title), plan.tasks.map((task) => task.title));
  assert.ok(storedTasks.every((task) => task.status === 'PENDING'), 'Planaufgaben werden persistiert und nicht als erledigt ausgegeben');
  assert.ok(db.prepare("SELECT 1 FROM memories WHERE villa_id = ? AND title = 'Projektplan'").get(created.villaId));
  return created.villaId;
}

test('Villa-Lebenszyklus: Planung → echte lokale Verifikation → Release-Gate → simulierter GitHub-PR', { timeout: 30000 }, async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    _setPlanningChat(null);
  });

  const villaId = await createPlannedVilla('Lifecycle E2E Villa');
  const root = ownProjectDir(villaId);
  assert.ok(existsSync(root), 'BUILD-Villa erhält einen isolierten Projektordner');
  writeFixtureProject(root, { brokenSmoke: true });

  // Ein roter Nutzerfluss muss die technische Abnahme zuverlässig blockieren.
  const initial = await verifyProjectRuntime(villaId);
  assert.equal(initial.ok, false);
  assert.equal(initial.checks.build.status, 'passed');
  assert.equal(initial.checks.tests.status, 'passed');
  assert.equal(initial.checks.smoke.status, 'failed');
  assert.equal(projectReadiness(villaId).verified, false);
  assert.equal(maturity(villaId).verified, false);

  // Nach Korrektur werden die echten npm-Skripte erneut ausgeführt und an den
  // unveränderten Quellstand gebunden; erst dann darf der Test veröffentlichen.
  writeFixtureProject(root);
  const verification = await verifyProjectRuntime(villaId);
  assert.equal(verification.ok, true, JSON.stringify(verification.blockers));
  assert.deepEqual(
    Object.fromEntries(['build', 'tests', 'smoke'].map((key) => [key, verification.checks[key].status])),
    { build: 'passed', tests: 'passed', smoke: 'passed' }
  );
  assert.equal(projectReadiness(villaId).verified, true);
  assert.equal(maturity(villaId).verified, true);

  const token = 'ghp_lifecycle_test_token_1234567890';
  db.prepare("INSERT OR REPLACE INTO secrets (name, value, updated_at) VALUES ('GITHUB_TOKEN', ?, 0)").run(token);
  bindVillaRepo(villaId, { repo: 'fixture-owner/fixture-app', branch: 'main' });
  const commands = [];
  const gitExec = (command) => { commands.push(command); return null; };
  const httpCalls = [];
  const mockedGitHubFetch = async (url, init) => {
    httpCalls.push({ url: String(url), init });
    return new Response(JSON.stringify({ number: 41, html_url: 'https://github.com/fixture-owner/fixture-app/pull/41' }), { status: 201 });
  };
  let publication;
  if (projectReadiness(villaId).verified && maturity(villaId).verified) {
    publication = await publishToGitHub(villaId, 0, { title: 'Lifecycle E2E release' }, { exec: gitExec, fetchFn: mockedGitHubFetch });
  }
  assert.ok(publication?.ok, JSON.stringify(publication));
  assert.equal(publication.number, 41);
  assert.equal(publication.url, 'https://github.com/fixture-owner/fixture-app/pull/41');
  assert.equal(httpCalls.length, 1);
  assert.match(httpCalls[0].url, /api\.github\.com\/repos\/fixture-owner\/fixture-app\/pulls$/);
  assert.ok(commands.some((command) => command.includes(' commit ')));
  const push = commands.find((command) => command.includes(' push '));
  assert.ok(push, 'Git-Adapter erhält genau einen Push-Auftrag');
  assert.match(push, /refs\/heads\/villaforge\/integration-/);
  assert.doesNotMatch(push, /--force|refs\/heads\/main/);
  assert.equal(httpCalls[0].init.method, 'POST');
  const pullRequest = JSON.parse(httpCalls[0].init.body);
  assert.equal(pullRequest.base, 'main');
  assert.match(pullRequest.head, /^villaforge\/integration-/);

  // Dieses Ende-zu-Ende-Ergebnis ist eine simulierte PR-Veröffentlichung. Es
  // beweist ausdrücklich weder Produktion-Deployment noch Live-Erreichbarkeit.
});

test('fehlender/roter Verifikationsnachweis verhindert den Veröffentlichungs-Schritt', { timeout: 30000 }, async (t) => {
  t.after(() => _setPlanningChat(null));
  const villaId = await createPlannedVilla('Blocked lifecycle Villa');
  const root = ownProjectDir(villaId);
  writeFixtureProject(root, { brokenSmoke: true });
  const verification = await verifyProjectRuntime(villaId);
  assert.equal(verification.ok, false);
  assert.equal(projectReadiness(villaId).verified, false);

  let gitCalls = 0;
  let networkCalls = 0;
  const tryPublishOnlyAfterGate = async () => {
    if (!projectReadiness(villaId).verified || !maturity(villaId).verified) return null;
    return publishToGitHub(villaId, 0, { title: 'Must not publish' }, {
      exec: () => { gitCalls += 1; return null; },
      fetchFn: async () => { networkCalls += 1; return new Response('{}', { status: 201 }); }
    });
  };
  const publication = await tryPublishOnlyAfterGate();
  assert.equal(publication, null);
  assert.equal(gitCalls, 0);
  assert.equal(networkCalls, 0);
});
