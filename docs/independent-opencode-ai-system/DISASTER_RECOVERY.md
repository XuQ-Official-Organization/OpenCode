# Disaster Recovery (canonical entry point)

Status: TESTED (core). Substantive doc: [`RECOVERY_AND_BACKUP.md`](RECOVERY_AND_BACKUP.md).
Implementation: Ed25519-signed checkpoints (`src/checkpoints.mjs` — Phase 0
fixed the genesis `seq_head` INTEGER-affinity bug via migration 0007),
backup/restore with independent deletion-ledger replay before serving
(ledger unavailable ⇒ restricted read-only), kill-recovery tests in the
suite. Honest limits: hash chain is tamper-evident between checkpoints, not
immutable after purge; `backups_expired`/`verified` are never claimed
locally. Restore drills against real long-run backups remain UNVERIFIED.
