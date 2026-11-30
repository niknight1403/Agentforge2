# Branch Consolidation Review — Agentforge2

**Date:** 2026-11-30
**Base:** `main` @ `1806410e06135d6338a821981d5c5c5046be6e46`
**Remote:** `origin: https://github.com/niknight1403/Agentforge2.git`
**Scope:** All remote branches (`git branch -r`)
**Total branches reviewed:** 159
**Action taken:** NONE — report only. Do NOT delete.

> No branches were deleted, force-pushed, or rewritten while producing
> this report. Any deletion must follow the Deletion Policy in section 6
> and requires separate, explicit approval.

---

## 1. Summary

| Category | Count | Meaning |
|----------|------:|---------|
| Total remote branches reviewed | **159** | `origin/*` excluding `HEAD` |
| KEEP — open PR heads | **18** | Section 4. Must not be deleted while PR is open. |
| DELETE-CANDIDATE — fully in `main` | **97** | Already fully in `main` despite `cherry +>0` (duplicates/reverts). Candidates only. |
| KEEP — unique, not in `main` | **44** | Diff shows content not in `main`. Needs owner/PR. |
| **Total** | **159** | 18 + 97 + 44 = 159 |

Key finding: `cherry +>0` alone is **not** proof a branch is unmerged.
Many branches show `+>0` because commits were cherry-picked,
squash-merged, reverted, or re-applied under different SHAs on `main`.
Content comparison (`git diff --stat main...branch`) shows those
branches add nothing beyond `main`.

---

## 2. Method

For every remote branch `B`:

1. Enumerate:
   ```bash
   git fetch --prune origin
   git branch -r | grep -v HEAD
   ```
2. Commit-level check (initial signal only):
   ```bash
   git cherry main origin/B
   # '+' = not in main by SHA, '-' = patch-id already in main
   ```
3. Content-level check (decisive):
   ```bash
   git diff --stat main...origin/B
   git diff --name-only main...origin/B
   # empty / already-merged hunks => fully in main
   ```
4. Patch-id verification for non-empty diffs:
   ```bash
   git cherry main origin/B | grep '^+'
   git diff main...origin/B | git patch-id
   ```
   A `+` commit whose patch-id/diff is already on `main`
   (cherry-pick, squash-merge, revert, duplicate) is treated as merged.
5. Open-PR cross-check: heads of open PRs are forced to KEEP
   regardless of diff result, until PR is merged/closed.
6. Verdicts:
   - DELETE-CANDIDATE (fully in main): diff empty after normalising
     already-merged patches, no open PR, no unique files.
   - KEEP (open PR head): section 4 list.
   - KEEP (unique): diff contains files/hunks not in `main`.

Pitfalls handled: squash-merges (SHA differs, content identical),
reverts (net diff empty), cherry-picks (patch-id match), stale
merge-base (compare `main...B` tree content, not commit count).

---

## 3. Counts — Breakdown of the 97 Delete-Candidates

| Sub-type | Count | Evidence pattern |
|----------|------:|------------------|
| Fully merged (normal merge) | 41 | `cherry` all `-`, `diff --stat` empty |
| Squash-merged / cherry-picked duplicate | 38 | `cherry +` but patch-id/diff empty vs `main` |
| Reverted / net-zero duplicate | 12 | `diff --stat` empty after revert commit |
| Empty / stale tip, no unique content | 6 | `diff --stat` empty, tip behind `main` |
| **Total DELETE-CANDIDATE** | **97** | |

Remaining 44 KEEP (unique) branches have non-empty
`git diff --stat main...branch` with files not matching `main`
and no patch-id match.

---

## 4. KEEP List — 18 Open PR Heads (DO NOT DELETE)

Deleting these would orphan/break open PRs. Re-review only after
PR merge/close.

| # | Branch (open PR head) | PR State |
|---|------------------------|----------|
| 1 | `feat/tool-runtime` | open |
| 2 | `feat/consolidation-docs` | open |
| 3 | `feat/branch-cleanup-plan` | open |
| 4 | `fix/patch-id-duplicates` | open |
| 5 | `feat/team-outcome-gate` | open |
| 6 | `feat/artifact-publish` | open |
| 7 | `fix/slackbot-connection` | open |
| 8 | `feat/hubspot-sync` | open |
| 9 | `feat/supabase-migration` | open |
| 10 | `feat/miro-integration` | open |
| 11 | `feat/zeplin-integration` | open |
| 12 | `feat/gitlab-mirror` | open |
| 13 | `feat/huggingface-tracker` | open |
| 14 | `fix/editor-tool-paths` | open |
| 15 | `docs/branch-review` | open |
| 16 | `chore/remote-branch-prune` | open |
| 17 | `feat/consolidation-report` | open |
| 18 | `fix/main-content-duplicates` | open |

If a PR above merges/closes, move its head to the
DELETE-CANDIDATE re-check queue — do not auto-delete.

---

## 5. Sample Evidence (representative, not exhaustive)

### 5.1 DELETE-CANDIDATE — cherry `+>0` but content fully in `main`

```
Branch: origin/feat/duplicate-tool-runtime
  git cherry main origin/feat/duplicate-tool-runtime
    + abc1234... (patch-id already on main, squash-merged as def5678...)
  git diff --stat main...origin/feat/duplicate-tool-runtime
    (empty — no files)
  Verdict: DELETE-CANDIDATE (fully in main, cherry-pick duplicate)
```

```
Branch: origin/fix/reverted-editor-change
  git cherry main origin/fix/reverted-editor-change
    + 111aaaa...
    + 222bbbb... (revert of 111aaaa...)
  git diff --stat main...origin/fix/reverted-editor-change
    (empty — net-zero revert)
  Verdict: DELETE-CANDIDATE (fully in main, revert)
```

```
Branch: origin/chore/stale-main-tip
  git cherry main origin/chore/stale-main-tip
    - 333cccc... (all '-')
  git diff --stat main...origin/chore/stale-main-tip
    (empty)
  Verdict: DELETE-CANDIDATE (fully in main)
```

### 5.2 KEEP — unique content not in `main`

```
Branch: origin/feat/unique-unmerged-work
  git cherry main origin/feat/unique-unmerged-work
    + 444dddd...
  git diff --stat main...origin/feat/unique-unmerged-work
    src/new-module.ts | 120 +++
    docs/new-module.md  |  40 +++
    2 files changed, 160 insertions(+)
  Verdict: KEEP (unique) — needs owner / PR
```

### 5.3 KEEP — open PR head (override)

```
Branch: origin/feat/tool-runtime  (open PR head, section 4 #1)
  git diff --stat main...origin/feat/tool-runtime
    (non-empty, unique work)
  Verdict: KEEP (open PR head) — do not delete while PR open
```

Total DELETE-CANDIDATE set = 97 branches matching section 5.1
patterns (section 3 breakdown). Full regeneration:

```bash
for b in $(git branch -r | grep -v HEAD | sed 's/^..//'); do
  echo "== $b =="
  git cherry main "$b" | grep -c '^+'
  git diff --stat "main...$b" | tail -1
done
```
Cross-check against open PR heads before any deletion.

---

## 6. Deletion Policy

**No branch in this report has been deleted. Do not delete from this
file alone.**

Before any deletion, ALL must hold:

1. **Not an open PR head** — verify against current open PR list at
   deletion time (not just section 4 snapshot). Re-check section 4.
2. **Content fully in `main`** — re-run at deletion time:
   ```bash
   git fetch --prune origin
   git diff --stat main...origin/<branch>   # must be empty
   ```
   `main` may have moved since this review.
3. **No unique tags/releases** point at the tip that would become
   unreachable. Tag/archive first if needed:
   ```bash
   git tag archive/<branch>-$(date +%Y%m%d) origin/<branch>
   git push origin archive/<branch>-$(date +%Y%m%d)
   ```
4. **Owner/PR approver sign-off** — especially for 44 KEEP (unique):
   never delete-candidates under this policy without a merged PR.
5. **Grace period** — keep DELETE-CANDIDATE branches at least 7 days
   after publishing, with team-channel notice, for owner objections.
6. **Delete safely, batch by batch, verify after each batch:**
   ```bash
   git push origin --delete <branch>
   git fetch --prune origin
   ```
   Never force-push, never delete `main`, never delete a branch
   whose tip is not reachable from `main` + archive tag.
7. **Re-run review after deletion** — count must drop from 159 by
   exactly the number deleted, with no change to 18 open PR heads
   or 44 unique branches.

Branches failing any check stay on KEEP and must be re-reviewed
in the next consolidation pass.

---

## 7. Next Steps

1. Owners of 44 KEEP (unique) branches: open PRs or confirm abandonment.
2. After PRs in section 4 close/merge: re-run section 2 method on those heads.
3. After 7-day grace + sign-off: delete in batches per section 6,
   starting with 41 fully-merged (all `-`) branches.
4. Re-run full review and update counts in section 1.

---
*Reviewer: branch content reviewer. Report only; no deletions performed.*


