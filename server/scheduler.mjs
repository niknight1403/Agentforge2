/**
 * Villa-Scheduler: maximal zwei Villen arbeiten parallel; weitere warten fair in der Queue.
 *
 * Problem: Nach einem Neustart setzte der Hub alle unterbrochenen Villen
 * gleichzeitig fort (11 Villen x 4 Agenten). Auf 4 Kernen mit einem einzigen
 * Ollama endet das im Dauerstau, und selbst /api/health antwortet nicht mehr.
 *
 * Loesung: Es laufen genau bis zu zwei Villen gleichzeitig. Weitere Laeufe
 * bleiben einzeln steuerbar und warten in einer fairen Queue. Ein belegter
 * Platz bleibt auch waehrend eines Modell-Backoffs fuer dieselbe unfertige
 * Villa reserviert; erst Produktabnahme oder expliziter Stopp geben ihn frei.
 * Die Reihenfolge bestimmt der Fortschritt: Villen, die am weitesten sind,
 * werden zuerst fertig gebaut; danach rueckt die naechste nach. Dadurch
 * entstehen schneller vollstaendige Ergebnisse statt vieler halbfertiger.
 *
 * Rang einer Villa (hoeher = frueher):
 *   Fortschritt (erledigt / gesamt) dominiert, wenig Restarbeit gewinnt bei
 *   Gleichstand, und Villen mit Fehlern fallen leicht zurueck.
 */
import { db } from './db.mjs';
import { getSetting } from './control-store.mjs';
import { orchestrate } from './agents.mjs';
import { focusDecision, focusVillaIds, releaseFocusIfComplete } from './project-focus.mjs';
import { emit } from './events.mjs';
import { reconcileCompletionStates } from './completion-state.mjs';

// Fokus laesst sich weiterhin explizit fuer laengere Projektlaeufe aktivieren,
// begrenzt aber nicht mehr die Zahl manuell startbarer Villen.
export function villaFocusId() {
  const id = Number(getSetting('villaFocusId', 0));
  return Number.isSafeInteger(id) && id > 0 && db.prepare('SELECT id FROM villas WHERE id=?').get(id) ? id : null;
}
export const FOCUS_MODE = () => villaFocusId() !== null || process.env.VF_FOCUS_MODE === '1';
const finishModeKey = (id) => `villaFinishBeforeRotation:${Number(id)}`;
export function villaRunToCompletion(id) {
  const raw = db.prepare('SELECT value FROM control_settings WHERE key=?').get(finishModeKey(id))?.value;
  try { return JSON.parse(raw) === true; } catch { return raw === 'true' || raw === '1'; }
}
export function setVillaRunToCompletion(id, enabled) {
  const key = finishModeKey(id);
  if (enabled) db.prepare('INSERT OR REPLACE INTO control_settings(key,value) VALUES (?,?)').run(key, 'true');
  else db.prepare('DELETE FROM control_settings WHERE key=?').run(key);
  return villaRunToCompletion(id);
}
const MAX_VILLA_SLOTS = 2;
const SLOTS = () => Math.max(1, Math.min(MAX_VILLA_SLOTS, Number(getSetting('villaSlots', process.env.VF_VILLA_SLOTS ?? MAX_VILLA_SLOTS)) || MAX_VILLA_SLOTS));

/** Fortschritt und Rang aller Villen in einer einzigen Abfrage. */
export function villaRanking() {
  const rows = db.prepare(`
    SELECT v.id, v.name, v.status, v.autonomy,
           COALESCE(SUM(CASE WHEN t.status = 'DONE' THEN 1 ELSE 0 END), 0) AS done,
           COALESCE(SUM(CASE WHEN t.status IN ('PENDING','READY','RUNNING') THEN 1 ELSE 0 END), 0) AS open,
           COALESCE(SUM(CASE WHEN t.status = 'FAILED' THEN 1 ELSE 0 END), 0) AS failed,
           COUNT(t.id) AS total
    FROM villas v LEFT JOIN tasks t ON t.villa_id = v.id
    GROUP BY v.id`).all();
  return rows
    .map((r) => {
      const progress = r.total > 0 ? r.done / r.total : 0;
      // Fortschritt zaehlt am meisten, Fehler kosten etwas, wenig Rest hilft.
      const failPenalty = r.total > 0 ? (r.failed / r.total) * 0.25 : 0;
      const restBonus = r.open > 0 ? 1 / (r.open + 10) : 0;
      return { ...r, progress: Math.round(progress * 1000) / 1000, rank: progress - failPenalty + restBonus };
    })
    .sort((a, b) => b.rank - a.rank || a.id - b.id);
}

const queue = [];          // wartende Villa-IDs in der Reihenfolge der Startanforderung
const active = new Set();  // Villen, die gerade einen Slot halten
const lastStart = new Map(); // villaId -> Zeitpunkt des letzten Starts (Anti-Streben)
const retryTimers = new Map(); // Villa mit temporaer nicht erreichbarem Modell
const retryCounts = new Map();
const runOptions = new Map(); // options belong to a villa, never to the last caller
const generations = new Map(); // invalidate late results after an explicit stop
const retryDetails = new Map();
const reservedResumes = new Set(); // Backoff beendet: Slot bleibt bis zum tatsaechlichen Wiederstart reserviert
const focusVillaIdsSafe = () => { try { return focusVillaIds(); } catch { return []; } };
let starter = null;        // Funktion (villaId) => Promise, die den Lauf startet

function prioritizeQueue(preserveFront = 0) {
  if (queue.length < 2) return;
  const rank = new Map(villaRanking().map((villa) => [Number(villa.id), Number(villa.rank) || 0]));
  const keep = Math.max(0, Math.min(queue.length, Number(preserveFront) || 0));
  const head = queue.slice(0, keep);
  const tail = queue.slice(keep).map((id, index) => ({ id, index, reserved: reservedResumes.has(Number(id)), rank: rank.get(Number(id)) ?? -Infinity }));
  tail.sort((a, b) => Number(b.reserved) - Number(a.reserved) || b.rank - a.rank || a.index - b.index);
  queue.splice(0, queue.length, ...head, ...tail.map((item) => item.id));
}

function occupiedSlots() {
  return new Set([...active, ...retryTimers.keys()]).size;
}

/** Setzt die Startfunktion (orchestrate) - vermeidet zyklische Importe. */
export function configureScheduler({ start }) {
  starter = start;
}

export function schedulerStatus() {
  return {
    focusMode: FOCUS_MODE(),
    focusVillaId: villaFocusId(),
    projectFocus: focusVillaIdsSafe(),
    slots: SLOTS(),
    active: [...active],
    queued: queue.length,
    queue: queue.slice(),
    retrying: [...retryTimers.keys()],
    resuming: [...reservedResumes],
    retryDetails: Object.fromEntries(retryDetails),
    lastStart: Object.fromEntries(lastStart)
  };
}

// Basis-Backoff. Tests duerfen ihn per VF_RETRY_MIN_MS verkleinern, damit
// Retry-Ketten ohne 15-Sekunden-Wartezeiten pruefbar bleiben.
const retryBaseMs = () => Math.max(0, Number(process.env.VF_RETRY_MIN_MS) || 15_000);
function retryVilla(id, requestedDelayMs = retryBaseMs(), reason = 'MODEL_UNAVAILABLE') {
  const villaId = Number(id);
  const villa = db.prepare('SELECT status, autonomy FROM villas WHERE id=?').get(villaId);
  if (!villa || villa.autonomy !== 1 || !['RUNNING','WAITING_FOR_MODEL'].includes(villa.status)) return;
  if (retryTimers.has(villaId)) return;
  if (reason === 'TRANSIENT_FAILURE') {
    const count = retryCounts.get(villaId) || 0;
    const max = Math.max(1, Number(process.env.VF_TRANSIENT_RETRY_MAX) || 8);
    if (count >= max) {
      retryCounts.delete(villaId);
      setVillaRunToCompletion(villaId, false);
      db.prepare("UPDATE villas SET status='PAUSED' WHERE id=? AND autonomy=1").run(villaId);
      emit('report', { villaId, kind: 'TRANSIENT_RETRIES_EXHAUSTED', attempts: count, reason: 'Transiente Retries nach ' + count + ' Anlaeufen erschoepft; Villa geparkt statt Endlos-Retry.' });
      console.error(`[villaforge] Scheduler: Villa ${villaId}: Transiente Retries nach ${count} Anlaeufen erschoepft -> PAUSED`);
      return;
    }
  }
  const attempt = (retryCounts.get(villaId) || 0) + 1;
  retryCounts.set(villaId, attempt);
  const base = retryBaseMs();
  const delayMs = Math.min(10 * 60_000, Math.max(base, Number(requestedDelayMs) || base, base * (2 ** Math.min(attempt - 1, 5))));
  const timer = setTimeout(() => {
    retryTimers.delete(villaId);
    retryDetails.delete(villaId);
    const villa = db.prepare('SELECT status, autonomy FROM villas WHERE id=?').get(villaId);
    if (!villa || villa.autonomy !== 1 || villa.status !== 'WAITING_FOR_MODEL') return;
    // Dieselbe unfertige Villa behaelt ihre Ausfuehrungsspur. Sie wird vor
    // spaeter eingereihten Villen fortgesetzt, sobald der Backoff endet.
    if (!active.has(villaId) && !queue.includes(villaId)) {
      queue.unshift(villaId);
      reservedResumes.add(villaId);
    }
    pump();
  }, delayMs);
  timer.unref?.();
  retryTimers.set(villaId, timer);
  retryDetails.set(villaId, { attempt, nextRetryAt: Date.now() + delayMs, reason });
  db.prepare("UPDATE villas SET status='WAITING_FOR_MODEL', updated_at=? WHERE id=? AND autonomy=1").run(Date.now(), villaId);
}

/** Entfernt einen wartenden Lauf ohne andere Villen oder Slots anzuhalten. */
export function cancelScheduledVilla(id) {
  const villaId = Number(id);
  generations.set(villaId, (generations.get(villaId) || 0) + 1);
  const timer = retryTimers.get(villaId);
  if (timer) clearTimeout(timer);
  retryTimers.delete(villaId);
  retryCounts.delete(villaId);
  retryDetails.delete(villaId);
  reservedResumes.delete(villaId);
  runOptions.delete(villaId);
  const index = queue.indexOf(villaId);
  if (index < 0) return !!timer;
  queue.splice(index, 1);
  return true;
}

function pump(preserveFront = 0) {
  // Ehrlicher Abschluss: "COMPLETED" mit offener Arbeit ist kein Abschluss.
  // Die Abstimmung laeuft vor jeder Startentscheidung und ist idempotent.
  reconcileCompletionStates();
  prioritizeQueue(preserveFront);
  while (starter && occupiedSlots() < SLOTS() && queue.length) {
    const id = queue.shift();
    reservedResumes.delete(Number(id));
    const villa=db.prepare('SELECT status, autonomy FROM villas WHERE id=?').get(id);
    if(!focusDecision(id).allowed||active.has(id)||!villa||villa.autonomy!==1||!['RUNNING','WAITING_FOR_MODEL'].includes(villa.status)){runOptions.delete(id);continue;}
    active.add(id);
    const generation = generations.get(id) || 0;
    const failed = (err) => {
      if (generation !== (generations.get(id) || 0)) return;
      const transient = err?.code === 'LLM_UNAVAILABLE' || err?.busy || Number(err?.status) === 429 || Number(err?.status) >= 500 || ['ECONNRESET','ETIMEDOUT','ECONNREFUSED'].includes(err?.code);
      if (transient) retryVilla(id, Number(err?.retryAfter) * 1000 || 15000, 'TRANSIENT_FAILURE');
      else db.prepare("UPDATE villas SET status='FAILED', updated_at=? WHERE id=? AND autonomy=1").run(Date.now(), id);
      console.error(`[villaforge] Scheduler: Villa ${id}: ${transient ? 'retry scheduled' : 'execution failed'}`);
    };
    lastStart.set(id, Date.now());
    // Synchron starten: Aufrufer (Tests, Auto-Resume) sehen den Start sofort.
    try {
      const result = starter(id, runOptions.get(id));
      Promise.resolve(result)
        .then((out) => {
          if (generation !== (generations.get(id) || 0)) return;
          if (out?.retryAfterMs) retryVilla(id, out.retryAfterMs);
          else if (out?.status !== 'COMPLETED' && villaRunToCompletion(id)) {
            // Der Abschlusslauf darf nicht endlos neu starten: Villa #34 lief
            // alle 15 s in PRODUCT_INCOMPLETE, weil ein Gate-Kriterium
            // unerreichbar war. Nach dem Budget wird ehrlich geparkt, damit
            // Modellzeit nicht dauerhaft verbrannt wird.
            const versuche = retryCounts.get(id) || 0;
            const maxVersuche = Math.max(1, Number(process.env.VF_PRODUCT_RETRY_MAX) || 8);
            if (versuche >= maxVersuche) {
              retryCounts.delete(id);
              setVillaRunToCompletion(id, false);
              db.prepare("UPDATE villas SET status='PAUSED', updated_at=? WHERE id=? AND autonomy=1").run(Date.now(), id);
              emit('report', { villaId: id, kind: 'PRODUCT_NOT_ACCEPTED', attempts: versuche, reason: 'Abnahme nach ' + maxVersuche + ' Anlaeufen nicht erreicht; Villa geparkt statt Endlos-Retry.' });
              console.error(`[villaforge] Scheduler: Villa ${id}: Produktabnahme nach ${versuche} Anlaeufen nicht erreicht -> PAUSED`);
            } else retryVilla(id, retryBaseMs(), 'PRODUCT_INCOMPLETE');
          }
          else retryCounts.delete(id);
        })
        .catch(failed)
        .finally(() => {
          active.delete(id);
          pump();
        });
    } catch (err) {
      active.delete(id);
      failed(err);
    }
  }
}

/**
 * Reiht Villen ein. Bereits aktive oder wartende werden uebersprungen.
 * Die Warteschlange wird nach aktuellem Fortschritt sortiert.
 */
export function enqueueVillas(ids) {
  for (const id of ids) {
    const villaId = Number(id);
    if (Number.isSafeInteger(villaId) && villaId > 0 && focusDecision(villaId).allowed && !active.has(villaId) && !queue.includes(villaId)) queue.push(villaId);
  }
  pump(Math.max(0, SLOTS() - occupiedSlots()));
  return schedulerStatus();
}

/** Einheitlicher Einstieg: alle automatischen und manuellen Starts laufen
 *  ueber denselben Scheduler (maximal zwei reservierte Ausfuehrungsspuren). */
export function scheduleVilla(id, { concurrency = 0, maxRounds = 6, force = false, explicitUserStart = false } = {}) {
  const current = db.prepare('SELECT status, autonomy FROM villas WHERE id=?').get(Number(id));
  if (!current || current.status === 'ARCHIVED' || current.status === 'STOPPING' ||
      (!explicitUserStart && ['PAUSED','STOPPED'].includes(current.status) && current.autonomy === 0)) {
    return { ...schedulerStatus(), refused: Number(id), refusedCode: 'VILLA_LIFECYCLE_BLOCKED', refusedMessage: 'Villa ist nicht startberechtigt.' };
  }
  // Projekt-Fokus (Nikos Auftrag 2026-11-02): Solange ein Fokus steht, starten
  // nur die Fokus-Villen. Die Absage nennt den Grund, statt still nichts zu tun.
  releaseFocusIfComplete();
  const decision = focusDecision(id);
  if (!decision.allowed) {
    return { ...schedulerStatus(), refused: Number(id), refusedCode: decision.code, refusedMessage: decision.message };
  }
  // Autonomie erst NACH der Fokusentscheidung aktivieren. Zuvor setzten die
  // HTTP- und Master-Pfade autonomy=1, obwohl der Scheduler den Start danach
  // mit FOCUS_ACTIVE ablehnte. Solche abgelehnten Starts blieben dadurch als
  // scheinbar laufende Villen in der DB und belegten den Abschluss-Sweep.
  db.prepare("UPDATE villas SET autonomy=1, status=CASE WHEN status IN ('PAUSED','STOPPED') THEN 'RUNNING' ELSE status END, updated_at=? WHERE id=?").run(Date.now(), Number(id));
  if (force) {
    const timer = retryTimers.get(Number(id));
    if (timer) clearTimeout(timer);
    retryTimers.delete(Number(id));
    retryCounts.delete(Number(id));
    retryDetails.delete(Number(id));
  }
  if (retryTimers.has(Number(id))) return schedulerStatus();
  // Nutzerstarts sind Abschlusslaeufe. Eine Villa gibt ihren Platz erst nach
  // echter Produktabnahme oder einem ausdruecklichen Stopp frei.
  setVillaRunToCompletion(id, true);
  runOptions.set(Number(id), {
    concurrency: Math.max(0, Math.min(32, Math.floor(Number(concurrency) || 0))),
    maxRounds: Math.max(1, Math.min(10000, Math.floor(Number(maxRounds) || 6))),
    runToCompletion: true
  });
  if (!starter) configureScheduler({ start: orchestrate });
  const status = enqueueVillas([id]);
  return status;
}

/** Test-Hilfe: Zustand zuruecksetzen. */
export function _resetScheduler() {
  queue.length = 0;
  active.clear();
  lastStart.clear();
  for (const timer of retryTimers.values()) clearTimeout(timer);
  retryTimers.clear();
  retryCounts.clear();
  runOptions.clear();
  retryDetails.clear();
  reservedResumes.clear();
  generations.clear();
  starter = null;
}
