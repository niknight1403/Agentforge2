/* VillaForge · Mobile-First App-Logik (v1.57.2)
   Übersicht / Chat / Agenten / Konto + Vollbild-Arbeitsraum.
   Alle Touch-Targets ≥44px, SSE-Live-Updates, Offline-freundlich. */
const $ = (s) => document.querySelector(s);
let vfToken = localStorage.getItem('vf_token') || '';
let currentVilla = null;
let currentAgentId = null;
let latestVillas = [];
let dashboardProjectId = Number(localStorage.getItem('vf_dashboard_project')) || null;
const pickDashboardVilla = villas => VFRuntimeUI.chooseVilla(villas,dashboardProjectId,latestFocusVillaId);
let latestFocusVillaId = null;
let activityTicks = [];
let dashboardActionsLoadedAt = 0;
let dashboardActionsVillaId = null;
let activeDetailLoadedAt = 0;
let activeDetailVillaId = null;
let adminMetricsEnabled = false;

const api = async (path, opts = {}) => {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json', ...(vfToken ? { Authorization: 'Bearer ' + vfToken } : {}) }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    const html = res.headers.get('content-type')?.includes('text/html') || text.trimStart().startsWith('<');
    data = { error: html || !text.trim()
      ? `Der Hub liefert keine API-Antwort (HTTP ${res.status}). Bitte Hub-Adresse und Verbindung prüfen.`
      : text };
  }
  if (!res.ok && !data.error) data.error = `HTTP ${res.status}`;
  if (res.status === 401) { vfToken = ''; localStorage.removeItem('vf_token'); showLogin('Login erforderlich.'); }
  return data;
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(window.vfToastT); window.vfToastT = setTimeout(() => { t.hidden = true; }, 2600); }

function renderRuntime(state) {
  $('#runtimeConsole').dataset.state=state.state;
  $('#auroraModelEvidence').textContent='Modell: '+state.label;
  $('.quality-card').dataset.modelState=state.state;
  $('#runtimeState').textContent=({ready:'BESTÄTIGT',busy:'BELEGT',blocked:'BLOCKIERT',unverified:'UNGEPRÜFT',offline:'OFFLINE'})[state.state];
  $('#runtimeTitle').textContent=state.label;$('#runtimeDetail').textContent=state.detail;
  $('#runtimeRequests').textContent=state.active;$('#runtimeWaiting').textContent=state.waiting;
  const icon=$('.quality-card .ok-ico');if(icon)icon.textContent=state.state==='ready'?'✓':'!';
}
$('#dashboardProject').addEventListener('change',event=>{
  dashboardProjectId=Number(event.target.value)||null;
  if(dashboardProjectId)localStorage.setItem('vf_dashboard_project',String(dashboardProjectId));
  activeDetailLoadedAt=0;renderOverview(latestVillas);loadActiveDetail(true);
});
$('#runtimeRefresh').addEventListener('click',async()=>{
  const button=$('#runtimeRefresh');button.disabled=true;button.setAttribute('aria-busy','true');
  try{await Promise.all([checkHealth(),loadVillas()]);}catch{toast('Status konnte nicht vollständig geladen werden.');}
  finally{button.disabled=false;button.removeAttribute('aria-busy');}
});
$('#runtimeRoutes').addEventListener('click',()=>{selectView('konto');$('.route-control').scrollIntoView();});

/* ---------- Login ---------- */
function showLogin(msg = 'Melde dich an, um weiterzuarbeiten.') { const o = $('#loginOverlay'); if (o) { o.hidden = false; $('#loginMsg').textContent = msg; } }
function hideLogin() { const o = $('#loginOverlay'); if (o) o.hidden = true; }
async function doLogin() {
  const email = $('#loginEmail').value.trim(), password = $('#loginPassword').value;
  if (!email || !password) { $('#loginMsg').textContent = 'Bitte E-Mail und Passwort eingeben.'; return; }
  $('#loginBtn').disabled = true; $('#loginMsg').textContent = 'Anmeldung läuft …';
  try {
    const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    const out = await res.json();
    if (out.token) { vfToken = out.token; localStorage.setItem('vf_token', vfToken); hideLogin(); $('#loginMsg').textContent = ''; $('#loginPassword').value = ''; boot(); }
    else { $('#loginMsg').textContent = out.error || 'Anmeldung fehlgeschlagen.'; }
  } catch (e) { $('#loginMsg').textContent = String(e); }
  finally { $('#loginBtn').disabled = false; }
}
async function checkSession() {
  try {
    const me = await api('/api/auth/me');
    if (me.user) {
      adminMetricsEnabled = ['admin','superadmin'].includes(me.user.role);
      $('#adminObservability').hidden = !adminMetricsEnabled;
      hideLogin();
      const label = me.user.name || me.user.email || 'Mein Konto';
      $('#accountName').textContent = label;
      $('#accountDetail').textContent = me.user.email && me.user.name ? me.user.email : 'Angemeldet · VillaForge';
      const initial = String(label).trim().charAt(0).toLocaleUpperCase('de-DE');
      if (initial) document.querySelectorAll('.avatar').forEach(el => { el.textContent = initial; });
    } else {
      adminMetricsEnabled = false;
      $('#adminObservability').hidden = true;
      $('#accountName').textContent = 'Mein Konto';
      $('#accountDetail').textContent = 'Nicht angemeldet';
    }
  } catch {}
}

async function loadAdminMetrics() {
  if (!adminMetricsEnabled) return;
  const m = await api('/api/admin/metrics');
  if (m.error) return;
  const active = Object.entries(m.tasks || {}).filter(([status]) => status==='RUNNING').reduce((n,[,count])=>n+Number(count||0),0);
  $('#metricTasksActive').textContent = active.toLocaleString('de-DE');
  $('#metricTokens').textContent = Number(m.usage?.tokens||0).toLocaleString('de-DE');
  $('#metricApiP95').textContent = Number(m.http?.p95LatencyMs||0).toLocaleString('de-DE');
  const revenue = (m.billing?.revenue||[]).map(row=>new Intl.NumberFormat('de-DE',{style:'currency',currency:String(row.currency||'EUR').toUpperCase(),maximumFractionDigits:2}).format(Number(row.amount_minor||0)/100));
  $('#metricRevenue').textContent = revenue.length ? revenue.join(' / ') : '0 €';
  const usage=m.usage||{};
  $('#metricBudgetState').textContent = usage.tokenAllowed === false ? 'Token-Tagesbudget erreicht · alle Modellanfragen pausiert.' : usage.killSwitch ? 'Kostenlimit erreicht · bezahlte Routen pausiert; kostenlose Routen bleiben verfügbar.' : `${Number(usage.tokenRemaining||0).toLocaleString('de-DE')} Tokens verbleibend · geschätzt ${Number(usage.costUsd||0).toFixed(2)} / ${Number(usage.costLimitUsd||0).toFixed(2)} USD heute · API p50 ${Number(m.http?.p50LatencyMs||0)} ms · ${Number(m.http?.errors24h||0)} Serverfehler / 24 h`;
  $('#metricsUpdated').textContent = `LIVE · ${new Date(m.generatedAt).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})}`;
}

/* ---------- Navigation (Bottom-Tabs) ---------- */
function selectView(name) {
  updateOrbitPill(name);
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + name));
  document.querySelectorAll('.bottomnav .nav-item[data-view]').forEach(n => n.classList.toggle('active', n.dataset.view === name));
  window.scrollTo({ top: 0 });
}

/* ---------- Health & Kennzahlen ---------- */
async function checkHealth() {
  try {
    const h = await api('/api/health');
    if(h.ok!==true)throw new Error('Health unavailable');
    const runtime=VFRuntimeUI.summarizeHealth(h);
    renderRuntime(runtime);
    $('#healthDot').className = 'dot ok';
    $('#fixtureBanner').hidden=h.testFixture!==true;
    $('#healthText').textContent = `Hub online · ${h.routes} Routen · v${h.version || ''}`;
    $('#systemBadge').className = 'badge online'; $('#systemBadge').textContent = '● Hub online';
    $('.quality-card').classList.remove('is-offline');
    $('#gateChip').className = 'chip '+(runtime.state==='ready'?'ok':''); $('#gateChip').textContent = runtime.state==='ready'?'MODELL GEPRÜFT':'HUB ONLINE';
    $('#systemHeadline').textContent = runtime.label;
    const llm = h.llm || {};
    const resources = h.resources || {};
    const percent = (value) => Number.isFinite(Number(value)) ? Math.max(0, Math.min(100, Number(value))) : null;
    const cpuPct = percent(resources.cpu?.usagePct);
    const ramPct = percent(resources.memory?.usedPct);
    const gpuPct = resources.gpu?.available ? percent(resources.gpu?.usedPct) : null;
    $('#resourceCpu').textContent = cpuPct === null ? '–' : Math.round(cpuPct) + '%';
    $('#resourceRam').textContent = ramPct === null ? '–' : Math.round(ramPct) + '%';
    $('#resourceGpu').textContent = !resources.gpu?.available ? 'Nicht erkannt' : gpuPct === null ? 'Erkannt' : Math.round(gpuPct) + '%';
    $('#resourceCpuMeter').style.width = (cpuPct ?? 0) + '%';
    $('#resourceRamMeter').style.width = (ramPct ?? 0) + '%';
    $('#resourceGpuMeter').style.width = (gpuPct ?? 0) + '%';
    const pressureLabels = { NORMAL: 'Stabil', WARNING: 'Auslastung erhöht', CRITICAL: 'Ressourcen knapp' };
    const pressure = resources.pressure || 'NORMAL';
    $('#resourcePressure').className = 'resource-stability ' + pressure.toLowerCase();
    setHtmlIfChanged('#resourcePressure', `<span class="dot ${pressure === 'CRITICAL' ? 'err' : 'ok'}"></span>${pressureLabels[pressure] || 'Status unbekannt'}`);
    $('#systemDetail').textContent = runtime.detail;
    $('#metricRoutes').textContent = h.routes ?? '–';
    const up = h.uptime || {};
    $('#superagentStatus').className = 'chip '+(runtime.state==='ready'?'ok':''); $('#superagentStatus').textContent = runtime.state==='ready'?'MODELL GEPRÜFT':runtime.state==='busy'?'ARBEITET · ANTWORT OFFEN':'MODELLPRÜFUNG OFFEN';
    const healthHtml = [
      ['Version', 'v' + (h.version || '–')], ['Routen', h.routes ?? '–'],
      ['System-Uptime', up.systemSec ? Math.round(up.systemSec / 3600) + ' h' : '–'],
      ['CPU-Kerne', resources.cpu?.cores ?? h.cpu?.cores ?? '–'],
      ['CPU-Auslastung', Number.isFinite(resources.cpu?.usagePct) ? resources.cpu.usagePct + '%' : '–'],
      ['RAM-Auslastung', Number.isFinite(resources.memory?.usedPct) ? resources.memory.usedPct + '%' : '–'],
      ['GPU', resources.gpu?.available ? `${resources.gpu.devices?.length || 0} erkannt · ${resources.gpu.usedPct ?? '–'}% VRAM` : 'Keine GPU erkannt'],
      ['Empfohlene Parallelität', resources.recommendation?.maxConcurrentTasks ?? '–'],
      ['Gratis-Routen', llm.freeOnly ? 'Free-only aktiv · Quoten anbieterabhängig' : 'Free-only aus']
    ].map(([k, v]) => `<div class="row" style="display:flex;justify-content:space-between"><span style="color:var(--muted)">${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
    setHtmlIfChanged('#healthDetails', healthHtml);
    $('#verNum').textContent = h.version || '–';
  } catch {
    renderRuntime(VFRuntimeUI.summarizeHealth(null));
    $('#healthDot').className = 'dot err'; $('#healthText').textContent = 'Hub nicht erreichbar';
    $('#systemBadge').className = 'badge status FAILED'; $('#systemBadge').textContent = '● Hub offline';
    $('.quality-card').classList.add('is-offline');
    $('#gateChip').className = 'chip'; $('#gateChip').textContent = 'OFFLINE';
    $('#systemHeadline').textContent = 'Hub nicht erreichbar';
    $('#systemDetail').textContent = 'Prüfe die Serververbindung und lade die Seite erneut.';
    $('#superagentStatus').className = 'chip'; $('#superagentStatus').textContent = 'OFFLINE';
  }
}

async function loadOpenHandsCanvas() {
  const state = $('#openhandsState');
  const link = $('#openhandsLink');
  const help = $('#openhandsHelp');
  if (!state || !link || !help) return;
  try {
    const integration = await api('/api/integrations/openhands');
    if (integration.enabled && /^https?:$/.test(new URL(integration.url).protocol)) {
      state.textContent = 'URL konfiguriert';
      link.href = integration.url;
      link.hidden = false;
      help.textContent = 'Canvas wird separat betrieben. Die URL wird beim Öffnen in einem neuen Tab geladen.';
    } else if (integration.state === 'invalid_configuration') {
      state.textContent = 'Konfiguration prüfen';
      help.textContent = 'OPENHANDS_CANVAS_URL ist ungültig. Erlaubt sind HTTP- oder HTTPS-URLs ohne Zugangsdaten.';
    } else {
      state.textContent = 'Nicht eingerichtet';
      link.hidden = true;
      help.textContent = 'Zum Aktivieren OPENHANDS_CANVAS_URL im Hub konfigurieren.';
    }
  } catch {
    state.textContent = 'Status nicht verfügbar';
    link.hidden = true;
    help.textContent = 'Canvas-Status konnte nicht geladen werden.';
  }
}

/* ---------- Villen ---------- */
const statusLabel = (status) => ({ RUNNING: 'läuft', WAITING_FOR_MODEL: 'wartet auf Modell', COMPLETED: 'fertig', PLANNING: 'plant', PAUSED: 'pausiert', STOPPING: 'stoppt', FAILED: 'Fehler' })[status] || status || 'bereit';

function villaCardHtml(v, controls = false) {
  const active = v.status === 'RUNNING' || v.status === 'WAITING_FOR_MODEL' || v.executing || v.queued;
  const source=v.githubSource;
  const linked=source && /^villaforge-[a-z0-9-]+$/.test(source.repo) && /^[a-f0-9]{40}$/.test(source.sha);
  const control = controls && linked && !active ? `<a class="villa-control" href="https://github.com/niknight1403/${source.repo}/tree/${source.sha}" target="_blank" rel="noopener noreferrer" aria-label="Quellcode von ${esc(v.name)} öffnen">GitHub ↗</a>` : controls ? `<button type="button" class="villa-control ${active ? 'stop' : 'start'}" data-villa-control="${Number(v.id)}" data-active="${active ? '1' : '0'}" aria-label="${active ? 'Villa stoppen' : 'Villa starten'}">${active ? '■ Stoppen' : '▶ Starten'}</button>` : '';
  const retrySeconds = Math.max(0, Math.ceil((Number(v.retry?.nextRetryAt || 0) - Date.now()) / 1000));
  const state = v.retry ? `Modell-Retry in ${retrySeconds}s` : v.executing ? 'arbeitet' : v.queued ? 'wartet' : statusLabel(v.status);
  return `<div class="villa-entry${controls ? ' with-controls' : ''}"><button type="button" class="villa-card" data-id="${Number(v.id)}"><span class="villa-card-copy"><b>${esc(v.name)}</b><small>${esc((v.idea || '').slice(0, 105))}</small></span><span class="villa-card-state"><span class="badge status ${esc(v.status)}">${esc(state)}</span><span class="chev">›</span></span></button>${control}</div>`;
}

function renderVillaLists(villas = latestVillas) {
  const homeQuery = ($('#villaSearch')?.value || '').trim().toLocaleLowerCase('de-DE');
  const chatQuery = ($('#chatVillaSearch')?.value || '').trim().toLocaleLowerCase('de-DE');
  const matches = (query) => villas.filter(v => `${v.name || ''} ${v.idea || ''}`.toLocaleLowerCase('de-DE').includes(query));
  const homeMatches = matches(homeQuery);
  const chatMatches = matches(chatQuery);
  const homeHtml = homeMatches.length
    ? homeMatches.map(v => villaCardHtml(v, true)).join('')
    : `<p class="empty-state">${villas.length ? 'Keine Villa passt zu deiner Suche.' : 'Noch keine Villa. Tippe oben auf ＋ Neue Villa.'}</p>`;
  const chatHtml = chatMatches.length
    ? chatMatches.map(v => villaCardHtml(v,false)).join('')
    : `<p class="empty-state">${villas.length ? 'Kein Projekt passt zu deiner Suche.' : 'Erstelle zuerst eine Villa, um mit ihrem Deep Agent zu arbeiten.'}</p>`;
  const homeChanged = setHtmlIfChanged('#villaList', homeHtml);
  const chatChanged = setHtmlIfChanged('#chatPickList', chatHtml);
  if (!homeChanged && !chatChanged) return;
  document.querySelectorAll('.villa-card').forEach(el => el.addEventListener('click', () => openVilla(Number(el.dataset.id))));
  document.querySelectorAll('[data-villa-control]').forEach(el => el.addEventListener('click', async event => {
    event.preventDefault(); event.stopPropagation();
    const id=Number(el.dataset.villaControl), active=el.dataset.active==='1'; el.disabled=true;
    try {
      const out=await api(active?`/api/villas/${id}/stop`:`/api/villas/${id}/orchestrate`,{method:'POST',body:active?{}:{concurrency:0,runToCompletion:true}});
      if(out.error)throw new Error(out.error);
      toast(active?(out.cancelled?'Villa aus der Warteschlange entfernt':'Villa wird angehalten'):(out.queued?'Villa vorgemerkt':'Entwicklung gestartet'));
      await loadVillas();
    } catch(e){toast('Steuerung fehlgeschlagen: '+String(e.message||e));el.disabled=false;}
  }));
}

async function loadDashboardActions(force = false) {
  const list=$('#dashboardActionList');
  const villaId=Number(pickDashboardVilla(latestVillas)?.id)||0;
  if(!list||(!force&&dashboardActionsVillaId===villaId&&Date.now()-dashboardActionsLoadedAt<20000))return;
  dashboardActionsVillaId=villaId;dashboardActionsLoadedAt=Date.now();
  try {
    const rows=await api('/api/master/suggestions'+(villaId?'?villaId='+villaId:''));
    if(villaId!==(Number(pickDashboardVilla(latestVillas)?.id)||0))return;
    const items=Array.isArray(rows)?rows.filter(row=>row.kind!=='status').slice(0,1):[];
    if(list.contains(document.activeElement))return;
    const html=items.length?items.map(row=>'<button type="button" class="dashboard-action" data-dashboard-prompt="'+esc(row.prompt)+'"><span class="dashboard-action-top"><b>'+esc(row.title)+'</b><i class="priority-tag '+esc(row.priority||'normal')+'">'+esc(row.priority||'normal')+'</i></span><span class="dashboard-action-reason">'+esc(row.reason)+'</span><span class="dashboard-action-footer">'+esc(row.impact||'Projektfortschritt')+' · '+esc(row.acceptance||'Ergebnis mit prüfbarer Abnahme')+'</span></button>').join(''):'<div class="dashboard-clear"><span>✓</span><div><b>Dein nächster Schritt</b><small>Projekt öffnen, Ziel und Abnahmekriterien prüfen.</small></div></div>';
    if(!setHtmlIfChanged('#dashboardActionList',html))return;
    list.querySelectorAll('[data-dashboard-prompt]').forEach(button=>button.addEventListener('click',()=>{
      if(typeof window.openVillaForgeMaster!=='function'){toast('Master-Agent ist gerade nicht verfügbar');return;}
      window.openVillaForgeMaster();
      setTimeout(()=>{const input=$('#masterInput');if(input){input.value=button.dataset.dashboardPrompt;input.focus();}},120);
    }));
  } catch {
    list.innerHTML='<p class="hint">Prioritäten können gerade nicht geladen werden.</p>';
  }
}

/* Flicker-Schutz: DOM nur anfassen, wenn sich der Inhalt wirklich aendert. */
const _domSig = new Map();
function domSigChanged(key, val) { const s = JSON.stringify(val); if (_domSig.get(key) === s) return false; _domSig.set(key, s); return true; }
function setHtmlIfChanged(sel, html) { const el = document.querySelector(sel); if (!el) return false; if (_domSig.get(sel) === html) return false; _domSig.set(sel, html); el.innerHTML = html; return true; }

function renderOverview(villas) {
  if (!domSigChanged('overview', [villas, latestFocusVillaId, dashboardProjectId])) return;
  const focus = villas.find(v => Number(v.id) === Number(latestFocusVillaId));
  const banner = $('#focusBanner');
  if (banner) banner.hidden = !latestFocusVillaId;
  const active = pickDashboardVilla(villas);
  const totalDone = villas.reduce((n, v) => n + Number(v.tasks_done || 0), 0);
  $('#metricAgents').textContent = villas.reduce((n,v)=>n+Number(v.agents_count||0),0);
  $('#metricRunning').textContent = villas.filter(v=>v.status==='RUNNING'||v.status==='WAITING_FOR_MODEL'||v.executing||v.queued).length;
  $('#metricDone').textContent = totalDone;
  $('#villaCount').textContent = villas.length;
  if (active) {
    const changedProject=Number($('#activeVillaCard').dataset.id)!==Number(active.id);
    $('#activeName').textContent = active.name;
    $('#activeIdea').textContent = (active.idea || '').slice(0, 120);
    $('#activeChip').textContent = statusLabel(active.status).toUpperCase();
    $('#activeChip').className = 'chip ' + (active.status === 'RUNNING' ? 'ok' : '');
    $('#activeVillaCard').dataset.id = active.id;
    $('#activeProjectOpen').innerHTML = '<span class="material-symbols-rounded" aria-hidden="true">open_in_new</span>Details<span class="material-symbols-rounded action-arrow" aria-hidden="true">arrow_forward</span>';
    const running = active.status === 'RUNNING' || active.status === 'WAITING_FOR_MODEL' || active.executing || active.queued;
    $('#activeControlBtn').hidden = false;
    $('#activeControlBtn').dataset.id = active.id;
    $('#activeControlBtn').dataset.active = running ? '1' : '0';
    $('#activeControlBtn').classList.toggle('is-running', running);
    $('#activeControlBtn').querySelector('.material-symbols-rounded').textContent = running ? 'pause' : 'play_arrow';
    $('#activeControlLabel').textContent = running ? 'Projekt pausieren' : 'Projekt starten';
    if(changedProject){
      $('#activeQualityChip').textContent = 'Prüfung lädt';
      $('#activeQualityChip').className = 'chip';
      $('#activeQualityHint').textContent = 'Lade den belegten Reifegrad und aktuelle Abnahmehindernisse …';
    }
  } else {
    $('#activeName').textContent = 'Keine Villa aktiv';
    $('#activeIdea').textContent = 'Tippe auf ＋ und starte deine erste Villa.';
    $('#activeChip').textContent = 'LEER';
    $('#activeQualityChip').textContent = 'Nicht gestartet';
    $('#activeQualityHint').textContent = 'Nach dem Start erscheinen hier Reifegrad und nächste Qualitätskriterien.';
    $('#ringPct').textContent = '0%';
    $('#ringFg').style.strokeDashoffset = 213.6;
    $('#activeVillaCard').removeAttribute('data-id');
    $('#activeProjectOpen').innerHTML = '<span class="material-symbols-rounded" aria-hidden="true">add</span>Neue Villa erstellen<span class="material-symbols-rounded action-arrow" aria-hidden="true">arrow_forward</span>';
    $('#activeControlBtn').hidden = true;
  }
  const picker=$('#dashboardProject');
  const selected=pickDashboardVilla(villas);
  const options=villas.length?villas.map(v=>`<option value="${Number(v.id)}">${esc(v.name)}</option>`).join(''):'<option value="">Noch kein Projekt</option>';
  if(picker.innerHTML!==options)picker.innerHTML=options;
  picker.value=selected?String(selected.id):'';
  $('#runtimeVillas').textContent=villas.filter(v=>v.executing).length;
  renderVillaLists(villas);
  updateActivity(totalDone);
  loadDashboardActions();
}

/* Fortschrittsring + Produktpushes der aktiven Villa nachladen */
async function loadActiveDetail(force = false) {
  const active = pickDashboardVilla(latestVillas);
  if (!active || (!force && Number(activeDetailVillaId)===Number(active.id) && Date.now()-activeDetailLoadedAt<15000)) return;
  activeDetailVillaId=Number(active.id);
  activeDetailLoadedAt=Date.now();
  try {
    const [d, product] = await Promise.all([api(`/api/villas/${active.id}`), api(`/api/villas/${active.id}/product`)]);
    if (d.error || Number(pickDashboardVilla(latestVillas)?.id)!==Number(active.id)) return;
    const pct = Number.isFinite(Number(product.score)) ? Math.max(0,Math.min(100,Math.round(Number(product.score)))) : 0;
    $('#ringPct').textContent = pct + '%';
    $('#ringFg').style.strokeDashoffset = 213.6 * (1 - pct / 100);
    const verified=!!product.verified;
    $('#activeQualityChip').textContent=verified?'VERIFIZIERT':product.stage||'ABNAHME OFFEN';
    $('#activeQualityChip').className='chip '+(verified?'ok':'');
    const blockers=Array.isArray(product.blockers)?product.blockers:[];
    $('#activeQualityHint').textContent=verified?`${product.deliveryLabel||'Produkt'} · unabhängige Qualitätsprüfung bestanden`: `${product.deliveryLabel||'Produkt'} · ${blockers[0]||'Nachweise fehlen noch'}`;
    const pushes = (d.memories || []).filter(m => String(m.title || '').startsWith('Produkt-Push:')).slice(0, 3);
    $('#pushChip').textContent = pushes.length;
    $('#productList').innerHTML = pushes.length
      ? pushes.map(m => `<div class="product-row"><span class="ok-ico" style="width:18px;height:18px;font-size:10px">↑</span>${esc(String(m.content || '').replace('Fertiger Stand im GitHub-Produkt-Repo: https://github.com/', ''))}</div>`).join('')
      : '<p class="card-sub">Noch kein Produkt gepusht – nach jedem grünen Tor erscheint hier das fertige Repo.</p>';
    renderFleet(d);
  } catch {}
}

/* ---------- Agenten-Ansicht ---------- */
function renderFleet(d) {
  $('#fleetCount').textContent = (d.agents || []).length;
  $('#fleetVilla').textContent = 'Villa: ' + (d.villa?.name || '–');
  $('#fleetList').innerHTML = (d.agents || []).length
    ? d.agents.map(a => `<div class="row"><div class="head"><b>${esc(a.name)}${a.is_root ? ' · Deep Agent' : ''}</b><span class="badge ${esc(a.status)}">${esc(a.status)}</span></div><div class="sub">Rolle: ${esc(a.role)} · Autonomie: ${esc(a.autonomy_level)}</div></div>`).join('')
    : '<p class="empty-state">Keine Agenten vorhanden.</p>';
}
async function loadFleet() {
  const active = latestVillas.find(v => v.status === 'RUNNING') || latestVillas[0];
  if (!active) { $('#fleetList').innerHTML = '<p class="empty-state">Erst eine Villa erstellen, dann siehst du hier dein Agenten-Team.</p>'; $('#fleetCount').textContent = '0'; return; }
  const d = await api(`/api/villas/${active.id}`);
  if (!d.error) renderFleet(d);
}

/* ---------- Aktivität (Sparkline, SSE-getrieben) ---------- */
function updateActivity(totalDone) {
  $('#activityCount').textContent = totalDone || (activityTicks.length ? 'LIVE' : 0);
  activityTicks.push(totalDone);
  if (activityTicks.length > 24) activityTicks.shift();
  const max = Math.max(...activityTicks, 1), min = Math.min(...activityTicks, 0);
  const pts = activityTicks.map((v, i) => {
    const x = (i / Math.max(activityTicks.length - 1, 1)) * 120;
    const y = 36 - ((v - min) / Math.max(max - min, 1)) * 32;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  $('#sparkLine').setAttribute('points', pts || '0,38 120,38');
}

/* ---------- Villen laden / erstellen ---------- */
async function loadVillas() {
  const [villas, scheduler] = await Promise.all([api('/api/villas'), api('/api/scheduler')]);
  latestVillas = Array.isArray(villas) ? villas : [];
  latestFocusVillaId = Number(scheduler?.focusVillaId) || null;
  renderOverview(latestVillas);
  loadActiveDetail();
}
function setMsg(text, err = false) { const el = $('#createMsg'); el.textContent = text; el.className = 'msg' + (err ? ' err' : ''); }
async function createVilla() {
  const idea = $('#idea').value.trim();
  if (!idea) { setMsg('Bitte zuerst eine Idee eingeben.', true); $('#idea').focus(); return; }
  const btn = $('#createBtn'); btn.disabled = true; setMsg('Villa wird geplant …');
  try {
    const out = await api('/api/villas', { method: 'POST', body: { name: $('#villaName').value.trim() || 'Neue Villa', idea, agentCount: Number($('#agentCount').value) || 24, sourcePath: $('#sourcePath').value.trim() } });
    if (out.error) { setMsg(out.error, true); return; }
    $('#idea').value = ''; $('#sourcePath').value = '';
    closeSheet(); toast(`Villa #${out.villaId} erstellt`);
    await loadVillas(); await openVilla(out.villaId);
  } catch (e) { setMsg(String(e), true); } finally { btn.disabled = false; }
}
function openSheet() { $('#createSheet').hidden = false; setTimeout(() => $('#idea').focus(), 250); }
function closeSheet() { $('#createSheet').hidden = true; setMsg(''); }

/* ---------- Arbeitsraum (Vollbild) ---------- */
function selectTab(tab) {
  document.querySelectorAll('.tab-chip').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
  document.querySelectorAll('.workspace-main .tabpane').forEach(p => p.classList.toggle('active', p.dataset.pane === tab));
}
async function openVilla(id, tab = 'chat') {
  const data = await api(`/api/villas/${id}`);
  if (data.error) { toast(data.error); return; }
  currentVilla = data;
  currentAgentId = data.agents.find(a => a.is_root)?.id ?? data.agents[0]?.id ?? null;
  $('#detailPanel').hidden = false;
  $('#dName').textContent = data.villa.name;
  selectTab(tab);
  renderAll(data); renderSuggestions(data); await loadChat(id);
}
function closeWorkspace() { $('#detailPanel').hidden = true; }
async function refreshCurrent() { if (!currentVilla) return; const data = await api(`/api/villas/${currentVilla.villa.id}`); if (data.error) return; currentVilla = data; renderAll(data); loadVillas(); }
function renderAll(d) {
  const done = d.tasks.filter(t => t.status === 'DONE').length, total = d.tasks.length;
  const open = d.tasks.filter(t => ['PENDING', 'READY', 'RUNNING', 'REVIEW'].includes(t.status)).length;
  const pct = total ? Math.round(done / total * 100) : 0;
  const active = d.running || ['RUNNING', 'STOPPING'].includes(d.villa.status), queued = !!d.queued;
  $('#startBtn').hidden = active || queued; $('#stopBtn').hidden = !active && !queued;
  $('#workspaceStatus').textContent = queued ? 'wartet auf Startslot' : active ? '● läuft' : statusLabel(d.villa.status);
  $('#workspaceStatus').className = 'chip ' + (active ? 'ok' : '');
  $('#dStats').innerHTML = `<div class="stat"><b>${done}/${total}</b>erledigt</div><div class="stat"><b>${open}</b>offen</div><div class="stat"><b>${d.agents.length}</b>Agenten</div>`;
  $('#progressBar').style.width = pct + '%';
  $('#progressLabel').textContent = `${pct}% abgeschlossen · ${open} nächste Schritte`;
  $('#taskCount').textContent = total; $('#agentCountLabel').textContent = d.agents.length;
  const cap=d.capabilityAutopilot;
  const capabilityLabels={observed:'Beobachtet',proposed:'Geplant',implementing:'In Umsetzung',needs_configuration:'Einrichtung fehlt',awaiting_review:'Prüfung ausstehend',validated:'Geprüft',evidence_stale:'Erneute Prüfung nötig',blocked:'Blockiert',dismissed:'Abgebrochen'};
  $('#capabilitySummary').textContent=cap?`${cap.enabled?'Aktiviert':'Deaktiviert'} · ${cap.runsWithVilla?'arbeitet mit dieser Villa':'wartet auf bewussten Villa-Start'}. Maximal ${cap.limits.newTasksPerCycle} neue Integrationsaufgaben je Zyklus. Keine automatische Kosten- oder Rechtefreigabe. Global im Master-Chat aktivierbar und deaktivierbar.`:'Fähigkeitenstatus noch nicht verfügbar.';
  $('#capabilityList').innerHTML=cap?.requests?.length?cap.requests.map(r=>`<div class="row"><div class="head"><b>${esc(r.title)}</b><span class="badge">${esc(capabilityLabels[r.status]||r.status)}</span></div><div class="sub">${esc(r.goal)}<br>Abnahme: ${esc(r.acceptance)}${r.taskId?'<br>Aufgabe #'+Number(r.taskId):''}</div></div>`).join(''):'<p class="hint">Noch keine belegten Fähigkeitslücken gemeldet. Dies ist kein Nachweis vollständiger Fähigkeiten.</p>';
  renderTasks(d.tasks); renderAgents(d.agents); renderMemories(d.memories); renderReports(d.reports); renderAudit(d.audit);
}
async function renderSuggestions(d) {
  const id = d.villa.id;
  const rows = await api(`/api/master/suggestions?villaId=${id}`);
  if (currentVilla?.villa.id !== id) return;
  if (!Array.isArray(rows)) { $('#suggestionList').textContent = 'Vorschläge gerade nicht verfügbar.'; return; }
  $('#suggestionList').innerHTML = rows.length ? rows.map(r => `<button type="button" class="suggestion" data-prompt="${esc(r.prompt)}"><span class="suggestion-title">${esc(r.title)} <i aria-hidden="true">↗</i></span><span class="suggestion-reason">${esc(r.reason)}</span><span class="suggestion-meta"><b>${esc(r.priority || 'normal')} Priorität</b><span>${esc(r.impact || 'Projektfortschritt')}</span><span>Aufwand: ${esc(r.effort || 'mittel')}</span></span><span class="suggestion-acceptance"><b>Abnahme:</b> ${esc(r.acceptance || 'Ergebnis mit überprüfbarem Kriterium')}</span></button>`).join('') : '<p class="hint">Keine neuen passenden Vorschläge.</p>';
  document.querySelectorAll('#suggestionList .suggestion').forEach(b => b.addEventListener('click', () => { selectTab('chat'); $('#chatMsg').value = b.dataset.prompt; $('#chatMsg').focus(); }));
}

function renderTasks(tasks) {
  $('#taskList').innerHTML = tasks.length
    ? tasks.slice(0, 60).map(t => `<div class="row"><div class="head"><b>${esc(t.title)}</b><span class="badge ${esc(t.status)}">${esc(t.status)}</span></div><div class="sub">${esc(t.description || '')}${t.result ? '\n→ ' + esc(t.result.slice(0, 400)) : ''}</div></div>`).join('')
    : '<p class="empty-state">Keine Aufgaben vorhanden.</p>';
}
function renderAgents(agents) {
  $('#agentList').innerHTML = agents.map(a => `<div class="row"><div class="head"><b>${esc(a.name)}${a.is_root ? ' · Deep Agent' : ''}</b><span class="badge ${esc(a.status)}">${esc(a.status)}</span></div><div class="sub">Rolle: ${esc(a.role)} · Autonomie: ${esc(a.autonomy_level)}</div></div>`).join('') || '<p class="empty-state">Keine Agenten.</p>';
}
function renderMemories(memories) {
  $('#memList').innerHTML = memories?.length
    ? memories.slice(0, 40).map(m => `<div class="row"><div class="head"><b>${esc(m.title)}</b><span class="badge">${esc(m.kind)} · ${esc(m.importance)}/10</span></div><div class="sub">${esc((m.content || '').slice(0, 400))}</div></div>`).join('')
    : '<p class="empty-state">Noch kein Gedächtnis.</p>';
}
function renderReports(reports) {
  $('#reportList').innerHTML = reports?.length
    ? reports.slice(0, 30).map(r => `<details class="row"><summary><b>${esc(r.title)}</b> <span class="badge">${esc(r.kind)}</span></summary><div class="sub">${esc(r.content)}</div></details>`).join('')
    : '<p class="empty-state">Noch keine Berichte.</p>';
}
function renderAudit(entries) {
  $('#auditList').innerHTML = entries?.length
    ? entries.slice(0, 40).map(e => `<div class="row"><div class="head"><b>${esc(e.tool)}</b><span class="badge ${e.allowed ? 'RUNNING' : 'FAILED'}">${e.allowed ? 'erlaubt' : 'blockiert'}</span></div><div class="sub">${esc(e.args)}\n→ ${esc(e.result)}</div></div>`).join('')
    : '<p class="empty-state">Keine Werkzeugaufrufe protokolliert.</p>';
}

/* ---------- Chat ---------- */
async function loadChat(villaId) {
  const msgs = await api(`/api/villas/${villaId}/messages?agentId=${currentAgentId}`);
  const log = $('#chatLog');
  log.innerHTML = Array.isArray(msgs) && msgs.length
    ? msgs.map(m => `<div class="bubble ${m.role}"><span class="meta">${m.role === 'user' ? 'Du' : 'Deep Agent'} · ${new Date(m.created_at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</span>${esc(m.content)}</div>`).join('')
    : `<div class="bubble assistant"><span class="meta">Deep Agent · bereit</span>Ich bin dein Entwicklungsleiter. Beschreibe, was als Nächstes gebaut werden soll.</div>${(window.vfSuggestions || []).map(s => `<button class="suggestion" data-prompt="${esc(s.text)}"><span>${esc(s.label)} ↗</span>${esc(s.text.slice(0, 80))}</button>`).join('')}`;
  bindSuggestions(); log.scrollTop = log.scrollHeight;
}
function bindSuggestions() {
  document.querySelectorAll('.suggestion').forEach(b => b.addEventListener('click', () => { $('#chatMsg').value = b.dataset.prompt; $('#chatMsg').focus(); }));
}
async function sendChat() {
  const msg = $('#chatMsg').value.trim();
  if (!msg || !currentVilla) return;
  const btn = $('#sendBtn'); btn.disabled = true; $('#chatMsg').value = '';
  const log = $('#chatLog');
  log.insertAdjacentHTML('beforeend', `<div class="bubble user"><span class="meta">Du</span>${esc(msg)}</div>`);
  const pending = document.createElement('div');
  pending.className = 'bubble assistant';
  pending.innerHTML = '<span class="meta">Deep Agent · denkt …</span>';
  log.appendChild(pending); log.scrollTop = log.scrollHeight;
  try {
    const out = await api(`/api/villas/${currentVilla.villa.id}/chat`, { method: 'POST', body: { message: msg, agentId: currentAgentId } });
    pending.innerHTML = `<span class="meta">Deep Agent · ${esc(out.route || (out.code==='LLM_UNAVAILABLE'?'Modellverbindung unterbrochen':'Keine Modellantwort'))}</span>${esc(out.answer || out.error || 'Keine Antwort.')}`;
  } catch (e) { pending.innerHTML = `<span class="meta">Fehler</span>${esc(String(e))}`; }
  finally { btn.disabled = false; log.scrollTop = log.scrollHeight; refreshCurrent(); }
}
async function startDevelopment() {
  if (!currentVilla) return;
  const btn = $('#startBtn'); btn.disabled = true;
  try {
    const out = await api(`/api/villas/${currentVilla.villa.id}/orchestrate`, { method: 'POST', body: { concurrency: 0, runToCompletion: true } });
    if (out.error) { toast(out.error); return; }
    await refreshCurrent();
    toast(out.queued ? 'Villa vorgemerkt und startet, sobald ein Slot frei ist' : 'Entwicklung gestartet');
  } catch (e) { toast('Start fehlgeschlagen: ' + String(e.message || e)); }
  finally { btn.disabled = false; }
}
async function stopDevelopment() {
  if (!currentVilla) return;
  try {
    const out = await api(`/api/villas/${currentVilla.villa.id}/stop`, { method: 'POST' });
    if (out.error) { toast(out.error); return; }
    await refreshCurrent();
    toast(out.cancelled ? 'Villa aus der Warteschlange entfernt' : out.stopped ? 'Villa wird sicher angehalten' : 'Villa pausiert');
  } catch (e) { toast('Stopp fehlgeschlagen: ' + String(e.message || e)); }
}

/* ---------- Routen & Keys (Konto) ---------- */
async function renderChain(targetId, chain) {
  const el = document.getElementById(targetId);
  if (!el) return;
  if (!Array.isArray(chain) || !chain.length) { el.innerHTML = '<p class="hint">Keine passende, konfigurierte Route verfügbar.</p>'; return; }
  el.innerHTML = chain.map((r, i) => `<div class="chain-node"><span class="chain-position">${i + 1}</span><div><b>${esc(r.name)}</b><small>${esc(r.model || r.provider)} · ${r.central ? 'zentrale Kaskade' : r.local ? 'lokal' : r.free ? 'kostenlos' : 'Cloud'}</small></div>${i < chain.length - 1 ? '<span class="chain-arrow" aria-hidden="true">↓</span>' : ''}</div>`).join('');
}
function renderUnifiedRouter(router) {
  const panel = document.getElementById('unifiedRouter');
  if (!panel) return;
  panel.hidden = !router;
  if (!router) { sessionStorage.removeItem('vf-router-master-model'); return; }
  const active = router.activeRoute;
  const tier = active?.costTier === 'prepaid_payg' ? 'Prepaid' : active?.local ? '0 € Lokal' : '0 € Free';
  document.getElementById('unifiedRouterActive').textContent = !router.available
    ? 'Zentraler Router nicht erreichbar · lokale Reserve'
    : active ? 'Zuletzt aktiv: ' + active.provider + ' · ' + tier : 'Zentraler Router bereit · noch keine Antwort';
  document.getElementById('unifiedRouterChain').textContent = router.stages.map(stage =>
    stage.name + ' (' + (stage.stage === 3 && !router.prepaidEnabled ? 'aus' : stage.ready ? 'bereit' : 'nicht bereit') + ')'
  ).join(' → ');
  const select = document.getElementById('unifiedRouterModels');
  const current = sessionStorage.getItem('vf-router-master-model') || '';
  select.replaceChildren(new Option('Automatisch (Standard)', ''), ...router.models.map(model => new Option(model.name, model.id)));
  if (router.models.some(model => model.id === current)) select.value = current;
  else if (router.available) sessionStorage.removeItem('vf-router-master-model');
  select.disabled = router.models.length === 0;
  select.onchange = () => select.value
    ? sessionStorage.setItem('vf-router-master-model', select.value)
    : sessionStorage.removeItem('vf-router-master-model');
}
async function loadRoutes() {
  const [routes, status] = await Promise.all([api('/api/routes'), api('/api/llm/status')]);
  if (!Array.isArray(routes)) return;
  $('#routeCount').textContent = routes.length;
  if (!status.error) {
    renderChain('routeRoutineChain', status.routineChain);
    renderChain('routeQualityChain', status.qualityChain);
    $('#routeFreePolicy').textContent = `Free-only: ${status.freeOnly ? 'aktiv' : 'aus'}`;
    renderUnifiedRouter(status.unifiedRouter);
  }
  const available = (status.routes || []).filter(r => r.eligible).length;
  const verified = (status.routes || []).filter(r => r.eligible && r.status==='OK').length;
  $('#routeHealth').textContent = `${available} freigegeben · ${verified ? `${verified} Route(n) mit Erfolgsnachweis` : available ? 'noch nicht live geprüft' : 'keine nutzbare Route'}`;
  $('#routeList').innerHTML = routes.map(r => {
    const live=(status.routes || []).find(x=>x.id===r.id);
    const presentation=VFRuntimeUI.routePresentation(r,live);
    const routeStatus=presentation.tone.toUpperCase(),stL=presentation.label;
    const eligible=presentation.eligible;
    const keyL=live?.configured?(live.local?'Lokales Modell':'Zugang konfiguriert'):'Zugang fehlt';
    return `<div class="row route-row${r.enabled ? '' : ' off'}"><div class="head"><b><i class="rdot rdot-${routeStatus.toLowerCase()}"></i>${esc(r.name)}</b><span class="badge ${eligible ? 'RUNNING' : 'PAUSED'}">${eligible ? 'in Kette' : r.enabled ? keyL : 'deaktiviert'}</span></div><div class="sub">${esc(r.model)} · ${esc(r.provider)} · Prio ${esc(r.priority)} · <span class="okc">ok ${esc(r.ok)}</span> · <span class="failc">Fehler ${esc(r.fail)}</span> ${r.is_free ? '· kostenlos' : ''}</div><div class="row-actions"><span class="badge ${routeStatus}">${stL}</span><button data-toggle="${r.id}" data-enabled="${r.enabled}" class="compact">${r.enabled ? 'Deaktivieren' : 'Aktivieren'}</button></div></div>`;
  }).join('');
  document.querySelectorAll('[data-toggle]').forEach(b => b.addEventListener('click', async () => { const result = await api(`/api/routes/${b.dataset.toggle}`, { method: 'PATCH', body: { enabled: b.dataset.enabled !== '1' } }); if (result.error) toast(result.error); loadRoutes(); }));
}
async function loadPacks() {
  const state = await api('/api/packs');
  if (!state || state.error) return;
  const render = (items, target, tool) => {
    const el = document.getElementById(target); if (!el) return;
    el.innerHTML = items.map(p => `<article class="pack-card ${p.enabled ? 'pack-enabled' : 'pack-disabled'}"><div class="pack-card-top"><b>${esc(p.title)}</b><label class="switch-control"><input type="checkbox" data-pack="${esc(p.id)}" data-pack-enabled="${p.enabled}" ${p.enabled ? 'checked' : ''} aria-label="${esc(p.title)} aktivieren"><span></span></label></div><p>${esc(p.description || (tool ? 'Werkzeuge für spezialisierte Aufgaben.' : 'App-Funktion'))}</p><small>${tool ? `${esc(p.count)} Werkzeuge · ${p.effective && p.enabled ? 'freigeschaltet' : p.enabled ? 'abhängig von Master-Pack' : 'deaktiviert'}` : p.enabled ? 'Funktion aktiv' : 'Funktion pausiert'}</small></article>`).join('');
  };
  render(state.tools || [], 'toolPackList', true); render(state.features || [], 'featurePackList', false);
  document.querySelectorAll('[data-pack]').forEach(input => input.addEventListener('change', async () => {
    const result = await api('/api/packs', { method: 'PATCH', body: { id: input.dataset.pack, enabled: input.checked } });
    if (result.error || result.ok === false) { toast(result.error || 'Pack konnte nicht geändert werden'); input.checked = !input.checked; return; }
    toast(input.checked ? 'Pack aktiviert' : 'Pack pausiert'); loadPacks();
  }));
}
async function loadControlCatalog() {
  const catalog = await api('/api/control/catalog');
  if (!catalog || catalog.error) return;
  const connectors = catalog.connectors || [];
  $('#connectorCount').textContent = connectors.length;
  $('#connectorList').innerHTML = connectors.length ? connectors.map(c => `<div class="row connector-row"><div class="head"><b>${esc(c.title)}</b><span class="badge ${c.last_status === 'connected' ? 'OK' : c.last_status === 'error' ? 'ERROR' : 'NEW'}">${esc(c.last_status || 'configured')}</span></div><div class="sub">${esc(c.endpoint)} · Secret-Referenz: ${c.secret_env ? esc(c.secret_env) : 'keine'} · ${c.enabled ? 'aktiv' : 'pausiert'}</div><div class="row-actions"><button class="compact" data-connector-test="${esc(c.id)}">Verbindung prüfen</button><button class="compact" data-connector-toggle="${esc(c.id)}" data-enabled="${c.enabled}">${c.enabled ? 'Pausieren' : 'Aktivieren'}</button><button class="compact danger" data-connector-delete="${esc(c.id)}">Entfernen</button></div></div>`).join('') : '<p class="hint">Noch keine Connectoren eingerichtet.</p>';
  const skills = catalog.skills || [];
  $('#skillCount').textContent = skills.filter(s => s.enabled).length + ' aktiv';
  $('#skillList').innerHTML = skills.length ? skills.map(s => `<article class="skill-row"><div class="skill-row-head"><div><b>${esc(s.title)}</b><small>${esc(s.id)} ${s.builtin ? '· integriert' : '· eigener Skill'}</small></div><label class="switch-control"><input type="checkbox" data-skill="${esc(s.id)}" ${s.enabled ? 'checked' : ''} aria-label="${esc(s.title)} aktivieren"><span></span></label></div><details><summary>Anweisung ansehen</summary><p>${esc(s.instructions)}</p></details></article>`).join('') : '<p class="hint">Keine Skills vorhanden.</p>';
  document.querySelectorAll('[data-connector-test]').forEach(b => b.addEventListener('click', async () => { b.disabled = true; b.textContent = 'Prüft …'; const r = await api(`/api/connectors/${encodeURIComponent(b.dataset.connectorTest)}/test`, { method: 'POST', body: {} }); toast(r.ok ? 'Connector erreichbar' : (r.error || 'Prüfung fehlgeschlagen')); loadControlCatalog(); }));
  document.querySelectorAll('[data-connector-toggle]').forEach(b => b.addEventListener('click', async () => { const r = await api(`/api/connectors/${encodeURIComponent(b.dataset.connectorToggle)}`, { method: 'PATCH', body: { enabled: b.dataset.enabled !== '1' } }); if (r.error) toast(r.error); loadControlCatalog(); }));
  document.querySelectorAll('[data-connector-delete]').forEach(b => b.addEventListener('click', async () => { const r = await api(`/api/connectors/${encodeURIComponent(b.dataset.connectorDelete)}`, { method: 'DELETE' }); if (r.error) toast(r.error); else toast('Connector entfernt'); loadControlCatalog(); }));
  document.querySelectorAll('[data-skill]').forEach(input => input.addEventListener('change', async () => { const r = await api(`/api/control/skills/${encodeURIComponent(input.dataset.skill)}`, { method: 'PATCH', body: { enabled: input.checked } }); if (r.error) { toast(r.error); input.checked = !input.checked; } else toast('Skill aktualisiert'); loadControlCatalog(); }));
}
async function addConnector() {
  const body = { id: $('#cId').value.trim(), title: $('#cTitle').value.trim(), endpoint: $('#cEndpoint').value.trim(), secretEnv: $('#cSecretEnv').value.trim() };
  const result = await api('/api/connectors', { method: 'POST', body });
  if (result.error) { toast(result.error); return; }
  ['cId','cTitle','cEndpoint','cSecretEnv'].forEach(id => { $('#'+id).value = ''; }); toast('Connector gespeichert'); loadControlCatalog();
}
async function addControlSkill() {
  const body = { id: $('#skillId').value.trim(), title: $('#skillTitle').value.trim(), instructions: $('#skillInstructions').value.trim() };
  const result = await api('/api/control/skills', { method: 'POST', body });
  if (result.error) { toast(result.error); return; }
  ['skillId','skillTitle','skillInstructions'].forEach(id => { $('#'+id).value = ''; }); toast('Skill gespeichert'); loadControlCatalog();
}
const themes = { orbital: { bg:'#101326', card:'#222C49', 'card-solid':'#222C49', cyan:'#B5C9FF', purple:'#8587F5', pink:'#D18BED', green:'#91E7D1', blue:'#478AE8' }, aurora: { bg:'#100C24', card:'rgba(28,23,48,.92)', 'card-solid':'#1C1730', cyan:'#FFA49B', purple:'#B69AF7', pink:'#FF8FAD', green:'#7DE8C4', blue:'#B6B8FF' }, nebula: { bg:'#0C0916', card:'rgba(27,20,42,.82)', 'card-solid':'#1B142A', cyan:'#A78BFA', purple:'#C084FC', pink:'#F472B6', green:'#86EFAC', blue:'#60A5FA' }, slate: { bg:'#0B1114', card:'rgba(19,31,34,.84)', 'card-solid':'#131F22', cyan:'#5EEAD4', purple:'#2DD4BF', pink:'#A7F3D0', green:'#86EFAC', blue:'#67E8F9' } };
function applyTheme(name) {
  const key = themes[name] ? name : 'orbital'; const t = themes[key];
  const root = document.documentElement; root.dataset.theme = key;
  for (const [prop,value] of Object.entries(t)) root.style.setProperty('--'+prop,value);
  localStorage.setItem('vf_design_theme', key);
  document.querySelectorAll('[data-theme-choice]').forEach(b => { const active = b.dataset.themeChoice === key; b.classList.toggle('selected', active); b.querySelector('em').textContent = active ? 'Aktiv' : 'Anwenden'; });
}
async function loadCustomThemes() {
  let data;
  try { data = await api('/api/design/themes'); } catch { return; }
  const list = Array.isArray(data && data.themes) ? data.themes : [];
  const picker = $('#themePicker');
  if (!list.length || !picker) return;
  for (const item of list) {
    if (!item || typeof item.id !== 'string' || themes[item.id]) continue;
    const colors = item.colors || {};
    themes[item.id] = {
      bg: colors.bg || '#07090E',
      card: colors.card || 'rgba(18,22,34,.8)',
      'card-solid': colors['card-solid'] || '#121622',
      cyan: colors.cyan || '#00E5FF',
      purple: colors.purple || '#8B5CF6',
      pink: colors.pink || '#EC4899',
      green: colors.green || '#00FFA3',
      blue: colors.blue || '#2EA7FF'
    };
    const card = document.createElement('button');
    card.className = 'theme-card';
    card.type = 'button';
    card.dataset.themeChoice = item.id;
    card.innerHTML = `<span class="theme-swatch" style="background:${esc(themes[item.id].bg)}"><i style="background:${esc(themes[item.id].cyan)}"></i><i style="background:${esc(themes[item.id].purple)}"></i><i style="background:${esc(themes[item.id].pink)}"></i></span><b>${esc(item.title || item.id)}</b><small>Eigenes Theme</small><em>Anwenden</em>`;
    card.addEventListener('click', () => applyTheme(item.id));
    picker.appendChild(card);
  }
  const stored = localStorage.getItem('vf_design_theme');
  if (stored && themes[stored]) applyTheme(stored);
}
async function addRoute() {
  const name = $('#rName').value.trim(); const url = $('#rUrl').value.trim();
  if (!name || !url) { toast('Name und Base URL angeben'); return; }
  await api('/api/routes', { method: 'POST', body: { name, provider: 'openai-compatible', baseUrl: url, model: $('#rModel').value.trim(), keyEnv: $('#rKeyEnv').value.trim(), priority: 10 } });
  toast('Route gespeichert'); loadRoutes();
}
async function loadSecrets() {
  const list = await api('/api/secrets');
  $('#secretList').innerHTML = Array.isArray(list) && list.length
    ? list.map(s => `<div class="row" style="display:flex;justify-content:space-between;align-items:center"><b>${esc(s.name)}</b><span class="badge RUNNING">gesetzt</span></div>`).join('')
    : '<p class="hint">Noch kein Key hinterlegt.</p>';
}
async function addSecret() {
  const name = $('#sName').value.trim(), value = $('#sValue').value;
  if (!name || !value) { toast('Name und Wert angeben'); return; }
  await api('/api/secrets', { method: 'POST', body: { name, value } });
  $('#sValue').value = ''; toast('Key gespeichert'); loadSecrets(); loadRoutes();
}

/* ---------- SSE (Live-Updates mit Selbstheilung) ---------- */
let _lvLast = 0, _lvTimer = null, _rvLast = 0, _rvTimer = null;
function loadVillasThrottled() {
  const nowT = Date.now();
  if (nowT - _lvLast >= 1500) { _lvLast = nowT; loadVillas(); return; }
  if (_lvTimer) return;
  _lvTimer = setTimeout(() => { _lvTimer = null; _lvLast = Date.now(); loadVillas(); }, 1500 - (nowT - _lvLast));
}
function refreshCurrentThrottled() {
  const nowT = Date.now();
  if (nowT - _rvLast >= 2000) { _rvLast = nowT; refreshCurrent(); return; }
  if (_rvTimer) return;
  _rvTimer = setTimeout(() => { _rvTimer = null; _rvLast = Date.now(); refreshCurrent(); }, 2000 - (nowT - _rvLast));
}
function connectEvents() {
  if (window.vfES) { try { window.vfES.close(); } catch (e) {} }
  if (window.vfBeatTimer) clearInterval(window.vfBeatTimer);
  const es = new EventSource('/api/events'); window.vfES = es;
  let lastBeat = Date.now();
  es.onopen = () => { lastBeat = Date.now(); };
  es.onmessage = () => {
    lastBeat = Date.now();
    activityTicks.push(Date.now());
    if (activityTicks.length > 24) activityTicks.shift();
    loadVillasThrottled();
    if (currentVilla) refreshCurrentThrottled();
  };
  es.onerror = () => { try { es.close(); } catch (e) {} setTimeout(connectEvents, 5000); };
  // Flicker-Schutz: gesunde Verbindungen nie erzwingend schliessen. Neuaufbau
  // nur, wenn die Verbindung wirklich zu ist (sonst Reconnect-Churn alle 15 s).
  window.vfBeatTimer = setInterval(() => {
    if (!window.vfES || window.vfES.readyState === EventSource.CLOSED) connectEvents();
  }, 30000);
}

/* ---------- Ereignisse & Start ---------- */
$('#loginBtn').addEventListener('click', doLogin);
$('#loginPassword').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
document.querySelectorAll('.bottomnav .nav-item[data-view]').forEach(n => n.addEventListener('click', () => {
  const v = n.dataset.view;
  if (v === 'chat') { selectView('chat'); return; }
  if (v === 'agents') { selectView('agents'); loadFleet(); return; }
  selectView(v);
  if (v === 'konto') { loadRoutes(); loadPacks(); loadControlCatalog(); loadSecrets(); }
}));
$('#newVillaBtn').addEventListener('click', openSheet);
$('#villaSearch').addEventListener('input', () => renderVillaLists());
$('#chatVillaSearch').addEventListener('input', () => renderVillaLists());
$('#createBackdrop').addEventListener('click', closeSheet);
$('#createBtn').addEventListener('click', createVilla);
$('#activeProjectOpen').addEventListener('click', () => { const id = Number($('#activeVillaCard').dataset.id); if (id) openVilla(id); else openSheet(); });
$('#activeControlBtn').addEventListener('click', async () => {
  const button = $('#activeControlBtn');
  const id = Number(button.dataset.id);
  if (!id) return;
  const wasActive = button.dataset.active === '1';
  button.disabled = true;
  try {
    const result = await api(wasActive ? `/api/villas/${id}/stop` : `/api/villas/${id}/orchestrate`, {
      method: 'POST', body: wasActive ? {} : { concurrency: 0, runToCompletion: true }
    });
    if (result.error) throw new Error(result.error);
    toast(wasActive ? (result.cancelled ? 'Villa aus der Warteschlange entfernt' : 'Villa wird angehalten') : (result.queued ? 'Villa vorgemerkt' : 'Entwicklung gestartet'));
    await loadVillas();
  } catch (error) {
    toast('Villa-Steuerung fehlgeschlagen: ' + String(error.message || error));
  } finally { button.disabled = false; }
});
$('#dashboardActionsRefresh').addEventListener('click',()=>loadDashboardActions(true));
$('#superagentOpen').addEventListener('click', () => window.openVillaForgeMaster());

$('#closeDetail').addEventListener('click', closeWorkspace);
$('#startBtn').addEventListener('click', startDevelopment);
$('#stopBtn').addEventListener('click', stopDevelopment);
$('#sendBtn').addEventListener('click', sendChat);
$('#chatMsg').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); } });
$('#chatMsg').addEventListener('input', () => { const t = $('#chatMsg'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 120) + 'px'; });
$('#addRouteBtn').addEventListener('click', addRoute);
$('#addConnectorBtn').addEventListener('click', addConnector);
$('#addSkillBtn').addEventListener('click', addControlSkill);
document.querySelectorAll('[data-theme-choice]').forEach(b => b.addEventListener('click', () => applyTheme(b.dataset.themeChoice)));
if (!localStorage.getItem('vf_design_theme') || localStorage.getItem('vf_design_theme_version') === 'aurora-6-1') {
  localStorage.setItem('vf_design_theme', 'orbital');
  localStorage.setItem('vf_design_theme_version', 'orbit-command-1');
}
applyTheme(localStorage.getItem('vf_design_theme') || 'orbital');
loadCustomThemes();
// Der Skip-Link springt auf die gerade sichtbare Ansicht, nicht auf eine versteckte.
document.querySelectorAll('.skip-link').forEach((link) => link.addEventListener('click', (event) => {
  const active = document.querySelector('.view.active') || document.querySelector('.view:not([hidden])');
  if (!active) return;
  event.preventDefault();
  if (!active.hasAttribute('tabindex')) active.setAttribute('tabindex', '-1');
  active.focus();
  active.scrollIntoView({ block: 'start', behavior: 'smooth' });
}));
$('#addSecretBtn').addEventListener('click', addSecret);
document.querySelectorAll('.tab-chip').forEach(t => t.addEventListener('click', () => selectTab(t.dataset.tab)));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#detailPanel').hidden) closeWorkspace(); });

function boot() { checkSession().then(loadAdminMetrics); checkHealth(); loadOpenHandsCanvas(); loadVillas(); loadRoutes(); loadSecrets(); loadPacks(); loadControlCatalog(); connectEvents(); }
boot(); setInterval(checkHealth, 20000); setInterval(loadAdminMetrics,15000);


// Delegate to existing controls, preserving authentication and project handlers.
function updateOrbitPill(view) {
  const pill = document.getElementById('orbitDynamicPill');
  const label = document.getElementById('orbitDynamicLabel');
  if (!pill || !label) return;
  const actions = {home:['DeepAgent beauftragen','masterOpenBtn'],chat:['Neue Villa erstellen','newVillaBtn'],agents:['Master-Agent öffnen','masterOpenBtn'],konto:['KI-Routen ansehen','runtimeRoutes']};
  const action = actions[view] || actions.home;
  label.textContent = action[0];
  pill.dataset.target = action[1];
}
const orbitPill = document.getElementById('orbitDynamicPill');
if (orbitPill) {
  updateOrbitPill(document.querySelector('.bottomnav .nav-item.active')?.dataset.view || 'home');
  orbitPill.addEventListener('click', () => document.getElementById(orbitPill.dataset.target)?.click());
}
