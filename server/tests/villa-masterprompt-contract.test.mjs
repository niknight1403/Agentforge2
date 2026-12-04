import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseVillaMasterprompt,VILLA_MASTERPROMPT_SECTIONS,VILLA_MASTERPROMPT_MAX_LENGTH} from '../villa-masterprompt-contract.mjs';

process.env.VF_DB=join(mkdtempSync(join(tmpdir(),'villa-masterprompt-')),'db');
const {db}=await import('../db.mjs');
const {runScout,listProposals}=await import('../scout.mjs');
const {validateMission}=await import('../prompt-refinement.mjs');
const {missionContext}=await import('../villa-configuration.mjs');

const sections=[
 'Baue einen verschlüsselten Exportdienst für Archive; VillaForge Auth trennt Projektrollen.',
 'Nutze Node.js, SQLite und versionierte HTTP-Routen; prüfe /healthz und /readyz.',
 'Validiere Dokument-IDs, verwerfe fremde IDs und exportiere ZIP-Datei plus Prüfsumme.',
 'Free-Route-LLM-Cascade ohne Paid-Fallback; Secrets nur injizieren, nicht speichern.',
 'Implementiere Vertrag, Archivkern, API, Bedienoberfläche, CI und E2E nacheinander.',
 'Vergleiche Exportinhalt und Prüfsumme; verifiziere 403 für falsche Projektzugehörigkeit.'
];
const markdown=(body=sections)=>VILLA_MASTERPROMPT_SECTIONS.map((h,i)=>h+'\n'+body[i]).join('\n\n');
const response=masterprompt=>({title:'Archiv-Export',proposedName:'Archiv-Export',projectType:'NEW_PROJECT',classificationReason:'Eigenständiger Auftrag ohne belegte Bestandsintegration.',masterprompt});
const data=mission_prompt=>({vision:'Ein überprüfbarer Archiv-Export im eigenen Projekt.',mission_prompt,next_steps:['Erzeuge das offene API-Schema.','Teste das Archiv gegen den Hash.','Verifiziere fremde Projekt-IDs.']});

test('alle sechs echten, individuellen Blöcke sind geordnet und nicht leer',()=>{
 const valid=markdown();
 assert.equal(parseVillaMasterprompt(valid.replace(/\n/g,'\r\n')),valid);
 assert.equal(parseVillaMasterprompt(valid.replace(VILLA_MASTERPROMPT_SECTIONS[2],VILLA_MASTERPROMPT_SECTIONS[3])),null);
 assert.equal(parseVillaMasterprompt(valid.replace(sections[4],'')),null);
 assert.equal(parseVillaMasterprompt('```markdown\n'+valid+'\n```'),null);
 assert.equal(parseVillaMasterprompt(valid+'x'.repeat(VILLA_MASTERPROMPT_MAX_LENGTH)),null);
 assert.equal(parseVillaMasterprompt(valid+'\n'+('gh'+'p_')+'a'.repeat(32)),null);
});

test('neue Vorschläge werden streng geprüft; ältere gespeicherte Missionen bleiben nutzbar',()=>{
 const valid=markdown();
 assert.equal(validateMission(data(valid)).mission_prompt,valid);
 assert.throws(()=>validateMission(data('Goal: ein älterer Missionstext')),/MISSION_SCHEMA_INVALID/);
 const villa={id:1,idea:'Originalidee',vision:''};
 assert.match(missionContext(villa,{items:{mission_prompt:'Goal: alter Betreiber-Prompt'}}),/Goal: alter Betreiber-Prompt/);
 const long=markdown(sections.map((s,i)=>i===2?s.repeat(57):s));
 assert.ok(long.length>5000&&long.length<=VILLA_MASTERPROMPT_MAX_LENGTH);
 assert.match(missionContext(villa,{items:{mission_prompt:long}}),/falsche Projektzugehörigkeit/);
});

test('Scout speichert strukturierte Antworten, blockiert ungültige ohne Originaltext im Fehler',async()=>{
 const before=db.prepare('SELECT COUNT(*) AS n FROM proposals').get().n;
 await assert.rejects(runScout({force:true,chatFn:async()=>({content:JSON.stringify(response('SENSITIVE_RAW_EXAMPLE'))})}),err=>err.message==='SCOUT_MASTERPROMPT_INVALID');
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM proposals').get().n,before);
 const valid=markdown();
 const result=await runScout({force:true,chatFn:async(messages,options)=>{
  assert.equal(options.allowPaidFallback,false);
  for(const heading of VILLA_MASTERPROMPT_SECTIONS)assert.ok(messages[0].content.includes(heading));
  return {content:JSON.stringify(response(valid))};
 }});
 assert.equal(result.created,true);
 assert.equal(listProposals().find(v=>v.id===result.id)?.masterprompt,valid);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM proposals').get().n,before+1);
});

test('normale Villa-Erstellung persistiert eine optionale Mission aus demselben Planungsaufruf', async () => {
 const {_setPlanningChat,createVilla,projectMissionContext}=await import('../agents.mjs');
 const basicPlan={summary:'Implementiere den Archivexport.',tasks:[{role:'CODER',title:'Archiv-API',description:'Akzeptanz: ZIP-Hash stimmt.'}]};
 const valid=markdown();
 let calls=0;
 try {
  _setPlanningChat(async (messages,options)=>{
   calls++;
   assert.ok(messages[0].content.includes(VILLA_MASTERPROMPT_SECTIONS.at(-1)));
   assert.equal(options.allowPaidFallback,false);
   return {content:JSON.stringify({...basicPlan,mission_prompt:valid})};
  });
  const result=await createVilla({name:'Archiv mit Masterprompt',idea:'Exportiere das Archiv.',mode:'PLAN'});
  assert.equal(calls,1);
  assert.deepEqual(result.plan,basicPlan);
  assert.ok(projectMissionContext(result.villaId).includes(VILLA_MASTERPROMPT_SECTIONS.at(-1)));
  assert.equal(db.prepare("SELECT content FROM memories WHERE villa_id=? AND kind='MISSION'").get(result.villaId).content,valid);

  const refined=markdown(sections.map((body,i)=>i===0?'Neuer Projektfokus: freigegebene Archivversionen für mobile Nutzer exportieren.':body));
  db.prepare("INSERT INTO villa_proposals(villa_id,kind,title,summary,items,status,round,created_at) VALUES (?,'prompt_agent','Erneuert','Neuer Auftrag',?,'ready',0,?)")
   .run(result.villaId,JSON.stringify({mission_prompt:refined}),Date.now());
  const resolved=projectMissionContext(result.villaId);
  assert.match(resolved,/Neuer Projektfokus/);
  assert.doesNotMatch(resolved,/verschlüsselten Exportdienst/);
  db.prepare("DELETE FROM villa_proposals WHERE villa_id=? AND kind='prompt_agent'").run(result.villaId);
  db.prepare('UPDATE villas SET idea=? WHERE id=?').run('Neue Idee ohne Archivexport.',result.villaId);
  assert.doesNotMatch(projectMissionContext(result.villaId),/"missionPrompt"/);

  _setPlanningChat(async()=>({content:JSON.stringify({...basicPlan,mission_prompt:'Ungültiger Zusatz'})}));
  const legacy=await createVilla({name:'Archiv ohne Masterprompt',idea:'Exportiere das Archiv.',mode:'PLAN'});
  assert.deepEqual(legacy.plan,basicPlan);
  assert.equal(db.prepare("SELECT status FROM villas WHERE id=?").get(legacy.villaId).status,'RUNNING');
  assert.doesNotMatch(projectMissionContext(legacy.villaId),/"missionPrompt"/);

  const fakeCredential=['ghp','x'.repeat(36)].join('_');
  _setPlanningChat(async()=>({content:JSON.stringify({...basicPlan,mission_prompt:valid+'\n'+fakeCredential})}));
  const guarded=await createVilla({name:'Archiv mit verworfenem Zusatz',idea:'Exportiere das Archiv.',mode:'PLAN'});
  assert.equal(db.prepare("SELECT content FROM memories WHERE villa_id=? AND kind='MISSION'").get(guarded.villaId),undefined);
  assert.doesNotMatch(projectMissionContext(guarded.villaId),/"missionPrompt"/);
 }finally{_setPlanningChat();}
});
