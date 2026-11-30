#!/usr/bin/env node
/**
 * Bounded Villa-Verifikation ohne LLM, fuer VM-Ausfuehrung gegen die
 * PRODUKTIONS-DB (via VF_DB Env, z. B. VF_DB=/opt/villaforge/server/data/villaforge.db).
 * Kein _env.mjs-Import, kein VF_TEST-Zwang.
 * Env: VF_VERIFY_VILLA_ID (Pflicht, ganzzahlig), VF_VERIFY_MODE
 * (verify|build|both, Default both), VF_VERIFY_TIMEOUT_SECONDS (Default 900).
 * Modi: verify = verifyProjectRuntime + projectReadiness;
 * build = startBuild + buildStatus-Polling (5s) + deliveryEvidence + maturity;
 * both = verify und build hintereinander.
 * Exit 0 nur wenn am Ende verified (verify: readiness.verified;
 * build: deliveryEvidence.verified; both: beides). Sonst Exit 1, Fehler Exit 2.
 * Ausgabe: genau eine JSON-Zeile auf stdout am Ende, Fortschritt auf stderr.
 * Keine Secrets loggen (keine Env-Werte, keine rohen Check-Outputs).
 */

const TERMINAL_BUILD_STATUSES = new Set(['ready', 'unverified', 'failed']);
const POLL_INTERVAL_MS = 5000;

const log = (...args) => console.error('[verify-villa]', ...args);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Pruef-Checks ohne rohe Outputs zusammenfassen (keine Secrets/Logs leaken). */
function summarizeChecks(checks) {
  if (!checks || typeof checks !== 'object') return {};
  const out = {};
  for (const [kind, check] of Object.entries(checks)) {
    if (!check || typeof check !== 'object') { out[kind] = { status: String(check ?? 'unknown') }; continue; }
    const summary = { status: check.status ?? 'unknown' };
    if (typeof check.reason === 'string' && check.reason) summary.reason = check.reason.slice(0, 380);
    if (typeof check.score === 'number') summary.score = check.score;
    if (Array.isArray(check.command)) summary.command = check.command.map(String);
    out[kind] = summary;
  }
  return out;
}

function parseEnv() {
  const rawId = process.env.VF_VERIFY_VILLA_ID;
  if (rawId === undefined || String(rawId).trim() === '') {
    log('ERROR: VF_VERIFY_VILLA_ID fehlt (Pflicht, ganzzahlig, z. B. VF_VERIFY_VILLA_ID=42)');
    return { error: 'VF_VERIFY_VILLA_ID fehlt' };
  }
  const rawIdTrimmed = String(rawId).trim();
  if (!/^\d+$/.test(rawIdTrimmed)) {
    log(`ERROR: VF_VERIFY_VILLA_ID ungueltig: ${JSON.stringify(rawIdTrimmed)} (ganzzahlig erwartet)`);
    return { error: 'VF_VERIFY_VILLA_ID ungueltig' };
  }
  const villaId = Number(rawIdTrimmed);
  if (!Number.isSafeInteger(villaId) || villaId <= 0) {
    log(`ERROR: VF_VERIFY_VILLA_ID ungueltig: ${JSON.stringify(rawIdTrimmed)} (positive Ganzzahl erwartet)`);
    return { error: 'VF_VERIFY_VILLA_ID ungueltig' };
  }
  const mode = String(process.env.VF_VERIFY_MODE || 'both').trim().toLowerCase();
  if (!['verify', 'build', 'both'].includes(mode)) {
    log(`ERROR: VF_VERIFY_MODE ungueltig: ${JSON.stringify(process.env.VF_VERIFY_MODE)} (erlaubt: verify|build|both)`);
    return { error: 'VF_VERIFY_MODE ungueltig' };
  }
  const rawTimeout = process.env.VF_VERIFY_TIMEOUT_SECONDS;
  const timeoutSeconds = rawTimeout === undefined || String(rawTimeout).trim() === ''
    ? 900 : Number(String(rawTimeout).trim());
  if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) {
    log(`ERROR: VF_VERIFY_TIMEOUT_SECONDS ungueltig: ${JSON.stringify(rawTimeout)} (positive Zahl erwartet)`);
    return { error: 'VF_VERIFY_TIMEOUT_SECONDS ungueltig' };
  }
  return { villaId, mode, timeoutSeconds };
}


async function main() {
  const env = parseEnv();
  if (env.error) { process.exitCode = 2; return; }
  const { villaId, mode, timeoutSeconds } = env;
  const result = { villaId, mode, timeoutSeconds, verified: false };

  try {
    if (mode === 'verify' || mode === 'both') {
      const { verifyProjectRuntime, projectReadiness } = await import('../server/project-verification.mjs');

      log(`verify: verifyProjectRuntime(${villaId}) ...`);
      const runtime = await verifyProjectRuntime(villaId);
      const runtimeSummary = {
        ok: runtime?.ok === true,
        checks: summarizeChecks(runtime?.checks),
        blockers: Array.isArray(runtime?.blockers) ? runtime.blockers.map(String) : [],
      };
      log(`verify: verifyProjectRuntime ok=${runtimeSummary.ok} blockers=${JSON.stringify(runtimeSummary.blockers)}`);
      log(`verify: checks=${JSON.stringify(runtimeSummary.checks)}`);
      result.verification = runtimeSummary;

      log(`verify: projectReadiness(${villaId}) ...`);
      const readiness = projectReadiness(villaId);
      const readinessSummary = {
        verified: readiness?.verified === true,
        status: readiness?.status ?? null,
        blockers: Array.isArray(readiness?.blockers) ? readiness.blockers.map(String) : [],
      };
      log(`verify: projectReadiness verified=${readinessSummary.verified} status=${readinessSummary.status} blockers=${JSON.stringify(readinessSummary.blockers)}`);
      result.readiness = readinessSummary;
    }

    if (mode === 'build' || mode === 'both') {
      const { startBuild, buildStatus } = await import('../server/builds.mjs');
      const { deliveryEvidence } = await import('../server/delivery-evidence.mjs');
      const { maturity } = await import('../server/product.mjs');

      log(`build: startBuild(${villaId}) ...`);
      const started = await startBuild(villaId);
      log(`build: gestartet, status=${started?.status ?? 'unknown'} kind=${started?.kind ?? 'unknown'}`);

      const deadline = Date.now() + timeoutSeconds * 1000;
      let lastStatus = null;
      let timedOut = false;
      for (;;) {
        lastStatus = buildStatus(villaId);
        const status = lastStatus?.status ?? 'none';
        log(`build: poll status=${status}`);
        if (TERMINAL_BUILD_STATUSES.has(status)) break;
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          timedOut = true;
          log(`build: Timeout nach ${timeoutSeconds}s erreicht (letzter status=${status})`);
          break;
        }
        await sleep(Math.min(POLL_INTERVAL_MS, remaining));
      }

      result.build = {
        status: lastStatus?.status ?? 'none',
        timedOut,
        kind: lastStatus?.kind ?? null,
        artifact: lastStatus?.artifact ?? null,
        delivery: lastStatus?.delivery ?? null,
        error: typeof lastStatus?.error === 'string' && lastStatus.error ? lastStatus.error.slice(0, 400) : null,
      };

      log(`build: deliveryEvidence(${villaId}) ...`);
      const evidenceObj = await deliveryEvidence(villaId);
      const evidenceSummary = {
        verified: evidenceObj?.verified === true,
        buildStatus: evidenceObj?.buildStatus ?? result.build.status,
        downloadAvailable: evidenceObj?.downloadAvailable === true,
        blockers: Array.isArray(evidenceObj?.blockers) ? evidenceObj.blockers.map(String) : [],
        artifact: evidenceObj?.artifact ?? null,
      };
      log(`build: deliveryEvidence verified=${evidenceSummary.verified} buildStatus=${evidenceSummary.buildStatus} blockers=${JSON.stringify(evidenceSummary.blockers)}`);
      result.deliveryEvidence = evidenceSummary;

      log(`build: maturity(${villaId}) ...`);
      const maturityResult = maturity(villaId);
      const maturitySummary = {
        score: maturityResult?.score ?? null,
        verified: maturityResult?.verified === true,
        stage: maturityResult?.stage ?? null,
        domain: maturityResult?.domain ?? null,
        blockers: Array.isArray(maturityResult?.blockers) ? maturityResult.blockers.map(String) : [],
      };
      log(`build: maturity score=${maturitySummary.score} verified=${maturitySummary.verified} stage=${maturitySummary.stage}`);
      result.maturity = maturitySummary;
    }

    let verified;
    if (mode === 'verify') verified = result.readiness?.verified === true;
    else if (mode === 'build') verified = result.deliveryEvidence?.verified === true;
    else verified = result.readiness?.verified === true && result.deliveryEvidence?.verified === true;

    result.verified = verified;
    log(`fertig: verified=${verified} (mode=${mode})`);
    console.log(JSON.stringify(result));
    process.exitCode = verified ? 0 : 1;
  } catch (e) {
    const message = String(e?.message || e || 'unbekannter Fehler').slice(0, 400);
    log(`ERROR: ${message}`);
    result.verified = false;
    result.error = message;
    console.log(JSON.stringify(result));
    process.exitCode = 2;
  }
}

main();
