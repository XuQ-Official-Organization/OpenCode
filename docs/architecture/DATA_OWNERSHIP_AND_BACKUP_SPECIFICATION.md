# Data Ownership and Backup Specification

**Document:** `docs/architecture/DATA_OWNERSHIP_AND_BACKUP_SPECIFICATION.md` (Supporting Document 12)
**Date:** 2026-12-15 · **Branch:** `docs/final-multi-provider-architecture` (PR #5 draft)
**Status:** Design completed · Procedures specified, NOT RUN (suites DT-* / BK-*)
**Runtime facts used** (official troubleshooting, checked 2026-12-15): DB at `~/.local/share/opencode/opencode.db` (`OPENCODE_DB` override); service registration `~/.local/state/opencode/service.json`; private config `~/.config/opencode/service.json`; logs `~/.local/share/opencode/log/opencode.log`. Containerised deployments must persist data + config + state dirs (Compatibility Matrix §4).

---

## 1. Definitive data ownership matrix

| Data class | Authoritative owner | Storage / location | Replication | Backup method | Encryption | Retention | Restore procedure | Failover behaviour | Data-loss risk |
|---|---|---|---|---|---|---|---|---|---|
| OpenCode session DB (`opencode.db`) | The single promoted writer node (epoch current) | Node-local SQLite | **None live** — consistent snapshots only | Nightly + pre-change snapshot (SQLite backup/`VACUUM INTO`), SHA-256 manifest | Client-side encrypted before upload (age/XChaCha20-class) | ≤ free-tier capacity (R2 allowance); lifecycle expiry | Decrypt → integrity-check (incl. `PRAGMA integrity_check`) → place in clean data dir → boot pinned server → smoke | Restored on standby under new epoch; old divergences quarantined | ≤ snapshot interval (target RPO ≤24 h, unmeasured) |
| Configuration (incl. private `service.json`) | Writer node; versioned templates in git (secrets excluded) | Node-local config dir + state dir | Via snapshot + git templates | Included in snapshot (secret fields stripped) | Same as snapshots for any secret-adjacent residue; real secrets re-injected from secret store at restore | Same as snapshots | Restore files → inject secrets → `service status` verify | Standby receives via snapshot/template | Low (reconstructible) |
| Workspace repositories | Task-executing node (per task) | Node-local clone/worktree | Git remote is upstream of record for committed work | Committed work: GitHub. Uncommitted: checkpoint artifacts to R2 | Checkpoint artifacts encrypted | Checkpoints: task retention window | Re-clone at recorded commit + apply checkpoint | New worker re-claims; resumes from checkpoint or restarts idempotently | ≤ since-last-checkpoint progress |
| Git worktrees | Executing node | Node-local `git worktree` dirs | None (Scratch) | Via workspace checkpoint only | As above | Task lifetime | Recreate from repo+commit+checkpoint | Crashed worker's worktree quarantined, never auto-merged | In-progress uncheckpointed work |
| Task ledger | Coordinator (D1 primary; Ledger Spec) | Remote relational DB | Provider durability; alternative-DB migration is a human registry decision | Provider export on cadence (decision at G1: D1 export/Time-Travel-class tooling — verify tooling limits at build) | In-provider at rest; exports encrypted | Audit-retention ≥ task retention | Point coordinator at restored DB; epoch row is fencing root — restore must preserve monotonicity (never roll epoch backwards silently; if restored epoch < witnessed max, halt + human) | All nodes re-read epoch; stale writers fenced (Fencing Spec) | Provider-bounded; design treats ledger loss as F13 entry condition |
| Approval records | Ledger (`approvals` + audit) | Same DB | Same as ledger | Same as ledger | As ledger | Matches audit retention | As ledger | Approvals survive node failover; effects re-validated against repo state before re-execution | Low |
| Audit records | Ledger append-only `audit_log` | Same DB | Same as ledger | Same as ledger + periodic encrypted export to R2 | Export encrypted | Longest retention class | As ledger | Continuity of accountability across epochs | Low |
| Credentials | Broker + secret store (central) | Secret store (values); nodes hold references + short-lived tokens only | None (re-minted) | **Never backed up with data**; recovery = re-issue from central store by user | n/a (injection at runtime) | Token TTLs short; App key rotation per policy | Re-inject on rebuilt node; revoke all old-node credentials first | Old node's credentials revoked at promotion (Fencing L4) | Lockout risk only (mitigated by runbook) |
| Backups (snapshot objects) | Backup agent on writer | R2 primary; B2 ≤10 GB second copy iff eligible (Doc 5/8); local copy for transfer | Two independent destinations by design | n/a (they are the backup) | Client-side, key held by user/secret store, never co-located | Lifecycle-capped to free allowances | Restore-test cadence (weekly automated + pre-promotion) proves decrypt+boot | Promotion requires `restore_verified=1` generation | Bounded by last externally-held verified snapshot |

**Invariants:** (1) The ledger never owns session history. (2) GitHub is never the only backup for runtime state. (3) No actively-written SQLite lives on object storage or shared filesystems. (4) Secrets are never inside snapshots.

## 2. Backup pipeline (normative sequence)

1. Quiesce-consistent capture: SQLite online-backup API (or `VACUUM INTO`) → snapshot DB file; tar workspace checkpoints; export config with secret fields stripped.
2. Manifest: SHA-256 per artifact + fencing epoch + writer id + server version + timestamps (metadata only, no secrets).
3. Encrypt artifacts client-side (key from secret store; never written to R2/B2/repo).
4. Upload to R2 (+B2 iff eligible); register row in ledger `snapshots` with `restore_verified=0`.
5. Restore-test (weekly automated, Actions or node-local isolated job): decrypt in sandbox, integrity-check, boot pinned server build against restored dirs, read back a session marker ⇒ set `restore_verified=1` (new ledger row/audit), else incident F12.
6. Retention sweep: lifecycle rules + ledger `superseded_at`; quota alerts at 80%.

## 3. Restore & promotion data rules

Promotion consumes only `restore_verified=1` snapshots of the correct lineage (Fencing Spec L5). Restores happen onto clean directories on the target node (never over a live diverged DB). Post-restore diffs (sessions/tasks) follow Doc 4 §5 reconciliation. **RPO ≤24 h and RTO <1 h remain TARGETS until DT/BK drills measure them.**

## 4. Acceptance tests (specified, NOT RUN)

DT-01 Snapshot consistency under load (no torn DB). DT-02 Integrity-check passes on every BK restore-test. DT-03 Secret-strip audit of snapshot payload (zero secret values). DT-04 Epoch-monotonicity guard on ledger restore (rollback attempt halted). DT-05 Workspace checkpoint resume after worker kill. BK-01 Full pipeline R2 round-trip. BK-02 B2 second-copy round-trip (iff eligible). BK-03 Corrupt-object detection (bit-flip ⇒ manifest mismatch ⇒ quarantined). BK-04 Retention/lifecycle respects free allowance (no billable drift). BK-05 Key-loss tabletop (documented irrecoverability acknowledged + key-custody procedure evidenced).

*Implementation and deployment have NOT started.*
