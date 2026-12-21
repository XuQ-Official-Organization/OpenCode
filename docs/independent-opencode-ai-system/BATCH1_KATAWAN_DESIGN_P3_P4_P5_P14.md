# Batch 1 Katawan Design — P5 → P4 → P3 → P14 (Track D, 2026-12-21)

Status: **DESIGN ONLY.** Owner decision: all four planes, deep-dived in
dependency order **P5 → P4 → P3 → P14** ("Lahat"). Source of gap statuses:
`MASTER_PLAN_V4_REVIEW_AND_ROADMAP.md` §2 (plane table) and §5 (Batch 1/2
sizing). Nothing here is marked done by code-existence; each plane lists
today's tested mechanism, the design delta, acceptance tests, and its gate.
Merge/push remains **owner-gated** throughout.

## Order rationale
P5 (environment fingerprints) is the foundation — P4's re-verify and P14's
enforcement both need to know *what environment a run happened in*. P4
(merge orchestration) defines the terminal lifecycle states P3 must model.
P3 (lifecycle) then extends the state machine coherently. P14 (sandbox
depth) hardens the runners that P3/P4 rely on for verification.

---

## P5 — Environment parity manifests (small)

**Today (PARTIAL, tested):** OA-9 live runners (`src/v1-live-runners.mjs`)
already run each command in a fresh temp workdir with an allowlisted env
(PATH/LANG/NODE_ENV + HOME=workdir), hard timeout, argv-only spawn (no
shell), path-escape refusal on patches, and secret-scanned, truncated output.

**Design delta:**
1. **Run manifest** recorded per execution: node version, platform/arch,
   allowlisted env **keys** (values excluded — secrets never enter the
   manifest), command argv (hashed), workdir template id, lockfile hash when
   present, runner version. Stored with the run record; included in the
   evidence pack.
2. **Fingerprint:** deterministic hash over the manifest → one comparable
   string per run ("env-fingerprint"), so drift is visible at a glance.
3. **Drift detection:** report compares fingerprint vs the suite's pinned
   baseline; drift = explicit warning in the report, never silent.
4. **Phasing:** record-only → warn-on-drift → enforce-pin (enforce is an
   owner gate; record/warn are safe to ship).

**Acceptance tests:** manifest builder is deterministic (same inputs → same
fingerprint); secret-valued env keys never appear (values) in output;
allowlist change flips the fingerprint; drift warning fires on a simulated
env change. **Gate:** none for record/warn; owner gate for enforce.

## P4 — Merge orchestration (large; design review + owner-gated rules)

**Today (GAP, mostly):** per-task leases + fencing epochs
(`src/v1-runtime.mjs`: claim/lease/renew/fencing) prevent concurrent
claim/execution — that is the *only* concurrency mechanism. No merge queue,
no branch ownership, no rebase+re-verify.

**Design delta:**
1. **Merge queue** (append-only rows): `task_id, branch, base_sha, head_sha,
   state (QUEUED_FOR_MERGE → REBASING → VERIFYING → READY → MERGED /
   ABORTED), fencing_epoch, evidence_refs`. The queue is IOAIS-owned state;
   the actual git mutation is performed through a narrow executor interface
   (katawan/OpenCode side) — IOAIS never pushes on its own authority.
2. **Serialization:** a single merger lease (same lease+fencing pattern as
   task claiming) — exactly one merge in flight; a stale merger loses its
   fencing epoch and its commit is refused.
3. **Branch ownership:** one worker branch per task: `ioais/<task_id>`;
   ownership recorded at claim time; another worker touching it is a
   contract violation, surfaced in audit.
4. **Flow:** task verified → QUEUED_FOR_MERGE → rebase head onto current
   base → conflict gate (file-overlap + patch applicability; semantic
   conflicts beyond text = escalate, never auto-resolve) → **re-verify**:
   target tests on the rebased tree inside the OA-9 sandbox with a P5
   manifest → READY → merge **only** under approved policy
   (`src/v1-approvals.mjs` gate; push/merge owner-gated by default) →
   MERGED → FINALIZING (P3 cleanup).
5. **Rollback:** any gate failure → ABORTED with reason, branch retained
   for forensics, task returns to BLOCKED with a named blocker. No partial
   merges: the merge itself is a single fast-forwardable step or nothing.

**Acceptance tests:** two tasks claiming one branch → second refused;
stale-epoch merger commit refused; rebase conflict → ABORTED + evidence;
re-verify failure blocks READY; happy path MERGED with full audit chain.
**Gates:** design review first; merge/push policy is owner-gated (unchanged).

## P3 — Full lifecycle extension (medium; design review first)

**Today (PARTIAL):** `src/state-machine.mjs` states —
PROPOSED, QUEUED, BLOCKED, ASSIGNED, RUNNING, RETRYING,
AWAITING_VERIFICATION, COMPLETED, FAILED, ESCALATED, CANCELLED — with legal
edges tested. Sessions/workflow DAG live in `v1-sessions` /
`v1-workflow-builder`; `recover()` sweeps expired leases.

**Design delta:**
1. **New states** (v4 lifecycle, mapped onto today's machine):
   - `SCOPING` and `PLANNING` and `CRITIC` between PROPOSED and QUEUED
     (critic = independent review of plan/scope before spend).
   - `QUEUED_FOR_MERGE`, `MERGED`, `FINALIZING` after verification
     (driven by P4 above; COMPLETED becomes the post-FINALIZING terminal,
     preserving today's terminal semantics for evidence compatibility).
2. **Contract versioning (supplement #6):** each task row records
   `lifecycle_version`; old evidence stays verifiable under the version it
   was produced in. New edges are additive; no existing edge is removed.
3. **Worktree-per-task:** task → dedicated workdir under the runners'
   baseDir (pattern already proven by v1-live-runners); path recorded on
   the task at ASSIGNED; retained on FAILED/ESCALATED for forensics,
   removed at FINALIZING on success; TTL sweep for orphans ties into the
   existing `recover()` lease-expiry sweep.
4. **Cross-repo:** `enqueueTask` already carries `projectId`/`workspaceId`
   — design adds a minimal repo registry (id → path) so a workflow can span
   repos; placement on external cloud remains owner-gated.

**Acceptance tests:** legal-edge table updated + unit-tested (illegal edges
refused, incl. MERGED before READY, FINALIZING skipping cleanup);
lifecycle_version recorded; worktree retained-on-failure / removed-on-
success; orphan sweep test. **Gate:** design review before code.

## P14 — Sandbox depth (medium)

**Today (PARTIAL, tested):** per-run workdir, argv allowlist (no shell),
env allowlist, timeout with kill, path-escape refusal, secret-scanned
output, fail-closed defaults. **Not enforced:** CPU/RAM/disk limits,
per-run network restriction, full process isolation, escape detection.
(v4's own warning applies: worktree ≠ sandbox.)

**Design delta — honesty matrix per control** (enforced / detected-only /
unavailable-fallback, stated at runtime, never silent downgrade):
1. **Resource limits:** CPU/RAM via cgroup scope where available
   (`systemd-run --scope -p CPUQuota=… -p MemoryMax=…`), else
   `setrlimit` wrapper; disk via tmpfs size cap on the workdir mount, else
   a watcher that kills on quota exceed (detected-only, labelled as such).
2. **Network restriction:** `unshare -n` (fresh net namespace) when the VM
   permits; probe at startup — if unavailable, fall back to env-proxy deny
   + run record flagged `network: unrestricted-fallback`. Egress-sensitive
   tasks refuse to run under fallback (fail-closed option per task class).
3. **Process isolation:** `setsid` + process-group kill on timeout (today's
   spawnSync kill can orphan grandchildren — this closes that hole).
4. **Escape detection (post-run):** scan workdir for symlinks pointing
   outside, setuid/setgid binaries, and device files; any hit fails the run
   and quarantines evidence for review (patterns reuse
   `v1-injection-arena`).

**Acceptance tests:** CPU hog killed at quota (wall-clock bounded);
memory bomb OOM-killed, not host-killing; network probe from inside run
fails under `unshare -n`; grandchild process dies with parent on timeout;
planted symlink escape detected and run failed. **Gate:** enforcement
strictness per task class (fail-closed vs degrade-with-flag) is an owner
decision recorded in the design review.

---

## Batch sequencing & gates

| Step | Plane | Size | Gate before code |
|---|---|---|---|
| 1 | P5 manifests | small | none (record/warn) |
| 2 | P4 merge orchestration | large | design review + owner merge/push policy |
| 3 | P3 lifecycle | medium | design review |
| 4 | P14 sandbox depth | medium | owner strictness decision |

Exit criteria for the batch: P5 fingerprints in every run's evidence; P4
queue proven in sandbox merges (no autonomous push); P3 new states live
with versioned evidence; P14 honesty matrix enforced/detected per control
with tests. P19 deployment and autonomous scheduling stay gated, unchanged.
