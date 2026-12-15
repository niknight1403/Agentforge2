/* Project studio: model-backed design choices, evidence-based next steps and an isolated UI preview. */
(()=>{
const el=s=>document.querySelector(s),safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let villaId=null,state=null,session=null,revision=null,timer=null,loading=false,previewRequested=false,viewEpoch=0,downloadEvidence=null,lastDeliveryCheck=0;
const msg=(text,error=false)=>{el('#studioMessage').textContent=text;el('#studioMessage').style.color=error?'#ff9bab':'var(--muted)';};
const computerStates={
 STOPPED:'Gestoppt',STARTING:'Start angefordert',RUNNING:'Als laufend erfasst',
 PAUSING:'Pause angefordert',PAUSED:'Pausiert',STOPPING:'Stopp angefordert',
 RESETTING:'Zurücksetzen angefordert',DESTROYING:'Bereinigung angefordert',ERROR:'Fehler erfasst'
};
function renderComputer(computer){
 el('#studioComputer').hidden=!computer;
 const reason=({
  ISOLATION_VERIFIED:'Isolierter Rechner geprüft. Letzte erfolgreiche Prüfung vor weniger als 30 Sekunden beim Abruf.',
  DISABLED:'Der isolierte Computer ist nicht freigeschaltet.',
  NOT_CONFIGURED:'Der isolierte Computer ist nicht eingerichtet.',
  WORKER_NOT_CONNECTED:'Der geprüfte Runner ist nicht mit diesem Hub verbunden.'
 })[computer?.reason];
 const status=el('#studioComputerStatus');
 const next=typeof reason==='string'?reason:'Computer-Status nicht verfügbar.';
 if(status.textContent!==next)status.textContent=next;
 const recorded=el('#studioComputerRecorded');
 const label=computerStates[computer?.recordedState];
 const time=Number.isSafeInteger(computer?.recordedAt)&&computer.recordedAt>0&&computer.recordedAt<=8640000000000000
  ?new Date(computer.recordedAt).toISOString().replace('T',' ').slice(0,19)+' UTC':'';
 recorded.hidden=computer?.reason==='ISOLATION_VERIFIED'||typeof label!=='string';
 recorded.textContent=recorded.hidden?'':`Letzter gespeicherter Zustand: ${label}${time?' · '+time:''}. Kein Live-Signal.`;
}
function render(){
 el('#studioProjectName').textContent=state.villa.name;
 renderComputer(state.computer);
 const projectRunning=['RUNNING','WAITING_FOR_MODEL'].includes(state.villa.status);
 el('#studioProjectStatus').textContent=projectRunning?'● DeepAgent aktiv':`● ${state.villa.status||'Status unbekannt'}`;
 el('#studioContinue').disabled=projectRunning;el('#studioContinue').textContent=projectRunning?'Entwicklung läuft':'▶ Autonome Entwicklung fortsetzen';
 const m=state.maturity;
 const check=m.readiness?.projectCheck;
 const checkView=el('#studioProjectCheck');
 checkView.hidden=!check;
 checkView.textContent=check?'Projekt-Check · '+(check.ok?(check.scripts.join(', ')||'Keine Build- oder Testskripte gefunden.'):check.error):'';
 const phases=Array.isArray(m.phases)?m.phases.slice(0,4):[];
 el('#studioPhases').innerHTML=phases.map((p,i)=>{const ratio=Math.max(0,Math.min(1,Number(p.ratio)||0));return `<div class="studio-phase"><span class="studio-phase-icon">${['◇','▱','⌘','✓'][i]}</span><strong>${safe(p.title)}</strong><small>${ratio===1?'✓ Erledigt':ratio>0?`${Math.round(ratio*100)} % geplant`:'Offen'}</small></div>`;}).join('')||'<p class="hint">Noch keine Phasen vorhanden.</p>';
 el('#studioEvidence').textContent=`${m.score}/100 · ${m.verified?'Technisch verifiziert':'Abnahme offen'} · Aufgabenplan ${m.planScore}/100`;
 el('#studioBlockers').innerHTML=m.blockers.map(b=>`<li>${safe(b)}</li>`).join('')||'<li>Build, Tests und Nutzerfluss am aktuellen Quellstand bestanden.</li>';
 el('#studioSteps').innerHTML=state.nextSteps.map((s,i)=>`<button class="studio-step" data-step="${i}"><strong>${safe(s.title)}</strong><small>${safe(s.reason)}</small></button>`).join('')||'<p>Keine offene Aufgabe. Formuliere die nächste konkrete Produktverbesserung.</p>';
 el('#studioSteps').querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>{el('#studioFeedback').value=state.nextSteps[Number(b.dataset.step)].prompt;el('#studioFeedback').focus();});
 const d=state.design;
 el('#studioDesigns').innerHTML=d?d.variants.map((v,i)=>`<article class="studio-design"><div class="studio-mock" style="--mock-bg:${v.palette.background};--mock-surface:${v.palette.surface};--mock-text:${v.palette.text};--mock-accent:${v.palette.accent}"><small>DESIGNENTWURF · ${safe(v.name)}</small><h3>${safe(v.layout[0])}</h3><div>${v.layout.slice(1).map(x=>`<p>${safe(x)}</p>`).join('')}</div><span class="studio-mock-action">${safe(v.flow[0])}</span></div><h3>${safe(v.name)}</h3><p>${safe(v.reason)}</p><ul>${v.acceptance.map(a=>`<li>${safe(a)}</li>`).join('')}</ul><button class="primary" data-design="${i}" ${d.selected===i?'disabled':''}>${d.selected===i?'Als Vorgabe gespeichert':'Diese Richtung wählen'}</button></article>`).join(''):'<p>Fordere zwei Designrichtungen für deine konkrete Idee an. Sie werden als Entwürfe gezeigt und erst nach deiner Wahl als Vorgabe gespeichert.</p>';
 el('#studioDesigns').querySelectorAll('[data-design]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{const out=await api(`/api/studio/villas/${villaId}/design-selection`,{method:'POST',body:{designId:d.id,index:Number(b.dataset.design)}});if(out.error)throw Error(out.error);msg(out.note);await refresh();}catch(e){msg(e.message,true);b.disabled=false;}});
}
const taskStatus = { PENDING:'Wartet', READY:'Bereit', RUNNING:'In Arbeit', REVIEW:'In Prüfung', DONE:'Erledigt', FAILED:'Fehlgeschlagen', BLOCKED:'Blockiert' };
function renderWorkflow(detail){
 const tasks=Array.isArray(detail.tasks)?detail.tasks:[];
 const counts=detail.taskCounts||{};
 const current=tasks.find(t=>t.status==='RUNNING');
 el('#studioCurrentTask').textContent=current?.title||'Zurzeit keine laufende Aufgabe';
 el('#studioCurrentTaskStatus').textContent=current?'In Arbeit':(tasks.some(t=>['READY','PENDING'].includes(t.status))?'Weitere Aufgaben warten auf Ausführung.':'Projektstatus im Workflow prüfen.');
 const total=Object.values(counts).reduce((sum,value)=>sum+(Number(value)||0),0);const done=Number(counts.done)||0;
 el('#studioMeterFill').style.width=(total?Math.round(100*done/total):0)+'%';
 const names=[['running','In Arbeit'],['pending','Wartend'],['ready','Bereit'],['review','In Prüfung'],['done','Erledigt'],['failed','Fehler'],['blocked','Blockiert']];
 const summary=names.filter(([key])=>Number(counts[key])>0).map(([key,label])=>`${label}: ${Number(counts[key])}`).join(' · ');
 el('#studioWorkflowSummary').textContent=summary||'Noch keine Aufgaben für dieses Projekt vorhanden.';
 const priority={RUNNING:0,FAILED:1,BLOCKED:2,READY:3,PENDING:4,REVIEW:5,DONE:6};
 const ordered=[...tasks].sort((a,b)=>(priority[a.status]??7)-(priority[b.status]??7)||Number(a.priority??5)-Number(b.priority??5)||Number(a.id)-Number(b.id)).slice(0,30);
 el('#studioWorkflowTasks').innerHTML=ordered.map(t=>`<article class="studio-workflow-task"><div><strong>${safe(t.title)}</strong><span class="studio-workflow-status">${safe(taskStatus[t.status]||t.status)}</span></div>${t.result&&['FAILED','BLOCKED'].includes(t.status)?`<p>${safe(String(t.result).slice(0,300))}</p>`:''}${['FAILED','BLOCKED'].includes(t.status)?`<button type="button" class="studio-workflow-retry" data-task="${Number(t.id)}">Erneut einplanen</button>`:''}</article>`).join('')+(tasks.length>30?'<p class="hint">Die ersten 30 priorisierten Aufgaben werden angezeigt.</p>':'');
 el('#studioWorkflowTasks').querySelectorAll('[data-task]').forEach(b=>b.onclick=async()=>{
  const id=villaId,task=Number(b.dataset.task);if(!id||!Number.isSafeInteger(task)||task<1)return;
  b.disabled=true;
  try{const result=await api(`/api/villas/${id}/tasks/${task}/retry`,{method:'POST',body:{}});if(result.error)throw Error(result.error);msg('Aufgabe erneut eingeplant.');await refreshWorkflow(id);}
  catch(e){msg(e.message||String(e),true);b.disabled=false;}
 });
}
async function refreshWorkflow(id=villaId){
 if(!id)return;const epoch=viewEpoch;
 try{const detail=await api(`/api/villas/${id}`);if(detail.error)throw Error(detail.error);if(viewEpoch===epoch)renderWorkflow(detail);}
 catch(e){if(viewEpoch===epoch){el('#studioWorkflowSummary').textContent='Workflow konnte nicht geladen werden: '+(e.message||String(e));el('#studioWorkflowTasks').textContent='';}}
}
async function refreshDelivery(id=villaId,force=false){
 if(!id||(!force&&Date.now()-lastDeliveryCheck<60000))return;
 lastDeliveryCheck=Date.now();const epoch=viewEpoch;
 try{const out=await api(`/api/villas/${id}/delivery-evidence`);if(viewEpoch!==epoch)return;if(out.error)throw Error(out.error);
  downloadEvidence=out.verified===true&&out.downloadAvailable===true&&out.artifact?.url===`/api/villas/${id}/build/download`?out.artifact:null;
  el('#studioDownload').hidden=!downloadEvidence;
  el('#studioDownloadHint').textContent=downloadEvidence?`Verifiziert: ${downloadEvidence.name}`:'Noch kein verifiziertes Ergebnis zum Download verfügbar.';
 }catch(e){if(viewEpoch===epoch){downloadEvidence=null;el('#studioDownload').hidden=true;el('#studioDownloadHint').textContent='Downloadstatus konnte nicht geprüft werden.';}}
}
async function ensurePreviewSession(id,epoch){
 const cached=session;
 if(cached?.available&&cached.expiresAt>Date.now()+30000){
  if(cached.checkedAt&&Date.now()-cached.checkedAt<60000)return cached;
  try{
   const probe=await fetch(cached.path,{cache:'no-store'});
   if(viewEpoch!==epoch)return null;
   if(probe.ok){cached.checkedAt=Date.now();return cached;}
  }catch{}
 }
 if(viewEpoch!==epoch)return null;
 const fresh=await api(`/api/studio/villas/${id}/preview-session`,{method:'POST',body:{}});
 if(viewEpoch!==epoch)return null;
 if(fresh.error)throw Error(fresh.error);
 session=fresh;revision=null;
 return session;
}
async function refresh(forcePreview=false){
 if(!villaId)return;
 if(loading){if(forcePreview)previewRequested=true;return;}
 const id=villaId,epoch=viewEpoch;
 loading=true;
 try{
  const out=await api(`/api/studio/villas/${id}`);if(viewEpoch!==epoch)return;if(out.error)throw Error(out.error);
  state=out;render();await Promise.all([refreshWorkflow(id),refreshDelivery(id)]);
  if(viewEpoch!==epoch)return;
  const frame=el('#studioPreview'),hint=el('#studioPreviewHint');
  if(out.preview.type!=='web'){hint.textContent=out.preview.hint;frame.hidden=true;frame.removeAttribute('src');session=null;revision=null;return;}
  if(!forcePreview&&!el('#studioLive').checked)return;
  hint.textContent='UI-Vorschau des erzeugten Web-Builds. Der Abnahmestatus oben bewertet zusätzlich Build, Tests und Nutzerfluss. Vorschau-Verbindungen zur Hub-Verwaltung sind isoliert.';
  const current=await ensurePreviewSession(id,epoch);
  if(!current||viewEpoch!==epoch||(!forcePreview&&!el('#studioLive').checked))return;
  if(!current.available){hint.textContent=current.hint||'Noch keine Web-Vorschau verfügbar.';frame.hidden=true;frame.removeAttribute('src');revision=null;return;}
  const next=out.revision||'initial';
  if(forcePreview||revision!==next){frame.src=current.path+'?revision='+encodeURIComponent(next);frame.hidden=false;revision=next;}
 }catch(e){if(viewEpoch===epoch)msg(e.message||String(e),true);}
 finally{
  if(viewEpoch===epoch){
   loading=false;
   if(previewRequested){previewRequested=false;void refresh(true);}
  }
 }
}
function bindPreviewFrame(){
 const frame=el('#studioPreview');
 if(!frame||frame.dataset.bound)return;
 frame.dataset.bound='1';
 frame.addEventListener('error',()=>{if(!villaId)return;session=null;revision=null;if(el('#studioLive').checked)refresh();});
}
bindPreviewFrame();
function refreshVisible(){if(!document.hidden&&el('#studioLive').checked)void refresh();}
async function open(){
 if(!currentVilla?.villa?.id||villaId)return;
 ++viewEpoch;villaId=currentVilla.villa.id;session=null;revision=null;lastDeliveryCheck=0;downloadEvidence=null;
 renderComputer(null);el('#studioComputerRefresh').disabled=false;
 el('#studioDownload').hidden=true;el('#studioDownloadHint').textContent='Prüfe Download …';el('#studioWorkflowSummary').textContent='Workflow wird geladen …';el('#studioWorkflowTasks').textContent='';
 el('#studioDialog').showModal();timer=setInterval(refreshVisible,3000);await refresh(true);
}
el('#studioOpenBtn').onclick=open;
el('#studioCloseBtn').onclick=()=>el('#studioDialog').close();
el('#studioDialog').addEventListener('close',()=>{
 ++viewEpoch;clearInterval(timer);timer=null;loading=false;previewRequested=false;
 const frame=el('#studioPreview');frame.hidden=true;frame.removeAttribute('src');
 villaId=null;session=null;downloadEvidence=null;lastDeliveryCheck=0;renderComputer(null);
});
el('#studioRefresh').onclick=()=>refresh(true);
el('#studioComputerRefresh').onclick=async()=>{
 const id=villaId,epoch=viewEpoch,button=el('#studioComputerRefresh');
 if(!id||button.disabled)return;
 button.disabled=true;
 try{
  const snapshot=await api(`/api/studio/villas/${id}/computer`);
  if(viewEpoch!==epoch)return;
  if(snapshot.error)throw Error(snapshot.error);
  renderComputer(snapshot);
 }catch{
  if(viewEpoch===epoch){
   el('#studioComputerStatus').textContent='Computer-Status konnte nicht aktualisiert werden.';
   el('#studioComputerRecorded').hidden=true;
   el('#studioComputerRecorded').textContent='';
  }
 }finally{if(viewEpoch===epoch)button.disabled=false;}
};

document.addEventListener?.('visibilitychange',refreshVisible);
el('#studioWorkflowRefresh').onclick=()=>{refreshWorkflow();refreshDelivery(villaId,true);};
el('#studioContinue').onclick=async()=>{const id=villaId,b=el('#studioContinue');if(!id)return;b.disabled=true;try{const out=await api(`/api/villas/${id}/orchestrate`,{method:'POST',body:{concurrency:0,runToCompletion:true}});if(out.error)throw Error(out.error);msg(out.queued?'Entwicklung vorgemerkt.':'Entwicklung gestartet.');await refresh();}catch(e){msg(e.message||String(e),true);b.disabled=false;}};
el('#studioDownload').onclick=async()=>{const id=villaId,artifact=downloadEvidence;if(!id||!artifact)return;const b=el('#studioDownload');b.disabled=true;try{const response=await fetch(artifact.url,{headers:vfToken?{Authorization:'Bearer '+vfToken}:{},cache:'no-store'});if(!response.ok)throw Error('Download nicht verfügbar (HTTP '+response.status+').');const blob=await response.blob();const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=artifact.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){msg(e.message||String(e),true);}finally{b.disabled=false;}};
el('#studioLive').onchange=()=>{if(el('#studioLive').checked)refreshVisible();};
el('#studioGenerate').onclick=async()=>{
 const b=el('#studioGenerate');b.disabled=true;msg('Zwei passende Designrichtungen werden vom Modell ausgearbeitet …');
 try{const out=await api(`/api/studio/villas/${villaId}/designs`,{method:'POST',body:{}});if(out.error)throw Error(out.error);await refresh();msg('Entwürfe bereit. Wähle eine Richtung oder gib Änderungswünsche an.');}catch(e){msg(e.message,true);}finally{b.disabled=false;}
};
el('#studioFeedbackForm').onsubmit=async e=>{
 e.preventDefault();const text=el('#studioFeedback').value.trim();if(!text)return;const b=el('#studioSend');b.disabled=true;msg('Deep Agent bearbeitet deinen konkreten Änderungsauftrag …');
 try{const out=await api(`/api/villas/${villaId}/chat`,{method:'POST',body:{message:text}});if(out.error)throw Error(out.error);el('#studioFeedbackResult').textContent=out.answer||'Keine Modellantwort.';el('#studioFeedback').value='';await refresh();}catch(e){msg(e.message,true);}finally{b.disabled=false;}
};
})();
