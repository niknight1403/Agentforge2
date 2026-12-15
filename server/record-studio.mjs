// Only claim a local build when the entire request matches this offline capability.
export function recordIdea(raw) {
  if(typeof raw!=='string'||raw.length>1000)return null;
  const match=raw.trim().match(/^(?:bitte )?(?:erstelle|entwickle|baue|programmiere) (?:mir )?eine (?:lokale |offline-?)?(?:web-?)?app (?:für |zur Verwaltung von )?([\p{L}\d -]{2,60}) mit (?:den )?Feldern:? (.+?)\.?$/iu);
  if(!match||/\b(nicht|kein|ohne|nur)\b/i.test(raw))return null;
  const fields=match[2].split(/,| und /i).map(s=>s.trim());
  if(fields.length<2||fields.length>16||new Set(fields.map(f=>f.toLowerCase())).size!==fields.length||
    fields.some(s=>!/^[\p{L}][\p{L}\d -]{0,35}$/u.test(s)))return null;
  return {title:match[1].trim(),fields};
}

export function render(title,items) {
  const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return `<!doctype html><html lang="de"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title>
<style>
*{box-sizing:border-box}body{background:#0b1524;color:#edf6ff;font:16px system-ui;margin:0}
main{width:min(94%,760px);margin:4vh auto}small,output{color:#7ee9c3}
section,article{background:#13263c;border-radius:20px;padding:18px;margin:14px 0}
section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:14px}
h1,p,label{overflow-wrap:anywhere}input,button{font:inherit;border:0;border-radius:10px;padding:12px}
input{display:block;width:100%;margin-top:6px;color:white;background:#203954}
button{color:#092136;background:#7ee9c3;cursor:pointer;margin:4px 6px 4px 0}
button+button{background:#294560;color:white}footer{margin-top:12px;color:#bed3e9}
</style><main><small>LOKALE VERWALTUNG</small><h1>${escape(title)}</h1>
<section></section><button id="save">Speichern</button><button id="cancel" hidden>Abbrechen</button>
<footer></footer><p><input type="search" aria-label="Suche" placeholder="Alle Felder durchsuchen"></p>
<output aria-live="polite"></output><div></div></main>
<script>
const fields=${JSON.stringify(items).replaceAll('<','\\u003c')};
const key='records:'+JSON.stringify([document.title,fields]);
const q=s=>document.querySelector(s), make=s=>document.createElement(s);
const inputs=fields.map((name,i)=>{
 const label=make('label'), input=make('input');
 input.maxLength=180;input.required=i===0;label.append(name,input);q('section').append(label);return input
});
let rows=[],editing=null;
try{
 const saved=JSON.parse(localStorage.getItem(key));
 if(Array.isArray(saved)&&saved.every(r=>Array.isArray(r)&&r.length===fields.length&&r.every(v=>typeof v==='string'))) rows=saved
}catch{}
function reset(){
 editing=null;inputs.forEach(input=>input.value='');q('#cancel').hidden=true;q('#save').textContent='Speichern'
}
function persist(){
 try{localStorage.setItem(key,JSON.stringify(rows));q('footer').textContent='Auf diesem Gerät gespeichert'}
 catch{q('footer').textContent='Nur für diese Sitzung gespeichert'}
 draw()
}
function draw(){
 const list=q('div');list.replaceChildren();
 const term=q('input[type=search]').value.trim().toLowerCase();
 rows.forEach(row=>{
  if(!row.some(v=>v.toLowerCase().includes(term)))return;
  const card=make('article'),edit=make('button'),remove=make('button');
  row.forEach((v,i)=>{const p=make('p');p.textContent=fields[i]+': '+v;card.append(p)});
  edit.textContent='Bearbeiten';edit.onclick=()=>{
   editing=row;inputs.forEach((el,i)=>el.value=row[i]);q('#cancel').hidden=false;
   q('#save').textContent='Änderung speichern';inputs[0].focus()
  };
  remove.textContent='Löschen';remove.onclick=()=>{
   remove.textContent='Wirklich löschen?';remove.onclick=()=>{
    if(editing===row)reset();rows=rows.filter(r=>r!==row);persist()
   }
  };
  card.append(edit,remove);list.append(card)
 });
 q('output').textContent=list.childElementCount+' von '+rows.length+' Einträgen'
}
q('#cancel').onclick=reset;
q('#save').onclick=()=>{
 const values=inputs.map(i=>i.value.trim());
 if(!values[0]){inputs[0].value='';inputs[0].reportValidity();return}
 if(editing)rows[rows.indexOf(editing)]=values;else rows.push(values);
 reset();q('input[type=search]').value='';persist()
};
q('input[type=search]').oninput=draw;draw()
</script></html>`;
}
