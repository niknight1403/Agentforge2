import './_env.mjs';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../db.mjs';
import { CAPABILITIES, QUALITY_GATE, createUltraAgent, evaluateNextAction, recordLesson, ultraStatus } from '../ultra-agent.mjs';

beforeEach(()=>{
  for(const t of ['ultra_lessons','ultra_state','tasks','agents','memories','villas']) db.prepare(`DELETE FROM ${t}`).run();
});
function makeVilla(){
  return Number(db.prepare('INSERT INTO villas(name,idea,status,autonomy,created_at,updated_at) VALUES (?,?,?,?,?,?)')
    .run('Test Villa','Produkt bauen','PAUSED',0,1,1).lastInsertRowid);
}
function task(id,status){db.prepare('INSERT INTO tasks(villa_id,title,status,created_at,updated_at) VALUES (?,?,?,?,?)').run(id,status,status,1,1);}

test('Ultra-Agent exponiert Capability Registry und sichere Security-Grenze',()=>{
  const security=CAPABILITIES.find(c=>c.id==='security');
  assert.ok(CAPABILITIES.length>=15);assert.match(security.note,/autorisiert/i);assert.ok(security.level<=2);
});

test('Autopilot aktiviert Villa, waehlt Arbeit und startet idempotent',async()=>{
  const id=makeVilla();task(id,'PENDING');let starts=0,running=false;
  const ultra=createUltraAgent({isRunning:()=>running,startVilla:async()=>{starts++;running=true;return {started:id};}});
  ultra.setEnabled(id,true);
  const out=await ultra.tick(id);
  assert.equal(out.decision.action,'EXECUTE');assert.equal(out.started,true);assert.equal(starts,1);
  const again=await ultra.tick(id);assert.equal(again.started,false);assert.equal(starts,1);
  assert.equal(db.prepare('SELECT autonomy FROM villas WHERE id=?').get(id).autonomy,1);
});

test('Fehler priorisieren Heilung und Lessons bleiben persistent',()=>{
  const id=makeVilla();task(id,'FAILED');
  const ultra=createUltraAgent();ultra.setEnabled(id,true);
  assert.equal(evaluateNextAction(id).action,'HEAL');
  recordLesson(id,{content:'Timeout braucht Failover',score:90});
  assert.equal(ultraStatus(id).lessons,1);
});

test('Quality Gate lehnt DONE-Aufgabentitel ohne Build-, Test- und Smoke-Nachweis ab',()=>{
  const id=makeVilla();task(id,'DONE');
  const ultra=createUltraAgent();ultra.setEnabled(id,true);
  const s=ultraStatus(id);
  assert.equal(s.qualityGate,QUALITY_GATE);assert.equal(s.gatePassed,false);
  assert.ok(s.qualityScore<QUALITY_GATE);assert.ok(s.delivery.blockers.length>0);
  assert.equal(evaluateNextAction(id).action,'IMPROVE');
});

test('Deaktivieren stoppt nur laufende eigene Villa und nimmt Autonomie weg',()=>{
  const id=makeVilla();let stopped=0;
  const ultra=createUltraAgent({isRunning:x=>x===id,stopVilla:()=>{stopped++;return true;}});
  ultra.setEnabled(id,true);ultra.setEnabled(id,false);
  assert.equal(stopped,1);assert.equal(db.prepare('SELECT autonomy FROM villas WHERE id=?').get(id).autonomy,0);
});

test('Tick protokolliert nur vom Scheduler bestätigte Starts der eigenen Villa',async()=>{
  const id=makeVilla();
  let dispatch;
  const ultra=createUltraAgent({startVilla:async()=>dispatch});
  ultra.setEnabled(id,true);
  for (const [result,expected,error] of [
    [{active:[id], queue:[]},true,''],
    [{active:[id+1], queue:[id]},false,''],
    [{retrying:[id]},false,''],
    [{refused:id, refusedCode:'FOCUS_ACTIVE', active:[id]},false,'FOCUS_ACTIVE'],
    [{started:false},false,'']
  ]) {
    dispatch=result;
    const out=await ultra.tick(id);
    assert.equal(out.started,expected);
    assert.equal(out.error,error);
    const audit=db.prepare("SELECT result FROM audit WHERE villa_id=? AND tool='ultra:tick' ORDER BY id DESC LIMIT 1").get(id);
    assert.equal(JSON.parse(audit.result).started,expected);
  }
});
