# CI Status — main

Generated: 2026-11-30 (UTC, from `gh run list --branch main`)
Repo: `niknight1403/Agentforge2` · Branch: `main`
Latest main head (local + remote agree): `05f05bf075ad839b3fbdf73d8ce69876b07ae02d`
`05f05bf0 docs(consolidation): PR triage report from subagent sweep`

> Snapshot taken while HEAD runs were still `in_progress`. Re-run
> `gh run list --branch main --limit 20` for the authoritative current state.

## 1. Latest main head — `05f05bf0` (6 runs at snapshot)

| Workflow | Status | Conclusion | Run | Link |
|---|---|---|---|---|
| NexusSphere Release | in_progress | — | [46526523514](https://github.com/niknight1403/Agentforge2/actions/runs/46526523514) | workflow_run |
| Agentforge2 Verify and Android Debug APK | in_progress | — | [46526503274](https://github.com/niknight1403/Agentforge2/actions/runs/46526503274) | push |
| Secret hygiene | completed | ✅ success | [46526503373](https://github.com/niknight1403/Agentforge2/actions/runs/46526503373) | push |
| MCP Provider Catalog | completed | ✅ success | [46526503319](https://github.com/niknight1403/Agentforge2/actions/runs/46526503319) | push |
| `.github/workflows/zero-cost-stack.yml` | completed | ❌ failure | [46526500911](https://github.com/niknight1403/Agentforge2/actions/runs/46526500911) | push, 0s, no jobs (see §4) |
| pages-build-deployment | in_progress | — | [46526498729](https://github.com/niknight1403/Agentforge2/actions/runs/46526498729) | dynamic |

Previous heads (`6a642e53`, `403ba9c0`, `2f4dd57c`) show the same pattern:
Verify/Android, Hub-Tests/Deploy, Live-Test, CodeQL still `in_progress` at snapshot;
`zero-cost-stack.yml` fails identically on every push since at least `afbae224`.

## 2. `gh run list --branch main --limit 20` (newest first)

| # | Status | Conclusion | Head (title) | Workflow | Event | Run ID |
|---|---|---|---|---|---|---|
| 1 | in_progress | — | NexusSphere Release | NexusSphere Release | workflow_run | 46526523514 |
| 2 | in_progress | — | docs(consolidation): PR triage… | Agentforge2 Verify and Android Debug APK | push | 46526503274 |
| 3 | completed | success | docs(consolidation): PR triage… | Secret hygiene | push | 46526503373 |
| 4 | completed | success | docs(consolidation): PR triage… | MCP Provider Catalog | push | 46526503319 |
| 5 | completed | **failure** | docs(consolidation): PR triage… | `.github/workflows/zero-cost-stack.yml` | push | 46526500911 |
| 6 | in_progress | — | pages build and deployment | pages-build-deployment | dynamic | 46526498729 |
| 7 | completed | success | fix(render): verify main branch… (#176) | Secret hygiene | push | 46526448503 |
| 8 | in_progress | — | fix(render): verify main branch… (#176) | CodeQL Security Analysis | push | 46526448554 |
| 9 | in_progress | — | fix(render): verify main branch… (#176) | Agentforge2 Verify and Android Debug APK | push | 46526448595 |
| 10 | completed | success | fix(render): verify main branch… (#176) | MCP Provider Catalog | push | 46526448464 |
| 11 | completed | **failure** | fix(render): verify main branch… (#176) | `.github/workflows/zero-cost-stack.yml` | push | 46526446475 |
| 12 | completed | cancelled | pages build and deployment | pages-build-deployment | dynamic | 46526446408 |
| 13 | in_progress | — | docs: scoped rootless MCP RFC (#185) | Agentforge2 Verify and Android Debug APK | push | 46526438146 |
| 14 | completed | success | docs: scoped rootless MCP RFC (#185) | MCP Provider Catalog | push | 46526438140 |
| 15 | completed | success | docs: scoped rootless MCP RFC (#185) | Secret hygiene | push | 46526438226 |
| 16 | in_progress | — | fix(hub-watch): real agent activity (#183) | Agentforge2 Verify and Android Debug APK | push | 46526434353 |
| 17 | in_progress | — | fix(hub-watch): real agent activity (#183) | Hub-Tests | push | 46526432915 |
| 18 | in_progress | — | fix(hub-watch): real agent activity (#183) | Hub-Deploy | push | 46526432946 |
| 19 | in_progress | — | fix(hub-watch): real agent activity (#183) | Live-Test & Design-Audit | push | 46526433038 |
| 20 | completed | **failure** | docs: scoped rootless MCP RFC (#185) | `.github/workflows/zero-cost-stack.yml` | push | 46526433562 |

Summary of last 100 main runs: `Secret hygiene` 9× success, `MCP Provider Catalog`
10× success, Verify/Android 5× success / 4× in_progress, `zero-cost-stack.yml`
**5× failure (100% in window)**, `Build Android APK` 2× failure (workflow_dispatch,
older head) + 5× skipped, `Hub-Deploy` 2× failure, `pages-build-deployment`
9× success / 3× cancelled.

## 3. Target commit `afbae224` — verify/android PASSED ✅

`afbae224ff7e6d4d7127ab410bfdc04845ec1942 feat(infra): add self-hosted zero-cost AI stack foundation (#167)`

| Workflow | Status | Conclusion | Run |
|---|---|---|---|
| **Agentforge2 Verify and Android Debug APK** | completed | ✅ **success** | [46525208879](https://github.com/niknight1403/Agentforge2/actions/runs/46525208879) |
| MCP Provider Catalog | completed | ✅ success | 46525208677 |
| Zero-Cost Runtime Acceptance Script | completed | ✅ success | 46525208671 |
| Secret hygiene | completed | ✅ success | 46525208663 |
| CodeQL Security Analysis | completed | ✅ success | 46525208673 |
| pages-build-deployment | completed | ✅ success | 46525204129 |
| Master-Chat-Probe / Villa-Prompt-Audit / Build Android APK | completed | skipped (workflow_run gates) | 46525210564 / 46525210397 / 46525210609 |
| `.github/workflows/zero-cost-stack.yml` | completed | ❌ failure | 46525206053 |

Verify job detail (`46525208879`, via `gh run view`): all jobs green —
`runtime-integration` (incl. `npm test` step ✅), `release-signing-check`
(disposable CI key build ✅), `verify` (Verify and build + artifact upload ✅).

**Verdict: yes — `afbae224` verify/android runs passed.** The only red run on that
commit is `zero-cost-stack.yml`, not Verify/Android.

## 4. Failing workflows

### 4a. `.github/workflows/zero-cost-stack.yml` — persistent push failure
Fails on **every** recent push head (`afbae224`, `2f4dd57c`, `403ba9c0`, `6a642e53`,
`05f05bf0`) in 0s with **no jobs** (`gh run view 46526500911` → `jobs: []`).
That signature indicates a workflow-definition/startup error (bad `on:`/expression/
YAML), not a test failure. Needs a maintainer to inspect the file and run annotation.
It is the main blocker making the main badge red despite Verify passing.

### 4b. Scheduled failures — Hub-Watch / Loop-Guard / Villa-Mission (confirmed, last 100)

| Workflow | Event | Head | Date (UTC) | Run | Conclusion |
|---|---|---|---|---|---|
| Hub-Watch 24/7 | schedule | `92c20f73` | 2026-11-30 16:01 | [46457096609](https://github.com/niknight1403/Agentforge2/actions/runs/46457096609) | ❌ failure |
| Loop-Guard (Stabilitaets-Agent) | schedule | `92c20f73` | 2026-11-30 15:52 | [46455265019](https://github.com/niknight1403/Agentforge2/actions/runs/46455265019) | ❌ failure |
| Villa-Mission (manueller Start + Scheduler-Beobachtung) | schedule | `c5a87b3b` | 2026-11-30 21:14 | [46514565027](https://github.com/niknight1403/Agentforge2/actions/runs/46514565027) | ❌ failure |
| Hub-Watch 24/7 | schedule | `d2376e96` | 2026-11-30 04:26 | 46353271196 | ❌ failure |
| Loop-Guard (Stabilitaets-Agent) | schedule | `d2376e96` | 2026-11-30 04:15 | 46352040339 | ❌ failure |
| Villa-Mission (manueller Start + Scheduler-Beobachtung) | schedule | `3dc2cd07` | 2026-11-30 07:56 | 46377637117 | ❌ failure |

All three scheduled watchdogs are failing repeatedly (2× each in window) — not a
one-off. They do not block push CI, but the 24/7 monitoring loop is currently blind.
The #183 hub-watch fix (`2f4dd57c`, in_progress at snapshot) may address Hub-Watch;
re-check after it lands.

### 4c. Other failures in window
`Hub-Deploy` + `Free LLM acceptance` failed on `8f6781d6` (2026-11-30 22:10);
`Build Android APK` / `Hub-Deploy` failed on `50619407` via `workflow_dispatch`
(older, manual runs — lower priority).

## 5. Local `npm test`

Attempted: `timeout 120 npm test` (`node --import ./server/tests/_env.mjs --test server/tests/*.test.mjs`)
— **timed out at the 30s sandbox tool limit** with no output, so no local pass/fail
signal could be captured here. Environment limit, not a test failure. Positive proxy:
CI `runtime-integration` job on `afbae224` and recent heads runs the same `npm test`
and is green (§3). Recommend a maintainer run `npm test` locally / in a longer-lived
shell to confirm on HEAD `05f05bf0`.

## 6. Bottom line

- ✅ Verify/Android: **passed on `afbae224`**, still running on HEAD `05f05bf0`.
- ✅ Secret hygiene, MCP Provider Catalog, CodeQL, pages: green.
- ❌ `zero-cost-stack.yml`: broken on every push (0s, no jobs) — fix the workflow file.
- ❌ Scheduled Hub-Watch / Loop-Guard / Villa-Mission: all failing repeatedly.
- ⏳ HEAD `05f05bf0` Verify/Hub/CodeQL/pages/NexusSphere: pending at snapshot — re-check.
