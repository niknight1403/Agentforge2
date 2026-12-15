export function render(title, items) {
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
