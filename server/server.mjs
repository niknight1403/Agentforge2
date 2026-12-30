import {recordIdea} from './record-studio.mjs';
import { createPublishPost, listPublishPosts, getVillaRevenue } from './publishing.mjs';
import {capabilityStatus,requestCapability} from './capability-autopilot.mjs';
import { neuralNetworkStatus, activateNeuralNetwork, deactivateNeuralNetwork } from './neural-network.mjs';
import {cachedRuntimeCapabilityInventory} from './runtime-capabilities.mjs';
import {villaDiagnostics} from './villa-diagnostics.mjs';
import { VERSION } from './version.mjs';
import { detectRuntimeRevision } from './runtime-revision.mjs';
import { inspectHunter } from './unified-route-hunter.mjs';
import { studioStatus,proposeDesigns,selectDesign,createPreviewSession,serveStudioPreview } from './studio.mjs';
import { castOverview,createPersona,createWardrobePack,listPersonas,listWardrobePacks,personaCard,personaDetail,resolveLook,updatePersona } from './persona-packs.mjs';
import { activeDirections,consumeDirections,directorHistory,directorStatus,postInstruction } from './director-chat.mjs';
import { burnTitle,freeMediaStatus,imagesToVideo,mediaToolInventory,resizeImage,videoThumbnail } from './free-media-tools.mjs';
import { syncCascadeRoutes, syncFreeRouteFlags, isFreeRoute, freeOnlyEnabled, seedRouteCatalog } from './llm-config.mjs';
import { mediaCapabilities } from './media.mjs';
import { validateLlmRouteInput } from './llm-route-policy.mjs';
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { pipeline } from 'node:stream';
import { createMasterControl } from './master-control.mjs';
import { readFileSync, existsSync, statSync, closeSync, createReadStream as createReadStreamFromFd } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { db, now, cloudStorage } from './db.mjs';
import { telemetrySummary } from './telemetry.mjs';
import { estimateTaskEta, MAX_TASK_SAMPLE_MS } from './task-eta.mjs';
import { listVillas, parseVillaPage } from './villa-list.mjs';
import { FREE_ROUTE_CATALOG } from './routes.mjs';
import { chat, routingStatus, routingSummary, enabledRoutes, resolveKey, keyStatus } from './llm.mjs';
import { privatePrompt, completePrivateQuery } from './private-chat.mjs';
import { masterChat, masterHistory } from './master.mjs';
import { reapZombies } from './agents.mjs';
import { userStore, usersExist, userForRequest, userForToken, verifyPassword, createSession, destroyToken, upsertUser, publicUser, quotaLeft, FREE_DAILY_TOKENS, loginBlockedFor, recordLoginFailure, clearLoginFailures, ensureSuperadmin, isAdmin as checkIsAdmin } from './auth.mjs';
import { buildListVilla } from './list-studio.mjs';
import { attachRepositories } from './villa-sources.mjs';
import { insertAgent, createVilla, runAgent, orchestrate, stopVilla, isRunning, extendVillaRunToCompletion, executeTaskOnce, TOOL_SPECS, toolSpecs, memoryContext, setSource, analyzeProject, refreshAgentPrompts, PROMPT_VERSION, ROLES, runTool } from './agents.mjs';
import { packState, packSummary, setPackEnabled } from './packs.mjs';
import { resumePendingVillas } from './resume.mjs';
import { schedulerStatus, villaRanking, enqueueVillas, configureScheduler, scheduleVilla, cancelScheduledVilla} from './scheduler.mjs';
import { focusStatus, setVillaFocus, clearVillaFocus, focusHistory } from './project-focus.mjs';
import { maintenanceTick, pruneOldData, dbSize } from './maintenance.mjs';
import { reconcileCompletionStates } from './completion-state.mjs';
import { cmdGateStatus } from './fs-tools.mjs';
import { bus, emit } from './events.mjs';
import { runCouncil, listCouncil, autoCouncil } from './council.mjs';
import { runScout, listProposals, approveProposal, rejectProposal, explainVilla, clarifyProposal } from './scout.mjs';
import { claimVillaChat, finishVillaChat, isChatRequestId } from './villa-chat-turns.mjs';
import { maturity, developCycle, PHASES, proposalsToTasks } from './product.mjs';
import { evolutionState, proposeForVilla, evolveAll, listVillaProposals, listAllPending, approveVillaProposal, rejectVillaProposal, KINDS as EVOLVE_KINDS } from './evolve.mjs';
import { systemAudit, healTick, healActions } from './heal.mjs';
import { startBuild, buildStatus, buildArtifact, previewInfo, previewFile, maybeAutoBuildVerifiedWeb } from './builds.mjs';
import {deliveryEvidence} from './delivery-evidence.mjs';
import { productGateForProjectDir } from './deep-product-gate.mjs';
import { classifyDeepDevelopmentIntent } from './deep-intent.mjs';
import { scanHandoverArtifacts } from './handover-artifacts.mjs';
import { createDeepProject, listDeepProjects, deepProjectDetail, deepProjectDevelopmentStatus, deepChat, enqueueDeepFollowUp, addDeepFile, deepFileById, deepPreviewFile, deleteDeepProject, deepProjectDir, linkDeepProjectVilla, isDeepProjectDeveloping, isInitialPlanPending, retryInitialPlan, waitForInitialPlan, prepareDeepProjectHandover, runDeepProjectDevelopmentOnce, transitionDeepMission, getDeepMission, latestDeepMission } from './deepagent.mjs';
import { projectReadiness } from './deep-completion.mjs';
import {dotComputerProjectStatus} from './dot-computer-status.mjs';
import { keyforgeTick, keyforgeStatus } from './keyforge.mjs';
import { routeforgeTick, routeforgeStatus } from './routeforge.mjs';
import { studioStatus as routeStudioStatus, eliteRanking as routeEliteRanking, simulateChain as routeSimulateChain, saveChain as routeSaveChain, listChains as routeListChains, buildChainFromGoal as routeChainFromGoal, recordSimulation as routeRecordSim } from './route-studio.mjs';
import { resourceStatus, resourceHistory, startResourceAgent, safeProcessRss } from './resource-agent.mjs';
import { scanFreeRoutes, freeRouteCycleStatus, freeRouteScanHistory } from './free-route-cycle.mjs';
import { hunterTick, hunterStatus, weeklyReport, probeRoute, reportPath, monitor } from './free-route-hunter.mjs';
import {
  initWebhookStore, claimEventId, releaseEventId, markWebhookProcessed, logWebhookEvent,
  verifyStripeSignature, handleStripeEvent,
  verifyDigistore24Signature, handleDigistore24Event,
  authorizeUniversalRequest, gatewayStatus
} from './webhooks.mjs';
import { verifyGitHubSignature, buildCommitChangelog, sendTelegramChangelog } from './github-changelog.mjs';
import { openHandsCanvasStatus } from './openhands.mjs';
import { startTelemetryConsumer } from './event-mesh.mjs';
import { controlCatalog, saveConnector, updateConnector, deleteConnector, readConnector, saveControlSkill, setControlSkillEnabled, deleteControlSkill, listThemes } from './control-store.mjs';
import { createReadStream, existsSync as fsExists } from 'node:fs';
import { initBillingStore, createCheckoutSession, createBillingPortalSession, billingSummary, adminBillingMetrics, flushStripeUsage } from './billing.mjs';
import { issueGatewayToken, gatewayPrincipal, hasGatewayScope, canAccessVilla, gatewayRoleScopes, initGatewayStore, createGatewayApiKey, listGatewayApiKeys, revokeGatewayApiKey } from './api-gateway.mjs';
import { dlqTick, dlqStatus, restartFailedWorkflow, initDlq } from './event-dlq.mjs';
import { eventForStream } from './event-contracts.mjs';
import { redisTryStreamAdd } from './redis.mjs';
import { GENERATION_STREAM } from './generation-engine.mjs';
import { initObservabilityStore, tokenBudgetStatus, httpMetrics, recordHttpRequest } from './observability.mjs';
import { handleMcpAdminRequest, mcpRuntimeSupervisor } from './mcp-hub-runtime.mjs';

const RUNTIME_REVISION = detectRuntimeRevision();
const PORT = Number(process.env.PORT || 12000);
const HOST = process.env.HOST || '0.0.0.0';
const deepAutoStartResults = new Map();
// Deterministic, network-free planner fixture for CI only. Production always uses the real LLM cascade.
const deepProjectChatFn = process.env.VF_TEST === '1'
  ? async () => ({ content: 'CI fixture: Projekt verstanden. Stack und Meilensteine werden in den E2E-Tests separat verifiziert.', completionEvidence:{provider:'test-provider',model:'test-model',routeId:'fixture-route',costTier:'free',testFixture:true} })
  : undefined;
const PUBLIC_DIR = resolve(process.cwd(), 'server/public');
// Only isolated tests may request an OS-assigned ephemeral port.
const portIssue = !Number.isInteger(PORT) || PORT < (process.env.VF_TEST === '1' ? 0 : 1) || PORT > 65535;
if (portIssue) {
  console.error(`Ungueltige PORT-Konfiguration: ${process.env.PORT}. Erlaubt ist eine ganze Zahl von 1 bis 65535.`);
  process.exit(1);
}

/* --------------------------- Villa-Live-Daten --------------------------- */
/* Was laeuft gerade, wie lange dauert es noch?                           */
/* ------------------------------------------------------------------ */

/** Titel der aktuell laufenden Aufgaben (max. 3) - "was macht die Villa?". */
function runningTaskTitles(villaId) {
  return db.prepare("SELECT title FROM tasks WHERE villa_id = ? AND status = 'RUNNING' ORDER BY updated_at ASC LIMIT 3")
    .all(villaId).map((r) => String(r.title).slice(0, 60));
}

/** Offene Aufgaben der Villa. */
function openCount(villaId) {
  return db.prepare("SELECT COUNT(*) c FROM tasks WHERE villa_id = ? AND status IN ('PENDING','READY','RUNNING')").get(villaId).c;
}

/** ETA is based on measured execution time; queue wait is excluded. */
function etaMinutes(villaId) {
  const open = openCount(villaId);
  const durations = open ? db.prepare("SELECT duration_ms FROM tasks WHERE villa_id=? AND status='DONE' AND duration_ms>0 AND duration_ms<=? ORDER BY updated_at DESC LIMIT 20").all(villaId, MAX_TASK_SAMPLE_MS).map(row => row.duration_ms) : [];
  return estimateTaskEta(open, durations, process.env.VF_MAX_CONCURRENCY);
}

/* --------------------------- Protokoll --------------------------- */
// Ausgabe auf stdout/stderr. Im Daemon-Betrieb (scripts/daemon.sh) wird die
// Ausgabe in server/data/hub.log umgeleitet, damit sie einheitlich an einer
// Stelle landet und nicht doppelt geschrieben wird.
const log = (...a) => console.log(new Date().toISOString(), '[villaforge]', ...a);
const logError = (...a) => console.error(new Date().toISOString(), '[villaforge]', ...a);

/* --------------------------- Seed --------------------------- */
const routeSeed = seedRouteCatalog();
const freeFlagSync = syncFreeRouteFlags();
if (routeSeed.seeded || freeFlagSync.updated) {
  log('LLM-Routenkatalog synchronisiert:', { seeded: routeSeed.seeded, freeFlagsUpdated: freeFlagSync.updated });
}

/* --------------------------- Admin-Bootstrap --------------------------- */
// Ein Superadmin entsteht nur bei explizit konfigurierten Deployment-Secrets.
// ensureSuperadmin erhaelt bestehende Passwort-Hashes bei jedem Neustart.
initWebhookStore();
initBillingStore();
initGatewayStore();
initObservabilityStore();
try {
  const admin = ensureSuperadmin();
  if (process.env.VF_IMPORT_GITHUB_VILLAS === '1') {
    if (admin?.role !== 'SUPERADMIN' || process.env.VF_OPEN_MODE === '1') throw Error('Closed admin hub required');
    log('GitHub-Villen', JSON.stringify(attachRepositories(db,Number(admin.id),insertAgent)));
  }
  if (admin) log('Superadmin-Bootstrap aus Deployment-Secrets abgeschlossen.');
  else log('Kein Admin-Bootstrap: VF_ADMIN_EMAIL/VF_ADMIN_PASSWORD sind nicht gesetzt.');
} catch (err) {
  logError('Admin-Bootstrap fehlgeschlagen:', err.message || err);
  process.exit(1);
}

/* --------------------------- Helpers --------------------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp'
};

function json(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

/* ------------------- v1.61.2 — RATE-LIMIT-HAERTUNG (CCC-Pattern) ------------------- */
/* Drei Schutzschichten VOR dem Routing, damit Slash-/Query-Floods und Riesen-      */
/* Bodies nie bis in die Handler (und damit in DB/LLM) durchkommen:                 */
/*   1. URL-Laenge  > 2000 Zeichen        -> 414 (Query-String-Flood)               */
/*   2. Burst-Slash 20+ Schreib-Requests  -> 429 + Retry-After: 30 (2-s-Fenster)    */
/*   3. Body-Groesse > 512 KB             -> 413 (readBody bricht ab)               */
/* Alles per Env justierbar, Defaults sind die harten Werte.                        */
const MAX_URL_LENGTH = Number(process.env.VF_MAX_URL_LENGTH || 2000);
const MAX_BODY_BYTES = Number(process.env.VF_MAX_BODY_BYTES || 512 * 1024);
const BURST_WINDOW_MS = Number(process.env.VF_BURST_WINDOW_MS || 2000);
const BURST_MAX_WRITES = Number(process.env.VF_BURST_MAX || 20);
const BURST_RETRY_AFTER = Number(process.env.VF_BURST_RETRY_AFTER || 30);
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Schreib-Zeitstempel je Client-IP (nur innerhalb des 2-s-Fensters gehalten). */
const burstHits = new Map();

/** Client-IP: hinter nginx kommt die echte IP aus X-Forwarded-For (erster Wert). */
function clientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket?.remoteAddress || 'unbekannt';
}

/** Burst-Circuit: 20+ Schreib-Anfragen derselben IP in 2 s = Slash-/Batch-Flood. */
function burstCircuit(req) {
  const method = String(req.method || '').toUpperCase();
  if (!WRITE_METHODS.has(method)) return null;
  const ip = clientIp(req);
  const t = Date.now();
  const hits = (burstHits.get(ip) || []).filter((x) => t - x < BURST_WINDOW_MS);
  hits.push(t);
  burstHits.set(ip, hits);
  if (burstHits.size > 2000) {
    for (const [key, list] of burstHits) {
      if (!list.length || t - list[list.length - 1] > BURST_WINDOW_MS) burstHits.delete(key);
    }
  }
  if (hits.length >= BURST_MAX_WRITES) return { retryAfter: BURST_RETRY_AFTER, hits: hits.length };
  return null;
}

/** Gesperrte IPs fuer den Circuit offenlegen (Diagnose). */
export function burstStatus() {
  const t = Date.now();
  const blocked = [];
  for (const [ip, list] of burstHits) {
    const live = list.filter((x) => t - x < BURST_WINDOW_MS).length;
    if (live >= BURST_MAX_WRITES) blocked.push({ ip, hits: live });
  }
  return { blocked, windowMs: BURST_WINDOW_MS, maxWrites: BURST_MAX_WRITES, retryAfter: BURST_RETRY_AFTER };
}

function readBody(req) {
  return new Promise((resolveP, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (c) => {
      if (tooLarge) return; // Rest verwerfen, nichts mehr puffern
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        const err = new Error(`Anfrage zu gross: maximal ${Math.round(MAX_BODY_BYTES / 1024)} KB Body erlaubt.`);
        err.statusCode = 413;
        err.code = 'BODY_TOO_LARGE';
        reject(err);
        req.resume(); // restliche Bytes ohne Puffern abfliessen lassen
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooLarge) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolveP({});
      try { resolveP(JSON.parse(raw)); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function readRawBody(req, limit = 5_000_000) {
  return new Promise((resolveP, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { reject(new Error('Webhook-Nutzlast zu gross')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolveP(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function collectAdminMetrics() {
  const tasks=db.prepare("SELECT status,COUNT(*) count FROM tasks GROUP BY status").all();
  const usage=tokenBudgetStatus();
  return { generatedAt:now(), uptimeSec:Math.round(process.uptime()), tasks:Object.fromEntries(tasks.map(x=>[x.status,Number(x.count)])), usage, http:httpMetrics(), billing:adminBillingMetrics(30), villas:{total:Number(db.prepare('SELECT COUNT(*) count FROM villas').get().count),running:Number(db.prepare("SELECT COUNT(*) count FROM villas WHERE status IN ('RUNNING','WAITING_FOR_MODEL')").get().count)} };
}

function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const file = join(PUBLIC_DIR, rel.replace(/\.\./g, ''));
  if (!file.startsWith(PUBLIC_DIR) || !existsSync(file)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Nicht gefunden');
  }
  const type = MIME[extname(file)] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type });
  res.end(readFileSync(file));
}

/* --------------------------- API --------------------------- */
syncCascadeRoutes();
syncFreeRouteFlags();
const masterControl = createMasterControl({ chat, createVilla, isRunning, stopVilla, cancelScheduledVilla, toolSpecs, packState, setPackEnabled, emit, startVilla(id) { return scheduleVilla(id, { runToCompletion: true }); } });
if (process.argv.includes('--check')) {
  console.log(JSON.stringify({ ok: true, host: HOST, port: PORT, version: VERSION, routing: routingSummary() }, null, 2));
  process.exit(0);
}

async function api(req, res, url) {
  const p = url.pathname;
  const m = req.method;
  const parts = p.split('/').filter(Boolean); // ['api', ...]

  const user = userForRequest(req);
  // Offener Modus solange KEIN Nutzer existiert (Upgrade bestaehender Installationen
  // ohne Lockout) oder dauerhaft via VF_OPEN_MODE=1.
  const openMode = process.env.VF_OPEN_MODE === '1' || !usersExist();
  const needAuth = !openMode && !user;
  const isAdmin = checkIsAdmin(req);
  const getHiddenDeepVillaIds = () => {
    const hidden = new Set();
    if (!openMode && !isAdmin) {
      const privateDeepVillas = db.prepare(
        'SELECT villa_id, owner_user_id FROM deep_villa_owners'
      ).all();
      for (const linked of privateDeepVillas) {
        if (Number(linked.owner_user_id || 0) !== Number(user?.id || 0)) {
          hidden.add(Number(linked.villa_id));
        }
      }
    }
    return hidden;
  };
  const isDeepPreviewRequest = parts[0] === 'api' && parts[1] === 'deep' &&
    parts[2] === 'projects' && parts[3] && parts[4] === 'preview' && parts.length >= 6;
  if (m === 'OPTIONS' && isDeepPreviewRequest) {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '600',
      'Vary': 'Origin'
    });
    return res.end();
  }
  // Sicherheitsalarm: offener Modus ist ein stiller Auth-Ausfall (leere users-Tabelle
  // oder bewusst gesetzter Open-Mode-Schalter). Einmal pro Prozess laut protokollieren.
  if (openMode && !globalThis.__vfOpenModeWarned) {
    globalThis.__vfOpenModeWarned = true;
    log('WARNUNG: API laeuft OHNE Authentifizierung (offener Modus: ' +
      (process.env.VF_OPEN_MODE === '1' ? 'Open-Mode-Schalter gesetzt' : 'keine Nutzer in der Datenbank') +
      '). Alle Endpunkte sind fuer jeden erreichbar.');
  }

  if (p.startsWith('/api/v1/gateway/')) {
    const auth = await gatewayPrincipal(req);
    if (!auth.ok) return json(res, auth.statusCode || 401, { error: auth.error });
    const claims = auth.claims;
    if (p === '/api/v1/gateway/villas' && m === 'GET') {
      if (!hasGatewayScope(claims, 'villas:read')) return json(res, 403, { error: 'Insufficient scope.' });
      return json(res, 200, db.prepare('SELECT id,name,idea,status,created_at,updated_at FROM villas ORDER BY id').all().filter(v => canAccessVilla(claims, v.id)));
    }
    const action = /^\/api\/v1\/gateway\/villas\/(\d+)\/(start|stop)$/.exec(p);
    if (action) {
      if (!hasGatewayScope(claims, 'villas:write')) return json(res, 403, { error: 'Insufficient scope.' });
      const id = Number(action[1]);
      if (!canAccessVilla(claims, id)) return json(res, 403, { error: 'Villa scope denied.' });
      if (!db.prepare('SELECT id FROM villas WHERE id=?').get(id)) return json(res, 404, { error: 'Villa not found.' });
      if (action[2] === 'start' && m === 'POST') {
        const sched = scheduleVilla(id, { runToCompletion: true });
        if (sched.refused) return json(res, 409, { accepted: false, code: sched.refusedCode, error: sched.refusedMessage });
        return json(res, 202, { accepted: true, villaId: id });
      }
      if (action[2] === 'stop' && m === 'POST') { stopVilla(id); cancelScheduledVilla(id); return json(res, 200, { stopped: true, villaId: id }); }
    }
    if (p === '/api/v1/gateway/tasks' && m === 'POST') {
      if (!hasGatewayScope(claims, 'tasks:write')) return json(res, 403, { error: 'Insufficient scope.' });
      const b = await readBody(req), id = Number(b.villaId);
      if (!canAccessVilla(claims, id)) return json(res, 403, { error: 'Villa scope denied.' });
      if (typeof b.title !== 'string' || !b.title.trim() || b.title.length > 300 || typeof b.description !== 'string' || b.description.length > 12000) return json(res, 400, { error: 'Valid title and description are required.' });
      if (!db.prepare('SELECT id FROM villas WHERE id=?').get(id)) return json(res, 404, { error: 'Villa not found.' });
      const t=now(), taskId=Number(db.prepare("INSERT INTO tasks(villa_id,title,description,status,priority,created_at,updated_at) VALUES (?,?,?,'PENDING',5,?,?)").run(id,b.title.trim(),b.description,t,t).lastInsertRowid);
      scheduleVilla(id, { runToCompletion: true });
      return json(res, 202, { taskId, villaId: id, status: 'PENDING' });
    }
    if (p === '/api/v1/gateway/metrics' && m === 'GET') {
      if (claims.role !== 'admin' || !hasGatewayScope(claims, 'metrics:read')) return json(res, 403, { error: 'Admin metrics scope required.' });
      return json(res, 200, await collectAdminMetrics());
    }
    return json(res, 404, { error: 'Gateway endpoint not found.' });
  }

  if (p.startsWith('/api/v1/gateway-keys')) {
    if (!isAdmin) return json(res, needAuth ? 401 : 403, { error: needAuth ? 'Login required.' : 'Administrator role required.' });
    if (p === '/api/v1/gateway-keys' && m === 'GET') return json(res, 200, listGatewayApiKeys(user.id));
    if (p === '/api/v1/gateway-keys' && m === 'POST') {
      const b=await readBody(req); if (b.role === 'admin' && user.role !== 'superadmin') return json(res, 403, { error: 'Only superadmins may issue admin keys.' });
      try { return json(res, 201, await createGatewayApiKey({userId:user.id,label:b.label,role:b.role,villaIds:b.villaIds,ttlSeconds:Number(b.ttlSeconds)||30*86400})); }
      catch(error) { return json(res, 400, { error:error.message }); }
    }
    const keyId=/^\/api\/v1\/gateway-keys\/([\w-]+)$/.exec(p);
    if (keyId && m === 'DELETE') return json(res, await revokeGatewayApiKey(keyId[1],user.id,user.role==='superadmin') ? 200 : 404, { ok: true });
    return json(res, 404, { error: 'Gateway key endpoint not found.' });
  }

  if (m === 'OPTIONS' && p === '/api/health') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400'
    });
    return res.end();
  }
  /* v1.44.0 — MCP-GATEWAY (Model Context Protocol, Nutzerdirektive 2026-10-19):
   * JSON-RPC-2.0-Endpunkt fuer externe Tool-Clients und Agenten-Umgebungen.
   * Admin-Auth (Bearer) erforderlich. Methoden:
   *   initialize  -> Server-Info + Faehigkeiten (Handshake)
   *   tools/list  -> kompletter Werkzeugkatalog inkl. Tool-Packs
   *   tools/call  -> ECHTE Ausfuehrung ueber runTool im Villa-Kontext
   *                  (params.arguments.villa_id + args)
   * Das kaskadierende LLM-Routing (26 Routen, 429-Circuit-Breaker,
   * Millisekunden-Timeouts) liegt in llm.mjs und bleibt fuer alle
   * Agenten und MCP-vermittelten Werkzeuge wirksam. */
  if (m === 'OPTIONS' && p === '/api/mcp') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400'
    });
    return res.end();
  }
  if (p === '/api/mcp' && m === 'POST') {
    if (!isAdmin) {
      return json(res, 401, { jsonrpc: '2.0', error: { code: -32000, message: 'Admin-Login erforderlich (Bearer-Token).' }, id: null });
    }
    const body = await readBody(req).catch(() => null);
    const rid = body && body.id !== undefined ? body.id : null;
    const rpcErr = (code, message) => json(res, 200, { jsonrpc: '2.0', error: { code, message }, id: rid });
    if (!body || body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
      return rpcErr(-32600, 'Ungueltige JSON-RPC-2.0-Anfrage (jsonrpc und method noetig).');
    }
    if (body.method === 'initialize') {
      return json(res, 200, {
        jsonrpc: '2.0',
        result: {
          protocolVersion: '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'villaforge-hub', version: VERSION }
        },
        id: rid
      });
    }
    if (body.method === 'tools/list') {
      return json(res, 200, {
        jsonrpc: '2.0',
        result: {
          tools: TOOL_SPECS.map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.schema || { type: 'object' },
            pack: t.pack,
            packTitle: t.packTitle
          }))
        },
        id: rid
      });
    }
    if (body.method === 'tools/call') {
      const name = body.params?.name;
      const a = body.params?.arguments || {};
      if (!name) return rpcErr(-32602, 'params.name fehlt.');
      const villaId = Number(a.villa_id ?? a.villaId ?? 0);
      if (!villaId) return rpcErr(-32602, 'params.arguments.villa_id fehlt — Werkzeuge laufen im Villa-Kontext.');
      try {
        const toolArgs = a.args && typeof a.args === 'object' ? a.args : a;
        const out = await runTool({ villaId, agentId: 0 }, name, toolArgs);
        return json(res, 200, { jsonrpc: '2.0', result: { content: [{ type: 'text', text: String(out).slice(0, 60000) }] }, id: rid });
      } catch (err) {
        return rpcErr(-32000, `Werkzeugaufruf fehlgeschlagen: ${String(err?.message || err).slice(0, 300)}`);
      }
    }
    return rpcErr(-32601, `Unbekannte Methode: ${body.method}`);
  }
  if (p === '/api/system/runtime-capabilities' && m === 'GET') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'Administrator role required.' });
    return json(res,200,{capabilities:cachedRuntimeCapabilityInventory(),note:'Availability only; not proof of configured, tested or verified product output.'});
  }
  if (p === '/api/system/audit') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const audit = systemAudit();
    return json(res, 200, { ...audit, actions: healActions() });
  }
  if (p === '/api/health') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    // Detaillierter Systemstatus fuer App-Monitoring und Watchdog:
    // CPU-Last, RAM, Disk, Uptime und Status der Kern-Dienste.
    const os = await import('node:os');
    const { statfsSync } = await import('node:fs');
    const { execFileSync } = await import('node:child_process');
    const svcStatus = (name) => {
      if (!existsSync('/run/systemd/system')) return 'unbekannt';
      try {
        return execFileSync('systemctl', ['is-active', name], { timeout: 3000 }).toString().trim();
      } catch (e) {
        // systemctl liefert bei inaktivem Dienst Exit-Code 3
        const out = String((e.stdout || '')).trim();
        return out && out !== '' ? out : 'unbekannt';
      }
    };
    let disk = null;
    try {
      const st = statfsSync('/');
      disk = { total: st.blocks * st.bsize, free: st.bavail * st.bsize, usedPct: Math.round((1 - st.bavail / st.blocks) * 100) };
    } catch { /* statfs nicht verfuegbar */ }
    const total = os.totalmem(), free = os.freemem();
    const la = os.loadavg();
    return json(res, 200, {
      ok: true, testFixture:process.env.VF_PREVIEW_FIXTURE==='1'||process.env.VF_TEST==='1', capabilities:['capability-autopilot-v1','llm-cascade-v1','mcp-gateway-v1','verified-readiness-v1','studio-v1','master-control-v1','resource-agent-v1','free-route-cycle-v1','api-gateway-v1','admin-api-key-management-v1','auth-session-rotation-v1','stripe-billing-v1','redis-task-dlq-v1','cost-kill-switch-v1','admin-observability-v1','cast-personas-v1','wardrobe-packs-v1','director-chat-v1','free-media-tools-v1','deep-completion-report-v1','free-route-hunter-api-v1'],masterControl:1,llm:routingSummary(), ts: now(), version: VERSION, revision: RUNTIME_REVISION, routes: enabledRoutes().length,
      uptime: { processSec: Math.round(process.uptime()), systemSec: Math.round(os.uptime()) },
      cpu: { cores: os.cpus().length, load1: Number(la[0].toFixed(2)), load5: Number(la[1].toFixed(2)), load15: Number(la[2].toFixed(2)) },
      mem: {
        total, free, used: total - free,
        usedPct: Math.round(((total - free) / total) * 100),
        rss: safeProcessRss()
      },
      disk,
      services: {
        hub: 'active',
        ollama: svcStatus('ollama'),
        nginx: svcStatus('nginx'),
        watchdog: svcStatus('cron')
      },
      scheduler: schedulerStatus(),
      resources: resourceStatus(),
      cmd: cmdGateStatus(),
      db: dbSize()
    });
  }

  /* ------------- Unified Webhook Gateway (/api/v1/webhooks) -----------
   * Externe Systeme authentifizieren sich per Signatur bzw. Token — diese
   * Routen liegen bewusst VOR dem Session-Gate. Idempotenz: verarbeitete
   * Event-IDs werden per Redis (SET NX EX) abgegrenzt, Duplikate werden mit
   * Status 'duplicate' quittiert und NICHT doppelt verarbeitet.
   */
  if (p.startsWith('/api/v1/webhooks/')) {
    const sub = p.slice('/api/v1/webhooks/'.length);

    if (sub === 'status' && m === 'GET') {
      return json(res, 200, { ok: true, gateway: gatewayStatus() });
    }

    if (sub === 'github' && m === 'POST') {
      let raw;
      try { raw = await readRawBody(req); } catch (e) { return json(res, 413, { received: false, error: String(e.message || e) }); }
      const signature = verifyGitHubSignature(raw, req.headers['x-hub-signature-256'], process.env.GITHUB_WEBHOOK_SECRET);
      if (!signature.ok) return json(res, 401, { received: false, error: signature.error });
      if (String(req.headers['x-github-event'] || '') !== 'push') return json(res, 200, { received: true, ignored: true, reason: 'Nur push-Events werden verarbeitet.' });
      let payload;
      try { payload = JSON.parse(raw.toString('utf8')); } catch { return json(res, 400, { received: false, error: 'Kein gueltiges JSON' }); }
      const delivery = String(req.headers['x-github-delivery'] || '').slice(0, 120);
      if (!delivery) return json(res, 400, { received: false, error: 'X-GitHub-Delivery fehlt' });
      const existing = logWebhookEvent('github', delivery, { repository: payload?.repository?.full_name, ref: payload?.ref, commits: payload?.commits?.length || 0 });
      if (existing?.status === 'PROCESSED') return json(res, 200, { received: true, duplicate: true, delivery });
      if (!Array.isArray(payload?.commits) || payload.commits.length === 0) {
        markWebhookProcessed('github', delivery);
        return json(res, 200, { received: true, delivery, ignored: true, reason: 'Push ohne Commits.' });
      }
      const claim = await claimEventId('github', delivery, 300);
      if (claim === false) return json(res, 202, { received: true, duplicate: true, delivery, queued: true });
      const message = buildCommitChangelog(payload);
      const result = await sendTelegramChangelog(message);
      if (!result.sent) { await releaseEventId('github', delivery); return json(res, 503, { received: false, delivery, error: result.reason, retry: true }); }
      markWebhookProcessed('github', delivery);
      emit({ webhook: 'github', delivery, repository: payload?.repository?.full_name, commits: payload?.commits?.length || 0 });
      return json(res, 200, { received: true, delivery, posted: true, telegramMessageId: result.messageId });
    }

    if (sub === 'stripe' && m === 'POST') {
      let raw; try { raw = await readRawBody(req); } catch (error) { return json(res,413,{received:false,error:error.message}); }
      const check = verifyStripeSignature(raw, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET);
      if (!check.ok) return json(res, 400, { received: false, error: check.error });
      let event;
      try { event = JSON.parse(raw.toString('utf8')); } catch { return json(res, 400, { received: false, error: 'Kein gueltiges JSON' }); }
      const row = logWebhookEvent('stripe', event.id, { type: event.type });
      if (row?.status === 'PROCESSED') return json(res,200,{received:true,duplicate:true,eventId:event.id});
      const claim=await claimEventId('stripe', event.id);
      if (claim === false) {
        return json(res, 200, { received: true, duplicate: true, eventId: event.id });
      }
      let result;
      try { result = await handleStripeEvent(event); }
      catch (error) { await releaseEventId('stripe',event.id); logError('Stripe event processing failed:',error?.code||error?.name||'ERROR'); return json(res,503,{received:false,eventId:event.id,retry:true,error:'Billing event persistence failed.'}); }
      markWebhookProcessed('stripe', event.id);
      emit({ webhook: 'stripe', type: event.type });
      return json(res, 200, { received: true, eventId: event.id, handled: result.handled, slack: result.slack, logId: row?.id ?? null });
    }

    if (sub === 'digistore24' && m === 'POST') {
      const raw = await readBody(req);
      const params = Object.fromEntries(new URLSearchParams(raw));
      const check = verifyDigistore24Signature(params, process.env.DIGISTORE24_PASSPHRASE);
      if (!check.ok) return json(res, 400, { received: false, error: check.error });
      const eventId = String(params.transaction_id || params.order_id || `d24-${Date.now()}`);
      logWebhookEvent('digistore24', eventId, params);
      if (!await claimEventId('digistore24', `${eventId}:${params.etrigger ?? ''}`)) {
        return json(res, 200, { received: true, duplicate: true, eventId });
      }
      const result = await handleDigistore24Event(params);
      markWebhookProcessed('digistore24', eventId);
      emit({ webhook: 'digistore24', status: params.etrigger ?? null });
      return json(res, 200, { received: true, eventId, handled: result.handled, slack: result.slack });
    }

    if (sub === 'universal' && m === 'POST') {
      const auth = authorizeUniversalRequest(req);
      if (!auth.ok) return json(res, 401, { received: false, error: auth.error });
      const raw = await readBody(req);
      let payload;
      try { payload = JSON.parse(raw); } catch { return json(res, 400, { received: false, error: 'Kein gueltiges JSON' }); }
      const eventId = String(payload.event_id || payload.id || `uni-${Date.now()}`);
      logWebhookEvent('universal', eventId, payload);
      if (!await claimEventId('universal', eventId)) {
        return json(res, 200, { received: true, duplicate: true, eventId });
      }
      markWebhookProcessed('universal', eventId);
      emit({ webhook: 'universal', payload });
      const slack = process.env.SLACK_WEBHOOK_URL
        ? { sent: true, reason: '' }
        : { sent: false, reason: 'SLACK_WEBHOOK_URL nicht gesetzt' };
      return json(res, 200, { received: true, eventId, queued: true, slack });
    }

    return json(res, 404, { error: `Unbekannter Webhook-Endpunkt: ${p}` });
  }

  /* --------------------------- Auth --------------------------- */
  if ((p === '/api/login' || p === '/api/auth/login') && m === 'POST') {
    const b = await readBody(req);
    const loginEmail = String(b.email || '').toLowerCase();
    const loginIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
    const throttleKey = `${loginEmail}|${loginIp}`;
    const blockedMs = loginBlockedFor(throttleKey);
    if (blockedMs > 0) {
      const retryAfter = Math.ceil(blockedMs / 1000);
      log(`Login gesperrt (zu viele Fehlversuche): ${loginEmail} von ${loginIp}, noch ${retryAfter}s`);
      return json(res, 429, { error: 'Zu viele Fehlversuche. Bitte spaeter erneut versuchen.', retryAfterSeconds: retryAfter });
    }
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(loginEmail);
    const storedHash = row ? (row.pwhash || row.password_hash) : null;
    if (!row || !verifyPassword(String(b.password || ''), storedHash)) {
      const state = recordLoginFailure(throttleKey);
      log(`Login fehlgeschlagen: ${loginEmail} von ${loginIp} (Versuch ${state.count})`);
      return json(res, 401, { error: 'E-Mail oder Passwort falsch.' });
    }
    clearLoginFailures(throttleKey);
    const token = createSession(row.id, 24 * 3600 * 1000);
    const expires_at = now() + 24 * 3600 * 1000;
    return json(res, 200, { token, user: publicUser(row), quotaLeft: quotaLeft(row), expires_at });
  }
  if (p === '/api/auth/me' && m === 'GET') {
    if (!user) return json(res, 200, { open: openMode, user: null });
    return json(res, 200, { open: openMode, user: publicUser(user), quotaLeft: quotaLeft(user) });
  }
  if (p === '/api/auth/logout' && m === 'POST') {
    const header = String(req.headers.authorization || '');
    if (header.startsWith('Bearer ')) destroyToken(header.slice(7).trim());
    return json(res, 200, { ok: true });
  }

  /* ------------------ Nutzer-Verwaltung (nur Admin) ------------------ */
  const usersApi = parts[0] === 'api' && parts[1] === 'users';
  if (usersApi && !isAdmin) {
    return json(res, isAdmin ? 400 : needAuth ? 401 : 403, { error: needAuth ? 'Login erforderlich.' : 'Nur Administratoren.' });
  }
  if (p === '/api/users' && m === 'GET') {
    return json(res, 200, db.prepare('SELECT * FROM users ORDER BY id ASC').all().map(publicUser));
  }
  if (p === '/api/users' && m === 'POST') {
    const b = await readBody(req);
    try {
      const u = upsertUser({ email: b.email, password: b.password, role: b.role || 'user', plan: b.plan || 'free' });
      return json(res, 201, publicUser(u));
    } catch (err) {
      return json(res, 400, { error: String(err.message || err) });
    }
  }
  if (usersApi && parts[2] && m === 'DELETE') {
    const id = Number(parts[2]);
    if (user && user.id === id) return json(res, 400, { error: 'Eigenes Konto kann nicht geloescht werden.' });
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!row) return json(res, 404, { error: 'Nutzer nicht gefunden.' });
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return json(res, 200, { ok: true });
  }

  // Alles weitere braucht einen Login, sobald Nutzer existieren.
  // Ausnahme: der SSE-Eventstrom (/api/events) laesst sich aus dem Browser
  // nicht mit Headern verbinden; er uebertraegt nur Fortschrittsereignisse.
  if (needAuth && p !== '/api/events' && p !== '/api/dlq/dashboard') return json(res, 401, { error: 'Login erforderlich.' });
  const villaIdSegment = parts[0] === 'api' && parts[1] === 'villas' ? parts[2] : undefined;
  const requestedVillaId = villaIdSegment !== undefined &&
    /^[1-9]\d*$/.test(villaIdSegment) && Number.isSafeInteger(Number(villaIdSegment))
    ? Number(villaIdSegment)
    : 0;
  const canAccessLinkedVilla = (villaId) => {
    const id = Number(villaId);
    if (!Number.isSafeInteger(id) || id <= 0) return false;
    if (openMode || isAdmin) return true;
    const linkedOwner = db.prepare('SELECT owner_user_id FROM deep_villa_owners WHERE villa_id = ?').get(id);
    return !linkedOwner || Number(linkedOwner.owner_user_id || 0) === Number(user?.id || 0);
  };
  // Persona IDs are independently addressable API resources. Resolve their
  // parent Villa before returning details or mutating packs/looks so a guessed
  // persona ID cannot bypass the linked-Villa owner check.
  const canAccessPersona = (personaId) => {
    const id = Number(personaId);
    if (!Number.isSafeInteger(id) || id <= 0) return false;
    const persona = db.prepare('SELECT villa_id FROM personas WHERE id = ?').get(id);
    return Boolean(persona && canAccessLinkedVilla(persona.villa_id));
  };
  // Owners may manage personas inside their own private DeepAgent Villa.
  // Unlinked/public Villen remain administrator-managed unless open mode is enabled.
  const canManagePersona = (personaId) => {
    const id = Number(personaId);
    if (!Number.isSafeInteger(id) || id <= 0) return false;
    const persona = db.prepare('SELECT villa_id FROM personas WHERE id = ?').get(id);
    if (!persona || !canAccessLinkedVilla(persona.villa_id)) return false;
    if (openMode || isAdmin) return true;
    const linkedOwner = db.prepare('SELECT owner_user_id FROM deep_villa_owners WHERE villa_id = ?').get(persona.villa_id);
    return Boolean(linkedOwner && Number(linkedOwner.owner_user_id || 0) === Number(user?.id || 0));
  };
  if (villaIdSegment !== undefined && !requestedVillaId) return json(res, 404, {error: 'Villa nicht gefunden'});
  if (requestedVillaId && !canAccessLinkedVilla(requestedVillaId)) return json(res, 404, {error: 'Villa nicht gefunden'});
  if (p === '/api/billing/summary' && m === 'GET') return user ? json(res,200,billingSummary(user.id)) : json(res,401,{error:'Login erforderlich.'});
  if (p === '/api/billing/checkout' && m === 'POST') { if(!user)return json(res,401,{error:'Login erforderlich.'}); return json(res,200,await createCheckoutSession(user)); }
  if (p === '/api/billing/portal' && m === 'POST') { if(!user)return json(res,401,{error:'Login erforderlich.'}); return json(res,200,await createBillingPortalSession(user.id)); }
  if(parts[0]==='api'&&parts[1]==='villas'&&/^\d+$/.test(parts[2]||'')&&parts[3]==='capabilities'&&parts.length===4){
    if(!isAdmin)return json(res,needAuth?401:403,{error:'Administrator role required.'});
    try{if(m==='GET')return json(res,200,capabilityStatus(requestedVillaId));
      if(m==='POST')return json(res,201,requestCapability(requestedVillaId,await readBody(req)));
    }catch(e){return json(res,e.message==='VILLA_NOT_FOUND'?404:400,{error:e.message});}
    return json(res,405,{error:'Method not allowed.'});
  }
  if (parts[0]==='api'&&parts[1]==='villas'&&/^\d+$/.test(parts[2]||'')&&parts[3]==='neural-network') {
    if(!isAdmin)return json(res,needAuth?401:403,{error:'Administrator role required.'});
    const id=Number(parts[2]);
    try {
      if(parts.length===4&&m==='GET')return json(res,200,neuralNetworkStatus(id,{isRunning}));
      if(parts.length===5&&parts[4]==='activate'&&m==='POST')return json(res,202,await activateNeuralNetwork(id,{scheduleVilla,isRunning}));
      if(parts.length===5&&parts[4]==='deactivate'&&m==='POST')return json(res,200,deactivateNeuralNetwork(id,{cancelScheduledVilla,stopVilla,isRunning}));
    } catch(error) {
      const code=error.code||error.message;
      const status=code==='VILLA_NOT_FOUND'?404:code==='VILLA_ARCHIVED'||code==='SLOT_LIMIT'?409:400;
      return json(res,status,{error:String(error.message||error),code:String(code)});
    }
    return json(res,405,{error:'Method not allowed.'});
  }
  if (p === '/api/admin/villa-diagnostics' && m === 'GET') {
    if(!isAdmin)return json(res,needAuth?401:403,{error:'Administrator role required.'});
    res.setHeader('Cache-Control','no-store');
    return json(res,200,villaDiagnostics());
  }
  if (p.startsWith('/api/admin/mcp/')) {
    if (!isAdmin) return json(res, needAuth ? 401 : 403, { error: 'Administrator role required.' });
    let body = {};
    if (m === 'POST' || m === 'PUT' || m === 'PATCH') body = await readBody(req);
    const result = await handleMcpAdminRequest({ method: m, pathname: p, body, isAdmin: true });
    res.setHeader('Cache-Control', 'no-store');
    return json(res, result.status, result.body);
  }
  if (p === '/api/admin/storage' && m === 'GET') {
    if(!isAdmin)return json(res,403,{error:'Administrator role required.'});
    return json(res,200,cloudStorage?.status??{enabled:false});
  }
  if (p === '/api/admin/metrics' && m === 'GET') { if(!isAdmin)return json(res,needAuth?401:403,{error:'Administrator role required.'}); return json(res,200,await collectAdminMetrics()); }
  // Live-Dashboard (Stufe 1): statisches Geruest ohne Daten, Daten nur mit Token.
  if (p === '/api/dlq/dashboard' && m === 'GET') {
    try {
      const html = readFileSync(new URL('./public/dlq.html', import.meta.url), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(html);
    } catch (error) { return json(res, 500, { error: 'Dashboard nicht verfuegbar.' }); }
  }
  // Dead-Letter-Queue: gescheiterte Agenten-Workflows einsehen, neu einreihen, Alerting-Takt manuell auslösen.
  if (p === '/api/dlq' && m === 'GET') {
    if (!isAdmin) return json(res, needAuth ? 401 : 403, { error: 'Administrator role required.' });
    return json(res, 200, dlqStatus({ limit: Math.min(Number(url.searchParams.get('limit')) || 20, 100) }));
  }
  if (p === '/api/dlq/tick' && m === 'POST') {
    if (!isAdmin) return json(res, needAuth ? 401 : 403, { error: 'Administrator role required.' });
    const b = await readBody(req).catch(() => ({}));
    return json(res, 200, dlqTick({ limit: Math.min(Number(b?.limit) || 20, 100), autoRestart: b?.autoRestart !== false }));
  }
  if (/^\/api\/dlq\/\d+\/restart$/.test(p) && m === 'POST') {
    if (!isAdmin) return json(res, needAuth ? 401 : 403, { error: 'Administrator role required.' });
    const dlqId = Number(p.split('/')[3]);
    const out = restartFailedWorkflow(dlqId);
    return json(res, out.ok ? 200 : 400, out);
  }
  if (p === '/api/admin/gateway-keys' && m === 'GET') { if(!isAdmin)return json(res,needAuth?401:403,{error:'Administrator role required.'}); return json(res,200,listGatewayApiKeys(user.id)); }
  if (p === '/api/admin/gateway-keys' && m === 'POST') { if(!isAdmin)return json(res,needAuth?401:403,{error:'Administrator role required.'}); const b=await readBody(req); if(b.role==='admin'&&user.role!=='superadmin')return json(res,403,{error:'Only superadmins may issue admin keys.'}); try{return json(res,201,await createGatewayApiKey({userId:user.id,label:b.label,role:b.role,villaIds:b.villaIds,ttlSeconds:Number(b.ttlSeconds)||30*86400}));}catch(error){return json(res,400,{error:error.message});} }
  if (p === '/api/admin/gateway-token' && m === 'POST') { if(!isAdmin)return json(res,needAuth?401:403,{error:'Administrator role required.'}); const b=await readBody(req),role=b.role||'reader',villaIds=Array.isArray(b.villaIds)?b.villaIds:[]; if(role==='admin'&&user.role!=='superadmin')return json(res,403,{error:'Only superadmins may issue admin tokens.'}); if(role!=='admin'&&villaIds.some(id=>!db.prepare('SELECT id FROM villas WHERE id=?').get(Number(id))))return json(res,400,{error:'Unknown villa in allowlist.'}); try{return json(res,201,{token:issueGatewayToken({subject:String(user.id),role,villaIds,ttlSeconds:b.ttlSeconds}),scopes:gatewayRoleScopes(role)});}catch(error){return json(res,error.statusCode||400,{error:error.message});} }
  if (p === '/api/integrations/openhands' && m === 'GET') {
    return json(res, 200, openHandsCanvasStatus());
  }
  if (await masterControl.handle(req, res, url, readBody, json, openMode || isAdmin)) return;

  // ---- Routen ----
  const personaPath = /^\/api\/personas\/(\d+)(?:\/|$)/.exec(p);
  if (personaPath) {
    const persona = db.prepare('SELECT villa_id FROM personas WHERE id=?').get(Number(personaPath[1]));
    if (!persona || !canAccessLinkedVilla(persona.villa_id)) return json(res, 404, {error: 'Figur nicht gefunden'});
  }
  if(parts[0]==='api'&&parts[1]==='studio'&&parts[2]==='villas'&&/^\d+$/.test(parts[3]||'')) {
    const id=Number(parts[3]);
    if (!canAccessLinkedVilla(id)) return json(res, 404, {error: 'Villa nicht gefunden'});
    if(parts.length===4&&m==='GET'){
      const computer=dotComputerProjectStatus(db,{villaId:id,ownerId:user?.id});
      return json(res,200,{...studioStatus(id),...(computer?{computer}:{})});
    }
    if(parts.length===5&&parts[4]==='computer'&&m==='GET'){
      const computer=dotComputerProjectStatus(db,{villaId:id,ownerId:user?.id});
      return computer?json(res,200,computer):json(res,404,{error:'Computer-Status nicht verfügbar.'});
    }

    if(parts[4]==='designs'&&m==='POST')return json(res,200,await proposeDesigns(id));
    if(parts[4]==='design-selection'&&m==='POST'){const body=await readBody(req);return json(res,200,selectDesign(id,Number(body.designId),Number(body.index)));}
    if(parts[4]==='preview-session'&&m==='POST')return json(res,200,createPreviewSession(id));
  }
  if (p === '/api/private/chat' && m === 'POST') {
    if (!user) return json(res,401,{error:'Login erforderlich.'});
    const b=await readBody(req);
    const output=await completePrivateQuery(privatePrompt(b,{force:true}),{maxTokens:b?.maxTokens});
    return json(res,output.status,output.body);
  }
  if (p === '/api/nexussphere/complete' && m === 'POST') {
    if (!user && !openMode) return json(res,401,{error:'Login erforderlich.'});
    try {
      const b=await readBody(req),prompt=String(b?.prompt||'').trim();
      const privateInput=privatePrompt(b);
      if(privateInput.requested){
        if(!user)return json(res,401,{error:'Login erforderlich.'});
        const output=await completePrivateQuery(privateInput,{maxTokens:b?.maxTokens});
        return json(res,output.status,output.body);
      }
      if(!prompt||prompt.length>20000)return json(res,400,{error:'PROMPT_INVALID'});
      const out=await chat([{role:'user',content:prompt}],{maxTokens:Math.min(4096,Math.max(64,Number(b?.maxTokens)||1024))});
      return json(res,200,{text:out?.text||out?.content||out?.message?.content||String(out||''),provider:out?.provider||null,route:out?.route||null});
    } catch(e) { return json(res,503,{error:String(e?.message||e).slice(0,300)}); }
  }
  if (p === '/api/llm/status' && m === 'GET') {
    const status = routingStatus();
    const unifiedRouter = await inspectHunter({ freeOnly: status.freeOnly, budgetAllowsPaid: tokenBudgetStatus().paidRoutesAllowed });
    return json(res,200,{ ...status, unifiedRouter });
  }
  if (p === '/api/admin/configured-routes/probe' && m === 'POST') {
    if (!isAdmin) return json(res, needAuth ? 401 : 403, { error: 'Administrator role required.' });
    const { probeConfiguredRoutes } = await import('./route-generator-agent.mjs');
    return json(res, 200, { routes: await probeConfiguredRoutes(), inference: false });
  }
  if (p === '/api/routes' && m === 'GET') {
    const rows = db.prepare('SELECT * FROM routes ORDER BY priority ASC, id ASC').all();
    return json(res, 200, rows.map((r) => ({ ...r, hasKey: r.provider === 'offline' || !!resolveKey(r.key_env) })));
  }
  if (p === '/api/routes' && m === 'POST') {
    if (!isAdmin) return json(res, 403, { error: 'Administrator role required.' });
    const b = await readBody(req);
    const validation = validateLlmRouteInput(b);
    if (!validation.ok) return json(res, 400, { error: validation.error });
    const model = String(b.model || '').trim();
    if (!model || model.length > 160 || !/^[a-z0-9._:/-]+$/i.test(model)) return json(res, 400, { error: 'MODEL_INVALID' });
    const name = String(b.name || 'Route').trim().slice(0, 120) || 'Route';
    const route = { provider: validation.provider, base_url: validation.baseUrl, model };
    const free = isFreeRoute(route) ? 1 : 0;
    const priority = Number.isInteger(Number(b.priority)) ? Math.max(1, Math.min(999, Number(b.priority))) : 10;
    const id = db.prepare(
      'INSERT INTO routes (name, provider, base_url, model, key_env, is_free, enabled, priority, weight, status, ok, fail, last_used) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)'
    ).run(name, validation.provider, validation.baseUrl, model, validation.keyEnv, free, 0, priority, 1, 'NEW', 0, 0, 0).lastInsertRowid;
    return json(res, 201, { id });
  }
  if (parts[0] === 'api' && parts[1] === 'routes' && parts[2] && m === 'PATCH') {
    if (!isAdmin) return json(res, 403, { error: 'Administrator role required.' });
    const routeId = Number(parts[2]);
    if (!Number.isSafeInteger(routeId) || routeId < 1) return json(res, 400, { error: 'ROUTE_ID_INVALID' });
    const existingRoute = db.prepare('SELECT * FROM routes WHERE id = ?').get(routeId);
    if (!existingRoute) return json(res, 404, { error: 'ROUTE_NOT_FOUND' });
    const b = await readBody(req);
    if (b.enabled === true && existingRoute.provider !== 'offline') {
      const validation = validateLlmRouteInput({ provider: existingRoute.provider, baseUrl: existingRoute.base_url, keyEnv: existingRoute.key_env });
      if (!validation.ok) return json(res, 400, { error: validation.error });
    }
    const priority = b.priority == null ? null : Number(b.priority);
    if (priority != null && (!Number.isInteger(priority) || priority < 1 || priority > 999)) return json(res, 400, { error: 'ROUTE_PRIORITY_INVALID' });
    if (typeof b.enabled === 'boolean') db.prepare('UPDATE routes SET enabled = ? WHERE id = ?').run(b.enabled ? 1 : 0, routeId);
    if (priority != null) db.prepare('UPDATE routes SET priority = ? WHERE id = ?').run(priority, routeId);
    return json(res, 200, { ok: true });
  }
  if (parts[0] === 'api' && parts[1] === 'routes' && parts[2] && m === 'DELETE') {
    if (!isAdmin) return json(res, 403, { error: 'Administrator role required.' });
    const routeId = Number(parts[2]);
    if (!Number.isSafeInteger(routeId) || routeId < 1) return json(res, 400, { error: 'ROUTE_ID_INVALID' });
    const result = db.prepare('DELETE FROM routes WHERE id = ?').run(routeId);
    return json(res, result.changes ? 200 : 404, { ok: result.changes > 0 });
  }

  // ---- KeyForge / RouteForge (Master-Agent-Charta 2026-10-18) ----
  if (p === '/api/keyforge' && m === 'GET') {
    return json(res, 200, keyforgeStatus());
  }
  if (p === '/api/keyforge/tick' && m === 'POST') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'KeyForge-Tick ist Admins vorbehalten.' });
    const r = await keyforgeTick().catch((e) => ({ error: e.message || String(e) }));
    return json(res, 200, r);
  }
  if (p === '/api/routeforge' && m === 'GET') {
    return json(res, 200, routeforgeStatus());
  }
  if (p === '/api/routeforge/tick' && m === 'POST') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'RouteForge-Tick ist Admins vorbehalten.' });
    const r = routeforgeTick();
    return json(res, 200, r);
  }
  /* ---- Routen-Studio: Elite-Paket, Ketten-Simulation, Agenten-Auftrag ---- */
  if (p === '/api/route-studio' && m === 'GET') {
    return json(res, 200, routeStudioStatus());
  }
  if (p === '/api/route-studio/elite' && m === 'GET') {
    const lim = Math.max(1, Math.min(20, Number(url.searchParams.get('limit') || 8)));
    return json(res, 200, { ok: true, elite: routeEliteRanking({ limit: lim }) });
  }
  if (p === '/api/route-studio/simulate' && m === 'POST') {
    const b = await readBody(req);
    let steps = Array.isArray(b.steps) ? b.steps : [];
    if (!steps.length && b.chainId) {
      const c = routeListChains().find((x) => x.id === Number(b.chainId));
      steps = c ? c.steps : [];
    }
    const sim = routeSimulateChain(steps);
    routeRecordSim(b.chainId ? Number(b.chainId) : null, sim);
    return json(res, 200, { ok: true, ...sim });
  }
  if (p === '/api/route-studio/chains' && m === 'GET') {
    return json(res, 200, { ok: true, chains: routeListChains() });
  }
  if (p === '/api/route-studio/chains' && m === 'POST') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'Ketten aendern ist Admins vorbehalten.' });
    const b = await readBody(req);
    return json(res, 200, { ok: true, ...routeSaveChain({ name: b.name, preset: b.preset, steps: b.steps || [], note: b.note, active: b.active === true }) });
  }
  if (p === '/api/route-studio/agent' && m === 'POST') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'Agenten-Auftrag ist Admins vorbehalten.' });
    const b = await readBody(req);
    const proposal = routeChainFromGoal(String(b.goal || b.prompt || ''));
    let saved = null;
    if (b.save === true) {
      saved = routeSaveChain({ name: String(b.name || ('Studio ' + new Date().toISOString().slice(0, 16))), preset: proposal.preset, steps: proposal.steps, note: proposal.goal, active: false });
    }
    return json(res, 200, { ok: true, proposal, saved });
  }
  if (p === '/api/resources' && m === 'GET') return json(res, 200, resourceStatus());
  if (p === '/api/resources/history' && m === 'GET') return json(res, 200, resourceHistory(url.searchParams.get('limit')));
  /* ---- Darstellerinnen: Persoenlichkeiten, Kleidungs-Packs, Regie-Chat ---- */
  if (p === '/api/cast' && m === 'GET') {
    const villaId = Number(url.searchParams.get('villaId') || 0);
    if (villaId && !canAccessLinkedVilla(villaId)) return json(res, 404, {error: 'Villa nicht gefunden'});
    return json(res, 200, castOverview(villaId));
  }
  if (/^\/api\/villas\/\d+\/cast$/.test(p) && m === 'GET') {
    const villaId = Number(p.split('/')[3]);
    return json(res, 200, castOverview(villaId));
  }
  if (/^\/api\/villas\/\d+\/cast$/.test(p) && m === 'POST') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'Figuren anlegen ist Admins vorbehalten.' });
    const villaId = Number(p.split('/')[3]);
    const b = await readBody(req);
    try { return json(res, 200, { ok: true, persona: createPersona(villaId, b) }); }
    catch (error) { return json(res, 400, { ok: false, error: String(error.message || error) }); }
  }
  if (/^\/api\/personas\/\d+$/.test(p) && m === 'GET') {
    const personaId = Number(p.split('/')[3]);
    if (!canAccessPersona(personaId)) return json(res, 404, { error: 'Figur nicht gefunden.' });
    const persona = personaDetail(personaId);
    return persona ? json(res, 200, persona) : json(res, 404, { error: 'Figur nicht gefunden.' });
  }
  if (/^\/api\/personas\/\d+$/.test(p) && m === 'PATCH') {
    const personaId = Number(p.split('/')[3]);
    if (!canAccessPersona(personaId)) return json(res, 404, { error: 'Figur nicht gefunden.' });
    if (!canManagePersona(personaId)) return json(res, 403, { error: 'Nur der Villa-Eigentuemer oder ein Administrator darf diese Figur aendern.' });
    const b = await readBody(req);
    try { return json(res, 200, { ok: true, persona: updatePersona(personaId, b) }); }
    catch (error) { return json(res, 400, { ok: false, error: String(error.message || error) }); }
  }
  if (/^\/api\/personas\/\d+\/card$/.test(p) && m === 'GET') {
    const personaId = Number(p.split('/')[3]);
    if (!canAccessPersona(personaId)) return json(res, 404, { error: 'Figur nicht gefunden.' });
    return json(res, 200, personaCard(personaId));
  }
  if (/^\/api\/personas\/\d+\/packs$/.test(p) && m === 'GET') {
    const personaId = Number(p.split('/')[3]);
    if (!canAccessPersona(personaId)) return json(res, 404, { error: 'Figur nicht gefunden.' });
    return json(res, 200, { ok: true, packs: listWardrobePacks(personaId) });
  }
  if (/^\/api\/personas\/\d+\/packs$/.test(p) && m === 'POST') {
    const personaId = Number(p.split('/')[3]);
    if (!canAccessPersona(personaId)) return json(res, 404, { error: 'Figur nicht gefunden.' });
    if (!canManagePersona(personaId)) return json(res, 403, { error: 'Nur der Villa-Eigentuemer oder ein Administrator darf Packs anlegen.' });
    const b = await readBody(req);
    try { return json(res, 200, { ok: true, pack: createWardrobePack(personaId, b) }); }
    catch (error) { return json(res, 400, { ok: false, error: String(error.message || error) }); }
  }
  if (/^\/api\/personas\/\d+\/look$/.test(p) && m === 'GET') {
    const personaId = Number(p.split('/')[3]);
    if (!canAccessPersona(personaId)) return json(res, 404, { error: 'Figur nicht gefunden.' });
    try {
      return json(res, 200, resolveLook(personaId, { occasion: url.searchParams.get('occasion') || 'alltag', day: url.searchParams.get('day') || null }));
    } catch (error) { return json(res, 400, { ok: false, error: String(error.message || error) }); }
  }
  if (/^\/api\/villas\/\d+\/director$/.test(p) && m === 'GET') {
    const villaId = Number(p.split('/')[3]);
    const personaId = url.searchParams.get('personaId');
    return json(res, 200, {
      ok: true,
      status: directorStatus(villaId, personaId ? Number(personaId) : null),
      history: directorHistory(villaId, personaId ? Number(personaId) : null, 40),
      open: activeDirections(villaId, personaId ? Number(personaId) : null)
    });
  }
  if (/^\/api\/villas\/\d+\/director$/.test(p) && m === 'POST') {
    const villaId = Number(p.split('/')[3]);
    const b = await readBody(req);
    try {
      return json(res, 200, { ok: true, ...postInstruction(villaId, b.personaId ? Number(b.personaId) : null, b.text, { role: b.role || 'user' }) });
    } catch (error) { return json(res, 400, { ok: false, error: String(error.message || error) }); }
  }
  if (/^\/api\/villas\/\d+\/director\/consume$/.test(p) && m === 'POST') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'Regie-Anweisungen uebernehmen ist Admins vorbehalten.' });
    const villaId = Number(p.split('/')[3]);
    const b = await readBody(req);
    return json(res, 200, { ok: true, ...consumeDirections(villaId, b.personaId ? Number(b.personaId) : null, b.kinds || undefined, { note: b.note }) });
  }
  /* ---- Kostenlose Bild-/Videowerkzeuge (lokale Inventur + echte Laeufe) ---- */
  if (p === '/api/media-tools' && m === 'GET') return json(res, 200, await freeMediaStatus());
  if (p === '/api/media-tools/inventory' && m === 'GET') return json(res, 200, { ok: true, tools: await mediaToolInventory({ refresh: true }) });
  if (p === '/api/media-tools/resize' && m === 'POST') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'Medienlaeufe sind Admins vorbehalten.' });
    const b = await readBody(req);
    try { return json(res, 200, { ok: true, ...(await resizeImage(b)) }); }
    catch (error) { return json(res, 400, { ok: false, error: String(error.message || error) }); }
  }
  if (p === '/api/media-tools/images-to-video' && m === 'POST') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'Medienlaeufe sind Admins vorbehalten.' });
    const b = await readBody(req);
    try { return json(res, 200, { ok: true, ...(await imagesToVideo(b)) }); }
    catch (error) { return json(res, 400, { ok: false, error: String(error.message || error) }); }
  }
  if (p === '/api/media-tools/thumbnail' && m === 'POST') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'Medienlaeufe sind Admins vorbehalten.' });
    const b = await readBody(req);
    try { return json(res, 200, { ok: true, ...(await videoThumbnail(b)) }); }
    catch (error) { return json(res, 400, { ok: false, error: String(error.message || error) }); }
  }
  if (p === '/api/media-tools/burn-title' && m === 'POST') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'Medienlaeufe sind Admins vorbehalten.' });
    const b = await readBody(req);
    try { return json(res, 200, { ok: true, ...(await burnTitle(b)) }); }
    catch (error) { return json(res, 400, { ok: false, error: String(error.message || error) }); }
  }
  if (p === '/api/free-routes' && m === 'GET') return json(res, 200, { ...freeRouteCycleStatus(), scans: freeRouteScanHistory(12) });
  if (p === '/api/free-routes/scan' && m === 'POST') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'Gratis-Routen-Scan ist Admins vorbehalten.' });
    return json(res, 200, await scanFreeRoutes());
  }
  /* ---- Free Route Hunter: vollständiger Status inkl. Wochenbericht und Medienwerkzeuge ---- */
  if (p === '/api/free-routes/hunter' && m === 'GET') {
    const media = await freeMediaStatus();
    return json(res, 200, {
      ok: true,
      hunter: hunterStatus(),
      weekly: weeklyReport(),
      mediaTools: { available: media.available, missing: media.missing, can: media.can },
      note: 'Verfügbarkeit ist keine Fertigmeldung: freie Routen und Werkzeuge werden nur benutzt, wenn ein Lauf sie tatsächlich aufruft.'
    });
  }
  if (p === '/api/free-routes/monitor' && m === 'POST') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'Routen-Probe ist Admins vorbehalten.' });
    return json(res, 200, { ok: true, probes: await monitor({ limit: Number(url.searchParams.get('limit') || 6) }) });
  }
  if (p === '/api/free-routes/report' && m === 'GET') return json(res, 200, { ok: true, ...weeklyReport({ writeTo: reportPath() }) });
  if (parts[0] === 'api' && parts[1] === 'free-routes' && parts[2] === 'probe' && parts[3] && m === 'POST') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'Probe ist Admins vorbehalten.' });
    const row = db.prepare('SELECT id, name, base_url, model, key_env FROM routes WHERE id = ?').get(Number(parts[3]));
    if (!row) return json(res, 404, { error: 'Route nicht gefunden' });
    return json(res, 200, { ok: true, ...(await probeRoute(row)) });
  }
  // ---- Secrets (nur Namen, niemals Werte; Admin-only, ausser offener Modus) ----
  if ((parts[0] === 'api' && parts[1] === 'secrets') && !openMode && !isAdmin) {
    return json(res, 403, { error: 'Schluessel-Verwaltung ist Admins vorbehalten.' });
  }
  if (p === '/api/secrets' && m === 'GET') {
    return json(res, 200, db.prepare('SELECT name, updated_at FROM secrets').all());
  }
  if (p === '/api/secrets' && m === 'POST') {
    const b = await readBody(req);
    if (!b.name) return json(res, 400, { error: 'name fehlt' });
    db.prepare('INSERT INTO secrets (name, value, updated_at) VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
      .run(String(b.name), String(b.value || ''), now());
    return json(res, 200, { ok: true });
  }
  if (parts[0] === 'api' && parts[1] === 'secrets' && parts[2] && m === 'DELETE') {
    db.prepare('DELETE FROM secrets WHERE name = ?').run(parts[2]);
    return json(res, 200, { ok: true });
  }


  // ---- Skills, sichere Connectoren und integrierte Entwickler-Packs ----
  if (p === '/api/design/themes' && m === 'GET') {
    return json(res, 200, { themes: listThemes() });
  }
  if (p === '/api/control/catalog' && m === 'GET') {
    const catalog=controlCatalog();
    return json(res,200,{skills:catalog.skills.map(s=>({...s,builtin:['product-brief','professional-delivery','engineering-quality','visual-design','creative-production','source-grounded-research','safe-connectors-routing','compute-routing-orchestrator'].includes(s.id)})),connectors:catalog.connectors,packs:packState()});
  }
  if (p === '/api/control/skills' && m === 'POST') {
    if(!openMode&&!isAdmin)return json(res,403,{error:'Skill-Verwaltung ist Admins vorbehalten.'});
    try{return json(res,201,saveControlSkill(await readBody(req)));}catch(e){return json(res,400,{error:e.message||String(e)});}
  }
  if (parts[0]==='api'&&parts[1]==='control'&&parts[2]==='skills'&&parts[3]&&m==='PATCH') {
    if(!openMode&&!isAdmin)return json(res,403,{error:'Skill-Verwaltung ist Admins vorbehalten.'});
    const current=db.prepare('SELECT * FROM control_skills WHERE id=?').get(parts[3]);
    if(!current)return json(res,404,{error:'Skill nicht gefunden.'});
    const body=await readBody(req);
    try{return json(res,200,saveControlSkill({id:current.id,title:body.title??current.title,instructions:body.instructions??current.instructions,enabled:body.enabled??!!current.enabled}));}catch(e){return json(res,400,{error:e.message||String(e)});}
  }
  if (parts[0]==='api'&&parts[1]==='control'&&parts[2]==='skills'&&parts[3]&&m==='DELETE') {
    if(!openMode&&!isAdmin)return json(res,403,{error:'Skill-Verwaltung ist Admins vorbehalten.'});
    try{return json(res,200,deleteControlSkill(parts[3]));}catch(e){return json(res,400,{error:e.message||String(e)});}
  }
  if (p === '/api/connectors' && m === 'GET') {
    return json(res,200,db.prepare('SELECT id,title,endpoint,secret_env,enabled,last_status FROM control_connectors ORDER BY title,id').all());
  }
  if (p === '/api/connectors' && m === 'POST') {
    if(!openMode&&!isAdmin)return json(res,403,{error:'Connector-Verwaltung ist Admins vorbehalten.'});
    try{return json(res,201,saveConnector(await readBody(req)));}catch(e){return json(res,400,{error:e.message||String(e)});}
  }
  if(parts[0]==='api'&&parts[1]==='connectors'&&parts[2]&&parts[3]==='test'&&m==='POST') {
    if(!openMode&&!isAdmin)return json(res,403,{error:'Connector-Test ist Admins vorbehalten.'});
    try{await readConnector(parts[2]);return json(res,200,{ok:true,id:parts[2],status:'connected'});}
    catch(e){return json(res,400,{ok:false,id:parts[2],error:e.message||String(e)});}
  }
  if(parts[0]==='api'&&parts[1]==='connectors'&&parts[2]&&m==='PATCH') {
    if(!openMode&&!isAdmin)return json(res,403,{error:'Connector-Verwaltung ist Admins vorbehalten.'});
    try{return json(res,200,updateConnector(parts[2],await readBody(req)));}catch(e){return json(res,400,{error:e.message||String(e)});}
  }
  if(parts[0]==='api'&&parts[1]==='connectors'&&parts[2]&&m==='DELETE') {
    if(!openMode&&!isAdmin)return json(res,403,{error:'Connector-Verwaltung ist Admins vorbehalten.'});
    try{return json(res,200,deleteConnector(parts[2]));}catch(e){return json(res,400,{error:e.message||String(e)});}
  }

  // ---- Tools ----
  // ---- Wartung: Altdaten bereinigen (Trockenlauf mit ?dryRun=1) ----
  if (p === '/api/maintenance' && m === 'POST') {
    const b = await readBody(req).catch(() => ({}));
    return json(res, 200, maintenanceTick({ days: Number(b.days) || 30, dryRun: b.dryRun === true || url.searchParams.get('dryRun') === '1' }));
  }
  if (p === '/api/maintenance' && m === 'GET') {
    return json(res, 200, maintenanceTick({ dryRun: true }));
  }
  // ---- Scheduler: welche Villen laufen/warten, Rang nach Fortschritt ----
  if (p === '/api/scheduler' && m === 'GET') {
    return json(res, 200, { ...schedulerStatus(), ranking: villaRanking(), cmd: cmdGateStatus() });
  }
  if (p === '/api/tools' && m === 'GET') return json(res, 200, toolSpecs());
  // Admin-only integration inventory; never return secret values or full connector URLs.
  if (p === '/api/integrations' && m === 'GET') {
    if (!isAdmin) return json(res, needAuth ? 401 : 403, { error: 'Integrationsstatus ist Admins vorbehalten.' });
    const endpointOrigin = value => { try { return new URL(String(value || '')).origin; } catch { return null; } };
    const routes = db.prepare('SELECT id,name,provider,base_url,model,key_env,is_free,enabled,status,ok,fail,lat_ms,cooldown_until FROM routes ORDER BY priority,id')
      .all()
      .map(({ base_url, ...route }) => ({
        ...route,
        endpointOrigin: endpointOrigin(base_url),
        configured: !route.key_env || !!resolveKey(route.key_env),
        free: isFreeRoute({ ...route, base_url }),
      }));
    const connectors = controlCatalog().connectors.map(({ id, title, endpoint, enabled, last_status }) => ({
      id, title, endpointOrigin: endpointOrigin(endpoint), enabled: !!enabled, status: last_status,
    }));
    const tools = toolSpecs();
    const providerCatalog = FREE_ROUTE_CATALOG.map(route => route.provider === 'xai'
      ? { ...route, model: process.env.VF_XAI_MODEL || route.model }
      : route);
    return json(res, 200, {
      llm: {
        freeOnly: freeOnlyEnabled(),
        routes,
        providerCatalog: providerCatalog.map(({ name, provider, baseUrl, model, keyEnv, priority }) => ({
          name, provider, endpointOrigin: endpointOrigin(baseUrl), model, keyEnv, priority,
          endpointConfigured: !!baseUrl,
          configured: !!baseUrl && (!keyEnv || !!resolveKey(keyEnv)),
        })),
        configuredRouteDiscovery: (await import('./route-generator-agent.mjs')).discoverConfiguredRoutes().map(({name,model,key_env}) => ({name,model,credentialConfigured:!!key_env})),
        summary: routingSummary(),
      },
      api: {
        connectors,
        endpoints: ['/api/routes', '/api/llm/status', '/api/admin/configured-routes/probe', '/api/connectors', '/api/admin/mcp/servers', '/api/admin/mcp/servers/:serverId/tools', '/api/admin/mcp/tools/:toolId/policy'],
      },
      tools,
      mcpTools: tools.filter(tool => tool.name.startsWith('mcp:')),
      media: mediaCapabilities(),
    });
  }
  // ---- Rollen-Katalog: alle verfuegbaren Agenten-Rollen inkl. AGI-Quintett ----
  if (p === '/api/roles' && m === 'GET') return json(res, 200, { roles: ROLES, promptVersion: PROMPT_VERSION });
  // ---- Packs: eine Wahrheit fuer Hub, Web-UI und Android-App ----
  if (p === '/api/packs' && m === 'GET') return json(res, 200, packState());
  if (p === '/api/tool-packs' && m === 'GET') return json(res, 200, packState().tools);
  if (p === '/api/packs' && m === 'PATCH') {
    if(!openMode&&!isAdmin)return json(res,403,{error:'Pack-Verwaltung ist Admins vorbehalten.'});
    const b = await readBody(req);
    const r = setPackEnabled(String(b.id || ''), !!b.enabled);
    return json(res, r.ok ? 200 : 400, r);
  }

  // ---- Villas ----
  if (p === '/api/villas' && m === 'GET') {
    const page = parseVillaPage(url.searchParams);
    if (page === false) return json(res, 400, { error: 'Ungueltige Villen-Paginierung.', code: 'INVALID_VILLA_PAGINATION' });
    const { items, nextCursor } = listVillas({
      page, includeAll: openMode || isAdmin, ownerId: Number(user?.id || 0),
      scheduler: schedulerStatus(), isRunning, concurrency: process.env.VF_MAX_CONCURRENCY
    });
    if(isAdmin && process.env.VF_IMPORT_GITHUB_VILLAS === '1'){
      const sources=new Map(db.prepare('SELECT * FROM villa_sources').all().map(row=>[row.villa_id,row]));
      for(const item of items){
        const source=sources.get(item.id);
        if(source)item.githubSource={repo:source.repo,sha:source.revision};
      }
    }
    if (nextCursor !== null) res.setHeader('X-Next-Cursor', nextCursor);
    return json(res, 200, items);
  }
  if (p === '/api/villas' && m === 'POST') {
    const b = await readBody(req);
    if (!b.idea) return json(res, 400, { error: 'idea fehlt' });
    const result = await masterControl.createUniqueVilla({
      name: b.name || 'Villa',
      idea: b.idea,
      agentCount: b.agentCount,
      sourcePath: b.sourcePath || '',
      mode: b.sourcePath ? (b.mode || 'ANALYZE') : 'BUILD'
    });
    return json(res, 201, result);
  }
  // ---- Projekt-Fokus: erst die priorisierten Projekte fertigstellen ----
  if (parts[0] === 'api' && parts[1] === 'focus') {
    if (m === 'GET') return json(res, 200, { ...focusStatus(), history: focusHistory(10) });
    if (!openMode && !isAdmin) return json(res, 403, { error: 'Nur Administratoren.' });
    if (m === 'POST') {
      const b = await readBody(req).catch(() => ({}));
      const ids = Array.isArray(b.villaIds) ? b.villaIds : [b.villaId];
      try { return json(res, 200, { ok: true, ...setVillaFocus(ids, { reason: b.reason || '' }) }); }
      catch (error) { return json(res, 400, { error: String(error?.message || error) }); }
    }
    if (m === 'DELETE') return json(res, 200, { ok: true, ...clearVillaFocus({ reason: 'Fokus manuell beendet.' }) });
    return json(res, 405, { error: 'Methode nicht erlaubt.' });
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts.length === 3 && m === 'GET') {
    const id = requestedVillaId;
    const villa = db.prepare('SELECT * FROM villas WHERE id = ?').get(id);
    if (!villa) return json(res, 404, { error: 'Villa nicht gefunden' });
    villa.executing = isRunning(id) ? 1 : 0;
    villa.queued = (villa.status === 'RUNNING' && villa.autonomy === 1 && !isRunning(id)) ? 1 : 0;
    villa.runningTasks = runningTaskTitles(id);
    villa.openCount = openCount(id);
    Object.assign(villa, etaMinutes(id));
    // Aufgaben begrenzen: eine reife Villa sammelt zehntausend Tasks - als
    // JSON mit vollem Result-Text sprengte das den 256-MB-Heap der Android-App
    // (OutOfMemoryError im org.json-Parsen). Offene zuerst, dann die neuesten
    // fertigen; Result-Texte nur als Vorschau, die Einzelaufgabe liefert alles.
    const openTasks = db.prepare("SELECT * FROM tasks WHERE villa_id = ? AND status != 'DONE' ORDER BY priority ASC, id ASC LIMIT 500").all(id);
    const doneTasks = db.prepare("SELECT * FROM tasks WHERE villa_id = ? AND status = 'DONE' ORDER BY id DESC LIMIT 300").all(id);
    const tasks = [...openTasks, ...doneTasks].map((t) => ({ ...t, result: String(t.result || '').slice(0, 500) }));
    const taskCounts = {};
    for (const row of db.prepare('SELECT status, COUNT(*) c FROM tasks WHERE villa_id = ? GROUP BY status').all(id)) {
      taskCounts[row.status.toLowerCase()] = row.c;
    }
    return json(res, 200, {
      villa,
      capabilityAutopilot: capabilityStatus(id),
      agents: db.prepare('SELECT * FROM agents WHERE villa_id = ? ORDER BY is_root DESC, id ASC').all(id),
      tasks,
      taskCounts,
      memories: db.prepare('SELECT * FROM memories WHERE villa_id = ? ORDER BY importance DESC, id DESC LIMIT 200').all(id),
      reports: db.prepare('SELECT id, villa_id, kind, title, content, created_at FROM reports WHERE villa_id = ? ORDER BY id DESC LIMIT 50').all(id),
      audit: db.prepare('SELECT * FROM audit WHERE villa_id = ? ORDER BY id DESC LIMIT 200').all(id),
      running: isRunning(id), queued: schedulerStatus().queue.includes(id) || schedulerStatus().retrying.includes(id)
    });
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts.length === 3 && m === 'DELETE') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'Nur Administratoren.' });
    const id = requestedVillaId;
    const villa = db.prepare('SELECT * FROM villas WHERE id = ?').get(id);
    if (!villa) return json(res, 404, { error: 'Villa nicht gefunden' });

    if (isRunning(id) || villa.status === 'RUNNING') {
      stopVilla(id);
    }
    cancelScheduledVilla(id);

    const targetTables = ['tasks', 'agents', 'memories', 'messages', 'audit', 'reports', 'council', 'posts', 'revenue_ideas'];
    const counts = {};

    db.exec('BEGIN TRANSACTION;');
    try {
      for (const table of targetTables) {
        let cols = [];
        try {
          cols = db.prepare(`PRAGMA table_info(${table})`).all();
        } catch (_) {}
        if (cols.some((c) => c.name === 'villa_id')) {
          const cRow = db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE villa_id = ?`).get(id);
          counts[table] = cRow ? Number(cRow.c) : 0;
          db.prepare(`DELETE FROM ${table} WHERE villa_id = ?`).run(id);
        }
      }
      db.prepare('DELETE FROM villas WHERE id = ?').run(id);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      return json(res, 500, { error: String(err.message || err) });
    }

    return json(res, 200, { ok: true, deleted: id, counts });
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'source' && m === 'POST') {
    const id = requestedVillaId;
    const b = await readBody(req);
    if (!b.path) return json(res, 400, { error: 'path fehlt' });
    const abs = setSource(id, b.path);
    const exists = existsSync(abs);
    return json(res, 200, { ok: true, path: abs, exists });
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'analyze' && m === 'POST') {
    const id = requestedVillaId;
    const villa = db.prepare('SELECT * FROM villas WHERE id = ?').get(id);
    if (!villa) return json(res, 404, { error: 'Villa nicht gefunden' });
    const root = db.prepare('SELECT * FROM agents WHERE villa_id = ? AND is_root = 1').get(id);
    analyzeProject(id, root?.id).catch(() => {});
    return json(res, 202, { ok: true, started: true });
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'reports' && m === 'GET') {
    const id = requestedVillaId;
    return json(res, 200, db.prepare('SELECT * FROM reports WHERE villa_id = ? ORDER BY id DESC LIMIT 100').all(id));
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'orchestrate' && m === 'POST') {
    const id = requestedVillaId;
    const villa = db.prepare('SELECT status FROM villas WHERE id=?').get(id);
    if (!villa) return json(res, 404, { error: 'Villa nicht gefunden' });
    if (villa.status === 'ARCHIVED') return json(res, 409, { error: 'Archivierte Villa zuerst wiederherstellen.' });
    const b = await readBody(req).catch(() => ({}));
    const runToCompletion = true;
    const alreadyRunning = isRunning(id);
    const scheduled = scheduleVilla(id, { concurrency: Number(b.concurrency) || 0, maxRounds: Number(b.maxRounds) || 6, runToCompletion, force: true });
    if (scheduled.refused) return json(res, 409, { ok: false, code: scheduled.refusedCode, error: scheduled.refusedMessage, focus: focusStatus() });
    if (alreadyRunning && runToCompletion) extendVillaRunToCompletion(id);
    return json(res, 202, { ok: true, alreadyRunning, runToCompletion, started: scheduled.active.includes(id) || isRunning(id), queued: scheduled.queue.includes(id), scheduler: scheduled });
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'stop' && m === 'POST') {
    const id = requestedVillaId;
    if (!db.prepare('SELECT id FROM villas WHERE id=?').get(id)) return json(res, 404, { error: 'Villa nicht gefunden' });
    const cancelled = cancelScheduledVilla(id);
    const stopped = stopVilla(id);
    db.prepare('UPDATE villas SET autonomy=0,status=?,updated_at=? WHERE id=?').run(stopped ? 'STOPPING' : 'PAUSED', now(), id);
    return json(res, 200, { ok: true, stopped, cancelled, status: stopped ? 'STOPPING' : 'PAUSED' });
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'messages' && m === 'GET') {
    const id = requestedVillaId;
    const agentId = Number(url.searchParams.get('agentId') || 0);
    const rows = agentId
      ? db.prepare('SELECT * FROM messages WHERE villa_id = ? AND agent_id = ? ORDER BY id ASC LIMIT 400').all(id, agentId)
      : db.prepare('SELECT * FROM messages WHERE villa_id = ? ORDER BY id DESC LIMIT 200').all(id);
    return json(res, 200, rows);
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'chat' && m === 'POST') {
    const id = requestedVillaId;
    const b = await readBody(req);
    const message = typeof b?.message === 'string' ? b.message.trim() : '';
    if (!message || message.length > 32_000) {
      return json(res, 400, { error: 'Nachricht muss 1 bis 32000 Zeichen enthalten.', code: 'INVALID_CHAT_MESSAGE' });
    }
    const requestId = b.clientRequestId ?? null;
    if (requestId !== null && !isChatRequestId(requestId)) {
      return json(res, 400, { error: 'Ungültige Sende-ID.', code: 'INVALID_CHAT_REQUEST_ID' });
    }
    const agent = b.agentId
      ? db.prepare('SELECT * FROM agents WHERE id = ?').get(Number(b.agentId))
      : db.prepare('SELECT * FROM agents WHERE villa_id = ? AND is_root = 1').get(id);
    if (!agent || Number(agent.villa_id) !== id) return json(res, 404, { error: 'Agent nicht gefunden' });
    const turn = { villaId: id, userId: Number(user?.id ?? 0), requestId, agentId: agent.id };
    const claim = claimVillaChat({ ...turn, message });
    if (!claim.claimed) return json(res, claim.status, claim.body);
    const result = await runAgent(agent, message, { maxSteps: 6, villaId: id, priority: 'interactive' }).catch(() => null);
    if (!result?.answer) {
      const rateLimited = result?.code === 'QUOTA_EXCEEDED' || String(result?.error || '').includes('QUOTA_EXCEEDED');
      const unavailable = result?.code === 'LLM_UNAVAILABLE';
      const exhausted = result?.code === 'STEP_BUDGET_EXHAUSTED' || result?.code === 'AGENT_LOOP';
      const code = rateLimited ? 'QUOTA_EXCEEDED' : unavailable || exhausted ? result.code : 'CHAT_RESPONSE_FAILED';
      const status = rateLimited ? 429 : unavailable ? 503 : exhausted ? 409 : 502;
      const body = {
        error: rateLimited ? 'Nachricht gespeichert. Tageskontingent aufgebraucht.'
          : 'Nachricht gespeichert, aber keine Modellantwort erhalten.',
        code, messageStored: true, ...(unavailable ? { retryAfter: 15 } : {})
      };
      finishVillaChat({ ...turn, status, body });
      return json(res, status, body);
    }
    const body = { agentId: agent.id, answer: result.answer, route: result.route, model: result.model, trace: result.trace, offline: result.offline };
    if (!finishVillaChat({ ...turn, status: 200, body })) {
      return json(res, 410, { code: 'CHAT_RESPONSE_EXPIRED', error: 'Die Antwort konnte nicht mehr gespeichert werden.' });
    }
    return json(res, 200, body);
  }

  // ---- Direktchat mit einem Agenten (ohne Villa) ----
  if (parts[0] === 'api' && parts[1] === 'agents' && parts[2] && parts[3] === 'chat' && m === 'POST') {
    const agent = db.prepare('SELECT * FROM agents WHERE id = ?').get(Number(parts[2]));
    if (!agent || !canAccessLinkedVilla(agent.villa_id)) return json(res, 404, { error: 'Agent nicht gefunden' });
    const b = await readBody(req);
    const r = await runAgent(agent, String(b.message || ''), { maxSteps: 6, villaId: agent.villa_id, priority: 'interactive' });
    if(r.code==='LLM_UNAVAILABLE')return json(res,503,{error:r.error,code:r.code,retryAfter:15});
    return json(res, 200, r);
  }

  // ---- SSE ----

  // Authentifizierte Aktivitaetsmetrik: echte Arbeitsereignisse, keine Polling-/Villa-Metadaten.
  if (p === '/api/system/activity' && m === 'GET') {
    if (!isAdmin) return json(res, 403, { error: 'Nur Administratoren.' });
    const generatedAt = now();
    const latest = (sql) => {
      const value = db.prepare(sql).get()?.ts;
      const n = Number(value);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    const sources = {
      tasks: latest("SELECT MAX(NULLIF(updated_at, 0)) AS ts FROM tasks WHERE status NOT IN ('PENDING','READY')"),
      agents: latest("SELECT MAX(NULLIF(last_active_at, 0)) AS ts FROM agents WHERE status='THINKING'"),
      messages: latest('SELECT MAX(NULLIF(created_at, 0)) AS ts FROM messages'),
      audit: latest('SELECT MAX(NULLIF(ts, 0)) AS ts FROM audit')
    };
    const timestamps = Object.values(sources).filter(Number.isFinite);
    const activityAt = timestamps.length ? Math.max(...timestamps) : null;
    const activityAgeMs = activityAt === null ? null : Math.max(0, generatedAt - activityAt);
    const activeWindowMs = 5 * 60 * 1000;
    const runningTasks = Number(db.prepare("SELECT COUNT(*) AS c FROM tasks WHERE status='RUNNING'").get().c || 0);
    const queuedTasks = Number(db.prepare("SELECT COUNT(*) AS c FROM tasks WHERE status IN ('PENDING','READY')").get().c || 0);
    const activeAgents = Number(db.prepare("SELECT COUNT(*) AS c FROM agents WHERE status='THINKING' AND last_active_at >= ?").get(generatedAt - activeWindowMs).c || 0);
    const runningVillas = Number(db.prepare("SELECT COUNT(*) AS c FROM villas WHERE status='RUNNING'").get().c || 0);
    const activityState = activityAt === null ? 'UNKNOWN' : activityAgeMs <= 90 * 60 * 1000 ? 'ACTIVE' : 'STALE';
    return json(res, 200, {
      generatedAt, activityAt, activityAgeMs, activityState, sources,
      counts: { runningTasks, queuedTasks, activeAgents, runningVillas }
    });
  }

  /* ---- Mission Control (Port aus Agentforge2 v1.11): Stats, Rat, Aufgaben, Audit ---- */
  if (p === '/api/stats' && m === 'GET') {
    const one = (sql, ...args) => db.prepare(sql).get(...args);
    const count = (table) => one(`SELECT COUNT(*) c FROM ${table}`).c;
    const rows = db.prepare('SELECT name, ok, fail, cooldown_until, priority FROM routes ORDER BY priority ASC').all();
    const cooling = rows.filter((r) => Number(r.cooldown_until || 0) > Date.now());
    const hiddenDeepVillaIds = getHiddenDeepVillaIds();
    const statsVillas = db.prepare('SELECT id, name, status FROM villas').all()
      .filter((villa) => !hiddenDeepVillaIds.has(Number(villa.id)));
    return json(res, 200, {
      version: VERSION,llm:routingSummary(), ts: now(), uptimeSec: Math.round(process.uptime()),
      packs: packSummary(),
      villas: statsVillas.filter((villa) => villa.status !== 'ARCHIVED').length, agents: count('agents'),
      tasks: { total: count('tasks'), done:one("SELECT COUNT(*) c FROM tasks WHERE status='DONE'").c,failed:one("SELECT COUNT(*) c FROM tasks WHERE status='FAILED'").c, open: one("SELECT COUNT(*) c FROM tasks WHERE status IN ('PENDING','READY','RUNNING','REVIEW')").c },
      memories: count('memories'), councilRounds: count('council'), audit: count('audit'), messages: count('messages'),
      runningVillas: statsVillas.filter((villa) => villa.status === 'RUNNING').map((villa) => villa.id),
      maturity: statsVillas.map((v) => { const mt = maturity(v.id); return { villaId: v.id, name: v.name, score: mt.score, planScore:mt.planScore,verified:mt.verified,blockers:mt.blockers,stage: mt.stage, phase: mt.currentPhase,currentPhase:mt.currentPhase }; }),
      routesHealth: {
        ok: rows.reduce((a, r) => a + Number(r.ok || 0), 0),
        fail: rows.reduce((a, r) => a + Number(r.fail || 0), 0),
        cooling: cooling.length, total: rows.length
      }
    });
  }
  /* ---- Innovations-Scout (v1.25): bessere Alternativen, Erklaerung was/warum/wie ---- */
  /* ---- Produkt-Telemetrie (2026-11-02): drei belegte Kennzahlen ---- */
  if (p === '/api/metrics/telemetry' && m === 'GET') {
    const villaParam = Number(new URL(req.url, 'http://localhost').searchParams.get('villaId') || 0);
    if (villaParam > 0 && !canAccessLinkedVilla(villaParam)) return json(res, 404, {error: 'Villa nicht gefunden'});
    return json(res, 200, telemetrySummary({ villaId: villaParam > 0 ? villaParam : null }));
  }
  // Legacy Scout proposals are global and have no owner. Do not expose them
  // to ordinary authenticated accounts; per-Villa evolution is owner-scoped.
  if (parts[0] === 'api' && parts[1] === 'proposals' && !openMode && !isAdmin) {
    return json(res, 403, { error: 'Scout-Vorschläge sind Administratoren vorbehalten.', code: 'PROPOSALS_ADMIN_REQUIRED' });
  }
  if (p === '/api/proposals' && m === 'GET') {
    return json(res, 200, listProposals());
  }
  if (p === '/api/proposals/scan' && m === 'POST') {
    const r = await runScout({ force: true }).catch((e) => { throw new Error('Scout fehlgeschlagen: ' + String(e.message || e).slice(0, 200)); });
    return json(res, 200, { ok: true, ...r });
  }
  if (parts[0] === 'api' && parts[1] === 'proposals' && parts[2] && parts[3] === 'approve' && m === 'POST') {
    const r = await approveProposal(Number(parts[2]), createVilla);
    return json(res, 201, { ok: true, ...r });
  }
  if (parts[0] === 'api' && parts[1] === 'proposals' && parts[2] && parts[3] === 'reject' && m === 'POST') {
    return json(res, 200, rejectProposal(Number(parts[2])));
  }
  if (parts[0] === 'api' && parts[1] === 'proposals' && parts[2] && parts[3] === 'classification' && m === 'POST') {
    const body = await readBody(req);
    try { return json(res, 200, clarifyProposal(Number(parts[2]), body || {})); }
    catch (e) { return json(res, e.statusCode || 400, { error: e.message }); }
  }
  /* ---- Villa-Evolution (v1.30): jede Villa schlaegt selbst naechste Phasen/Perfektion/Marketplace vor ---- */
  if (p === '/api/evolution/pending' && m === 'GET') {
    const ownerUserId = !openMode && user && !isAdmin ? Number(user.id) : undefined;
    const pending = listAllPending({ ownerUserId });
    return json(res, 200, pending.filter((proposal) => canAccessLinkedVilla(proposal.villaId)));
  }
  if (parts[0] === 'api' && parts[1] === 'evolution' && parts[2] === 'villas' && parts[3] && !parts[4] && m === 'GET') {
    const id = Number(parts[3]);
    if (!canAccessLinkedVilla(id)) return json(res, 404, {error: 'Villa nicht gefunden'});
    const st = evolutionState(id);
    if (!st) return json(res, 404, { error: 'Villa nicht gefunden' });
    return json(res, 200, {
      villaId: id, stage: st.stage, open: st.open, done: st.done, failed: st.failed,
      phaseRounds: st.rounds, developmentComplete: st.developmentComplete, workspaceEmpty: st.workspaceEmpty,
      maturity: st.maturity.score, proposals: listVillaProposals(id)
    });
  }
  if (parts[0] === 'api' && parts[1] === 'evolution' && parts[2] === 'villas' && parts[3] && parts[4] === 'propose' && m === 'POST') {
    if (!canAccessLinkedVilla(Number(parts[3]))) return json(res, 404, {error: 'Villa nicht gefunden'});
    const kind = String((await readBody(req))?.kind || '').toUpperCase();
    if (!EVOLVE_KINDS.includes(kind)) return json(res, 400, { error: 'kind muss NEXT_PHASES, PERFECT oder MARKETPLACE sein.' });
    try { return json(res, 200, await proposeForVilla(Number(parts[3]), kind)); }
    catch (e) { return json(res, 409, { error: String(e.message || e).slice(0, 300) }); }
  }
  if (p === '/api/evolution/tick' && m === 'POST') {
    return json(res, 200, { made: await evolveAll({ maxPerTick: 3 }) });
  }
  if (parts[0] === 'api' && parts[1] === 'evolution' && parts[2] === 'proposals' && parts[3] && parts[4] === 'approve' && m === 'POST') {
    const proposalTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='villa_proposals'").get();
    const proposal = proposalTable ? db.prepare('SELECT villa_id FROM villa_proposals WHERE id=?').get(Number(parts[3])) : null;
    if (proposal && !canAccessLinkedVilla(proposal.villa_id)) return json(res, 404, {error: 'Vorschlag nicht gefunden'});
    try {
      const r = approveVillaProposal(Number(parts[3]));
      if (r.added > 0 && !isRunning(r.villaId)) scheduleVilla(r.villaId, { concurrency: 0, maxRounds: 6 });
      return json(res, 200, r);
    } catch (e) { return json(res, 409, { error: String(e.message || e) }); }
  }
  if (parts[0] === 'api' && parts[1] === 'evolution' && parts[2] === 'proposals' && parts[3] && parts[4] === 'reject' && m === 'POST') {
    const proposalTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='villa_proposals'").get();
    const proposal = proposalTable ? db.prepare('SELECT villa_id FROM villa_proposals WHERE id=?').get(Number(parts[3])) : null;
    if (proposal && !canAccessLinkedVilla(proposal.villa_id)) return json(res, 404, {error: 'Vorschlag nicht gefunden'});
    try { return json(res, 200, rejectVillaProposal(Number(parts[3]))); }
    catch (e) { return json(res, 409, { error: String(e.message || e) }); }
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'explain' && m === 'POST') {
    return json(res, 200, await explainVilla(requestedVillaId));
  }

  /* ---- Produkt-Build-Pipeline (v1.24): Status, Start, Download, Vorschau ---- */
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'delivery-evidence' && m === 'GET') {
    const id=requestedVillaId;
    if(!db.prepare('SELECT id FROM villas WHERE id=?').get(id))return json(res,404,{error:'Villa nicht gefunden'});
    return json(res,200,await deliveryEvidence(id));
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'build' && parts[4] === 'download' && m === 'GET') {
    const id = requestedVillaId;
    const art = buildArtifact(id);
    if (!art) return json(res, 404, { error: 'Kein Build-Artefakt bereit. Erst bauen lassen.' });
    res.writeHead(200, {
      'Content-Type': art.mime,
      'Content-Length': statSync(art.file).size,
      'Content-Disposition': `attachment; filename="${art.name}"`,
      'Cache-Control': 'no-store'
    });
    createReadStream(art.file).pipe(res);
    return;
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'build' && m === 'GET') {
    return json(res, 200, buildStatus(requestedVillaId));
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'build' && m === 'POST') {
    const id = requestedVillaId;
    try {
      const rec = await startBuild(id);
      return json(res, 202, rec);
    } catch (e) {
      return json(res, 409, { error: String(e.message || e) });
    }
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'preview' && !parts[4] && m === 'GET') {
    return json(res, 200, previewInfo(requestedVillaId));
  }

  /* ---- Deep Agent: eigene App-Projekte abseits der Villen (v1.37.0) ---- */
  // Deep projects, chat, uploads and previews contain private project data. Require
  // an authenticated user outside the explicitly configured legacy open mode.
  if ((p === '/api/deep/projects' || p.startsWith('/api/deep/')) && !openMode && !user) {
    return json(res, 401, { error: 'Login erforderlich.' });
  }
  // Authenticated projects are tenant-scoped. Admins may support legacy/unassigned
  // projects; open mode remains compatible only when no user session exists.
  const canAccessDeepProject = (projectId) => {
    const row = db.prepare('SELECT owner_user_id FROM deep_projects WHERE id = ?').get(Number(projectId));
    if (!row) return false;
    if (!user && openMode) return true;
    if (isAdmin) return true;
    return Boolean(user && row.owner_user_id !== null && Number(row.owner_user_id) === Number(user.id));
  };
  const deepProjectOwnerUserId = (projectId) => {
    const row = db.prepare('SELECT owner_user_id FROM deep_projects WHERE id = ?').get(Number(projectId));
    return row ? (row.owner_user_id ?? null) : null;
  };
  // Explicit recovery on the existing project. Require a real user session even
  // in legacy open mode; never create a project, Villa or scheduling job here.
  const planPath = /^\/api\/deep\/projects\/([1-9][0-9]*)\/initial-plan(?:\/retry)?$/.exec(p);
  if (planPath && ((m === 'GET' && !p.endsWith('/retry')) || (m === 'POST' && p.endsWith('/retry')))) {
    if (!user) return json(res,401,{error:'Login erforderlich.'});
    const projectId = Number(planPath[1]);
    if (!Number.isSafeInteger(projectId) || !canAccessDeepProject(projectId)) return json(res,404,{error:'Projekt nicht gefunden'});
    if (m === 'GET') {
      if (isInitialPlanPending(projectId)) return json(res,200,{projectId,pending:true,ready:false,offline:true,evidence:null});
      const result = await waitForInitialPlan(projectId);
      return json(res,200,{projectId,pending:false,ready:result.offline===false && !!result.evidence,offline:result.offline,evidence:result.evidence??null});
    }
    if (!freeOnlyEnabled()) return json(res,409,{code:'FREE_ONLY_REQUIRED',error:'Kostenlose Routen erforderlich.'});
    if (isDeepProjectDeveloping(projectId)) return json(res,409,{code:'PROJECT_DEVELOPMENT_ACTIVE',error:'Projektentwicklung läuft bereits.'});
    // retryInitialPlan synchronously invalidates the previous record and
    // deduplicates an in-flight recovery; the polling endpoint reports readiness.
    retryInitialPlan(projectId,{chatFn:deepProjectChatFn}).catch(()=>{});
    return json(res,202,{projectId,pending:true,ready:false});
  }
  if (p === '/api/deep/projects' && m === 'GET') {
    return json(res, 200, isAdmin || (!user && openMode) ? listDeepProjects() : listDeepProjects({ ownerUserId: user.id }));
  }
  if (parts[0] === 'api' && parts[1] === 'deep' && parts[2] === 'missions' && parts[3] && m === 'GET') {
    const mission = getDeepMission(parts[3]);
    return mission && canAccessDeepProject(mission.project_id) ? json(res, 200, mission) : json(res, 404, { error: 'Mission nicht gefunden' });
  }
  if (parts[0] === 'api' && parts[1] === 'deep' && parts[2] === 'projects' && parts[3] && parts.length === 4 && m === 'DELETE') {
    const projectId = Number(parts[3]);
    if (!canAccessDeepProject(projectId)) return json(res, 404, { error: 'Projekt nicht gefunden' });
    if (isDeepProjectDeveloping(projectId) || isInitialPlanPending(projectId)) return json(res, 409, { error: 'Projekt wird gerade geplant oder an die Entwicklungs-Villa übergeben.' });
    try {
      return deleteDeepProject(projectId)
        ? json(res, 200, { ok: true, deleted: true })
        : json(res, 404, { error: 'Projekt nicht gefunden' });
    } catch (error) {
      if (error?.code !== 'DOT_COMPUTER_WORKSPACE_RETAINED') throw error;
      return json(res,409,{code:error.code,error:'Der isolierte Workspace muss vor dem Löschen nachweislich bereinigt sein.'});
    }
  }
  if (parts[0] === 'api' && parts[1] === 'deep' && parts[2] === 'projects' && parts.length === 5 && parts[4] === 'computer' && m === 'GET') {
    const computer=dotComputerProjectStatus(db,{projectId:Number(parts[3]),ownerId:user?.id});
    return computer ? json(res,200,computer) : json(res,404,{error:'Projekt nicht gefunden'});
  }
  /* ---- Deep-Projekt: Fertigstellungs-Bericht inkl. Live-Ansicht ---- */
  if (parts[0] === 'api' && parts[1] === 'deep' && parts[2] === 'projects' && parts[3] && parts[4] === 'completion' && m === 'GET') {
    const projectId = Number(parts[3]);
    if (!canAccessDeepProject(projectId)) return json(res, 404, { error: 'Projekt nicht gefunden' });
    const report = projectReadiness(projectId);
    if (!report) return json(res, 404, { error: 'Projekt nicht gefunden' });
    const mission = latestDeepMission(projectId);
    const computer=dotComputerProjectStatus(db,{projectId,ownerId:user?.id});
    return json(res, 200, { ...report, ...(computer?{computer}:{}), workflow: {
      pending: isDeepProjectDeveloping(projectId),
      handoffStatus: mission?.status ?? null,
      errorCode: mission?.error_code ?? null
    } });
  }
  if (p === '/api/free-routes/hunter/tick' && m === 'POST') {
    if (!openMode && !isAdmin) return json(res, 403, { error: 'Routen-Jagd ist Admins vorbehalten.' });
    return json(res, 200, await hunterTick());
  }
  if (parts[0] === 'api' && parts[1] === 'deep' && parts[2] === 'projects' && parts[3] && (parts[4] === 'develop' || parts[4] === 'bootstrap') && m === 'POST') {
    const projectId = Number(parts[3]);
    const bootstrap = parts[4] === 'bootstrap';
    if (!canAccessDeepProject(projectId)) return json(res, 404, { error: 'Projekt nicht gefunden' });
    const detail = deepProjectDetail(projectId);
    if (!detail) return json(res, 404, { error: 'Projekt nicht gefunden' });
    // A project can already be bootstrapping from its automatic handoff.
    // Never return that existing job's Promise here: it belongs to another
    // request and does not write a response to this HTTP connection.
    if (isDeepProjectDeveloping(projectId)) {
      return json(res, 202, {
        ok: true,
        pending: true,
        projectId,
        villaId: Number(detail.project.villa_id || 0),
        started: false,
        queued: false,
        message: 'Projektentwicklung läuft bereits. Fortschritt über das Projektdetail abfragen.'
      });
    }
    deepAutoStartResults.delete(projectId);
    return runDeepProjectDevelopmentOnce(projectId, async ({ missionId }) => {
      try {
        const currentDetail = deepProjectDetail(projectId);
        if (!currentDetail) return json(res, 404, { error: 'Projekt nicht gefunden' });
        const previousVillaId = Number(currentDetail.project.villa_id || 0);
        let villaId = previousVillaId;
        if (!villaId || !db.prepare('SELECT id FROM villas WHERE id=?').get(villaId)) {
          // Produkt-Gate (Nikos Auftrag 2026-11-02): Die Villa entsteht erst,
          // wenn das Projekt ein belegtes Produkt hervorgebracht hat. Fehlt ein
          // Beleg, antwortet der Endpunkt mit den konkreten Blockern.
          const gate = productGateForProjectDir(deepProjectDir(projectId));
          if (!bootstrap && !gate.ready) {
            transitionDeepMission(missionId, 'BLOCKED', { errorCode: 'PRODUCT_GATE_BLOCKED' });
            return json(res, 409, {
              ok: false,
              projectId,
              missionId,
              villaId: 0,
              gateBlocked: true,
              checks: gate.checks,
              blockers: gate.blockers,
              message:
                'Produkt-Gate nicht erfuellt: Die Villa entsteht erst, wenn das Projekt ein belegtes Produkt hat. ' +
                'Fehlend: ' + gate.blockers.map((b) => b.label).join(', ') + '.'
            });
          }
          // TASTE/SPION-Gate (Nikos Auftrag 2026-11-02): Die Villa erbt das
          // Praeferenzprofil und die Wettbewerbsbeobachtung. Fehlen die Belege,
          // entsteht keine Villa - der Endpunkt nennt die fehlenden Artefakte.
          const handover = scanHandoverArtifacts(deepProjectDir(projectId));
          if (!bootstrap && !handover.ready) {
            transitionDeepMission(missionId, 'BLOCKED', { errorCode: 'HANDOVER_ARTIFACTS_MISSING' });
            return json(res, 409, {
              ok: false,
              projectId,
              missionId,
              villaId: 0,
              gateBlocked: true,
              artifactBlocked: true,
              checks: { ...gate.checks, ...handover.checks },
              blockers: [...gate.blockers, ...handover.blockers],
              message:
                'Uebergabe-Artefakte fehlen: Ohne belegtes TASTE-Praeferenzprofil und SPION-Wettbewerbsbeobachtung entsteht keine Villa. ' +
                'Fehlend: ' + handover.blockers.map((b) => `${b.label} (${b.detail})`).join('; ') + '.'
            });
          }
          // Apply product and handover gates before waiting on an LLM. A missing
          // provider must never mask a deterministic 409 gate response.
          const prepared = await prepareDeepProjectHandover(projectId);
          if (!prepared.ok) {
            transitionDeepMission(missionId, 'FAILED', { errorCode: 'LLM_UNAVAILABLE' });
            return json(res, 503, {
              ok: false,
              missionId,
              projectId,
              villaId: 0,
              code: 'LLM_UNAVAILABLE',
              message: 'Kein Sprachmodell erreichbar. Das Projekt bleibt gespeichert; bitte nach Wiederherstellung einer LLM-Route erneut starten.'
            });
          }
          const built = await createVilla({ name: `Deep · ${detail.project.title}`.slice(0, 60), idea: prepared.idea, agentCount: 12, mode: 'BUILD', force: true, ownerUserId: deepProjectOwnerUserId(projectId) });
          villaId = linkDeepProjectVilla(projectId, built.villaId);
        }
        const scheduled = isRunning(villaId)
          ? { active: [villaId], queue: [] }
          : scheduleVilla(villaId, { concurrency: 2, maxRounds: 12 });
        const blocked = Number(scheduled.refused || 0) === villaId;
        const started = !blocked && (scheduled.active || []).includes(villaId);
        const queued = !blocked && (scheduled.queue || []).includes(villaId);
        transitionDeepMission(missionId, blocked ? 'BLOCKED' : queued ? 'QUEUED' : 'RUNNING', { villaId, errorCode: blocked ? (scheduled.refusedCode || 'VILLA_START_BLOCKED') : null });
        return json(res, 202, {
          ok: !blocked,
          projectId,
          missionId,
          villaId,
          started,
          queued,
          blocked,
          reason: blocked ? scheduled.refusedCode : undefined,
          message: blocked
            ? 'Projektplan und Villa wurden angelegt. Der konfigurierte Villen-Fokus blockiert derzeit den Start.'
            : bootstrap ? 'Projekt-Villa zur Entwicklung gestartet oder eingeplant. Fertigmeldung erfordert weiterhin Build-, Test- und Produktnachweise.'
            : 'Projekt an die autonome VillaForge-Entwicklungs- und Build-Kette übergeben.'
        });
      } catch (e) {
        try { transitionDeepMission(missionId, 'FAILED', { errorCode: e.code || 'DEVELOPMENT_START_FAILED' }); } catch { /* mission may already be terminal */ }
        return json(res, 503, { missionId, error: String(e.message || e).slice(0, 400), code: e.code || 'DEVELOPMENT_START_FAILED' });
      }
    });
  }
  // The project creation/chat actions explicitly authorized here can start a Villa
  // without the separate "Autonom umsetzen" button. Existing projects are reused.
  const autoStartDeepProject = async (projectId) => runDeepProjectDevelopmentOnce(projectId,async({missionId})=>{
    try {
      let detail=deepProjectDetail(projectId);
      if(!detail)return {ok:false,code:'PROJECT_NOT_FOUND',missionId};
      let villaId=Number(detail.project.villa_id||0);
      if(!villaId||!db.prepare('SELECT id FROM villas WHERE id=?').get(villaId)){
        const handover=await prepareDeepProjectHandover(projectId);
        if(!handover.ok)return {...handover,missionId,villaId:0,started:false,queued:false};
        detail=deepProjectDetail(projectId);
        if(!detail)return {ok:false,code:'PROJECT_NOT_FOUND'};
        villaId=Number(detail.project.villa_id||0);
        if(!villaId||!db.prepare('SELECT id FROM villas WHERE id=?').get(villaId)){
          const built=await createVilla({name:('Deep · '+detail.project.title).slice(0,60),idea:handover.idea,agentCount:12,mode:'BUILD',force:true,ownerUserId:deepProjectOwnerUserId(projectId)});
          villaId=linkDeepProjectVilla(projectId,built.villaId);
        }
      }
      const scheduled=isRunning(villaId)?{active:[villaId],queue:[]}:scheduleVilla(villaId,{concurrency:2,maxRounds:12});
      const blocked=Number(scheduled.refused||0)===villaId;
      return {ok:!blocked,missionId,villaId,started:!blocked&&(scheduled.active||[]).includes(villaId),queued:!blocked&&(scheduled.queue||[]).includes(villaId),blocked,reason:scheduled.refusedCode||null};
    }catch(error){return {ok:false,missionId,code:error.code||'AUTO_START_FAILED',error:String(error.message||error).slice(0,250)};}
  });
  const scheduleAutoStartDeepProject = (projectId) => {
    const id = Number(projectId);
    deepAutoStartResults.delete(id);
    void autoStartDeepProject(id).then((result) => {
      deepAutoStartResults.set(id, result);
      if (deepAutoStartResults.size > 100) deepAutoStartResults.delete(deepAutoStartResults.keys().next().value);
      // Project detail polling exposes the stored handoff result without inventing an event type.
    }).catch((error) => {
      const result = {ok: false, code: 'AUTO_START_FAILED', error: String(error?.message || error).slice(0, 250)};
      deepAutoStartResults.set(id, result);
      // Project detail polling exposes this failure result.
    });
    return {ok: true, pending: true, started: false, queued: false};
  };
  if (p === '/api/deep/projects' && m === 'POST') {
    try {
      const b = await readBody(req);
      if (!user && !openMode) return json(res, 401, { error: 'Login erforderlich.' });
      if (typeof b?.idea === "string" && (/^\/liste\s/i.test(b.idea.trim()) || recordIdea(b.idea))) return json(res,200,buildListVilla(b.idea.trim(),user?.id ?? null));
      const created=await createDeepProject(b?.idea, { deferInitialPlan: true, ownerUserId: user?.id ?? null, chatFn: deepProjectChatFn });
      const intent=classifyDeepDevelopmentIntent(b?.idea,{projectCreation:true});
      const development=intent.action==='AUTO_BUILD'?scheduleAutoStartDeepProject(created.id):null;
      return json(res,200,{...created,intent:intent.action,development});
    } catch (e) {
      return json(res, 400, { error: String(e.message || e).slice(0, 300) });
    }
  }
  if (parts[0] === 'api' && parts[1] === 'deep' && parts[2] === 'projects' && parts[3] && parts[4] === 'chat' && m === 'POST') {
    try {
      const projectId = Number(parts[3]);
      if (!canAccessDeepProject(projectId)) return json(res, 404, { error: 'Projekt nicht gefunden' });
      const b = await readBody(req);
      const privateInput=privatePrompt(b);
      if(privateInput.requested){
        if(!user)return json(res,401,{error:'Login erforderlich.'});
        const output=await completePrivateQuery(privateInput,{maxTokens:b?.maxTokens});
        return json(res,output.status,{...output.body,intent:'CHAT_ONLY',development:null});
      }
      const r = await deepChat(projectId, b?.message || '', Array.isArray(b?.attachments) ? b.attachments : [], { chatFn: deepProjectChatFn });
      const intent=classifyDeepDevelopmentIntent(b?.message);
      if (intent.action === 'AUTO_BUILD' && !r.cancelled) enqueueDeepFollowUp(projectId, r.userMessageId);
      const development=intent.action==='AUTO_BUILD'&&!r.cancelled?scheduleAutoStartDeepProject(projectId):null;
      return json(res,200,{...r,intent:intent.action,development});
    } catch (e) {
      return json(res, 400, { error: String(e.message || e).slice(0, 300) });
    }
  }
  if (parts[0] === 'api' && parts[1] === 'deep' && parts[2] === 'projects' && parts[3] && parts[4] === 'files' && m === 'POST') {
    try {
      if (!canAccessDeepProject(Number(parts[3]))) return json(res, 404, { error: 'Projekt nicht gefunden' });
      const b = await readBody(req);
      return json(res, 200, addDeepFile(Number(parts[3]), b?.name, b?.mime, b?.data));
    } catch (e) {
      return json(res, 400, { error: String(e.message || e).slice(0, 300) });
    }
  }
  if (parts[0] === 'api' && parts[1] === 'deep' && parts[2] === 'projects' && parts[3] && parts[4] === 'preview' && parts.length >= 6 && m === 'GET') {
    if (!canAccessDeepProject(Number(parts[3]))) return json(res, 404, { error: 'Keine Deep-Projekt-Vorschau-Datei' });
    const f = deepPreviewFile(Number(parts[3]), parts.slice(5).join('/'));
    if (!f) return json(res, 404, { error: 'Keine Deep-Projekt-Vorschau-Datei' });
    const previewHeaders = {
      'Content-Type': f.mime, 'Cache-Control': 'no-store',
      'Content-Security-Policy': "sandbox allow-scripts; frame-ancestors 'self'; form-action 'none'",
      'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '600',
      'Vary': 'Origin'
    };
    const previewFilePath = parts.slice(5).join('/');
    const previewRootName = previewFilePath.split('/')[0].toLowerCase();
    const previewRoot = ['dist', 'build', 'out', 'public', 'web-dist'].includes(previewRootName)
      ? `${previewFilePath.split('/')[0]}/`
      : '';
    const previewBase = `/api/deep/projects/${parts[3]}/preview/${previewRoot}`;
    if (f.mime.startsWith('text/css')) {
      let css;
      try { css = readFileSync(f.fd, 'utf8'); }
      finally { closeSync(f.fd); }
      css = css
        .replace(/url\(\s*(["']?)\/(?!\/)([^)"']+)\1\s*\)/g, (_match, quote, assetPath) => 'url(' + quote + previewBase + assetPath + quote + ')')
        .replace(/(@import\s+)(["'])\/(?!\/)([^"']+)\2/g, (_match, prefix, quote, assetPath) => prefix + quote + previewBase + assetPath + quote);
      res.writeHead(200, previewHeaders);
      return res.end(css);
    }
    if (f.mime.startsWith('text/html')) {
      let html;
      try { html = readFileSync(f.fd, 'utf8').replace(/(src|href)=("|')\/(?!\/)/g, '$1=$2'); }
      finally { closeSync(f.fd); }
      res.writeHead(200, previewHeaders);
      return res.end(html);
    }
    res.writeHead(200, previewHeaders);
    pipeline(createReadStreamFromFd(null, { fd: f.fd, autoClose: true }), res, (error) => {
      if (error) logError('Deep preview stream failed:', error?.message || error);
    });
    return;
  }
  if (parts[0] === 'api' && parts[1] === 'deep' && parts[2] === 'files' && parts[3] && m === 'GET') {
    const fileOwner = db.prepare('SELECT project_id FROM deep_files WHERE id = ?').get(Number(parts[3]));
    if (!fileOwner || !canAccessDeepProject(fileOwner.project_id)) return json(res, 404, { error: 'Anhang nicht gefunden' });
    const f = deepFileById(Number(parts[3]));
    if (!f) return json(res, 404, { error: 'Anhang nicht gefunden' });
    res.writeHead(200, { 'Content-Type': f.mime, 'Cache-Control': 'no-store' });
    createReadStream(f.file).pipe(res);
    return;
  }
  if (parts[0] === 'api' && parts[1] === 'deep' && parts[2] === 'projects' && parts[3] && !parts[4] && m === 'GET') {
    if (!canAccessDeepProject(Number(parts[3]))) return json(res, 404, { error: 'Projekt nicht gefunden' });
    const projectId = Number(parts[3]);
    const d = deepProjectDetail(projectId);
    if (!d) return json(res, 404, { error: 'Projekt nicht gefunden' });
    const development = deepProjectDevelopmentStatus(
      projectId,
      isDeepProjectDeveloping(projectId),
      deepAutoStartResults.get(projectId)
    );
    return json(res, 200, {...d, development});
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'preview' && parts[4] && m === 'GET') {
    const f = previewFile(requestedVillaId, parts.slice(4).join('/'));
    if (!f) return json(res, 404, { error: 'Keine Vorschau-Datei' });
    res.writeHead(200, { 'Content-Type': f.mime, 'Cache-Control': 'no-store', 'Content-Security-Policy':"sandbox allow-scripts; frame-ancestors 'self'; form-action 'none'", 'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff' });
    if (f.mime.startsWith('text/html')) {
      /* Absolute Asset-Pfade auf den Vorschau-Pfad umlenken, damit Bundles
         (z. B. Vite "/assets/...") in der Live-Ansicht ebenfalls laden. */
      const html = readFileSync(f.file, 'utf8').replace(/(src|href)=("|')\/(?!\/)/g, '$1=$2');
      return res.end(html);
    }
    createReadStream(f.file).pipe(res);
    return;
  }

  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'council' && parts.length === 4 && m === 'GET') {
    return json(res, 200, listCouncil(requestedVillaId, 10));
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'council' && parts.length === 4 && m === 'POST') {
    try {
      const out = await runCouncil(requestedVillaId);
      return json(res, 200, { ok: true, ...out });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'council' && parts[4] === 'adopt' && m === 'POST') {
    try {
      const b = await readBody(req);
      const roundId = Number(b?.round) || 0;
      const round = roundId
        ? db.prepare('SELECT * FROM council WHERE villa_id = ? AND id = ?').get(requestedVillaId, roundId)
        : db.prepare('SELECT * FROM council WHERE villa_id = ? ORDER BY id DESC').get(requestedVillaId);
      if (!round) return json(res, 404, { error: 'Keine Rat-Runde gefunden.' });
      let proposals = [];
      try { proposals = JSON.parse(round.proposals); } catch { proposals = []; }
      const added = proposalsToTasks(requestedVillaId, proposals);
      db.prepare('INSERT INTO reports (villa_id, kind, title, content, data, created_at) VALUES (?,?,?,?,?,?)')
        .run(requestedVillaId, 'COUNCIL', `Rat Runde ${round.round} uebernommen`, `Vorschlaege der Runde ${round.round} wurden per Bestaetigung als Aufgaben uebernommen (neu: ${added}).`, JSON.stringify(proposals), now());
      return json(res, 200, { ok: true, roundId: round.id, round: round.round, proposals: proposals.length, added });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'tasks' && parts.length === 4 && m === 'GET') {
    const id = requestedVillaId;
    if (!db.prepare('SELECT id FROM villas WHERE id = ?').get(id)) return json(res, 404, { error: 'Villa nicht gefunden' });
    const status = String(url.searchParams.get('status') || '').toUpperCase();
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 200, 1), 500);
    const rows = status
      ? db.prepare('SELECT * FROM tasks WHERE villa_id = ? AND status = ? ORDER BY priority ASC, id ASC LIMIT ?').all(id, status, limit)
      : db.prepare('SELECT * FROM tasks WHERE villa_id = ? ORDER BY priority ASC, id ASC LIMIT ?').all(id, limit);
    // Result-Texte als Vorschau: Werkzeug-Ausgaben koennen 6.000 Zeichen haben,
    // 500 davon wuchsen die Liste auf Megabytes (OOM-Gefahr auf dem Handy).
    return json(res, 200, rows.map((t) => ({ ...t, result: String(t.result || '').slice(0, 2000) })));
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'tasks' && parts[4] && parts[5] === 'retry' && m === 'POST') {
    const id = requestedVillaId, taskId = Number(parts[4]);
    const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND villa_id = ?').get(taskId, id);
    if (!task) return json(res, 404, { error: 'Aufgabe nicht gefunden' });
    if (task.status === 'RUNNING') return json(res, 409, { error: 'Aufgabe laeuft gerade.' });
    db.prepare("UPDATE tasks SET status = 'PENDING', updated_at = ? WHERE id = ?").run(now(), taskId);
    return json(res, 200, { ok: true });
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'audit' && parts.length === 4 && m === 'GET') {
    const id = requestedVillaId;
    if (!db.prepare('SELECT id FROM villas WHERE id = ?').get(id)) return json(res, 404, { error: 'Villa nicht gefunden' });
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 100, 1), 500);
    const offset = Math.max(Number(url.searchParams.get('offset')) || 0, 0);
    const entries = db.prepare('SELECT * FROM audit WHERE villa_id = ? ORDER BY id DESC LIMIT ? OFFSET ?').all(id, limit, offset);
    const total = db.prepare('SELECT COUNT(*) AS c FROM audit WHERE villa_id = ?').get(id).c;
    return json(res, 200, { villaId: id, total, limit, offset, entries });
  }


  // Produkt-Pipeline: Marktreife, Phasen und Entwicklungszyklus je Villa.
  if (p === '/api/product/phases' && m === 'GET') return json(res, 200, PHASES.map(({ id, title, goal, weight }) => ({ id, title, goal, weight })));
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'product' && m === 'GET') {
    const id = requestedVillaId;
    if (!db.prepare('SELECT id FROM villas WHERE id = ?').get(id)) return json(res, 404, { error: 'Villa nicht gefunden' });
    return json(res, 200, maturity(id));
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'develop' && m === 'POST') {
    const id = requestedVillaId;
    if (!db.prepare('SELECT id FROM villas WHERE id = ?').get(id)) return json(res, 404, { error: 'Villa nicht gefunden' });
    const out = developCycle(id);
    if (out.added > 0 && !isRunning(id)) scheduleVilla(id, { concurrency: 0, maxRounds: 6 });
    return json(res, 200, { ok: true, added: out.added, maturity: out.maturity.score, stage: out.maturity.stage, phase: out.maturity.currentPhase });
  }
  // Sprint 8 — Publishing-Sandbox & Revenue-Light
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'publish' && m === 'POST') {
    try {
      const b = await readBody(req);
      const out = createPublishPost(requestedVillaId, b);
      return json(res, 200, out);
    } catch (e) {
      return json(res, e.statusCode || 400, { error: e.message });
    }
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'publish' && m === 'GET') {
    try {
      const out = listPublishPosts(requestedVillaId);
      return json(res, 200, out);
    } catch (e) {
      return json(res, e.statusCode || 400, { error: e.message });
    }
  }
  if (parts[0] === 'api' && parts[1] === 'villas' && parts[2] && parts[3] === 'revenue' && m === 'GET') {
    try {
      const out = getVillaRevenue(requestedVillaId);
      return json(res, 200, out);
    } catch (e) {
      return json(res, e.statusCode || 400, { error: e.message });
    }
  }
  if (p === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    });
    res.write('retry: 3000\n\n');
    // Ohne Anmeldung nur Metadaten (kein Prompt, keine Tool-Argumente, kein Code).
    const onEvent = (e) => {
      // Only administrators receive the full event payload. Ordinary authenticated
      // users must get the same metadata-only view as anonymous clients: the bus is
      // global and events are not yet partitioned by Villa ownership.
      // Revalidate the bearer session and current role for every event; a deleted
      // or demoted administrator must immediately lose access to raw global payloads.
      let isCurrentAdmin = false;
      try {
        const sessionUser = userForRequest(req);
        const role = String(sessionUser?.role || '').toUpperCase();
        isCurrentAdmin = role === 'ADMIN' || role === 'SUPERADMIN';
      } catch {
        // Session lookup failures fail closed: publish metadata only.
      }
      const payload = eventForStream(e, { isAdmin: isCurrentAdmin });
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };
    bus.on('event', onEvent);
    const ping = setInterval(() => res.write(': ping\n\n'), 15000);
    res.on('close', () => { clearInterval(ping); bus.off('event', onEvent); });
    return;
  }

  return json(res, 404, { error: 'Unbekannter Endpunkt', path: p });
}

async function internalMesh(req,res,url){
  const expected=String(process.env.VF_AGENT_RUNTIME_TOKEN||'');
  const supplied=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
  const a=Buffer.from(supplied),b=Buffer.from(expected);
  if(expected.length<32||a.length!==b.length||!timingSafeEqual(a,b))return json(res,401,{error:'Unauthorized'});
  if(url.pathname==='/internal/mesh/generate'&&req.method==='POST'){
    const body=await readBody(req);
    const taskId=String(body.taskId||''),prompt=String(body.prompt||'').trim();
    const projectId=body.projectId==null?'':String(body.projectId);
    if(!/^[0-9a-f-]{36}$/i.test(taskId)||!prompt||prompt.length>9000||projectId.length>100)
      return json(res,400,{error:'Valid taskId, prompt (max 9000 chars), and projectId are required.'});
    const event={type:'PROJECT_GENERATION_REQUESTED',id:taskId,payload:{taskId,projectId,prompt},at:Date.now()};
    const messageId=await redisTryStreamAdd(GENERATION_STREAM,{type:event.type,json:JSON.stringify(event),eventId:taskId+':REQUEST',at:event.at});
    if(!messageId)return json(res,503,{error:'Generation queue unavailable.',code:'GENERATION_QUEUE_UNAVAILABLE'});
    return json(res,202,{status:'ACCEPTED',taskId});
  }
  const generationStatus=url.pathname.match(/^\/internal\/mesh\/generate\/([0-9a-f-]{36})$/i);
  if(req.method==='GET'&&generationStatus){
    try{
      const job=db.prepare('SELECT id,status,manifest,error_code,workspace,project_id FROM generation_jobs WHERE request_id=?').get(generationStatus[1]);
      if(!job)return json(res,404,{error:'Generation task not found.'});
      const checkpoints=db.prepare('SELECT stage,metadata,created_at FROM generation_checkpoints WHERE job_id=? ORDER BY created_at ASC').all(job.id)
        .map(row=>({stage:row.stage,metadata:JSON.parse(row.metadata||'{}'),createdAt:row.created_at}));
      let result=null;try{result=job.manifest?JSON.parse(job.manifest):null;}catch{}
      return json(res,200,{status:job.status,result,errorCode:job.error_code||undefined,checkpoints});
    }catch(error){
      return json(res,503,{error:'Generation worker storage unavailable.',code:'GENERATION_STORAGE_UNAVAILABLE'});
    }
  }
  if(url.pathname!=='/internal/mesh/execute'||req.method!=='POST')return json(res,404,{error:'Not found'});
  const body=await readBody(req);
  const taskId=Number(body.taskId),villaId=Number(body.villaId);
  if(!Number.isSafeInteger(taskId)||taskId<1||!Number.isSafeInteger(villaId)||villaId<1)return json(res,400,{error:'Valid taskId and villaId are required.'});
  if(body.promptHint!==undefined&&(typeof body.promptHint!=='string'||body.promptHint.length>2000))return json(res,400,{error:'promptHint must be a string up to 2000 characters.'});
  if(body.fallbackModel!==undefined&&(typeof body.fallbackModel!=='string'||body.fallbackModel.length>120||!/^[a-z0-9._:/-]+$/i.test(body.fallbackModel)))return json(res,400,{error:'fallbackModel has an invalid format.'});
  const task=db.prepare('SELECT * FROM tasks WHERE id=? AND villa_id=?').get(taskId,villaId);
  if(!task)return json(res,404,{error:'Task not found.'});
  if(['DONE','FAILED'].includes(task.status))return json(res,200,{status:task.status,result:task.result||null});
  if(task.status!=='RUNNING')return json(res,409,{error:'Task is not reserved for mesh execution.',status:task.status});
  try{
    await executeTaskOnce(villaId,task,{promptHint:body.promptHint,fallbackModel:body.fallbackModel});
    const updated=db.prepare('SELECT status,result FROM tasks WHERE id=? AND villa_id=?').get(taskId,villaId);
    if(updated?.status==='PENDING')return json(res,503,{error:'Task is waiting for an available model.',code:'LLM_UNAVAILABLE'});
    return json(res,200,{status:updated?.status||'FAILED',result:updated?.result||null});
  }catch(error){
    if(error?.code==='LLM_UNAVAILABLE')stopVilla(villaId);
    const status=error?.code==='LLM_UNAVAILABLE'?503:500;
    return json(res,status,{error:status===503?'Model provider unavailable.':'Agent task execution failed.',code:error?.code||'AGENT_EXECUTION_FAILED'});
  }
}

/* --------------------------- Server --------------------------- */
export const server = http.createServer((req, res) => {
  const requestStarted=Date.now();
  res.once('finish',()=>{if(req.url?.startsWith('/api/'))recordHttpRequest(req.method,new URL(req.url,'http://localhost').pathname,res.statusCode,Date.now()-requestStarted);});
  // v1.61.2 — vor dem Routing haerten (CCC-Pattern): Laenge, dann Burst-Circuit.
  const rawUrl = String(req.url || '');
  if (rawUrl.length > MAX_URL_LENGTH) {
    return json(res, 414, {
      error: `URL zu lang (${rawUrl.length} Zeichen, maximal ${MAX_URL_LENGTH}).`,
      code: 'URI_TOO_LONG',
      maxLength: MAX_URL_LENGTH
    });
  }
  const burst = burstCircuit(req);
  if (burst) {
    res.setHeader('Retry-After', String(burst.retryAfter));
    return json(res, 429, {
      error: `Zu viele Schreib-Anfragen gleichzeitig (${burst.hits} in ${BURST_WINDOW_MS / 1000} s). Bitte ${burst.retryAfter} s warten.`,
      code: 'BURST_LIMIT',
      retryAfter: burst.retryAfter
    });
  }
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if(serveStudioPreview(req,res,url))return;
  if(url.pathname.startsWith('/internal/')){
    internalMesh(req,res,url).catch(error=>json(res,error.statusCode||500,{error:'Internal worker request failed.',code:error.code||'INTERNAL_ERROR'}));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    // Nutzer-Kontext fuer alle LLM-Aufrufe dieses Requests (inkl. Hintergrund-Lauefe)
    userStore.run(userForRequest(req), () => {
      api(req, res, url).catch((err) => {
        if (String(err.message || '').includes('QUOTA_EXCEEDED')) {
          json(res, 429, { error: 'Tageskontingent aufgebraucht. Der Plan elite ist unbegrenzt.' });
        } else {
          json(res, err.statusCode || 500, { error: String(err.message || err), code:err.code, retryAfter:err.retryAfter });
        }
      });
    });
  } else {
    serveStatic(req, res, url.pathname);
  }
});

// Prompt-Migration: alle bestehenden Agenten auf die aktuelle Rollen-Qualitaet
// heben (idempotent, laeuft bei jedem Start, aendert nur veraltete Prompts).
const refreshedPrompts = refreshAgentPrompts();
if (refreshedPrompts > 0) log(`Prompt-Upgrade v${PROMPT_VERSION}: ${refreshedPrompts} Agent(en) aktualisiert.`);

server.listen(PORT, HOST, () => {
  const listeningPort = server.address().port;
  log(`Hub laeuft auf http://${HOST}:${listeningPort}`);
  log(`UI:      http://localhost:${listeningPort}/`);
  log(`Health:  http://localhost:${listeningPort}/api/health`);
  if(cloudStorage){
    setInterval(()=>cloudStorage.flush(db),120000).unref();
  }
  if(process.env.VF_CATALOG_REVIEW==='1'){
    log('Villa review: automatic background jobs disabled');
    if(process.env.VF_IMPORT_GITHUB_VILLAS==='1'){
      Promise.all([import('./villa-checkout.mjs'),import('./project-verification.mjs')])
        .then(([source,project])=>source.importTrees(db,project.ownProjectDir,setSource,log))
        .then(()=>cloudStorage?.flush(db))
        .catch(()=>logError('GitHub import unavailable'));
    }
    return;
  }
  const usageLoop=setInterval(()=>flushStripeUsage().catch(error=>logError('Stripe usage outbox:',error?.code||error?.name||'ERROR')),30_000); usageLoop.unref();
  // Alerting-Agent: gescheiterte Workflows isolieren, begrenzt neu einreihen, sonst eskalieren.
  let dlqLoop=null;
  try { initDlq(); dlqLoop = setInterval(() => { try { const out = dlqTick(); if (out.ok && (out.isolated || out.restarted || out.escalated)) log('DLQ-Takt: isoliert ' + out.isolated + ', neu eingereiht ' + out.restarted + ', eskaliert ' + out.escalated); } catch (error) { logError('DLQ-Takt:', error?.message || error); } }, 5 * 60_000); dlqLoop.unref?.(); } catch (error) { logError('DLQ-Start:', error?.message || error); }
  startResourceAgent({
    onSample: (snapshot) => emit('resources', { snapshot }),
    onError: (error) => logError('Resource-Agent:', error?.message || error)
  });
  // Discover only explicitly $0 OpenRouter catalog entries; no keys/accounts are created.
  setTimeout(() => {
    scanFreeRoutes().then((result) => {
      if (result.discovered) log(`Gratis-Routen: ${result.discovered} neue explizit kostenlose Modelle entdeckt`);
    }).catch((error) => logError('Gratis-Routen-Scan:', error?.message || error));
  }, 45_000).unref?.();
  const freeRouteLoop = setInterval(() => {
    scanFreeRoutes().then((result) => {
      if (result.discovered) log(`Gratis-Routen: ${result.discovered} neue explizit kostenlose Modelle entdeckt`);
    }).catch((error) => logError('Gratis-Routen-Scan:', error?.message || error));
  }, 6 * 60 * 60 * 1000);
  freeRouteLoop.unref();
  // FREE ROUTE HUNTER: erster vollstaendiger Lauf nach dem Start, danach
  // Health-Probes alle 30 Min und Discovery/Integration alle 6 Stunden.
  // Ein Busy-Guard verhindert ueberlappende Scans bei langsamen Providern.
  let hunterTicks = 0;
  let hunterBusy = false;
  const runHunterCycle = async (full = false) => {
    if (hunterBusy) return;
    hunterBusy = true;
    try {
      if (full) {
        const result = await hunterTick({ monitorLimit: 8, includeLocal: true });
        if (result.local.added.length) log(`Hunter: ${result.local.added.length} neue Gratis-Route(n) integriert`);
        try { weeklyReport({ writeTo: reportPath() }); } catch { /* Bericht optional */ }
      } else {
        await monitor({ limit: 4 });
      }
    } catch (error) {
      logError('Hunter:', error?.message || error);
    } finally {
      hunterBusy = false;
    }
  };
  setTimeout(() => { runHunterCycle(true); }, 90_000).unref?.();
  const hunterLoop = setInterval(() => {
    hunterTicks += 1;
    runHunterCycle(hunterTicks % 12 === 0);
  }, 30 * 60 * 1000);
  hunterLoop.unref();
  // Superintelligenz-Loop: alle 30 Min wird jede Villa mit faelliger Rat-Runde (>2 h) einberufen.
  const verifiedDeliveryTick = () => {
    try { maybeAutoBuildVerifiedWeb({ isRunning }); } catch (e) { logError('Villa-Auslieferung:', e.message || e); }
  };
  setTimeout(verifiedDeliveryTick, 60_000).unref?.();
  setInterval(verifiedDeliveryTick, 3 * 60_000).unref?.();
  const councilLoop = setInterval(() => {
    try { autoCouncil({ isRunning }); } catch { /* Rat stoert den Hub-Takt nie */ }
  }, 30 * 60 * 1000);
  councilLoop.unref();
  // Innovations-Scout: alle 6 h eine bessere Alternative vorschlagen (erster Lauf nach 3 min).
  setTimeout(() => { runScout().catch(() => {}); }, 3 * 60 * 1000).unref?.();
  const scoutLoop = setInterval(() => {
    try { runScout().catch(() => {}); } catch { /* Scout stoert den Takt nie */ }
  }, 6 * 60 * 60 * 1000);
  scoutLoop.unref();
  // Zombie-Reaper: haengende RUNNING-Aufgaben (>35 Min) beenden, damit keine
  // Villa durch eine ewig wartende Batch blockiert wird. Sofort + alle 15 Min.
  reapZombies();
  const reapLoop = setInterval(() => { try { reapZombies(); } catch { /* nie fatal */ } }, 15 * 60 * 1000);
  reapLoop.unref();
  // Villa-Evolution: erledigte Villen schlagen selbst naechste Phasen / Perfektion / Marketplace vor.
  setTimeout(() => { evolveAll().catch(() => {}); }, 5 * 60 * 1000).unref?.();
  const evolveLoop = setInterval(() => {
    evolveAll({ maxPerTick: 3 }).then((made) => {
      const ok = made.filter((x) => x.created);
      if (ok.length) log(`Evolution: ${ok.length} neue Vorschlaege (${ok.map((x) => `V${x.villaId}:${x.kind}`).join(', ')})`);
    }).catch((e) => logError('Evolution:', e.message || e));
  }, 30 * 60 * 1000);
  evolveLoop.unref();
  // AUTONOME SELBSTHEILUNG: alle 10 Min den Heil-Takt laufen lassen - analysiert
  // Fehlschlaege per LLM, legt/genehmigt REPARATUR-Aufgaben automatisch und prueft
  // danach das ganze System. Erst wenn alles gruen ist, reine Ueberwachung.
  setTimeout(() => { healTick().catch(() => {}); }, 3 * 60 * 1000).unref?.();
  const healLoop = setInterval(() => {
    healTick({ maxRepairs: 2 }).then((r) => {
      if (r.actions.length) log(`Selbstheilung: ${r.actions.length} Aktion(en), System ${r.audit.green ? 'GRUEN' : 'ROT (' + r.audit.areas.filter((a) => !a.green).map((a) => a.name).join(', ') + ')'}`);
      else if (!r.audit.green) log(`Selbstheilung: System noch ROT (${r.audit.areas.filter((a) => !a.green).map((a) => a.name).join(', ')}) - weitere Takte folgen`);
    }).catch((e) => logError('Selbstheilung:', e.message || e));
  }, 10 * 60 * 1000);
  healLoop.unref();
  // 24/7-Dauerentwicklung: alle 20 Min bekommt jede Villa ohne laufenden Lauf einen
  // Entwicklungszyklus (Phasen-Pflichten, sonst Verbesserungswelle) und wird gestartet.
  // Wartungs-Loop: alle 6 Stunden Historie rotieren und Altdaten (>30 Tage)
  // entfernen. Ohne diese Rotation wuchs die DB auf 157 MB und machte jede
  // Abfrage langsamer - der Hub haengt nicht am Speicher, sondern am Vollscan.
  const maintenanceLoop = setInterval(() => {
    try {
      const r = maintenanceTick({ days: 30 });
      if (r.deleted.total > 0 || r.rotated.audit > 0) {
        log(`Wartung: ${r.rotated.audit} Audit-/Memoria-Zeilen rotiert, ${r.deleted.total} Altdaten geloescht`);
      }
    } catch (e) { logError('Wartung:', e.message || e); }
  }, 6 * 60 * 60 * 1000);
  maintenanceLoop.unref();

  // Ehrlicher Abschlussstatus (Issue #137): Der Scheduler stimmt den Status vor
  // jeder Startentscheidung ab. Auf einem ruhenden Hub laeuft der Scheduler aber
  // gar nicht - dann bliebe eine Villa mit offenen Aufgaben fuer immer
  // "COMPLETED". Deshalb zusaetzlich ein eigener, billiger Takt.
  setTimeout(() => { try { reconcileCompletionStates(); } catch { /* nie fatal */ } }, 60 * 1000).unref?.();
  const completionLoop = setInterval(() => {
    try {
      const out = reconcileCompletionStates();
      if (out.reopened.length) log(`Abschlussstatus korrigiert: ${out.reopened.map((v) => `V${v.villaId} (${v.openTasks} offen)`).join(', ')}`);
    } catch (e) { logError('Abschlussstatus:', e.message || e); }
  }, 10 * 60 * 1000);
  completionLoop.unref();

  // KEYFORGE-AGENT: Secrets-Store scannen, neue Keys identifizieren/validieren
  // und Routen anlegen (Charta 2026-10-18). Erster Lauf nach 90 s, dann alle 10 Min.
  setTimeout(() => { keyforgeTick().catch((e) => logError('KeyForge:', e.message || e)); }, 90 * 1000).unref?.();
  const keyforgeLoop = setInterval(() => {
    keyforgeTick()
      .then((r) => { if (r.actions.length) log(`KeyForge: ${r.actions.length} neue Route(n) angelegt`); })
      .catch((e) => logError('KeyForge:', e.message || e));
  }, 10 * 60 * 1000);
  keyforgeLoop.unref();

  // ROUTEFORGE-AGENT: Routen-Gesundheit bewerten und Prioritaeten anpassen
  // (Sturm-Routen runter, Erholung hoch) - alle 5 Min.
  const routeforgeLoop = setInterval(() => {
    try {
      const r = routeforgeTick();
      if (r.actions.length) log(`RouteForge: ${r.actions.length} Prioritaets-Anpassung(en)`);
    } catch (e) { logError('RouteForge:', e.message || e); }
  }, 5 * 60 * 1000);
  routeforgeLoop.unref();
  // Start-Wartung: einmal nach 2 Minuten, danach im Takt.
  setTimeout(() => { try { maintenanceTick({ days: 30 }); } catch { /* */ } }, 2 * 60 * 1000).unref?.();
  const developLoop = setInterval(() => {
    try {
      // Dauerentwicklung: Entwicklungszyklus fuer jede freie Villa, aber der
      // START laeuft ueber den Scheduler: nur VF_VILLA_SLOTS Villen gleichzeitig,
      // die am weitesten fortgeschrittenen zuerst. Vorher startete dieser Loop
      // alle Villen direkt - 11 Laeufe x Agenten auf 4 Kernen brachten den Hub
      // regulaessig zum Stillstand.
      const ready = [];
      for (const v of db.prepare('SELECT id, autonomy FROM villas').all()) {
        if (v.autonomy === 0 || isRunning(v.id)) continue;
        const out = developCycle(v.id);
        if (out.added) log(`Dauerentwicklung Villa ${v.id}: +${out.added} Aufgaben, Reife ${out.maturity.score}/100 (${out.maturity.currentPhase})`);
        const open = db.prepare("SELECT COUNT(*) c FROM tasks WHERE villa_id = ? AND status IN ('PENDING','READY')").get(v.id).c;
        if (open > 0) ready.push(v.id);
      }
      if (ready.length) {
        for (const rid of ready) scheduleVilla(rid, { concurrency: 0, maxRounds: 6 });
      }
    } catch (e) { logError('Dauerentwicklung:', e.message || e); }
  }, 5 * 60 * 1000); // 24/7: Wächter prueft alle 5 Minuten, der Orchestrator selbst laeuft durchgehend
  developLoop.unref();


  // Nach einem Neustart unterbrochene Laeufe fortsetzen (nur wenn erlaubt).
  if (process.env.VF_RESUME !== '0') {
    try { resumePendingVillas(); } catch (err) { logError('Wiederaufnahme fehlgeschlagen:', err.message || err); }
  }
});

/* --------------------------- Daemon-Betrieb --------------------------- */
// Ein Fehler in einem einzelnen Aufruf darf den Daemon nicht beenden.
process.on('unhandledRejection', (err) => logError('Unbehandelte Ablehnung:', err?.message || err));
process.on('uncaughtException', (err) => logError('Unbehandelte Ausnahme:', err?.message || err));

let shuttingDown = false;
let telemetryConsumer = null;
if (String(process.env.CYBERSARAH_TELEMETRY_URL || '').trim() && String(process.env.CYBERSARAH_TELEMETRY_TOKEN || '').trim()) {
  startTelemetryConsumer({ onError: ({ code }) => logError('Telemetry-Consumer:', code) })
    .then((worker) => {
      telemetryConsumer = worker;
      if (worker.ok) log('Redis-Stream Telemetrie-Consumer aktiv.');
      else logError('Redis-Stream Telemetrie-Consumer nicht aktiv:', worker.reason);
    })
    .catch((err) => logError('Redis-Stream Telemetrie-Consumer:', err?.message || err));
}
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(`${sig} empfangen, fahre herunter ...`);
    telemetryConsumer?.stop?.();
    const mcpShutdown = mcpRuntimeSupervisor.closeAll().catch((err) => {
      logError('MCP-Runtimes konnten nicht vollstaendig geschlossen werden:', err?.code || err?.message || err);
    });
    server.close(() => {
      Promise.allSettled([mcpShutdown,cloudStorage?.close(db)]).finally(() => {
        log('Server geschlossen.');
        process.exit(0);
      });
    });
    // Notbremse, falls Verbindungen nicht schliessen.
    setTimeout(() => process.exit(0), cloudStorage ? 25000 : 5000).unref();
  });
}
