import './_env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { TMP } from './_env.mjs';
import { createUser, createSession, destroyToken } from '../auth.mjs';
import { db } from '../db.mjs';

test('DeepAgent endpoints require login and isolate projects, chat and files by owner', async (t) => {
  const userA = createUser({ email: 'deepagent-owner-a@example.invalid', password: 'test-only-password-a', role: 'user' });
  const userB = createUser({ email: 'deepagent-owner-b@example.invalid', password: 'test-only-password-b', role: 'user' });
  const unlimitedUser = createUser({ email: 'deepagent-unlimited@example.invalid', password: 'test-only-unlimited-password', role: 'user', isUnlimited: true });
  const adminUser = createUser({ email: 'deepagent-admin@example.invalid', password: 'test-only-admin-password', role: 'admin' });
  const tokenA = createSession(userA.id);
  const tokenB = createSession(userB.id);
  const unlimitedToken = createSession(unlimitedUser.id);
  const adminToken = createSession(adminUser.id);
  process.env.DEEP_DIR = join(TMP, 'deep-projects');
  const port = 18000 + (process.pid % 10000);
  const base = `http://127.0.0.1:${port}`;
  const script = [
    "import { db } from './server/db.mjs';",
    "import { linkDeepProjectVilla } from './server/deepagent.mjs';",
    "import { insertAgent } from './server/agents.mjs';",
    "import { createPersona } from './server/persona-packs.mjs';",
    "process.stdin.setEncoding('utf8');",
    "let pending = '';",
    "process.stdin.on('data', (chunk) => {",
    "  pending += chunk;",
    "  let newline;",
    "  while ((newline = pending.indexOf('\\n')) >= 0) {",
    "    const line = pending.slice(0, newline);",
    "    pending = pending.slice(newline + 1);",
    "    if (!line) continue;",
    "    try {",
    "      const command = JSON.parse(line);",
    "      if (command.type === 'linkVilla') {",
    "        const ts = Date.now();",
    "        const id = Number(db.prepare('INSERT INTO villas (name, idea, status, max_agents, autonomy, created_at, updated_at) VALUES (?,?,?,?,?,?,?)').run('Deep · Private Project A', 'Private project idea belonging to user A', 'PLANNING', 12, 1, ts, ts).lastInsertRowid);",
    "        db.prepare('UPDATE villas SET source_path=? WHERE id=?').run(command.sourcePath, id);",
    "        linkDeepProjectVilla(Number(command.projectId), id);",
    "        const agentId = insertAgent(id, 'Private Agent A', 'WORKER');",
    "        const personaId = createPersona(id, {name: 'Private Persona A'}).id;",
    "        db.prepare('INSERT INTO villa_proposals (villa_id, kind, title, summary, items, status, round, created_at, extra) VALUES (?,?,?,?,?,?,?,?,?)').run(id, 'REPAIR', 'Private Villa Proposal', 'private summary', '[]', 'pending', 1, ts, '');",
    "        process.stdout.write('__TEST_VILLA_LINKED__' + id + ':' + agentId + ':' + personaId + '\\n');",
    "      }",
    "    } catch (error) { process.stdout.write('__TEST_VILLA_ERROR__' + String(error.message || error) + '\\n'); }",
    "  }",
    "});",
    "await import('./server/server.mjs');"
  ].join('\n');
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      VF_ADMIN_EMAIL: 'deepagent-auth-test@example.invalid',
      VF_ADMIN_PASSWORD: 'test-only-password-never-reused',
      VF_RESUME: '0'
    },
    stdio: ['pipe', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk.toString(); });
  child.stderr.on('data', (chunk) => { output += chunk.toString(); });
  t.after(async () => {
    if (child.exitCode === null && !child.killed) child.kill('SIGTERM');
    await new Promise((resolve) => {
      if (child.exitCode !== null) return resolve();
      const timeout = setTimeout(resolve, 3000);
      child.once('exit', () => { clearTimeout(timeout); resolve(); });
    });
  });

  let ready = false;
  let lastError;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode !== null) break;
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) { ready = true; break; }
    } catch (error) { lastError = error; }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(ready, true, `Hub did not become ready: ${lastError?.message || ''}\\n${output}`);

  const auth = (token) => ({ Authorization: `Bearer ${token}` });
  // Local SQLite fixture only; the recovery endpoint must not create another
  // project or Villa, nor disclose private plan text or accept a foreign owner.
  assert.equal((await (await fetch(base+'/api/health')).json()).testFixture,true);
  const recoveryTs=Date.now();
  const recoveryId=Number(db.prepare("INSERT INTO deep_projects(title,idea,status,created_at,updated_at,owner_user_id) VALUES (?,?,?,?,?,?)").run('Local recovery fixture','A private local test plan','ACTIVE',recoveryTs,recoveryTs,userA.id).lastInsertRowid);
  const planPath=base+'/api/deep/projects/'+recoveryId+'/initial-plan';
  const countVillas=db.prepare('SELECT COUNT(*) AS n FROM villas').get().n;
  try {
    assert.equal((await fetch(planPath)).status,401);
    assert.equal((await fetch(planPath+'/retry',{method:'POST'})).status,401);
    assert.equal((await fetch(planPath,{headers:auth(tokenB)})).status,404);
    assert.equal((await fetch(planPath+'/retry',{method:'POST',headers:auth(tokenB)})).status,404);
    const before=await (await fetch(planPath,{headers:auth(tokenA)})).json();
    assert.equal(before.ready,false);
    assert.equal(before.evidence,null);
    assert.equal((await fetch(planPath+'/retry',{method:'POST',headers:auth(tokenA)})).status,202);
    let status;
    for(let i=0;i<80;i++){
      status=await (await fetch(planPath,{headers:auth(tokenA)})).json();
      if(!status.pending)break;
      await new Promise(resolve=>setTimeout(resolve,25));
    }
    assert.equal(status.ready,true);
    assert.equal(status.evidence.projectId,recoveryId);
    assert.equal(status.evidence.costTier,'free');
    assert.match(status.evidence.replySha256,/^[a-f0-9]{64}$/);
    assert.equal(Object.hasOwn(status,'reply'),false);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM villas').get().n,countVillas);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM deep_project_villas WHERE project_id=?').get(recoveryId).n,0);
  } finally {
    const deleted=await fetch(base+'/api/deep/projects/'+recoveryId,{method:'DELETE',headers:auth(tokenA)});
    assert.equal(deleted.status,200);
  }
  const runtimeInventory = await fetch(`${base}/api/system/runtime-capabilities`, { headers: auth(tokenA) });
  assert.equal(runtimeInventory.status, 403, 'non-admin users must not access runtime capability inventory');
  const unlimitedInventory = await fetch(`${base}/api/system/runtime-capabilities`, { headers: auth(unlimitedToken) });
  assert.equal(unlimitedInventory.status, 403, 'unlimited billing quota must not grant administrator access');
  const adminInventory = await fetch(`${base}/api/system/runtime-capabilities`, { headers: auth(adminToken) });
  assert.equal(adminInventory.status, 200, 'administrator role must access the runtime capability inventory');
  const adminInventoryBody = await adminInventory.json();
  assert.ok(Array.isArray(adminInventoryBody.capabilities));
  assert.match(adminInventoryBody.note, /not proof/i, 'inventory availability must not be presented as product verification');
  for (const [method, path] of [
    ['GET', '/api/deep/projects'],
    ['POST', '/api/deep/projects'],
    ['POST', '/api/deep/projects/1/chat']
  ]) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      body: method === 'POST' ? '{}' : undefined
    });
    assert.equal(response.status, 401, `${method} ${path} should require login`);
  }

  const createdResponse = await fetch(`${base}/api/deep/projects`, {
    method: 'POST',
    headers: { ...auth(tokenA), 'Content-Type': 'application/json' },
    body: JSON.stringify({ idea: 'Eine private Projekt-App mit getrennten Benutzerbereichen' }),
    signal: AbortSignal.timeout(5000)
  });
  const createdText = await createdResponse.text();
  assert.equal(createdResponse.status, 200, createdText);
  const created = JSON.parse(createdText);
  assert.ok(created.id > 0);
  assert.equal(created.intent, 'AUTO_BUILD');
  assert.equal(created.development?.pending, true, 'project creation returns while automatic handoff continues in the background');
  const projectId = created.id;
  const initialDetail = await fetch(`${base}/api/deep/projects/${projectId}`, {headers: auth(tokenA)});
  assert.equal(initialDetail.status, 200);
  assert.equal(typeof (await initialDetail.json()).development?.pending, 'boolean');
  const workflowResponse = await fetch(`${base}/api/deep/projects/${projectId}/completion`, {headers: auth(tokenA)});
  assert.equal(workflowResponse.status, 200);
  const {workflow, computer} = await workflowResponse.json();
  assert.equal(computer.available, false);
  assert.equal(computer.recordedState, null);
  const computerResponse = await fetch(base + '/api/deep/projects/' + projectId + '/computer', {headers: auth(tokenA)});
  assert.equal(computerResponse.status, 200);
  assert.equal(computerResponse.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await computerResponse.json(),computer);
  const anonymousComputer = await fetch(base + '/api/deep/projects/' + projectId + '/computer');
  assert.equal(anonymousComputer.status,401);
  assert.equal(typeof workflow.pending, 'boolean');
  assert.ok(['CREATED','RUNNING','QUEUED','BLOCKED','FAILED','COMPLETED'].includes(workflow.handoffStatus));


  let privateAgentId = 0;
  let privatePersonaId = 0;
  const villaId = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.stdout.off('data', onData);
      reject(new Error(`Test Villa insert timed out: ${output}`));
    }, 3000);
    const onData = () => {
      const linked = /__TEST_VILLA_LINKED__([0-9]+):([0-9]+):([0-9]+)/.exec(output);
      const failed = /__TEST_VILLA_ERROR__(.*)/.exec(output);
      if (linked) {
        privateAgentId = Number(linked[2]);
        privatePersonaId = Number(linked[3]);
        clearTimeout(timeout);
        child.stdout.off('data', onData);
        resolve(Number(linked[1]));
      } else if (failed) { clearTimeout(timeout); child.stdout.off('data', onData); reject(new Error(failed[1])); }
    };
    child.stdout.on('data', onData);
    child.stdin.write(JSON.stringify({ type: 'linkVilla', projectId, sourcePath: join(TMP, 'private-villa-source') }) + '\n');
  });
  const ownerVillas = await fetch(`${base}/api/villas`, { headers: auth(tokenA) }).then((response) => response.json());
  const otherVillas = await fetch(`${base}/api/villas`, { headers: auth(tokenB) }).then((response) => response.json());
  const adminVillas = await fetch(`${base}/api/villas`, { headers: auth(adminToken) }).then((response) => response.json());
  assert.ok(ownerVillas.some((villa) => Number(villa.id) === villaId), 'project owner can see the linked Villa');
  assert.ok(!otherVillas.some((villa) => Number(villa.id) === villaId), 'another user cannot discover the private Villa or idea');
  assert.ok(adminVillas.some((villa) => Number(villa.id) === villaId), 'administrators retain access to linked Villen');
  const readVillaPages = async (token) => {
    const ids = [];
    let cursor = null;
    let pages = 0;
    const maxPages = Math.max(1, ownerVillas.length, otherVillas.length, adminVillas.length);
    do {
      assert.ok(++pages <= maxPages, 'cursor advances');
      const query = new URLSearchParams({ limit: '1' });
      if (cursor) query.set('cursor', cursor);
      const response = await fetch(`${base}/api/villas?${query}`, {headers: auth(token)});
      assert.equal(response.status, 200);
      const items = await response.json();
      assert.ok(Array.isArray(items), 'pagination keeps the existing response body shape');
      assert.ok(items.length <= 1);
      ids.push(...items.map(row => Number(row.id)));
      cursor = response.headers.get('x-next-cursor');
      assert.ok(ids.length <= maxPages);
    } while (cursor);
    return ids;
  };
  assert.deepEqual(await readVillaPages(tokenA), ownerVillas.map(row => Number(row.id)));
  assert.deepEqual(await readVillaPages(tokenB), otherVillas.map(row => Number(row.id)));
  assert.deepEqual(await readVillaPages(adminToken), adminVillas.map(row => Number(row.id)));
  const badCursor = await fetch(`${base}/api/villas?cursor=invalid`, {headers: auth(tokenA)});
  assert.equal(badCursor.status, 400);
  assert.equal((await badCursor.json()).code, 'INVALID_VILLA_PAGINATION');
  const ownerVillaDetail = await fetch(`${base}/api/villas/${villaId}`, { headers: auth(tokenA) });
  const otherVillaDetail = await fetch(`${base}/api/villas/${villaId}`, { headers: auth(tokenB) });
  assert.equal(ownerVillaDetail.status, 200, 'project owner can read the linked Villa detail');
  assert.equal(otherVillaDetail.status, 404, 'another user cannot read private Villa detail by guessing its id');
  const otherStudio = await fetch(base + '/api/studio/villas/' + villaId, {headers: auth(tokenB)});
  assert.equal(otherStudio.status, 404, 'private Villa studio data is owner-scoped');
  const otherAgentChat = await fetch(base + '/api/agents/' + privateAgentId + '/chat', {
    method: 'POST',
    headers: {...auth(tokenB), 'Content-Type': 'application/json'},
    body: JSON.stringify({message: 'read private Villa agent'})
  });
  assert.equal(otherAgentChat.status, 404, 'another user cannot chat with an agent in a private Villa');
  const otherCast = await fetch(base + '/api/cast?villaId=' + villaId, {headers: auth(tokenB)});
  assert.equal(otherCast.status, 404, 'private cast overview is owner-scoped');
  const otherPersona = await fetch(base + '/api/personas/' + privatePersonaId, {headers: auth(tokenB)});
  assert.equal(otherPersona.status, 404, 'private persona details are owner-scoped');
  for (const [method, suffix, body] of [
    ['GET', '/card', undefined],
    ['GET', '/packs', undefined],
    ['GET', '/look', undefined],
    ['PATCH', '', { name: 'unauthorized update' }],
    ['POST', '/packs', { name: 'unauthorized pack', items: [{ slot: 'top', description: 'blocked' }] }]
  ]) {
    const response = await fetch(base + '/api/personas/' + privatePersonaId + suffix, {
      method,
      headers: { ...auth(tokenB), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    assert.equal(response.status, 404, `another user cannot access private persona ${method} ${suffix}`);
  }
  for (const [method, suffix, body] of [
    ['GET', '/card', undefined],
    ['GET', '/packs', undefined],
    ['GET', '/look', undefined],
    ['PATCH', '', { name: 'Owner-updated private persona' }],
    ['POST', '/packs', { name: 'Owner private pack', items: [{ slot: 'top', description: 'owner-only outfit' }, { slot: 'shoes', description: 'owner-only shoes' }] }]
  ]) {
    const response = await fetch(base + '/api/personas/' + privatePersonaId + suffix, {
      method,
      headers: { ...auth(tokenA), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    assert.equal(response.status, 200, `the Villa owner can access private persona ${method} ${suffix}`);
  }
  const otherEvolution = await fetch(base + '/api/evolution/villas/' + villaId, {headers: auth(tokenB)});
  assert.equal(otherEvolution.status, 404, 'private Villa evolution state is owner-scoped');
  const otherTelemetry = await fetch(base + '/api/metrics/telemetry?villaId=' + villaId, {headers: auth(tokenB)});
  assert.equal(otherTelemetry.status, 404, 'private Villa telemetry is owner-scoped');
  const otherPending = await fetch(base + '/api/evolution/pending', {headers: auth(tokenB)});
  const otherPendingItems = await otherPending.json();
  assert.ok(!otherPendingItems.some((proposal) => proposal.villaId === villaId), 'private Villa proposals are omitted from the global pending list');
  const ownerPending = await fetch(base + '/api/evolution/pending', {headers: auth(tokenA)});
  const ownerPendingItems = await ownerPending.json();
  assert.ok(ownerPendingItems.some((proposal) => proposal.villaId === villaId), 'the Villa owner can still see private proposals');

  // More than 50 newer proposals from another tenant must not crowd this owner's
  // older proposal out before the owner filter is applied.
  const {db, now} = await import('../db.mjs');
  const {linkDeepProjectVilla} = await import('../deepagent.mjs');
  const {insertVillaRecord} = await import('../agents.mjs');
  const ts = now();
  const projectBId = Number(db.prepare(
    'INSERT INTO deep_projects (title, idea, status, created_at, updated_at, owner_user_id) VALUES (?,?,?,?,?,?)'
  ).run('Private Project B', 'Private idea belonging to user B', 'ACTIVE', ts, ts, userB.id).lastInsertRowid);
  const villaBId = insertVillaRecord({
    name: 'Deep · Private Project B',
    idea: 'Private idea belonging to user B',
    createdAt: ts,
    ownerUserId: userB.id
  });
  linkDeepProjectVilla(projectBId, villaBId);
  const insertPending = db.prepare(
    'INSERT INTO villa_proposals (villa_id, kind, title, summary, items, status, round, created_at, extra) VALUES (?,?,?,?,?,?,?,?,?)'
  );
  for (let index = 0; index < 60; index += 1) {
    insertPending.run(villaBId, 'REPAIR', `Private B proposal ${index}`, 'private summary for user B', '[]', 'pending', 1, ts + index, '');
  }
  const ownerPendingAfterCrowd = await fetch(base + '/api/evolution/pending', {headers: auth(tokenA)}).then((response) => response.json());
  assert.ok(ownerPendingAfterCrowd.some((proposal) => proposal.villaId === villaId), 'owner filtering must happen before the 50-item limit');
  assert.ok(!ownerPendingAfterCrowd.some((proposal) => proposal.villaId === villaBId), 'other tenants remain excluded after pagination');
  const otherPendingAfterCrowd = await fetch(base + '/api/evolution/pending', {headers: auth(tokenB)}).then((response) => response.json());
  assert.ok(otherPendingAfterCrowd.some((proposal) => proposal.villaId === villaBId), 'the second owner sees their own newest proposals');
  assert.ok(!otherPendingAfterCrowd.some((proposal) => proposal.villaId === villaId), 'the second owner cannot see the first owner proposal');
  const adminPendingAfterCrowd = await fetch(base + '/api/evolution/pending', {headers: auth(adminToken)}).then((response) => response.json());
  assert.equal(adminPendingAfterCrowd.length, 50, 'admins retain the global 50-item list');
  assert.ok(adminPendingAfterCrowd.some((proposal) => proposal.villaId === villaBId), 'admins retain the newest proposals from every owner');
  const numericAliasDetail = await fetch(`${base}/api/villas/${villaId}e0`, { headers: auth(tokenB) });
  const numericAliasReport = await fetch(`${base}/api/villas/${villaId}e0/reports`, { headers: auth(tokenB) });
  assert.equal(numericAliasDetail.status, 404, 'non-canonical numeric aliases cannot bypass Villa ownership checks');
  assert.equal(numericAliasReport.status, 404, 'report handlers use the same validated Villa id');

  const ownerStats = await fetch(`${base}/api/stats`, { headers: auth(tokenA) }).then((response) => response.json());
  const otherStats = await fetch(`${base}/api/stats`, { headers: auth(tokenB) }).then((response) => response.json());
  const adminStats = await fetch(`${base}/api/stats`, { headers: auth(adminToken) }).then((response) => response.json());
  assert.ok(ownerStats.maturity.some((villa) => Number(villa.villaId) === villaId));
  assert.ok(!otherStats.maturity.some((villa) => Number(villa.villaId) === villaId), 'stats must not reveal another owner\'s Villa name or id');
  assert.ok(adminStats.maturity.some((villa) => Number(villa.villaId) === villaId), 'administrators retain full stats visibility');

  const villaRoot = join(TMP, 'private-villa-source');
  const previewDir = join(villaRoot, 'dist');
  mkdirSync(previewDir, { recursive: true });
  writeFileSync(join(previewDir, 'index.html'), '<!doctype html><html><head><link rel="stylesheet" href="/assets/app.css"></head><body><script src="/assets/app.js"></script><script type="module" src="//cdn.example.test/app.js"></script></body></html>');
  mkdirSync(join(previewDir, 'assets'), { recursive: true });
  writeFileSync(join(previewDir, 'assets', 'app.css'), "body{color:#123456}.hero{background-image:url('/assets/hero.png')}@import '/assets/theme.css';");
  writeFileSync(join(previewDir, 'assets', 'app.js'), 'window.__deepPreviewSmoke = true;');
  const outside = join(TMP, 'outside-preview-secret.txt');
  writeFileSync(outside, 'private-outside-data');
  symlinkSync(outside, join(previewDir, 'escape.txt'));

  const previewPath = `${base}/api/deep/projects/${projectId}/preview/dist/assets/app.js`;
  const previewPreflight = await fetch(previewPath, {
    method: 'OPTIONS',
    headers: {
      Origin: 'null',
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'authorization'
    }
  });
  assert.equal(previewPreflight.status, 204);
  assert.equal(previewPreflight.headers.get('access-control-allow-origin'), '*');
  assert.match(previewPreflight.headers.get('access-control-allow-headers') || '', /authorization/i);
  const anonymousPreview = await fetch(`${base}/api/deep/projects/${projectId}/preview/dist/index.html`);
  assert.equal(anonymousPreview.status, 401, 'public CORS preflight must not make the actual preview public');
  const otherPreview = await fetch(`${base}/api/deep/projects/${projectId}/preview/dist/index.html`, { headers: auth(tokenB) });
  assert.equal(otherPreview.status, 404, 'a different project owner cannot access this preview');
  const escapedPreview = await fetch(`${base}/api/deep/projects/${projectId}/preview/dist/escape.txt`, { headers: auth(tokenA) });
  assert.equal(escapedPreview.status, 404, 'a linked Villa cannot expose files outside its workspace through a symlink');

  const ownerPreview = await fetch(`${base}/api/deep/projects/${projectId}/preview/dist/index.html`, { headers: auth(tokenA) });
  assert.equal(ownerPreview.status, 200);
  assert.equal(ownerPreview.headers.get('access-control-allow-origin'), '*');
  const ownerHtml = await ownerPreview.text();
  assert.match(ownerHtml, /assets\/app\.css/);
  assert.match(ownerHtml, /src="assets\/app\.js"/);
  assert.match(ownerHtml, /src="\/\/cdn\.example\.test\/app\.js"/, 'protocol-relative CDN URLs must remain unchanged');
  const ownerCss = await fetch(`${base}/api/deep/projects/${projectId}/preview/dist/assets/app.css`, { headers: auth(tokenA) });
  assert.equal(ownerCss.status, 200);
  assert.match(ownerCss.headers.get('content-type') || '', /text\/css/);
  const ownerCssText = await ownerCss.text();
  assert.match(ownerCssText, /url\(['"]?\/api\/deep\/projects\/\d+\/preview\/dist\/assets\/hero\.png['"]?\)/);
  assert.match(ownerCssText, /@import ['"]\/api\/deep\/projects\/\d+\/preview\/dist\/assets\/theme\.css['"]/);

  // Root-level assets are their own preview root; do not duplicate the assets/ segment.
  const rootAssetsDir = join(villaRoot, 'assets');
  mkdirSync(rootAssetsDir, { recursive: true });
  writeFileSync(join(rootAssetsDir, 'app.css'), "body{background:url('/assets/root-hero.png')}@import '/assets/root-theme.css';");
  writeFileSync(join(rootAssetsDir, 'root-hero.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFileSync(join(rootAssetsDir, 'root-theme.css'), 'body{color:#123456}');
  const rootCss = await fetch(`${base}/api/deep/projects/${projectId}/preview/assets/app.css`, { headers: auth(tokenA) });
  assert.equal(rootCss.status, 200);
  const rootCssText = await rootCss.text();
  assert.match(rootCssText, /url\(['"]?\/api\/deep\/projects\/\d+\/preview\/assets\/root-hero\.png['"]?\)/);
  assert.match(rootCssText, /@import ['"]\/api\/deep\/projects\/\d+\/preview\/assets\/root-theme\.css['"]/);
  assert.doesNotMatch(rootCssText, /\/preview\/assets\/assets\//);
  const rootHero = await fetch(`${base}/api/deep/projects/${projectId}/preview/assets/root-hero.png`, { headers: auth(tokenA) });
  assert.equal(rootHero.status, 200);

  const ownerJs = await fetch(`${base}/api/deep/projects/${projectId}/preview/dist/assets/app.js`, { headers: auth(tokenA) });
  assert.equal(ownerJs.status, 200);
  assert.match(ownerJs.headers.get('content-type') || '', /javascript/);
  assert.equal(ownerJs.headers.get('access-control-allow-origin'), '*');
  assert.equal(await ownerJs.text(), 'window.__deepPreviewSmoke = true;');

  const ownerList = await fetch(`${base}/api/deep/projects`, { headers: auth(tokenA) });
  assert.equal(ownerList.status, 200);
  assert.ok((await ownerList.json()).some((project) => project.id === projectId));

  const otherList = await fetch(`${base}/api/deep/projects`, { headers: auth(tokenB) });
  assert.equal(otherList.status, 200);
  assert.ok(!(await otherList.json()).some((project) => project.id === projectId));

  const owningStudio = await fetch(base + '/api/studio/villas/' + villaId, {headers: auth(tokenA)});
  assert.equal(owningStudio.status, 200);
  assert.deepEqual((await owningStudio.json()).computer,computer);
  const studioComputer=await fetch(base+'/api/studio/villas/'+villaId+'/computer',{headers:auth(tokenA)});
  assert.equal(studioComputer.status,200);
  assert.equal(studioComputer.headers.get('cache-control'),'no-store');
  assert.deepEqual(await studioComputer.json(),computer);


  for (const [method, path, body] of [
    ['GET', '/api/deep/projects/' + projectId + '/computer'],
    ['GET', '/api/studio/villas/' + villaId + '/computer'],
    ['GET', `/api/deep/projects/${projectId}`],
    ['GET', `/api/deep/projects/${projectId}/completion`],
    ['POST', `/api/deep/projects/${projectId}/develop`, {}],
    ['POST', `/api/deep/projects/${projectId}/bootstrap`, {}],
    ['GET', `/api/deep/projects/${projectId}/preview/dist/index.html`],
    ['POST', `/api/deep/projects/${projectId}/chat`, { message: 'Fremdes Projekt lesen' }],
    ['POST', `/api/deep/projects/${projectId}/files`, { name: 'leak.txt', mime: 'text/plain', data: Buffer.from('secret').toString('base64') }],
    ['DELETE', `/api/deep/projects/${projectId}`]
  ]) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: body ? { ...auth(tokenB), 'Content-Type': 'application/json' } : auth(tokenB),
      body: body ? JSON.stringify(body) : undefined
    });
    assert.equal(response.status, 404, `User B must not access ${method} ${path}`);
  }

  const upload = await fetch(`${base}/api/deep/projects/${projectId}/files`, {
    method: 'POST',
    headers: { ...auth(tokenA), 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'private.txt', mime: 'text/plain', data: Buffer.from('owner-only').toString('base64') })
  });
  assert.equal(upload.status, 200);
  const file = await upload.json();
  const ownerFile = await fetch(`${base}${file.url}`, { headers: auth(tokenA) });
  assert.equal(ownerFile.status, 200);
  assert.equal(await ownerFile.text(), 'owner-only');
  const otherFile = await fetch(`${base}${file.url}`, { headers: auth(tokenB) });
  assert.equal(otherFile.status, 404);

  const ownerDetail = await fetch(`${base}/api/deep/projects/${projectId}`, { headers: auth(tokenA) });
  assert.equal(ownerDetail.status, 200);
  const otherDelete = await fetch(`${base}/api/deep/projects/${projectId}`, { method: 'DELETE', headers: auth(tokenB) });
  assert.equal(otherDelete.status, 404);
  const ownerDelete = await fetch(`${base}/api/deep/projects/${projectId}`, { method: 'DELETE', headers: auth(tokenA) });
  // Project creation intentionally starts an asynchronous plan. Deleting it
  // while that job is active must be blocked; a settled job may be deleted.
  assert.ok([200, 409].includes(ownerDelete.status), `unexpected owner deletion status ${ownerDelete.status}`);
  if (ownerDelete.status === 409) {
    const stillOwned = await fetch(`${base}/api/deep/projects/${projectId}`, { headers: auth(tokenA) });
    assert.equal(stillOwned.status, 200, 'a pending project must survive the deletion conflict');
    const stillPrivate = await fetch(`${base}/api/deep/projects/${projectId}`, { headers: auth(tokenB) });
    assert.equal(stillPrivate.status, 404);
  }

  // Verify successful deletion separately on an idle, owner-scoped project:
  // it has no pending planner or development job and has its own linked Villa.
  const idleId = Number(db.prepare(
    'INSERT INTO deep_projects (title, idea, status, created_at, updated_at, owner_user_id) VALUES (?,?,?,?,?,?)'
  ).run('Idle private project', 'Project without pending planning', 'ACTIVE', now(), now(), userA.id).lastInsertRowid);
  const idleVillaId = insertVillaRecord({
    name: 'Deep · Idle private project',
    idea: 'Owner-only Villa surviving project deletion',
    createdAt: now(),
    ownerUserId: userA.id
  });
  linkDeepProjectVilla(idleId, idleVillaId);
  const otherIdleDelete = await fetch(`${base}/api/deep/projects/${idleId}`, { method: 'DELETE', headers: auth(tokenB) });
  assert.equal(otherIdleDelete.status, 404);
  const ownerIdleDelete = await fetch(`${base}/api/deep/projects/${idleId}`, { method: 'DELETE', headers: auth(tokenA) });
  assert.equal(ownerIdleDelete.status, 200, 'the owner can delete an idle project');
  assert.equal((await fetch(`${base}/api/deep/projects/${idleId}`, { headers: auth(tokenA) })).status, 404);
  assert.equal((await fetch(`${base}/api/villas/${idleVillaId}`, { headers: auth(tokenA) })).status, 200);
  assert.equal((await fetch(`${base}/api/villas/${idleVillaId}`, { headers: auth(tokenB) })).status, 404);

  // Deleting the Deep project must not turn its surviving Villa into shared data.
  const ownerVillaAfterDelete = await fetch(`${base}/api/villas/${villaId}`, { headers: auth(tokenA) });
  const otherVillaAfterDelete = await fetch(`${base}/api/villas/${villaId}`, { headers: auth(tokenB) });
  assert.equal(ownerVillaAfterDelete.status, 200, 'the original owner retains access to the surviving Villa');
  assert.equal(otherVillaAfterDelete.status, 404, 'deleting the project must not expose its Villa to another user');

  const ownerVillasAfterDelete = await fetch(`${base}/api/villas`, { headers: auth(tokenA) }).then((response) => response.json());
  const otherVillasAfterDelete = await fetch(`${base}/api/villas`, { headers: auth(tokenB) }).then((response) => response.json());
  assert.ok(ownerVillasAfterDelete.some((villa) => Number(villa.id) === villaId));
  assert.ok(!otherVillasAfterDelete.some((villa) => Number(villa.id) === villaId));
});


test('HTTP SSE endpoint sanitizes authenticated users and preserves raw admin events', async (t) => {
  const suffix = String(process.pid);
  const user = createUser({ email: `sse-user-${suffix}@example.invalid`, password: 'sse-test-password', role: 'user' });
  const admin = createUser({ email: `sse-admin-${suffix}@example.invalid`, password: 'sse-test-password', role: 'admin' });
  const userToken = createSession(user.id);
  const adminToken = createSession(admin.id);
  const port = 20000 + (process.pid % 10000);
  const base = `http://127.0.0.1:${port}`;
  const script = `
    import { bus } from './server/events.mjs';
    import { userStore } from './server/auth.mjs';
    process.stdin.setEncoding('utf8');
    const eventId = 'sse-revocation-probe';
    process.stdin.on('data', () => userStore.run({ id: 999, role: 'ADMIN' }, () => bus.emit('event', {
      type: 'tool', ts: Date.now(), villaId: 99, taskId: eventId, tool: 'project_write',
      args: { content: 'private source code' }, prompt: 'private project prompt'
    })));
    await import('./server/server.mjs');
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', VF_RESUME: '0' },
    stdio: ['pipe', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk.toString(); });
  child.stderr.on('data', (chunk) => { output += chunk.toString(); });
  t.after(async () => {
    if (child.exitCode === null && !child.killed) child.kill('SIGTERM');
    await new Promise((resolve) => {
      if (child.exitCode !== null) return resolve();
      const timeout = setTimeout(resolve, 3000);
      child.once('exit', () => { clearTimeout(timeout); resolve(); });
    });
  });

  let ready = false;
  let lastError;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode !== null) break;
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) { ready = true; break; }
    } catch (error) { lastError = error; }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(ready, true, `SSE Hub did not become ready: ${lastError?.message || ''}\\n${output}`);

  const userAbort = new AbortController();
  const adminAbort = new AbortController();
  const userResponse = await fetch(`${base}/api/events`, {
    headers: { Authorization: `Bearer ${userToken}` }, signal: userAbort.signal
  });
  const adminResponse = await fetch(`${base}/api/events`, {
    headers: { Authorization: `Bearer ${adminToken}` }, signal: adminAbort.signal
  });
  assert.equal(userResponse.status, 200);
  assert.equal(adminResponse.status, 200);
  assert.match(userResponse.headers.get('content-type') || '', /text\/event-stream/);
  assert.match(adminResponse.headers.get('content-type') || '', /text\/event-stream/);

  const createPayloadReader = (response) => {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let pendingFrames = [];
    return async (predicate = () => true) => {
      while (true) {
        if (pendingFrames.length) {
          const frame = pendingFrames.shift();
          const data = frame.split(/\r?\n/).find((line) => line.startsWith('data:'));
          if (data) {
            const payload = JSON.parse(data.slice(5).trim());
            if (predicate(payload)) return payload;
          }
          continue;
        }
        const { value, done } = await reader.read();
        if (done) throw new Error('SSE stream closed before test event arrived');
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() || '';
        pendingFrames.push(...frames);
      }
    };
  };
  const nextUserPayload = createPayloadReader(userResponse);
  const nextAdminPayload = createPayloadReader(adminResponse);
  const eventId = 'sse-revocation-probe';
  const isProbeEvent = (payload) => payload.taskId === eventId;
  const userPayloadPromise = nextUserPayload(isProbeEvent);
  const adminPayloadPromise = nextAdminPayload(isProbeEvent);
  const eventTimeout = setTimeout(() => { userAbort.abort(); adminAbort.abort(); }, 8000);
  child.stdin.write('emit\n');
  try {
    const [userPayload, adminPayload] = await Promise.all([userPayloadPromise, adminPayloadPromise]);
    assert.equal(userPayload.type, 'tool');
    assert.equal(userPayload.villaId, 99);
    assert.equal(userPayload.args, undefined, 'authenticated non-admin must not receive tool arguments');
    assert.equal(userPayload.prompt, undefined, 'authenticated non-admin must not receive prompts');
    assert.deepEqual(adminPayload.args, { content: 'private source code' });
    assert.equal(adminPayload.prompt, 'private project prompt');

    destroyToken(adminToken);
    const revokedAdminPayloadPromise = nextAdminPayload(isProbeEvent);
    child.stdin.write('emit\n');
    const revokedAdminPayload = await revokedAdminPayloadPromise;
    assert.equal(revokedAdminPayload.args, undefined, 'revoked admin sessions must stop receiving raw tool arguments');
    assert.equal(revokedAdminPayload.prompt, undefined, 'revoked admin sessions must stop receiving raw prompts');
  } finally {
    clearTimeout(eventTimeout);
    userAbort.abort();
    adminAbort.abort();
  }
});
