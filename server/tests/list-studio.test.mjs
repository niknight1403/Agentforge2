import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deepProjectDetail, deepPreviewFile } from '../deepagent.mjs';
import { buildListVilla } from '../list-studio.mjs';
import { db } from '../db.mjs';

test('local Villa stores chat and serves its escaped, hashed product', () => {
  const idea='/liste <Reise> | Ticket | </script><script>alert(1)</script>';
  const {id,development}=buildListVilla(idea,null);
  const {project,messages}=deepProjectDetail(id);
  assert.equal(project.villa_id,development.villaId);
  assert.equal(messages[0].content,idea);
  assert.match(messages[1].content,/Vorschlag/);
  const file=deepPreviewFile(id,'index.html');
  try {
    const html=readFileSync(file.fd,'utf8');
    assert.match(html,/&lt;Reise&gt;/);
    assert.equal(html.split('</script>').length,2);
    assert.equal(createHash('sha256').update(html).digest('hex'),development.sha256);
  } finally { closeSync(file.fd); }
  assert.equal(db.prepare('SELECT max_agents FROM villas WHERE id=?').get(project.villa_id).max_agents,21);
});

test('reject incomplete lists before allocating any villa',()=>{
  const count=()=>db.prepare('SELECT count(*) n FROM villas').get().n;
  const before=count();
  assert.throws(()=>buildListVilla('/liste Test | ',null),/Format/);
  assert.equal(count(),before);
});

test('recognizes explicit local data apps without intercepting questions or other ideas', async()=>{
  const {recordIdea}=await import('../record-studio.mjs');
  const idea='Erstelle mir eine App für Inventar mit den Feldern Artikel, Menge und Lagerort.';
  assert.deepEqual(recordIdea(idea),{title:'Inventar',fields:['Artikel','Menge','Lagerort']});
  for(const other of [idea+'?', 'Erstelle mir keine App für Inventar mit Feldern Artikel und Menge',
    'Baue eine App für Inventar mit Feldern Menge und Menge','Eine Webseite für meine Firma'])
    assert.equal(recordIdea(other),null);
  const created=buildListVilla(idea,null);
  assert.match(created.reply,/3 Feldern/);
  assert.match(created.reply,/Zahlenfelder/);
});
