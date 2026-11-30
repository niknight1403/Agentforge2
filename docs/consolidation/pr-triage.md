# PR Triage — niknight1403/Agentforge2

Generated: 2026-11-30 (main = `afbae224`, which merges #167)
Scope: all **26 open PRs** found via `gh pr list --state open --limit 100`.

> Count note: brief said 28 open PRs. Live count is 26. Difference is
> consistent with #167 already merged at `main` HEAD (`afbae224 feat(infra):
> add self-hosted zero-cost AI stack foundation (#167)`) and #169 not in
> the open list. No PR was merged or closed by this triage.

## Methodology & precedence

- `mergeable` / `mergeStateStatus` / check rollup: from `gh pr list` JSON
  (statusCheckRollup SUCCESS/FAILURE counts at snapshot).
- Supersession: title/log match against merged PRs #253–#262 (plus #167/#169)
  in `git log --oneline` / `gh pr list --state merged --limit 30`, and
  `docs/consolidation/merge-manifest.json` (`pr250_superseded_by: #262`,
  `pr219_closed: superseded by #260/mainline`).
- Classification precedence (one label per PR, most actionable first):
  **SUPERSEDED > CONFLICTING > DRAFT > MERGE-READY**
  - SUPERSEDED = functionally already in main via a merged port.
  - CONFLICTING = `mergeable=CONFLICTING` / `DIRTY` vs current main.
  - DRAFT = `isDraft=true` and otherwise mergeable.
  - MERGE-READY = mergeable, not draft, not superseded (UNSTABLE = mergeable
    but some checks failing — verify those failures pre-exist on main
    before merging; mostly unrelated AnfragePilot workflows).

## Summary counts (26)

| Classification | Count | PRs |
|---|---:|---|
| MERGE-READY | 6 | #247, #240, #100, #96, #18, #16 |
| DRAFT (mergeable, undraft → mergeable) | 5 | #185, #183, #176, #25, #24 |
| CONFLICTING | 10 | #226, #181, #179, #177, #133, #122, #120, #19, #17, #14 |
| SUPERSEDED | 5 | #121 (#258), #119 (#253/#261), #102 (#254/#257), #98 (#254/#257), #30 (#235/#260/#237) |
| **Total** | **26** | |

Checks health (snapshot): #185/#176 clean; most older PRs have 0–2
mostly-unrelated failures (AnfragePilot production/webhook, stale pending
2026-10 checks on #14/#16/#17/#18/#19). Re-run checks on any MERGE-READY
candidate immediately before merging.

## Classification table

| PR | Title | State | Mergeable | Checks pass/fail | Classification | Evidence | Action |
|---|---|---|---|---|---|---|---|
| [#247](https://github.com/niknight1403/Agentforge2/pull/247) | chore(deps): bump the actions group across 1 directory with 8 updates | OPEN | MERGEABLE / UNSTABLE | 29 pass / 2 fail / 1 pending | **MERGE-READY** | Dependabot, `dependabot/github_actions/actions-798297b876`, +153/-153 f=52. Fails: `production-counts`, `validation` (AnfragePilot, unrelated). | Rerun/verify fails on main, then merge. |
| [#240](https://github.com/niknight1403/Agentforge2/pull/240) | chore(deps): bump the gradle-plugins group across 1 directory with 2 updates | OPEN | MERGEABLE / UNSTABLE | 8 pass / 2 fail / 0 pending | **MERGE-READY** | Dependabot gradle, +2/-2 f=2, same 2 unrelated fails as #247. | Verify fails on main, then merge. |
| [#181](https://github.com/niknight1403/Agentforge2/pull/181) | feat: unify LLM provider, API connector and MCP tool routing | OPEN (draft) | CONFLICTING / DIRTY | 8 pass / 0 fail | **CONFLICTING** | +761/-91 f=20, large. Overlaps merged #246 (harden LLM route policy), #244 (validate stored LLM routes), #251 (circuit-breaker), #242 (MCP catalog) — but 761 lines not proven equivalent. | Rebase + diff vs #242/#244/#246/#251; likely split or close as superseded in part. Do not merge as-is. |
| [#179](https://github.com/niknight1403/Agentforge2/pull/179) | feat(agent-academy): isolate service foundation on current main | OPEN (draft) | CONFLICTING / DIRTY | 8 pass / 0 fail | **CONFLICTING** | +828/-0 f=25, `integration/agent-academy-mainline`. Duplicate pair with #177. Main already ships `agent-academy/` dir. | Keep at most one of #179/#177; rebase, diff vs current `agent-academy/`, close the loser. |
| [#177](https://github.com/niknight1403/Agentforge2/pull/177) | chore(integration): port Agent Academy foundation onto current main | OPEN (draft) | CONFLICTING / DIRTY | 8 pass / 0 fail | **CONFLICTING** | +820/-1 f=26, `integration/agent-academy-mainline-20261120`. Duplicate of #179. | Same as #179 — pick one, close other. |
| [#176](https://github.com/niknight1403/Agentforge2/pull/176) | fix(render): verify main branch before secret transfer and deploy | OPEN (draft) | MERGEABLE / CLEAN | 7 pass / 0 fail | **DRAFT** | Tiny guard, +20/-0 f=1, clean, all pass. No superseding merged PR found. | Undraft + merge. |
| [#133](https://github.com/niknight1403/Agentforge2/pull/133) | feat(android): add chat-controlled phone file manager | OPEN (draft) | CONFLICTING / DIRTY | 7 pass / 0 fail | **CONFLICTING** | +296/-2 f=2. Android file-manager follow-ups deleted as patch-equivalent (`fix/android-file-manager-review-followups` in manifest) — may already be in main in part. | Diff vs main `app/`; if equivalent, close as SUPERSEDED, else rebase. |
| [#122](https://github.com/niknight1403/Agentforge2/pull/122) | ci(media): require real FFmpeg acceptance coverage | OPEN (draft) | CONFLICTING / DIRTY | 12 pass / 0 fail | **CONFLICTING** | +414/-31 f=11, branch `autonomous/10-sprints-media-acceptance`. No merged media-acceptance PR in #253–#262. | Rebase on main, rerun media CI, then merge or park. |
| [#121](https://github.com/niknight1403/Agentforge2/pull/121) | Add privacy-safe Villa audit diagnostics | OPEN (draft) | MERGEABLE / CLEAN | 6 pass / 0 fail | **SUPERSEDED** | Merged #258 is literally “Port privacy-safe Villa audit diagnostics” (`git log`). +219/-15 f=6 predates port. | Close as superseded by #258. |
| [#120](https://github.com/niknight1403/Agentforge2/pull/120) | Fail closed on Android production APK signing | OPEN (draft) | CONFLICTING / DIRTY | 7 pass / 0 fail | **CONFLICTING** | +279/-21 f=7. Partial overlap with merged #243 (Verify Android APK builds/release certs) but fail-closed gate not proven in main. | Diff vs #243/main signing code; rebase if unique, else close. |
| [#119](https://github.com/niknight1403/Agentforge2/pull/119) | ops: report safe villa audit failure stages | OPEN | CONFLICTING / DIRTY | 7 pass / 0 fail | **SUPERSEDED** | Merged #253 “Port safe audit failure diagnostics from #119” + #261 “Document sprint ledger state semantics from PR 119”. | Close as superseded by #253/#261. |
| [#102](https://github.com/niknight1403/Agentforge2/pull/102) | Add stack-aware Rust sandbox for NexusSphere verification | OPEN | CONFLICTING / DIRTY | 8 pass / 0 fail | **SUPERSEDED** | Merged #254 “Port optional Rust sandbox image selection from #102” + #257 (Rust sandbox acceptance) + #259 (separate sandbox images). | Close as superseded by #254/#257/#259. |
| [#100](https://github.com/niknight1403/Agentforge2/pull/100) | QA: AnfragePilot-Produktionscode und Stripe-Webhooks nachweisen | OPEN | MERGEABLE / UNSTABLE | 6 pass / 1 fail | **MERGE-READY** | QA evidence only, +72/-0 f=1. 1 fail in AnfragePilot suite (likely pre-existing). | Verify fail on main, then merge. |
| [#98](https://github.com/niknight1403/Agentforge2/pull/98) | Add stack-aware Rust sandbox for NexusSphere verification (duplicate of #102) | OPEN | CONFLICTING / DIRTY | 6 pass / 2 fail | **SUPERSEDED** | Same title/branch family as #102 (`fix/stack-aware-project-sandbox` vs `-v2`); superseded by #254/#257/#259. | Close as superseded/duplicate of #102. |
| [#96](https://github.com/niknight1403/Agentforge2/pull/96) | QA: Live-Verkaufbarkeit der AnfragePilot-Tarife nachweisen | OPEN | MERGEABLE / UNSTABLE | 6 pass / 2 fail | **MERGE-READY** | Trivial +1/-1 f=1 QA note. 2 fails in AnfragePilot checks, unrelated to a 1-line diff. | Verify fails on main, then merge (or close as stale QA note). |
| [#30](https://github.com/niknight1403/Agentforge2/pull/30) | Improve Free Route Hunter scheduler and catalog discovery | OPEN (draft) | CONFLICTING / DIRTY | 5 pass / 1 fail | **SUPERSEDED** | Free-route line merged: #235 (harden catalog discovery), #237 (credential readiness), #260 (prevent false retirement). Manifest: `pr219_closed: superseded by #260/mainline`. +21/-5 f=3 from 2026-10-28. | Close as superseded by #235/#260/mainline. |
| [#25](https://github.com/niknight1403/Agentforge2/pull/25) | Add typed Redis Streams event bus foundation | OPEN (draft) | MERGEABLE / UNSTABLE | 5 pass / 2 fail | **DRAFT** | +120/-0 f=2, `feature/redis-streams-mesh-20261028`. No merged Redis-Streams PR found; 2 fails need main comparison. | Undraft only after rebase + check-fail triage; otherwise park. |
| [#24](https://github.com/niknight1403/Agentforge2/pull/24) | Cerebras credit-only routing guard (zero paid spend) | OPEN (draft) | MERGEABLE / UNSTABLE | 5 pass / 1 fail | **DRAFT** | +22/-0 f=3, small guard. Overlaps merged provider-hardening #246/#251 in spirit, not proven equivalent. | Diff vs #246 policy; undraft+rebase if unique, else close. |
| [#19](https://github.com/niknight1403/Agentforge2/pull/19) | feat: APEX Ultra autonomous agent suite | OPEN | CONFLICTING / DIRTY | 0 pass / 1 fail / 1 pending | **CONFLICTING** | +71/-4 f=4 from 2026-10-22, stale pending check, no passing rollup. No merged equivalent. | Park: rebase + rerun CI from scratch, or close as stale. Do not merge as-is. |
| [#18](https://github.com/niknight1403/Agentforge2/pull/18) | feat: LLM-Routen-Generator-Agent für konfigurierte Server | OPEN | MERGEABLE / UNSTABLE | 0 pass / 1 fail / 1 pending | **MERGE-READY** | +60/-0 f=2, mergeable. Checks stale (2026-10) — reflects age, not necessarily current main. Additive agent vs #242 catalog. | Rerun checks on current main; merge if green, else reclassify CONFLICTING. |
| [#17](https://github.com/niknight1403/Agentforge2/pull/17) | feat(llm): Oracle-, Hetzner- und Offline-Fallback-Routen | OPEN | CONFLICTING / DIRTY | 0 pass / 1 fail / 1 pending | **CONFLICTING** | +36/-2 f=2 from 2026-10-22; conflicts with current LLM cascade (merged #246/#251 paid-fallback hardening). | Rebase against current cascade; likely close if routes already covered. |
| [#16](https://github.com/niknight1403/Agentforge2/pull/16) | fix(llm): keyless Cloud-Routen sperren, lokalen Ollama-Fallback sichern | OPEN | MERGEABLE / UNSTABLE | 0 pass / 1 fail / 1 pending | **MERGE-READY** | Tiny +5/-2 f=2, mergeable. Stale 2026-10 checks. Small safety fix, plausibly still unique vs #246. | Rerun checks; merge if green. |
| [#14](https://github.com/niknight1403/Agentforge2/pull/14) | Supreme Autonomy Core: local-first routing + production quality gate | OPEN | CONFLICTING / DIRTY | 0 pass / 1 fail / 1 pending | **CONFLICTING** | +99/-19 f=9 from 2026-10-22. Overlaps current local-first/Ollama + quality-gate mainline (#167 self-hosted stack, #246). | Park/close candidate: diff vs #167+#246; close if covered, else full rebase. |

## Recommended action order (no merges/closes done by this triage)

1. **Close SUPERSEDED (5):** #121, #119, #102, #98, #30 — with links to
   #258/#253/#254/#260. Frees the queue immediately.
2. **Merge MERGE-READY (6):** #247, #240 (Dependabot, after main-fail check),
   #100, #96, #18, #16 (rerun stale checks).
3. **Undraft DRAFT (5):** #185, #183, #176 are clean — undraft+merge now.
   #25, #24 need check-fail triage first.
4. **Resolve CONFLICTING (10):** start with duplicate pair #179/#177 (keep one),
   then #226 vs #237, #181 vs #242/#244/#246/#251, #133 vs main, #120 vs #243,
   #122 (unique media CI), #14/#17/#19 (2026-10, likely stale — close if
   mainline covers them).

## Gaps / caveats

- Check counts are from the `gh pr list` snapshot rollup; PRs with
  `checks_pending=1` (#14, #16, #17, #18, #19, #247) have stale 2026-10
  runs — rerun before any merge decision.
- Supersession for #30, #133, #14, #17, #24, #181 is by functional overlap
  (merged titles + manifest notes), not patch-equivalence proof; a
  `git diff main...branch` per PR is still required before closing those
  as SUPERSEDED. The 5 SUPERSEDED above rest on explicit “Port … from #N”
  merged titles, which is stronger evidence.
- #167 is merged at HEAD (`afbae224`); #169 did not appear in open or in
  the top-30 merged list — treat as closed/merged, not open.


| [#226](https://github.com/niknight1403/Agentforge2/pull/226) | Mission Console: GitHub Secrets für kostenlose Routen prüfen | OPEN (draft) | CONFLICTING / DIRTY | 0 / 0 / 0 (no checks) | **CONFLICTING** | `codex/mission-console-free-secret-routes`, +284/-18 f=9, no check rollup. Overlaps #237 (merged: read-only free-route credential readiness). | Rebase on main, diff vs #237, then decide keep/close. |
| [#185](https://github.com/niknight1403/Agentforge2/pull/185) | docs: propose scoped rootless MCP credential channel RFC | OPEN (draft) | MERGEABLE / CLEAN | 3 pass / 0 fail | **DRAFT** | Docs-only, +209/-0 f=1, clean. Aligns with merged #241 (rootless Podman MCP lifecycle). RFC not yet in main. | Undraft + merge (low risk). |
| [#183](https://github.com/niknight1403/Agentforge2/pull/183) | fix(hub-watch): report real agent and task activity | OPEN (draft) | MERGEABLE / CLEAN | 9 pass / 0 fail | **DRAFT** | +136/-53 f=3, clean, all checks pass. Branch `fix/hub-watch-real-activity-20261121` still in inventory. | Undraft + merge (near merge-ready). |
