# RECOVERY_AND_HANDOFF.md — Session 1

## Purpose
Recover after OpenCode/process/environment restart, identify the latest execution state, resume without repeating completed work, detect conflicting/stale records, and continue after a server/process restart.

## Source of truth
Repository + persistent records (CONTINUITY.md, EXECUTION_LOG.md, IMPLEMENTATION_CHECKLIST.md, BLOCKERS_AND_OWNER_ACTIONS.md, VERIFICATION_MATRIX.md, this file, docs/SESSION_1_EXECUTION_LOG.md for full dated history). ChatGPT/UI availability is irrelevant to recovery.

## Recovery procedure (after any restart/interruption)
1. Read CONTINUITY.md (identity, HEAD, active task, auth boundaries, next actions) and the tail of EXECUTION_LOG.md.
2. `git status --short` and `git rev-parse HEAD` / `git rev-parse origin/feat/remote-coordinator` — reconcile local vs remote; confirm working-tree state (committed vs uncommitted).
3. Verify PR #6 state/head/base and CI on the exact HEAD (read-only).
4. Read the latest execution-log entries; identify incomplete/interrupted tasks and any partially completed operation.
5. Reconcile actual repo state with records: never assume a task completed because a prior process reported it running; never overwrite newer verified work with stale info.
6. Distinguish committed work (in HEAD) from uncommitted local work (must be re-verified, not assumed). Uncommitted ISSUE A work (peer-node-server fix + tests + records) is local-only until committed/pushed with owner approval.
7. Resume from the last verified safe checkpoint: verified HEAD `849421a` (CI 6/6, clean tree at that commit). Re-run the focused tests for any uncommitted change before trusting it.

## Detecting conflicting/stale records
- Compare HEAD (local/remote) and commit ancestry with the records' stated HEAD; if they differ, trust the actual git state and update records.
- If two records disagree on status/HEAD, the newer verification (with exact SHA/command/output) wins; note the discrepancy in EXECUTION_LOG.md.
- If a commit/push was reported but git shows it absent (or vice versa), re-run the verification rather than assuming.

## Continuing after a server/process restart
- Re-run: baseline revalidation → focused tests for uncommitted changes (peer-node-server, Phase 4.1/4.2/4.3 test files) → full suite → CI (if a new HEAD was pushed) → update records → continue the next safe authorized task.
- Do NOT repeat completed work without a technical reason (e.g., a fix that was verified but the environment changed). If a previously passing test now fails, re-run it to distinguish flake/real-regression before acting.

## Known uncommitted-state warning
As of this record, there are LOCAL UNCOMMITTED changes (ISSUE A fix + regression tests + security-review.test.mjs + reliability.test.mjs + Phase 4.1/4.2/4.3 test files + CI workflow change + the six record files + two security/release docs) that are NOT committed/pushed. After a restart, these must be re-verified (git status shows them; re-run the peer-node-server file, full suite, and Phase 4.x test files). They do not exist on the remote until a commit+push is approved and executed.

## Handoff to a new session/agent
Start by reading CONTINUITY.md → EXECUTION_LOG.md (tail) → this file → IMPLEMENTATION_CHECKLIST.md → VERIFICATION_MATRIX.md → BLOCKERS_AND_OWNER_ACTIONS.md. Then run the recovery procedure steps 2–7. Carry forward: authorization boundaries (no commit/push/merge/deploy/staging/production/Cloudflare/paid without explicit operation-specific approval), the protected resources list, and the active task (ISSUE A fix uncommitted, pending owner approval to commit/push).