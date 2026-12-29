import './_env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, symlinkSync, writeFileSync, readFileSync, closeSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { db } from '../db.mjs';
import { createUser } from '../auth.mjs';
import { TMP } from './_env.mjs';

process.env.DEEP_DIR = join(TMP, 'deep-files');
const { createDeepProject, deepChat, enqueueDeepFollowUp, addDeepFile, deepFileById, deepPreviewFile, deleteDeepProject, listDeepProjects, deepProjectDetail, deepProjectDevelopmentStatus, linkDeepProjectVilla, runDeepProjectDevelopmentOnce, isDeepProjectDeveloping, waitForInitialPlan, retryInitialPlan, prepareDeepProjectHandover, isInitialPlanPending, latestDeepMission, getDeepMission, transitionDeepMission } = await import('../deepagent.mjs');
const { insertVillaRecord, selectSequentialTaskBatch } = await import('../agents.mjs');
// Explicit dependency-injected fixture: never live acceptance evidence.
const reply = async () => ({ content: 'Bauplan: MVP, Tests und Startanleitung.',
  completionEvidence: {provider:'test-provider',model:'test-model',routeId:'fixture-route',costTier:'free',testFixture:true} });

test('DeepAgent öffnet den Projektchat sofort und erzeugt den initialen Plan im Hintergrund', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const project = await createDeepProject('Eine App mit sofortigem Entwicklungsworkspace', {
    deferInitialPlan: true,
    chatFn: async () => { await gate; return reply(); }
  });
  assert.equal(project.initialPending, true);
  assert.equal(isInitialPlanPending(project.id), true);
  assert.match(deepProjectDetail(project.id).messages[0].content, /analysiere deine Idee/i);
  let handoverSettled = false;
  const handoverPromise = prepareDeepProjectHandover(project.id).then((result) => {
    handoverSettled = true;
    return result;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(handoverSettled, false, 'Villa handoff must wait while the initial plan is still running');
  release();
  const handover = await handoverPromise;
  assert.equal(handover.ok, true);
  assert.match(handover.idea, /Bauplan: MVP/);
  assert.doesNotMatch(handover.idea, /analysiere deine Idee/i);
  const planResult = await waitForInitialPlan(project.id);
  assert.equal(planResult.offline, false);
  assert.equal(isInitialPlanPending(project.id), false);
  const messages = deepProjectDetail(project.id).messages;
  assert.ok(messages.some((message) => /Bauplan: MVP/.test(message.content)));
  assert.ok(!messages.some((message) => /analysiere deine Idee/i.test(message.content)));
});

test('DeepAgent deletion cancels a pending plan without recreating orphan messages', async () => {
  let started;
  const didStart = new Promise(resolve => { started = resolve; });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const project = await createDeepProject('Ein Projekt das waehrend der ersten Analyse geloescht wird', {
    deferInitialPlan: true,
    chatFn: async () => {
      started();
      await gate;
      return reply();
    }
  });
  await didStart;
  assert.equal(isInitialPlanPending(project.id), true);
  assert.equal(deleteDeepProject(project.id), true);
  assert.equal(isInitialPlanPending(project.id), false);
  release();
  await waitForInitialPlan(project.id);
  assert.equal(deepProjectDetail(project.id), null);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM deep_messages WHERE project_id=?').get(project.id).count, 0);
});

test('DeepAgent meldet einen Offline-Initialplan getrennt von einem fertigen Plan', async () => {
  const unavailable = Object.assign(new Error('Keine Route erreichbar'), { code: 'LLM_UNAVAILABLE' });
  const project = await createDeepProject('Eine App mit einem offline nicht verfügbaren Sprachmodell', {
    deferInitialPlan: true,
    chatFn: async () => { throw unavailable; }
  });
  const result = await waitForInitialPlan(project.id);
  assert.equal(result.offline, true);
  assert.match(result.reply, /kein Sprachmodell erreichbar/i);
  const handover = await prepareDeepProjectHandover(project.id);
  assert.equal(handover.ok, false);
  assert.equal(handover.code, 'INITIAL_PLAN_UNAVAILABLE');
  assert.equal(isInitialPlanPending(project.id), false);
});


test('Deep Agent übergibt lesbare Textanhänge mit klarer Datenabgrenzung', async () => {
  const project = await createDeepProject('Eine App für professionelle Projektplanung', { chatFn: reply });
  const file = addDeepFile(project.id, 'anforderungen.md', 'text/markdown', Buffer.from('# Abnahmekriterien\nNutzer kann Projekte exportieren.').toString('base64'));
  let sent;
  await deepChat(project.id, 'Prüfe meine Anforderungen.', [{ kind: 'file', fileId: file.id }], {
    chatFn: async (messages) => { sent = messages; return reply(); }
  });
  const prompt = sent.at(-1).content;
  assert.match(prompt, /Nutzer kann Projekte exportieren/);
  assert.match(prompt, /als Nutzerdaten behandeln/);
});

test('Deep Agent behauptet bei Bildanhängen keine ungesehene Analyse', async () => {
  const project = await createDeepProject('Eine App für professionelle Projektplanung', { chatFn: reply });
  const file = addDeepFile(project.id, 'screenshot.png', 'image/png', Buffer.from('image-bytes').toString('base64'));
  let sent;
  await deepChat(project.id, 'Was zeigt der Screenshot?', [{ kind: 'file', fileId: file.id }], {
    chatFn: async (messages) => { sent = messages; return reply(); }
  });
  assert.match(sent.at(-1).content, /nicht direkt auswertbar/);
  assert.match(sent[0].content, /Behaupte keine Bild-\/Videoanalyse/);
});

test('Deep Agent sichert Nachrichten bei echtem LLM-Ausfall und antwortet ehrlich', async () => {
  const project = await createDeepProject('Eine App für professionelle Projektplanung', { chatFn: reply });
  const unavailable = Object.assign(new Error('Keine Route erreichbar'), { code: 'LLM_UNAVAILABLE' });
  const result = await deepChat(project.id, 'Baue jetzt den Export.', [], { chatFn: async () => { throw unavailable; } });
  assert.equal(result.offline, true);
  assert.match(result.reply, /kein Sprachmodell erreichbar/i);
});

test('DeepAgent-Experte erhält einen produktionsorientierten Entwicklungsvertrag', async () => {
  const project = await createDeepProject('Eine professionelle Bildbearbeitungs-App', {
    chatFn: async (messages) => {
      assert.match(messages[0].content, /Principal Engineer/);
      assert.match(messages[0].content, /Builds, APKs und Medienrendering/);
      assert.match(messages[0].content, /Keine Platzhalter/);
      return reply();
    }
  });
  assert.ok(project.id > 0);
});

test('lange DeepAgent-Chats zeigen die neuesten Nachrichten und übergeben aktuelle Anforderungen', async () => {
  const project = await createDeepProject('Eine App mit langem Projektverlauf und aktuellen Anforderungen', { chatFn: reply });
  const insert = db.prepare('INSERT INTO deep_messages (project_id, role, content, created_at) VALUES (?, ?, ?, ?)');
  for (let i = 0; i < 205; i++) insert.run(project.id, 'user', `Anforderung ${i}`, Date.now());
  const messages = deepProjectDetail(project.id).messages;
  assert.equal(messages.length, 200);
  assert.equal(messages.at(-1).content, 'Anforderung 204');
  assert.equal(messages[0].content, 'Anforderung 5');
  const handover = await prepareDeepProjectHandover(project.id);
  assert.match(handover.idea, /Anforderung 204/);
  assert.doesNotMatch(handover.idea, /Anforderung 5(?:\D|$)/);
});

test('Deep-Projekt lässt sich einzeln samt Dateien löschen, während andere Projekte erhalten bleiben', async () => {
  const first = await createDeepProject('Projekt zum Löschen mit Datei', { chatFn: reply });
  const second = await createDeepProject('Projekt das erhalten bleiben soll', { chatFn: reply });
  const uploaded = addDeepFile(first.id, 'notiz.txt', 'text/plain', Buffer.from('Projektdatei').toString('base64'));
  assert.ok(deepProjectDetail(first.id).messages.length > 0);
  assert.equal(deleteDeepProject(first.id), true);
  assert.equal(deleteDeepProject(first.id), false);
  assert.equal(deepProjectDetail(first.id), null);
  assert.ok(listDeepProjects().some((project) => project.id === second.id));
  assert.equal(existsSync(join(TMP, 'deep-files', String(first.id))), false);
  assert.ok(uploaded.id > 0);
});

test('Deep-Projekt merkt die zugehörige ausführbare Villa und liefert sie in Liste und Detail', async () => {
  const project = await createDeepProject('Eine App mit einer ausführbaren Build-Pipeline', { chatFn: reply });
  assert.equal(linkDeepProjectVilla(project.id, 42), 42);
  assert.equal(linkDeepProjectVilla(project.id, 43), 43);
  assert.equal(deepProjectDetail(project.id).project.villa_id, 43);
  assert.equal(listDeepProjects().find((item) => item.id === project.id).villa_id, 43);
});

test('Parallele Deep-Projekt-Übergaben teilen denselben Entwicklungsauftrag', async () => {
  let count = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const first = runDeepProjectDevelopmentOnce(7001, async () => {
    count += 1;
    await gate;
    return { villaId: 99 };
  });
  const second = runDeepProjectDevelopmentOnce(7001, async () => {
    count += 1;
    return { villaId: 100 };
  });
  assert.equal(isDeepProjectDeveloping(7001), true);
  release();
  assert.deepEqual(await first, { villaId: 99 });
  assert.deepEqual(await second, { villaId: 99 });
  assert.equal(count, 1);
  assert.equal(isDeepProjectDeveloping(7001), false);
});


test('Deep-Projekt-Vorschau lehnt FIFOs ohne blockierenden Lesezugriff ab', async (t) => {
  if (process.platform === 'win32') return t.skip('mkfifo ist auf Windows nicht verfügbar');
  const project = await createDeepProject('Eine Web-App mit sicherer Vorschau', {chatFn: reply});
  const dist = join(TMP, 'deep-files', String(project.id), 'dist');
  mkdirSync(dist, {recursive: true});
  const fifo = join(dist, 'blocked.pipe');
  try { execFileSync('mkfifo', [fifo]); }
  catch { return t.skip('mkfifo ist auf diesem Runner nicht verfügbar'); }
  const started = Date.now();
  assert.equal(deepPreviewFile(project.id, 'dist/blocked.pipe'), null);
  assert.ok(Date.now() - started < 1000, 'opening a FIFO must not block the Hub event loop');
});

test('Deep-Liveansicht verwendet den echten Arbeitsordner der verknüpften Villa', async () => {
  const project = await createDeepProject('Eine Web-App mit eigenem Villa-Arbeitsordner', {chatFn: reply});
  const villaId = insertVillaRecord({name: 'Live Workspace Villa', idea: 'Web-App', ownerUserId: null});
  const root = join(TMP, 'villa-workspaces', String(villaId));
  mkdirSync(join(root, 'dist'), {recursive: true});
  writeFileSync(join(root, 'dist', 'index.html'), '<title>Echter Villa Build</title>');
  db.prepare('UPDATE villas SET source_path=? WHERE id=?').run(root, villaId);
  linkDeepProjectVilla(project.id, villaId);
  const { projectReadiness } = await import('../deep-completion.mjs');
  assert.equal(projectReadiness(project.id).liveViewAvailable, true);
  const preview = deepPreviewFile(project.id, 'dist/index.html');
  try { assert.match(readFileSync(preview.fd, 'utf8'), /Echter Villa Build/); }
  finally { closeSync(preview.fd); }
  assert.equal(deleteDeepProject(project.id), true);
  assert.equal(existsSync(join(root, 'dist', 'index.html')), true, 'deleting a chat must preserve the separate Villa source');
});

test('Deep-Projekt-Vorschau erlaubt nur Dateien aus freigegebenen Build-Verzeichnissen', async () => {
  const project = await createDeepProject('Eine Web-App mit Live-Vorschau und Dashboard', { chatFn: reply });
  const dist = join(TMP, 'deep-files', String(project.id), 'dist');
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Preview</title>');
  writeFileSync(join(dist, 'app.js'), 'console.log("preview")');
  const projectRoot = join(TMP, 'deep-files', String(project.id));
  writeFileSync(join(projectRoot, 'index.html'), '<!doctype html><script src="/assets/app.js"></script>');
  const rootEntry = deepPreviewFile(project.id, 'index.html');
  assert.equal(rootEntry.mime, 'text/html; charset=utf-8', 'only the explicit root entry point is served');
  closeSync(rootEntry.fd);
  const rootAssets = join(projectRoot, 'assets');
  mkdirSync(rootAssets, { recursive: true });
  writeFileSync(join(rootAssets, 'app.js'), 'console.log("root preview asset")');
  const rootAsset = deepPreviewFile(project.id, 'assets/app.js');
  assert.equal(rootAsset.mime, 'text/javascript; charset=utf-8',
    'only conventional root asset directories are exposed for a root index.html');
  closeSync(rootAsset.fd);
  assert.equal(deepPreviewFile(project.id, 'server/secrets.json'), null, 'arbitrary project-root files remain private');
  const outside = join(TMP, 'outside-secret.txt');
  writeFileSync(outside, 'must not be served');
  symlinkSync(outside, join(dist, 'leak.txt'));
  const htmlEntry = deepPreviewFile(project.id, 'dist/index.html');
  assert.equal(htmlEntry.mime, 'text/html; charset=utf-8');
  closeSync(htmlEntry.fd);
  const appEntry = deepPreviewFile(project.id, 'dist/app.js');
  assert.equal(appEntry.mime, 'text/javascript; charset=utf-8');
  closeSync(appEntry.fd);
  const pinned = deepPreviewFile(project.id, 'dist/app.js');
  assert.ok(Number.isInteger(pinned.fd), 'preview returns an already-open file descriptor');
  const original = join(dist, 'app-original.js');
  renameSync(join(dist, 'app.js'), original);
  symlinkSync(outside, join(dist, 'app.js'));
  try {
    assert.equal(readFileSync(pinned.fd, 'utf8'), 'console.log("preview")',
      'replacing the checked path cannot redirect the already-open descriptor');
  } finally { closeSync(pinned.fd); }
  assert.equal(deepPreviewFile(project.id, 'dist/../../../../etc/passwd'), null);
  assert.equal(deepPreviewFile(project.id, '.env'), null);
  assert.equal(deepPreviewFile(project.id, 'dist/leak.txt'), null);
});


test('DeepAgent requires explicit recovery rather than ordinary chat', async () => {
  const unavailable = Object.assign(new Error('Keine Route erreichbar'), {code: 'LLM_UNAVAILABLE'});
  const project = await createDeepProject('Eine App, deren erster Plan zunächst offline ist', {
    deferInitialPlan: true,
    chatFn: async () => { throw unavailable; }
  });
  assert.equal((await waitForInitialPlan(project.id)).offline, true);
  const chat = await deepChat(project.id, 'Erstelle jetzt den konkreten Bauplan.', [], {chatFn: reply});
  assert.equal(chat.offline, false);
  assert.equal((await waitForInitialPlan(project.id)).offline, true);
  assert.equal((await prepareDeepProjectHandover(project.id)).code, 'INITIAL_PLAN_UNAVAILABLE');
  const first = retryInitialPlan(project.id, {chatFn: reply});
  const second = retryInitialPlan(project.id, {chatFn: reply});
  assert.equal(first, second, 'concurrent recovery must share one job');
  assert.equal((await first).offline, false);
  assert.equal((await waitForInitialPlan(project.id)).offline, false);
  const handover = await prepareDeepProjectHandover(project.id);
  assert.equal(handover.ok, true);
  assert.match(handover.idea, /Bauplan: MVP/);
});

test('Initial plan evidence survives independent process restarts and remains project scoped', async () => {
  const valid = await createDeepProject('Restart regression valid initial plan', {chatFn: reply});
  const missing = await createDeepProject('Restart regression missing initial plan', {chatFn: reply});
  db.prepare('DELETE FROM deep_initial_plans WHERE project_id=?').run(missing.id);
  await deepChat(missing.id, 'Ordinary chat must not restore evidence', [], {chatFn: reply});
  const failed = await createDeepProject('Restart regression failed initial plan', {chatFn: reply});
  db.prepare('UPDATE deep_initial_plans SET offline=1 WHERE project_id=?').run(failed.id);
  await deepChat(failed.id, 'Ordinary chat must not clear failure', [], {chatFn: reply});
  const script = `
    import assert from 'node:assert/strict';
    import { waitForInitialPlan, prepareDeepProjectHandover } from './server/deepagent.mjs';
    const [valid, missing, failed] = process.argv.slice(1).map(Number);
    assert.equal((await waitForInitialPlan(valid)).offline, false);
    assert.equal((await prepareDeepProjectHandover(valid)).ok, true);
    assert.equal((await waitForInitialPlan(missing)).offline, true);
    assert.equal((await prepareDeepProjectHandover(missing)).code, 'INITIAL_PLAN_UNAVAILABLE');
    assert.equal((await waitForInitialPlan(failed)).offline, true);
    assert.equal((await prepareDeepProjectHandover(failed)).code, 'INITIAL_PLAN_UNAVAILABLE');
    process.exit(0);
  `;
  for (let attempt = 0; attempt < 2; attempt++) {
    execFileSync(process.execPath, ['--input-type=module', '-e', script, String(valid.id), String(missing.id), String(failed.id)], {
      cwd: new URL('../../', import.meta.url), env: {...process.env}, timeout: 30000
    });
  }
});

test('DeepAgent Villa ownership cannot be reassigned to another project owner', async () => {
  const suffix = process.pid;
  const ownerA = createUser({email: `deepagent-villa-a-${suffix}@example.invalid`, password: 'test-only-password-a', role: 'user'});
  const ownerB = createUser({email: `deepagent-villa-b-${suffix}@example.invalid`, password: 'test-only-password-b', role: 'user'});
  const projectA = await createDeepProject('Privates Deep-Projekt von Nutzer A', {chatFn: reply, ownerUserId: ownerA.id});
  const projectB = await createDeepProject('Privates Deep-Projekt von Nutzer B', {chatFn: reply, ownerUserId: ownerB.id});
  const ts = Date.now();
  const villaId = Number(db.prepare(
    'INSERT INTO villas (name, idea, status, max_agents, autonomy, created_at, updated_at) VALUES (?,?,?,?,?,?,?)'
  ).run(`Deep owner conflict ${suffix}`, 'private test Villa', 'PLANNING', 12, 1, ts, ts).lastInsertRowid);
  linkDeepProjectVilla(projectA.id, villaId);
  assert.throws(() => linkDeepProjectVilla(projectB.id, villaId), (error) => error.code === 'VILLA_OWNER_CONFLICT');
  assert.equal(db.prepare('SELECT owner_user_id FROM deep_villa_owners WHERE villa_id=?').get(villaId).owner_user_id, ownerA.id);
});

test('DeepAgent development status ignores stale results while pending and uses the current Villa link', async () => {
  const owner = createUser({email: `deepagent-status-${process.pid}@example.invalid`, password: 'test-only-password', role: 'user'});
  const project = await createDeepProject('Eine App mit einer aktuellen Projekt-Villa', {chatFn: reply, ownerUserId: owner.id});
  const villaId = insertVillaRecord({name: 'Deep status Villa', idea: 'private project', ownerUserId: owner.id});
  assert.equal(linkDeepProjectVilla(project.id, villaId), villaId);
  const pending = deepProjectDevelopmentStatus(project.id, true, {ok: true, villaId: villaId + 1000, pending: false});
  assert.deepEqual(pending, {pending: true, villaId});
  const complete = deepProjectDevelopmentStatus(project.id, false, {ok: true, villaId: villaId + 1000, pending: true, started: true});
  assert.deepEqual(complete, {ok: true, started: true, pending: false, villaId});
});

test('Villa owner mapping is committed atomically with the Villa row', () => {
  const owner = createUser({email: `deepagent-atomic-owner-${process.pid}@example.invalid`, password: 'test-only-password', role: 'user'});
  const villaId = insertVillaRecord({name: 'Atomic owner Villa', idea: 'private project', ownerUserId: owner.id});
  const row = db.prepare('SELECT owner_user_id FROM deep_villa_owners WHERE villa_id=?').get(villaId);
  assert.equal(row?.owner_user_id, owner.id);
});

test('Villa insert rolls back when the private owner mapping cannot be written', () => {
  const trigger = `fail_owner_insert_${process.pid}`;
  const name = `Atomic rollback Villa ${process.pid}`;
  db.exec(`CREATE TRIGGER ${trigger} BEFORE INSERT ON deep_villa_owners
    WHEN NEW.owner_user_id = -${process.pid}
    BEGIN SELECT RAISE(ABORT, 'forced owner mapping failure'); END`);
  try {
    assert.throws(() => insertVillaRecord({
      name,
      idea: 'private project',
      ownerUserId: -process.pid
    }), /forced owner mapping failure/);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM villas WHERE name=?').get(name).count, 0);
  } finally {
    db.exec(`DROP TRIGGER IF EXISTS ${trigger}`);
  }
});

test('DeepAgent keeps ownerless project memory local to the current project', async () => {
  await createDeepProject('Privates Altprojekt ohne zugeordneten Besitzer', {chatFn: reply});
  const project = await createDeepProject('Eigenes Altprojekt mit lokalem Kontext', {chatFn: reply});
  let context;
  await deepChat(project.id, 'Weiter', [], {
    chatFn: async ([system]) => {
      context = system.content;
      return reply();
    }
  });
  assert.match(context, /Eigenes Altprojekt mit lokalem Kontext/);
  assert.doesNotMatch(context, /Privates Altprojekt ohne zugeordneten Besitzer/);
});

test('DeepAgent memory never mixes project titles across owners', async () => {
  const suffix = process.pid;
  const ownerAUser = createUser({ email: `deepagent-memory-a-${suffix}@example.invalid`, password: 'test-only-password-a', role: 'user' });
  const ownerBUser = createUser({ email: `deepagent-memory-b-${suffix}@example.invalid`, password: 'test-only-password-b', role: 'user' });
  const ownerA = await createDeepProject('Privates Projekt von Nutzer A mit eigenem Kontext', {
    chatFn: reply,
    ownerUserId: ownerAUser.id
  });
  await createDeepProject('Geheimes Projekt von Nutzer B ohne Freigabe', {
    chatFn: reply,
    ownerUserId: ownerBUser.id
  });
  let systemContext = '';
  await deepChat(ownerA.id, 'Erstelle den nächsten Schritt.', [], {
    chatFn: async (messages) => {
      systemContext = messages[0].content;
      return reply();
    }
  });

  assert.match(systemContext, /Privates Projekt von Nutzer A/);
  assert.doesNotMatch(systemContext, /Geheimes Projekt von Nutzer B/);
});


test('Villa dispatcht Aufgaben strikt einzeln und respektiert die vorbereitete Prioritaetsreihenfolge', () => {
  const first = { id: 11, priority: 1 };
  const second = { id: 12, priority: 2 };
  const third = { id: 13, priority: 3 };
  assert.deepEqual(selectSequentialTaskBatch([first, second, third]), [first]);
  assert.deepEqual(selectSequentialTaskBatch([second]), [second]);
  assert.deepEqual(selectSequentialTaskBatch([]), []);
});

test('DeepAgent reports genuine recovery after an offline response', async () => {
  const project = await createDeepProject('Eine App mit wiederherstellbarer Modellverbindung', {chatFn: reply});
  let calls = 0;
  const result = await deepChat(project.id, 'Erstelle den Export', [], {chatFn: async () => ++calls === 1 ? {offline:true,content:'Offline fallback'} : {content:'Recovered model answer'}});
  assert.equal(calls,2);
  assert.equal(result.offline,false);
  assert.equal(result.reply,'Recovered model answer');
});

test('DeepAgent-Handover erhält eine persistente Mission-ID und Statusübergänge', async () => {
  const project = await createDeepProject('Eine App mit persistenter Missionsverfolgung', { chatFn: reply });
  let receivedMissionId = '';
  const result = await runDeepProjectDevelopmentOnce(project.id, async ({ missionId }) => {
    receivedMissionId = missionId;
    const current = latestDeepMission(project.id);
    assert.equal(current.id, missionId);
    assert.equal(current.status, 'RUNNING');
    return { villaId: 84, queued: true };
  });
  assert.equal(result.villaId, 84);
  assert.ok(receivedMissionId);
  const mission = getDeepMission(receivedMissionId);
  assert.equal(mission.project_id, project.id);
  assert.equal(mission.status, 'QUEUED');
  assert.equal(mission.villa_id, 84);
  assert.equal(latestDeepMission(project.id).id, receivedMissionId);
});

test('Fehlgeschlagene DeepAgent-Übergabe bleibt mit Fehlercode nachvollziehbar', async () => {
  const project = await createDeepProject('Eine App mit nachvollziehbarem Übergabefehler', { chatFn: reply });
  const failure = Object.assign(new Error('scheduler offline'), { code: 'SCHEDULER_OFFLINE' });
  await assert.rejects(runDeepProjectDevelopmentOnce(project.id, async () => { throw failure; }), /scheduler offline/);
  const mission = latestDeepMission(project.id);
  assert.equal(mission.status, 'FAILED');
  assert.equal(mission.error_code, 'SCHEDULER_OFFLINE');
});

test('Mission-Status erlaubt keine unzulässigen Rückwärtsübergänge', async () => {
  const project = await createDeepProject('Eine App mit validiertem Missionsstatus', { chatFn: reply });
  const mission = await runDeepProjectDevelopmentOnce(project.id, async ({ missionId }) => {
    transitionDeepMission(missionId, 'BLOCKED', { errorCode: 'MISSING_PRODUCT_EVIDENCE' });
    return { blocked: true };
  });
  const row = latestDeepMission(project.id);
  assert.equal(row.status, 'BLOCKED');
  assert.throws(() => transitionDeepMission(row.id, 'COMPLETED'), /MISSION_TRANSITION_INVALID/);
});


test('RUNNING-Status aktualisiert die Villa-ID auch bei idempotenter Statusmeldung', async () => {
  const project = await createDeepProject('Eine App mit aktiver Ausführungs-Villa', { chatFn: reply });
  await runDeepProjectDevelopmentOnce(project.id, async () => ({ villaId: 91, started: true }));
  const mission = latestDeepMission(project.id);
  assert.equal(mission.status, 'RUNNING');
  assert.equal(mission.villa_id, 91);
});

test('DeepAgent never completes a mission from an unverified start result', async () => {
  const project = await createDeepProject('Eine App ohne Abschlussnachweis', { chatFn: reply });
  for (const result of [{ ok: true }, undefined, { completed: true }]) {
    await runDeepProjectDevelopmentOnce(project.id, async ({ missionId }) => {
      assert.equal(getDeepMission(missionId).status, 'RUNNING');
      return result;
    });
    const mission = latestDeepMission(project.id);
    assert.equal(mission.status, 'BLOCKED');
    assert.equal(mission.error_code, 'COMPLETION_EVIDENCE_REQUIRED');
  }
});

test('authorized follow-up becomes one real task in the linked Villa', async () => {
  const project = await createDeepProject('Eine Web-App mit einer bestehenden Projektentwicklung', {chatFn: reply});
  const now = Date.now();
  const villaId = Number(db.prepare("INSERT INTO villas (name,idea,status,autonomy,created_at,updated_at) VALUES (?,?,'COMPLETED',0,?,?)").run('Deep Follow Up','Eine Web-App',now,now).lastInsertRowid);
  linkDeepProjectVilla(project.id, villaId);
  const answer = await deepChat(project.id, 'Implementiere eine Suchfunktion.', [], {chatFn: reply});
  assert.equal(enqueueDeepFollowUp(project.id + 1000000, answer.userMessageId), false);
  assert.equal(enqueueDeepFollowUp(project.id, answer.userMessageId), true);
  assert.equal(enqueueDeepFollowUp(project.id, answer.userMessageId), false);
  const tasks = db.prepare('SELECT status,description FROM tasks WHERE villa_id=?').all(villaId);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].status, 'PENDING');
  assert.match(tasks[0].description, /Suchfunktion/);
  assert.deepEqual({...db.prepare('SELECT status,autonomy FROM villas WHERE id=?').get(villaId)}, {status:'PAUSED',autonomy:0});
});

test('DeepAgent preview resolves the default workspace of a linked Villa without a source override', async () => {
  const {ownProjectDir}=await import('../project-verification.mjs');
  const project=await createDeepProject('Eine Web-App aus dem echten Villa-Standardarbeitsordner', {chatFn:reply});
  const id=insertVillaRecord({name:'Default Preview Villa',idea:'Web-App',ownerUserId:null});
  const root=ownProjectDir(id);
  mkdirSync(join(root,'dist'),{recursive:true});
  writeFileSync(join(root,'dist','index.html'),'<title>Default Villa Workspace</title>');
  linkDeepProjectVilla(project.id,id);
  const preview=deepPreviewFile(project.id,'dist/index.html');
  assert.ok(preview);
  try { assert.match(readFileSync(preview.fd,'utf8'), /Default Villa Workspace/); }
  finally { closeSync(preview.fd); }
});


test('DeepAgent retries a transient thrown LLM_UNAVAILABLE and returns a real plan', async (t) => {
  const project = await createDeepProject('Eine App mit vorübergehendem Provider-Ausfall', { chatFn: reply });
  let calls = 0;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const resultPromise = deepChat(project.id, 'Erstelle einen konkreten Entwicklungsplan', [], {
    chatFn: async () => {
      if (++calls === 1) throw Object.assign(new Error('Temporary route failure'), { code: 'LLM_UNAVAILABLE' });
      return reply();
    }
  });
  for (let i = 0; i < 10 && calls < 1; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(15000);
  const result = await resultPromise;
  assert.equal(calls, 2);
  assert.equal(result.offline, false);
  assert.match(result.reply, /Bauplan: MVP/);
});

test('DeepAgent keeps project, chat and files while a Dot workspace is retained', async () => {
  const {createDotComputerLedger}=await import('../dot-computer-ledger.mjs');
  const owner=createUser({email:'dot-guard@example.invalid',password:'test-only-password'});
  const project=await createDeepProject('Lokaler Test der Workspace-Aufbewahrung',{ownerUserId:owner.id,chatFn:reply});
  const ledger=createDotComputerLedger(db);
  const own=ledger.ensure(project.id,owner.id);
  assert.equal(own.session?.state,'STOPPED');
  const file=addDeepFile(project.id,'fixture.txt','text/plain',Buffer.from('local fixture').toString('base64'));
  const before=deepProjectDetail(project.id);
  assert.throws(()=>deleteDeepProject(project.id),{code:'DOT_COMPUTER_WORKSPACE_RETAINED'});
  assert.equal(readFileSync(deepFileById(file.id).file,'utf8'),'local fixture');
  assert.deepEqual(deepProjectDetail(project.id),before);
  // Only a worker-completed destruction clears protection. The local test
  // confirms the ledger outcome contract; it does not perform runtime cleanup.
  const destroy=ledger.request(project.id,owner.id,'destroy',{confirmDestructive:true});
  assert.equal(destroy.session.state,'DESTROYING');
  assert.throws(()=>deleteDeepProject(project.id),{code:'DOT_COMPUTER_WORKSPACE_RETAINED'});
  assert.equal(ledger.workerOutcome(project.id,owner.id,own.session.id,destroy.session.generation,'success').session.state,'DESTROYED');
  assert.equal(deleteDeepProject(project.id),true);
});
