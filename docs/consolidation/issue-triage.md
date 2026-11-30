# Issue Triage — Consolidation (7 open issues)

**Date:** 2026-11-30
**Scope:** #223, #195, #194, #186, #182, #163, #158
**Method:** `gh issue view <n> --json title,body,state,labels,createdAt,updatedAt` + comments, `gh pr list --state merged`, grep of current `main` code.
**Action taken:** This file only. **No issues were closed.**

## Summary

| Issue | Title (short) | State | Verdict | Key evidence |
|---|---|---|---|---|
| #223 | Hub-Deploy rolls back after 600s backend test failures (916 tests) | OPEN | **STILL-VALID** | Tests fixed by #224/#225; prod deploy still rolled back (curl connection refused, rollback to `8a4d72e`). Acceptance unmet. |
| #195 | tracking: 10-sprint quality improvement program | OPEN | **STILL-VALID** | Sprints 1,2,4,5 merged; 6 partial; 7-10 pending; Sprint 3 blocked on #194. Tracking umbrella. |
| #194 | chore(security): protect `main` with required CI checks | OPEN | **BLOCKED** | Needs repo-admin. `gh api .../branches/main/protection` -> `403 Resource not accessible by integration` (re-verified 2026-11-30). |
| #186 | Implement scoped rootless MCP credential delivery after RFC approval | OPEN | **STILL-VALID** | RFC #185 merged, 7-step impl not done. Guard live: `mcp-podman-runtime-adapter.mjs:50` `MCP_PODMAN_CREDENTIAL_CHANNEL_UNAVAILABLE`; no launch registry; `db.mjs:9` WAL without `synchronous=FULL`. |
| #182 | fix(hub-watch): measure real agent/task activity | **CLOSED 2026-11-30** | **RESOLVED** | By merged #183 (`2f4dd57c`). `GET /api/system/activity` in `server/server.mjs:1361`, `hub-watch.yml:68`, `activity-http.test.mjs`. |
| #163 | Implement real per-server rootless Podman MCP runtime lifecycle | OPEN | **STILL-VALID** | Partial: #165 profile mapping, #166 wiring, #241 real-Podman acceptance. Gap: `assertMcpRootlessRunnerAvailable()` still throws `MCP_ROOTLESS_RUNNER_UNAVAILABLE` (`mcp-rootless-runner-profile.mjs:131-138`). |
| #158 | MCP Runtime: prod dependency, authenticated Hub integration, isolation gates | OPEN | **STILL-VALID** | Partial: `@modelcontextprotocol/client@2.4.0` pinned (`package.json:30`), admin API + supervisor wired, real-Podman test exists. Owner left open as release gate: exact-head evidence, branch-filter fix, ADR, security review outstanding. |

---

## #223 — Blocker: Hub-Deploy rolls back after 600s backend test failures — **STILL-VALID**

**Original:** 3 failing cases: (1) `deep-product-gate-e2e.test.mjs:144` bootstrap >300s `UND_ERR_HEADERS_TIMEOUT`; (2) `deepagent-auth.integration.test.mjs:356` owner DELETE 409 vs 200 (`server.mjs:1548` `isDeepProjectDeveloping || isInitialPlanPending`); (3) `master-http.test.mjs:32` expected 503 `LLM_UNAVAILABLE`, got 200. Acceptance: green suite + remote suite + external `/api/health` + deployed SHA; no timeout inflation/skipping.

**Merged work:**
- #224 `fix(hub): prevent concurrent DeepAgent bootstrap hang and stabilize offline tests` — merged 2026-11-22T18:11:22Z. Addresses (1)-(3) per owner comment 2026-11-22T18:04Z.
- #225 `fix(deploy): wait for systemd active state before health gate` — merged 2026-11-22T18:23:20Z (`255d1a9a`). Bounded 90s readiness polling.
- #246 (2026-11-29) claims "#223: Full suite 919 tests green after resource-agent bound fix" — test evidence only, not production deployment.

**Why still valid:** Owner comment 2026-11-22T18:33:58Z (latest): run `45054795283` — backend 916/912 pass/0 fail/4 skipped (~550s), `systemctl` now **active**, **but** `curl http://127.0.0.1:12000/api/health` connection refused on all 7 attempts -> exit 7 -> rollback to `8a4d72e`. "Do not mark production released"; next step read-only diagnostics. Issue OPEN, no closing comment. `server/server.mjs:1548` still returns 409 for in-flight projects (by design).

**Next step:** Read-only listener/service diagnostics, fix health-check/port root cause, re-run Hub-Deploy, verify external `/api/health` + deployed SHA.

## #195 — tracking: Agentforge2 10-sprint quality improvement program — **STILL-VALID**

**Original:** 10-sprint plan; no sprint closes before green checks on current `main`; no simulated success; no prod release without real build/runtime proof.

**Merged/completed:** Sprint 1 #192, Sprint 2 #191, Sprint 4 #193, Sprint 5 #180 (`c76a98bb`) merged (owner comments 2026-11-21). Later: #209, #242, #262 (DeepAgent 1.68.0), #246/#244.

**Why still valid:** Owner status 2026-11-21: Sprints 7-10 pending (Free Route Hunter, build/release gates, Android E2E, Production Readiness); Sprint 6 partial (credential channel locked); Sprint 3 blocked on #194. Tracking umbrella — landing individual PRs does not close it.

**Next step:** Keep open as tracker; update per-sprint ledger.

## #194 — chore(security): protect `main` with required CI checks — **BLOCKED**

**Original:** `main` `protected: false`, no required checks; integration lacks repo-admin. Required: PR-before-merge, required checks (APEX Omega CI, Hub-Tests, CodeQL, Secret hygiene, MCP Runtime Integration, Agent Academy CI), up-to-date, block force-push/delete, break-glass direct pushes. Acceptance: branch API `protected: true`, verified on test PR.


## #186 — Implement scoped rootless MCP credential delivery after RFC approval — **STILL-VALID**

**Original:** Implement approved design in #185 after RFC approval + threat-model/shim review. Preserve fail-closed `MCP_PODMAN_CREDENTIAL_CHANNEL_UNAVAILABLE` until all gates met. 7 steps: durable SQLite launch registry -> verify `synchronous=FULL` -> replace `podman run --rm` with create/start/attach + digest -> runner-owned metadata + reconciliation -> signed Ed25519 bootstrap frame + shim -> credential via anonymous FD -> adversarial fixture tests. Non-goals: no secrets in argv/env/files/mounts/labels/logs.

**Merged:** #185 RFC `403ba9c0 docs: propose scoped rootless MCP credential channel RFC`. Proposal != implementation.

**Why still valid:**
- Guard live: `server/mcp-podman-runtime-adapter.mjs:50` throws `MCP_PODMAN_CREDENTIAL_CHANNEL_UNAVAILABLE`; test asserts it.
- No launch registry: grep `launch.*registr` in `server/*.mjs` -> no matches.
- Only `server/db.mjs:9` `PRAGMA journal_mode = WAL;` — no `synchronous=FULL`.
- No create/start/attach lifecycle, signed bootstrap frame, or FD delivery found.

**Next step:** Implement steps 1-7 with unit/migration + real rootless Podman + crash/restart + leak-scan evidence and security review. Do not enable authenticated MCP until then.

## #182 — fix(hub-watch): measure real agent/task activity instead of Villa row timestamps — **RESOLVED**

**Original:** `hub-watch.yml` used `villas.updated_at` and request-generated `/api/stats.ts` (`now()`) as heartbeat -> false `DEGRADED`/freshness. Proposed authenticated `GET /api/system/activity` over `tasks.updated_at`, `agents.last_active_at`, `messages.created_at`, `audit.ts` with `ACTIVE|STALE|UNKNOWN`.

**Resolution — merged #183:**
- PR #183 `fix(hub-watch): report real agent and task activity` — **merged 2026-11-30T22:22:28Z** (`2f4dd57c`), body "Closes #182".
- Issue **CLOSED 2026-11-30T22:22:31Z**.

**Code evidence on current main:**
- `server/server.mjs:1361` `GET /api/system/activity`; `:1376-1385` computes `activityAt=max(timestamps)`, `activityAgeMs`, `activityState=UNKNOWN|ACTIVE (<=90m)|STALE` + counters.
- `.github/workflows/hub-watch.yml:68` consumes the endpoint, parses `activityState` (:73); no `villas.updated_at`/`stats.ts` fallback.
- `server/tests/activity-http.test.mjs:19-86`: empty->`UNKNOWN`/null; stats polling->still `UNKNOWN`; Villa metadata->still `UNKNOWN`; task progress->`ACTIVE`; old->`STALE`.

All acceptance criteria met. **Already closed on GitHub — this triage only records the verdict.**

## #163 — Implement real per-server rootless Podman MCP runtime lifecycle — **STILL-VALID**

**Original (2026-11-16, PR #162 head):** `mcp-hub-runtime` always `connectMcpStdioServer()`; supervisor stdio-only; `assertMcpRootlessRunnerAvailable()` always throws; `createMcpPodmanTransport()` no validated app contract/scoped credentials; mocked tests. Required: deployment-owned server-ID->profile mapping, framed protocol, secret-channel design (fail closed), supervisor lifecycle + capacity/draining/cleanup, real rootless Podman Linux tests, no stdio fallback, CI + security review.

**Merged (partial):** #165 profile mapping (`mcp-rootless-profile-registry.mjs`); #166 Podman wiring — current `mcp-hub-runtime.mjs:29-41` `connectMcpPodmanServer({serverId, profile})`, "No stdio fallback"; #241 real-Podman acceptance (2026-11-28) + #191 CI (run `44025936286`, job `133846251311` real lifecycle test). #246 claims "verified via CI, no code changes" — contradicted by code below.

**Why still valid:**
- `server/mcp-rootless-runner-profile.mjs:131-138`: `assertMcpRootlessRunnerAvailable()` still throws `MCP_ROOTLESS_RUNNER_UNAVAILABLE` — "backend is not implemented".
- `server/mcp-runtime-supervisor.mjs:7,21`: default `connect = connectMcpStdioServer` retained.
- Authenticated servers denied via #186 guard; framed protocol/credential delivery not evidenced.

**Next step:** Implement runner backend, close #186, add framed protocol + real-Podman isolation/leak/cleanup tests on exact head, security review.

## #158 — MCP Runtime: prod dependency, authenticated Hub integration, isolation gates — **STILL-VALID**

**Original (2026-11-11, PR #153 head):** pin `@modelcontextprotocol/client@2.4.0` via npm + lockfile; clean `npm ci` + real stdio SDK test; wire into Hub startup (deployment-owned, opt-in); authenticated admin-only registry endpoints (never return decrypted credentials); route tool calls through supervisor policy/audit; sanitized health + graceful shutdown; E2E tests; isolation profile; security review. #153 stays Draft until met.

**Present on main (partial):** `package.json:30` + `package-lock.json:11,18` pinned 2.4.0; `mcp-hub-runtime.mjs` mounts `createMcpAdminApi`, registry + supervisor + profile provider; `mcp-admin-api.mjs`, `mcp-registry.mjs`, `mcp-runtime-supervisor.mjs`, `mcp-tool-execution.mjs` present; `mcp-podman-rootless.integration.test.mjs` + `mcp-runtime-integration.yml` real-Podman test. #153/#149/#156/#162/#160 merged.

**Why still valid:** Owner left open as release gate 2026-11-21T02:33Z: exact-head `npm ci`/workflow evidence, fix workflow PR branch filter (omits `main`), correct stale ADR, independent security review; authenticated MCP disabled until #186. Evidence was on commit `129c4015`, not current head. #246's claim supplies none of these.

**Next step:** Exact-head `npm ci` + MCP Runtime Integration run, fix branch filter, correct ADR, security review, then #186.

---

## Cross-cutting notes

- **#246 claim vs reality:** partial-audit note, not a closure — no prod deploy proof (#223), no exact-head MCP evidence/security review (#158), no runner backend (#163).
- **#186 is the critical path:** gates #163 and #158. **#194** gates #195 Sprint 3. **#223** gates any production-release claim.
- **No GitHub mutations:** no issues closed, no comments posted, no settings changed. #182 was already CLOSED by #183.

**Evidence (re-verified 2026-11-30):**
```
$ gh api repos/niknight1403/Agentforge2/branches/main/protection
{"message":"Resource not accessible by integration","status":"403"}
```
No merged PR can set branch protection — human repo admin required. Issue OPEN.

**Next step:** Human admin enables protection/ruleset, verifies with test PR. **Do not close.**

