// Scheduler-Tests: weiteste Villa zuerst, Slot-Grenze, Nachruecken.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.VF_DB = join(mkdtempSync(join(tmpdir(), 'vf-sched-')), 'test.db');
// Selbst ueberhoehte Konfigurationen duerfen nie mehr als zwei Villen starten.
process.env.VF_VILLA_SLOTS = '9';
const { db, now } = await import('../db.mjs');
const { villaRanking, enqueueVillas, configureScheduler, schedulerStatus, cancelScheduledVilla, scheduleVilla, _resetScheduler } = await import('../scheduler.mjs');

function villa(name, done, open, failed = 0) {
  const t = now();
  const id = Number(db.prepare('INSERT INTO villas (name, idea, status, autonomy, created_at, updated_at) VALUES (?,?,?,?,?,?)').run(name, 'i', 'RUNNING', 1, t, t).lastInsertRowid);
  const add = (status, n) => { for (let i = 0; i < n; i++) db.prepare('INSERT INTO tasks (villa_id, title, description, status, priority, created_at, updated_at) VALUES (?,?,?,?,?,?,?)').run(id, 't', 'd', status, 5, t, t); };
  add('DONE', done); add('PENDING', open); add('FAILED', failed);
  return id;
}

test('Rangfolge: meister Fortschritt zuerst, Fehler kosten', () => {
  const low = villa('Anfang', 1, 9);
  const high = villa('Fast fertig', 9, 1);
  const clean = villa('Sauber', 5, 5, 0);
  const faulty = villa('Fehlerhaft', 5, 5, 4);
  const order = villaRanking().map((r) => r.id);
  assert.ok(order.indexOf(high) < order.indexOf(low), 'weiteste vorn');
  assert.ok(order.indexOf(clean) < order.indexOf(faulty), 'bei gleichem Fortschritt: Fehler zurueck');
});

test('Slot-Grenze: maximal zwei Starts parallel, wartende Queue priorisiert Abschlussgrad', async () => {
  _resetScheduler();
  const a = villa('A', 1, 9);
  const b = villa('B', 9, 1);
  const c = villa('C', 5, 5);
  const d = villa('D', 8, 2);
  const started = [];
  let peak = 0, current = 0;
  const releases = new Map();
  configureScheduler({ start: (id) => new Promise((resolve) => {
    started.push(id); current += 1; peak = Math.max(peak, current);
    releases.set(id, () => { current -= 1; resolve(); });
  }) });
  enqueueVillas([a, b, c, d]);
  assert.deepEqual(started, [a, b], 'nur die ersten zwei Anforderungen starten');
  assert.equal(schedulerStatus().queued, 2);
  releases.get(b)();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(started, [a, b, d], 'B fertig -> fast fertige Villa D rueckt nach');
  releases.get(d)();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(started, [a, b, d, c], 'D fertig -> Villa C rueckt nach');
  releases.get(c)(); releases.get(a)();
  await new Promise((r) => setImmediate(r));
  assert.ok(peak <= 2, `Spitze ${peak} ueber Grenze`);
});

test('Einzelstopp entfernt nur die gewaehlte Villa aus der Warteschlange', () => {
  _resetScheduler();
  const a = villa('Aktiv A', 1, 2), b = villa('Aktiv B', 2, 1), queued = villa('Wartend', 0, 5);
  configureScheduler({ start: () => new Promise(() => {}) });
  enqueueVillas([a, b, queued]);
  assert.equal(schedulerStatus().active.length, 2);
  assert.deepEqual(schedulerStatus().queue, [queued]);
  assert.equal(cancelScheduledVilla(queued), true);
  assert.equal(cancelScheduledVilla(queued), false);
  assert.equal(schedulerStatus().queued, 0);
  _resetScheduler();
});

test('Doppeltes Einreihen startet nur einmal', async () => {
  _resetScheduler();
  const v = villa('Einmal', 3, 3);
  let calls = 0;
  configureScheduler({ start: () => { calls += 1; return new Promise(() => {}); } });
  enqueueVillas([v]); enqueueVillas([v]);
  assert.equal(calls, 1);
});

test('Warteschlange priorisiert den schnellsten belegbaren Produktabschluss', async () => {
  _resetScheduler();
  const activeA = villa('Aktiv A', 0, 10), activeB = villa('Aktiv B', 0, 10);
  const earlyButRaw = villa('Frueh eingereiht', 1, 9);
  const nearDone = villa('Fast fertig', 9, 1);
  const started = [], releases = new Map();
  configureScheduler({ start: (id) => new Promise((resolve) => {
    started.push(id);
    releases.set(id, resolve);
  }) });
  enqueueVillas([activeA, activeB, earlyButRaw, nearDone]);
  assert.deepEqual(started, [activeA, activeB], 'laufende Slots werden nicht verdraengt');
  assert.deepEqual(schedulerStatus().queue, [nearDone, earlyButRaw], 'wartende Villa mit hoechstem Abschlussgrad steht vorne');
  releases.get(activeA)({ status: 'COMPLETED' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(started, [activeA, activeB, nearDone], 'naechster freier Slot erzeugt zuerst den schnellsten Abschluss');
  for (const release of releases.values()) release({ status: 'COMPLETED' });
  await new Promise((resolve) => setImmediate(resolve));
  _resetScheduler();
});

test('produktionsfokus aktiviert CyberSarah und Revenue Engine, entfernt Legacy-Villen', async () => {
  _resetScheduler();
  const other = villa('Andere Villa', 2, 2);
  const a = villa('CyberSarah Villa', 2, 2);
  const b = villa('Autonomous Revenue Engine - Target 7K EUR MRR', 1, 3);
  const legacyNew = villa('testneu', 1, 2);
  const legacyOld = villa('Test Villa', 0, 1);
  const rootId = Number(db.prepare('INSERT INTO agents (villa_id,name,role,is_root,created_at,last_active_at) VALUES (?,?,?,?,?,?)').run(a, 'DeepAgent', 'ROOT', 1, now(), now()).lastInsertRowid);
  db.prepare('INSERT INTO messages (villa_id,agent_id,role,content,created_at) VALUES (?,?,?,?,?)').run(legacyOld, 999, 'user', 'remove me', now());

  await import('../scripts/focus-test-villa.mjs');

  assert.equal(db.prepare('SELECT id FROM villas WHERE id=?').get(legacyNew), undefined);
  assert.equal(db.prepare('SELECT id FROM villas WHERE id=?').get(legacyOld), undefined);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM tasks WHERE villa_id=?').get(legacyOld).count, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM messages WHERE villa_id=?').get(legacyOld).count, 0);
  assert.equal(db.prepare('SELECT autonomy FROM villas WHERE id=?').get(other).autonomy, 0);
  assert.equal(db.prepare('SELECT status FROM villas WHERE id=?').get(other).status, 'PAUSED');
  assert.equal(db.prepare('SELECT autonomy FROM villas WHERE id=?').get(a).autonomy, 1);
  assert.equal(db.prepare('SELECT autonomy FROM villas WHERE id=?').get(b).autonomy, 1);
  assert.equal(db.prepare('SELECT status FROM villas WHERE id=?').get(a).status, 'RUNNING');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM agents WHERE villa_id=? AND is_root=1').get(a).count, 1);
  assert.equal(db.prepare('SELECT id FROM agents WHERE id=?').get(rootId).id, rootId);
  assert.equal(db.prepare("SELECT value FROM control_settings WHERE key='villaFocusId'").get(), undefined);

  const started = [];
  configureScheduler({ start: async (id) => { started.push(id); return new Promise(() => {}); } });
  db.prepare("INSERT OR REPLACE INTO control_settings(key,value) VALUES ('villaFocusId',?)").run(String(a));
  assert.equal(schedulerStatus().slots, 2, 'Fokus behaelt die feste Zwei-Spuren-Grenze');
  const enq = enqueueVillas([other, a, b]);
  assert.ok(enq.active.includes(a) && enq.active.includes(b), 'beide Produktionsvillaen laufen');
  assert.ok(db.prepare('SELECT autonomy FROM villas WHERE id=?').get(other).autonomy === 0, 'geparkte Villa bleibt autonomy 0');
  db.prepare('DELETE FROM control_settings');
  _resetScheduler();
});


test('Finish-before-rotation mode persists per villa for restarts', async () => {
  _resetScheduler();
  const { villaRunToCompletion, setVillaRunToCompletion } = await import('../scheduler.mjs');
  const a = villa('Abschluss A', 0, 2);
  const b = villa('Abschluss B', 0, 2);
  assert.equal(villaRunToCompletion(a), false);
  assert.equal(setVillaRunToCompletion(a, true), true);
  assert.equal(villaRunToCompletion(a), true);
  assert.equal(villaRunToCompletion(b), false, 'finish mode must be isolated per villa');
  setVillaRunToCompletion(a, false);
  assert.equal(villaRunToCompletion(a), false);
});

test('Neustart setzt den gespeicherten Abschlussmodus fuer jede Villa fort', async () => {
  _resetScheduler();
  const { setVillaRunToCompletion } = await import('../scheduler.mjs');
  const { configureResumeScheduler } = await import('../resume.mjs');
  const id = villa('Wiederaufnahme Abschluss', 1, 2);
  setVillaRunToCompletion(id, true);
  let received;
  configureResumeScheduler({ start: async (villaId, options) => { received = { villaId, options }; } });
  enqueueVillas([id]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(received.villaId, id);
  assert.equal(received.options.runToCompletion, true);
  assert.equal(received.options.concurrency, 0);
  _resetScheduler();
});

test('Unfertige Abschlussvilla reserviert ihren Slot waehrend des Backoffs', async () => {
  _resetScheduler();
  const a = villa('Unfertig A', 0, 2), b = villa('Aktiv B', 0, 2), c = villa('Wartend C', 0, 2);
  db.prepare('UPDATE villas SET autonomy=1 WHERE id IN (?,?,?)').run(a, b, c);
  let releaseB;
  configureScheduler({ start: (id) => {
    if (id === a) return Promise.resolve({ status: 'PAUSED' });
    if (id === b) return new Promise((resolve) => { releaseB = resolve; });
    return new Promise(() => {});
  } });
  scheduleVilla(a);
  scheduleVilla(b);
  scheduleVilla(c);
  await new Promise((resolve) => setImmediate(resolve));
  const waiting = schedulerStatus();
  assert.deepEqual(waiting.retrying, [a]);
  assert.deepEqual(waiting.active, [b]);
  assert.deepEqual(waiting.queue, [c], 'neue Villa darf reservierten Abschlussplatz nicht uebernehmen');
  releaseB({ status: 'COMPLETED' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(schedulerStatus().active, [c], 'nur die zweite freie Spur startet die naechste Villa');
  cancelScheduledVilla(a);
  _resetScheduler();
});

test('Modellausfall wartet mit Backoff und kann per Stopp abgebrochen werden', async () => {
  _resetScheduler();
  const id = villa('Route wartet', 0, 1);
  db.prepare('UPDATE villas SET autonomy=1 WHERE id=?').run(id);
  configureScheduler({ start: async () => ({ retryAfterMs: 15_000 }) });
  enqueueVillas([id]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(schedulerStatus().retrying, [id]);
  assert.equal(db.prepare('SELECT status FROM villas WHERE id=?').get(id).status, 'WAITING_FOR_MODEL');
  assert.equal(cancelScheduledVilla(id), true);
  assert.deepEqual(schedulerStatus().retrying, []);
  _resetScheduler();
});

test('Modell-wartende Villen werden nach einem Hub-Neustart direkt wieder eingereiht', async () => {
  _resetScheduler();
  db.prepare("UPDATE villas SET autonomy=0 WHERE status IN ('RUNNING','WAITING_FOR_MODEL')").run();
  const id = villa('Route nach Neustart', 0, 1);
  db.prepare("UPDATE villas SET status='WAITING_FOR_MODEL', autonomy=1 WHERE id=?").run(id);
  const { resumePendingVillas } = await import('../resume.mjs');
  const started = [];
  const result = resumePendingVillas({ start: async (villaId, options) => { started.push({ villaId, options }); } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(result.villas, [id]);
  assert.equal(started[0].villaId, id);
  _resetScheduler();
});

test('Sprint 1: queued villas retain independent start options', async () => {
  _resetScheduler();
  const ids = Array.from({length:5},(_,i)=>villa(`Options ${i}`,0,1));
  const seen=[], releases=[];
  configureScheduler({start:(id,options)=>{seen.push({id,options});return new Promise(r=>releases.push(()=>r({status:'COMPLETED'})));}});
  ids.forEach((id,i)=>scheduleVilla(id,{concurrency:i+1,maxRounds:i+2,runToCompletion:i%2===0}));
  releases[0](); await new Promise(r=>setImmediate(r));
  assert.equal(seen[2].options.concurrency,3);
  assert.equal(seen[2].options.maxRounds,4);
  assert.equal(seen[2].options.runToCompletion,true);
  releases[1](); await new Promise(r=>setImmediate(r));
  assert.equal(seen[3].options.concurrency,4);
  assert.equal(seen[3].options.runToCompletion,true);
  releases[2](); await new Promise(r=>setImmediate(r));
  assert.equal(seen[4].options.concurrency,5);
  for(const release of releases)release();
  await new Promise(r=>setImmediate(r));_resetScheduler();
});

test('Sprint 2: caller cannot disable finish-before-rotation', async () => {
  _resetScheduler();const id=villa('Finite',0,1);
  const {villaRunToCompletion}=await import('../scheduler.mjs');
  configureScheduler({start:async()=>({status:'PAUSED'})});
  scheduleVilla(id,{runToCompletion:true});
  await new Promise(r=>setImmediate(r));
  scheduleVilla(id,{runToCompletion:false});
  assert.equal(villaRunToCompletion(id),true);
  await new Promise(r=>setImmediate(r));_resetScheduler();
});

test('Sprint 3: late model failure cannot resurrect a stopped villa', async () => {
 _resetScheduler();const id=villa('Stop race',0,1);
 db.prepare('UPDATE villas SET autonomy=1 WHERE id=?').run(id);
 let finish;configureScheduler({start:()=>new Promise(r=>finish=r)});
 enqueueVillas([id]);cancelScheduledVilla(id);
 finish({retryAfterMs:15000});await new Promise(r=>setImmediate(r));
 assert.deepEqual(schedulerStatus().retrying,[]);
 assert.notEqual(db.prepare('SELECT status FROM villas WHERE id=?').get(id).status,'WAITING_FOR_MODEL');
 _resetScheduler();
});

test('Sprint 4: rejected and synchronous transient failures recover without dropping jobs', async () => {
 for(const sync of [false,true]){
  _resetScheduler();const id=villa('Transient recovery',0,1);
  db.prepare('UPDATE villas SET autonomy=1 WHERE id=?').run(id);
  const error=Object.assign(new Error('do not log credentials'),{status:503});
  configureScheduler({start:()=>{if(sync)throw error;return Promise.reject(error);}});
  enqueueVillas([id]);await new Promise(r=>setImmediate(r));
  assert.deepEqual(schedulerStatus().retrying,[id]);
  assert.deepEqual(schedulerStatus().active,[]);_resetScheduler();
 }
});

test('Sprint 5: retry status exposes bounded timing and a safe reason', async () => {
 _resetScheduler();const id=villa('Retry timing',0,1);
 db.prepare('UPDATE villas SET autonomy=1 WHERE id=?').run(id);
 configureScheduler({start:async()=>({retryAfterMs:90000})});
 const before=Date.now();enqueueVillas([id]);await new Promise(r=>setImmediate(r));
 const info=schedulerStatus().retryDetails[id];
 assert.equal(info.attempt,1);assert.equal(info.reason,'MODEL_UNAVAILABLE');
 assert.ok(info.nextRetryAt>=before+90000&&info.nextRetryAt<=Date.now()+90000);
 cancelScheduledVilla(id);assert.equal(schedulerStatus().retryDetails[id],undefined);_resetScheduler();
});

test('Deleted and terminal villas cannot consume scheduler slots',async()=>{
 _resetScheduler();const ids=['ARCHIVED','STOPPING','COMPLETED'].map(status=>{const id=villa(status,1,0);db.prepare('UPDATE villas SET status=? WHERE id=?').run(status,id);return id;});
 let calls=0;configureScheduler({start:async()=>calls++});enqueueVillas([...ids,99999999]);
 await new Promise(r=>setImmediate(r));assert.equal(calls,0);assert.deepEqual(schedulerStatus().active,[]);_resetScheduler();
});

test('Abschlusslauf parkt nach dem Retry-Budget statt endlos neu zu starten', async () => {
 _resetScheduler();
 process.env.VF_RETRY_MIN_MS='1'; process.env.VF_PRODUCT_RETRY_MAX='2';
 try {
  const id=villa('Deep endlos',0,0);
  db.prepare('UPDATE villas SET autonomy=1 WHERE id=?').run(id);
  configureScheduler({start:async()=>({status:'PAUSED'})});
  scheduleVilla(id,{runToCompletion:true});
  for(let i=0;i<200;i++){
   if(db.prepare('SELECT status FROM villas WHERE id=?').get(id).status==='PAUSED')break;
   await new Promise((r)=>setTimeout(r,5));
  }
  const {villaRunToCompletion}=await import('../scheduler.mjs');
  assert.equal(db.prepare('SELECT status FROM villas WHERE id=?').get(id).status,'PAUSED');
  assert.equal(villaRunToCompletion(id),false,'Parken beendet den Abschlussmodus');
  assert.deepEqual(schedulerStatus().retrying,[]);
 } finally { delete process.env.VF_RETRY_MIN_MS; delete process.env.VF_PRODUCT_RETRY_MAX; _resetScheduler(); }
});


test('Sprint 1: transient retry cap parks villa after max attempts without further timers', async () => {
  _resetScheduler();
  process.env.VF_RETRY_MIN_MS='1'; process.env.VF_TRANSIENT_RETRY_MAX='2';
  try {
    const { villaRunToCompletion } = await import('../scheduler.mjs');
    const id=villa('Transient cap',0,1);
    db.prepare('UPDATE villas SET autonomy=1 WHERE id=?').run(id);
    configureScheduler({start: async () => { throw Object.assign(new Error('x'),{code:'LLM_UNAVAILABLE', retryAfter: 0.001}); }});
    // scheduleVilla setzt runToCompletion=true wie im PRODUCT-Pfad
    scheduleVilla(id,{force:true});
    for(let i=0;i<200;i++){
      if(db.prepare('SELECT status FROM villas WHERE id=?').get(id).status==='PAUSED') break;
      await new Promise((r)=>setTimeout(r,5));
    }
    assert.equal(db.prepare('SELECT status FROM villas WHERE id=?').get(id).status,'PAUSED');
    assert.equal(villaRunToCompletion(id),false);
    assert.ok(!schedulerStatus().retrying.includes(id), 'kein Retry-Timer nach Cap');
    assert.deepEqual(schedulerStatus().retrying,[]);
    // Nach Pause keine weiteren Starts: Timer loeschen und warten - Status bleibt PAUSED
    const before = db.prepare('SELECT status FROM villas WHERE id=?').get(id).status;
    await new Promise((r)=>setTimeout(r,10));
    assert.equal(before,'PAUSED');
    assert.equal(db.prepare('SELECT status FROM villas WHERE id=?').get(id).status,'PAUSED');
  } finally { delete process.env.VF_RETRY_MIN_MS; delete process.env.VF_TRANSIENT_RETRY_MAX; _resetScheduler(); }
});

test('Sprint 1: successful completion before transient cap deletes retryCounts and does not pause', async () => {
  _resetScheduler();
  process.env.VF_RETRY_MIN_MS='1'; process.env.VF_TRANSIENT_RETRY_MAX='8';
  try {
    const id=villa('Transient success before cap',0,1);
    db.prepare('UPDATE villas SET autonomy=1 WHERE id=?').run(id);
    let calls=0;
    configureScheduler({start: async () => {
      calls++;
      if(calls===1) throw Object.assign(new Error('x'),{code:'LLM_UNAVAILABLE', retryAfter: 0.001});
      return {status:'COMPLETED'};
    }});
    scheduleVilla(id,{force:true});
    // Warte bis abgeschlossen (COMPLETED + retrying leer + nicht WAITING)
    for(let i=0;i<200;i++){
      const st=db.prepare('SELECT status FROM villas WHERE id=?').get(id).status;
      if(calls>=2 && !schedulerStatus().retrying.includes(id) && !schedulerStatus().active.includes(id)) break;
      await new Promise((r)=>setTimeout(r,5));
    }
    assert.ok(calls>=2, 'Retry hat stattgefunden');
    assert.notEqual(db.prepare('SELECT status FROM villas WHERE id=?').get(id).status,'PAUSED');
    assert.deepEqual(schedulerStatus().retrying,[]);
    // Erfolg vor Cap loescht retryCounts (Zeile ~206): erneuter Fehlstart wuerde bei 1 beginnen
    // Indirekt pruefbar: nach Erfolg kein PAUSED und keine Timer
    assert.equal(schedulerStatus().retryDetails[id], undefined);
  } finally { delete process.env.VF_RETRY_MIN_MS; delete process.env.VF_TRANSIENT_RETRY_MAX; _resetScheduler(); }
});

test('neural network activation dispatches one run through the configured production scheduler', async () => {
  _resetScheduler();
  const id = villa('Neural dispatch', 0, 1);
  let received;
  configureScheduler({ start: async (villaId, options) => { received = { villaId, options }; return { status: 'COMPLETED' }; } });
  const result = scheduleVilla(id, { concurrency: 0, maxRounds: 6, force: true });
  assert.equal(result.active.includes(id), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(received.villaId, id);
  assert.equal(received.options.runToCompletion, true);
  assert.equal(received.options.maxRounds, 6);
  assert.equal(db.prepare('SELECT autonomy FROM villas WHERE id=?').get(id).autonomy, 1);
  _resetScheduler();
});


test('paused and autonomy-disabled villas are never dispatched from the queue', async () => {
  _resetScheduler();
  const paused = villa('Paused scheduler regression', 0, 1);
  const disabled = villa('Disabled scheduler regression', 0, 1);
  const running = villa('Running scheduler regression', 0, 1);
  db.prepare("UPDATE villas SET status='PAUSED' WHERE id=?").run(paused);
  db.prepare('UPDATE villas SET autonomy=0 WHERE id=?').run(disabled);
  const started = [];
  configureScheduler({ start: async (id) => { started.push(id); return new Promise(() => {}); } });
  enqueueVillas([paused, disabled, running]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(started, [running]);
  _resetScheduler();
});

test('a Villa paused during model backoff is not restarted when its retry timer fires', async (t) => {
  _resetScheduler();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const previous = process.env.VF_RETRY_MIN_MS;
  process.env.VF_RETRY_MIN_MS = '5';
  try {
    const id = villa('Pause during retry regression', 0, 1);
    let starts = 0;
    configureScheduler({
      start: async () => {
        starts += 1;
        throw Object.assign(new Error('model unavailable'), { code: 'LLM_UNAVAILABLE', retryAfter: 0.01 });
      }
    });
    scheduleVilla(id, { force: true });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(db.prepare('SELECT status FROM villas WHERE id=?').get(id).status, 'WAITING_FOR_MODEL');
    db.prepare("UPDATE villas SET status='PAUSED' WHERE id=?").run(id);
    t.mock.timers.tick(40);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(starts, 1);
    assert.equal(db.prepare('SELECT status FROM villas WHERE id=?').get(id).status, 'PAUSED');
  } finally {
    if (previous === undefined) delete process.env.VF_RETRY_MIN_MS;
    else process.env.VF_RETRY_MIN_MS = previous;
    _resetScheduler();
    t.mock.timers.reset();
  }
});


test('an explicit user start resumes a paused Villa, while passive queue dispatch does not', async () => {
  _resetScheduler();
  const id = villa('Explicit resume regression', 0, 1);
  db.prepare("UPDATE villas SET status='PAUSED',autonomy=0 WHERE id=?").run(id);
  let starts = 0;
  configureScheduler({ start: async () => { starts += 1; return new Promise(() => {}); } });
  const status = scheduleVilla(id, { force: true });
  assert.ok(status.active.includes(id) || status.queue.includes(id));
  assert.equal(db.prepare('SELECT status FROM villas WHERE id=?').get(id).status, 'RUNNING');
  assert.equal(db.prepare('SELECT autonomy FROM villas WHERE id=?').get(id).autonomy, 1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(starts, 1);
  _resetScheduler();
});
