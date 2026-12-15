import {render as renderRecords,recordIdea} from './record-studio.mjs';
import { mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { db, now } from './db.mjs';
import { insertAgent, insertVillaRecord } from './agents.mjs';
import { ownProjectDir, PROJECT_WORKSPACE } from './project-verification.mjs';
import { MAX_SWARM_TASKS } from './swarm.mjs';

const renderList = function render(title, items) {
  const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return `<!doctype html><html lang="de"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#091322;color:#edf5ff;font:17px system-ui}
main{width:min(94%,560px);margin:7vh auto;padding:22px;background:#122237;border-radius:22px}
small,output{color:#69e8c1}h1{font-size:30px;margin:12px 0;overflow-wrap:anywhere}
progress{width:100%;accent-color:#69e8c1;margin:10px 0 24px}
label,section{display:flex;align-items:center;gap:12px;padding:13px 0;border-bottom:1px solid #31425a}
label{overflow-wrap:anywhere;cursor:pointer}input[type=checkbox]{flex:none;width:24px;height:24px;accent-color:#69e8c1}
label:has(:checked){text-decoration:line-through;color:#9eb4cc}
input[type=text],button{font:inherit;border:0;border-radius:12px;padding:13px}
input[type=text]{min-width:0;flex:1;background:#233953;color:white}
button{color:#092136;background:#69e8c1;cursor:pointer}footer{margin-top:20px;font-size:14px;color:#b5c7dc}
</style><main><small>MEINE CHECKLISTE</small><h1>${escape(title)}</h1>
<output aria-live="polite"></output><progress aria-label="Fortschritt"></progress><div></div>
<section><input type="text" maxlength="120" aria-label="Neuer Punkt" placeholder="Neuer Punkt"><button>Hinzufügen</button></section>
<footer></footer></main><script>
const list=document.querySelector('div'), field=document.querySelector('input'), bar=document.querySelector('progress');
const seed=${JSON.stringify(items).replaceAll('<','\\u003c')};
const key='villa-list:'+JSON.stringify([document.title,seed]);
let rows=seed.map(text=>({text,done:false}));
try{const saved=JSON.parse(localStorage.getItem(key));if(Array.isArray(saved)&&saved.every(r=>typeof r?.text==='string'&&typeof r.done==='boolean')) rows=saved}catch{}
function update(){
 bar.max=rows.length;bar.value=rows.filter(r=>r.done).length;
 document.querySelector('output').textContent=bar.value+' von '+rows.length+' erledigt';
 try{localStorage.setItem(key,JSON.stringify(rows));document.querySelector('footer').textContent='Auf diesem Gerät gespeichert'}
 catch{document.querySelector('footer').textContent='Vorschau · Änderungen gelten nur bis zum Neuladen'}
}
function append(row){
 const label=document.createElement('label'), box=document.createElement('input');
 box.type='checkbox';box.checked=row.done;box.onchange=()=>{row.done=box.checked;update()};
 label.append(box,row.text);list.append(label)
}
function add(){
 const text=field.value.trim();if(!text)return;
 const row={text,done:false};rows.push(row);append(row);field.value='';update();field.focus()
}
document.querySelector('button').onclick=add;
field.onkeydown=e=>{if(e.key==='Enter')add()};
rows.forEach(append);update()
</script></html>`;
}

// Explicit creation command only. Never replace an existing project's source.
export function buildListVilla(idea, owner) {
  const record=recordIdea(idea);
  const render=record?renderRecords:renderList;
  const [title,...items] = record?[record.title,...record.fields]:idea.replace(/^\/liste\s+/i,'').split('|').map(s=>s.trim());
  if (idea.length>2000 || !items.length || items.length>50 || [title,...items].some(s=>!s || s.length>120))
    throw new Error('Format /liste Titel | Punkt 1 | Punkt 2 (1–50 Punkte, je maximal 120 Zeichen)');
  const ts=now();
  let createdDir;
  db.exec('BEGIN IMMEDIATE');
  try {
    const id=Number(db.prepare("INSERT INTO deep_projects(title,idea,status,created_at,updated_at,owner_user_id) VALUES (?,?,'ACTIVE',?,?,?)").run(title,idea,ts,ts,owner).lastInsertRowid);
    const villaId=insertVillaRecord({name:'Deep · '+title,idea});
    db.prepare('INSERT INTO deep_villa_owners(villa_id,owner_user_id,created_at) VALUES (?,?,?)').run(villaId,owner,ts);
    db.prepare('INSERT INTO deep_project_villas(project_id,villa_id,created_at) VALUES (?,?,?)').run(id,villaId,ts);
    const root=insertAgent(villaId,'DeepAgent','ROOT',null,1);
    const dir=ownProjectDir(villaId);
    mkdirSync(PROJECT_WORKSPACE,{recursive:true});
    mkdirSync(join(PROJECT_WORKSPACE,'villa-'+villaId));
    createdDir=join(PROJECT_WORKSPACE,'villa-'+villaId);
    mkdirSync(dir);
    const file=join(dir,'index.html'), html=render(title,items);
    writeFileSync(file,html,{flag:'wx'});
    if(readFileSync(file,'utf8')!==html) throw new Error('Dateiprüfung fehlgeschlagen');
    const sha256=createHash('sha256').update(html).digest('hex');
    const sources = {
      'render.mjs': 'export '+render.toString()+'\n',
      'list.json': JSON.stringify({title,items},null,2),
      'build.mjs': `import { readFileSync, writeFileSync } from 'node:fs';
import { render } from './render.mjs';
const {title,items}=JSON.parse(readFileSync('list.json','utf8'));
writeFileSync('index.html',render(title,items));
`,
      'render.test.mjs': `import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {render} from './render.mjs';
test('Reproduzierbarer Build',()=>{
  const {title,items}=JSON.parse(readFileSync('list.json','utf8'));
  assert.equal(render(title,items),readFileSync('index.html','utf8'));
});
test('Nutzereingaben bleiben Text',()=>{
  const html=render('<Test>',['</script>']);
  assert.ok(html.includes('&lt;Test&gt;'));
  assert.equal(html.split('</script>').length,2);
});
`,
      'README.md': 'Öffne index.html im Browser. Ändere list.json und starte den Neubau mit node build.mjs. Prüfungen mit node --test render.test.mjs.',
      'spec.md': 'Mobile Checkliste für '+title+'. Die Liste beginnt mit '+items.length+' Punkten aus dem Chat. Nutzer können Punkte hinzufügen und einzeln abhaken. Die Fortschrittsanzeige aktualisiert sich sofort. Bei verfügbarem Browserspeicher bleibt der Stand lokal erhalten. In der isolierten Vorschau zeigt ein Hinweis die begrenzte Speicherdauer an.',
      'acceptance.json': JSON.stringify({acceptance:[
        'Einen Punkt abhaken erhöht den Zähler um eins.',
        'Eine leere Eingabe verändert die Liste nicht.',
        'Bei aktiviertem lokalem Speicher übersteht der Fortschritt ein Neuladen.'
      ]})
    };
    if(record){
      sources['spec.md']='Lokale, mobil bedienbare Datenverwaltung für '+title+' mit den Feldern '+items.join(', ')+'. Das erste Feld ist verpflichtend. Einträge lassen sich suchen, bearbeiten und nach Bestätigung löschen. Im eigenständigen Browser werden Daten bei verfügbarem Speicher auf dem Gerät abgelegt.';
      sources['acceptance.json']=JSON.stringify({acceptance:[
        'Leeres erstes Feld verhindert Speichern.',
        'Suche berücksichtigt alle Felder.',
        'Bearbeiten verändert die Anzahl nicht. Löschen erfordert zwei Klicks.'
      ]});
    }
    for(const [name,content] of Object.entries(sources)) writeFileSync(join(dir,name),content,{flag:'wx'});
    db.prepare("UPDATE villas SET source_path=?,max_agents=?,status='PAUSED' WHERE id=?").run(dir,MAX_SWARM_TASKS+1,villaId);
    db.prepare("INSERT INTO memories(villa_id,agent_id,scope,kind,title,content,importance,created_at) VALUES (?,?,'villa','DECISION','Lokaler Build',?,9,?)").run(villaId,root,JSON.stringify({file:'index.html',sha256}),ts);
    const suggestion=record
      ? (items.some(f=>/menge|preis|anzahl/i.test(f))
        ? 'Zahlenfelder validieren und negative Werte bei Mengen gesondert kennzeichnen.'
        : 'JSON-Export und Wiederherstellung mit einem Datenvergleich prüfen.')
      :items.length>8?'Filter für offene Punkte ergänzen und mit langen Listen testen.':'Rückgängig-Funktion für versehentlich abgehakte Punkte ergänzen.';
    const reply='Villa '+villaId+' hat die Web-App mit '+items.length+(record?' Feldern':' Punkten')+' lokal erzeugt. Öffne die Live-Vorschau. Vorschlag: '+suggestion;
    const message=db.prepare('INSERT INTO deep_messages(project_id,role,content,created_at) VALUES (?,?,?,?)');
    message.run(id,'user',idea,ts);
    message.run(id,'assistant',reply,ts);
    db.exec('COMMIT');
    return {id,title,status:'ACTIVE',reply,initialPending:false,offline:false,intent:'LOCAL_BUILD',development:{villaId,pending:false,sha256,preview:'index.html'}};
  } catch(error) {
    db.exec('ROLLBACK');
    if(createdDir) rmSync(createdDir,{recursive:true,force:true});
    throw error;
  }
}
