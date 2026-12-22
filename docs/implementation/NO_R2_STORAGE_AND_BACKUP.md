# No-R2 Storage and Backup Architecture

Status: ACTIVE DESIGN (implemented locally, L2/L3-local evidence only).
Date: 2026-12-16.

## Decision

Cloudflare R2 is **not** an approved dependency of this project. The account
owner cannot enable R2 because Cloudflare requires a payment card even for
the advertised free tier. Therefore:

- R2 must never be a staging or production prerequisite.
- No default configuration assumes an R2 binding (Worker `wrangler.toml`
  carries the R2 binding commented out and marked OPTIONAL/DISABLED).
- `buildDeploymentPlan` does not require an R2 bucket. If a caller supplies
  one explicitly, it is validated (name shape, protected names, environment
  isolation) and emitted only as a `create-r2-bucket-optional` step with
  `optional: true`, disabled by default, outside the required release path.
- The existing R2 SigV4 adapter (`src/adapters/cloudflare-r2.mjs`) is
  preserved for compatibility and signature unit tests only. It is header-
  marked OPTIONAL/DISABLED legacy and must not be activated without a
  separate explicit item-specific approval.

## Required backup design (no external object storage)

The system must keep functioning with **no** external object-storage service:

1. **Encrypted node-local snapshots** — `src/backup.mjs` encrypted
   (AES-256-GCM) backup payloads with integrity verification published
   atomically (temp file + rename). A backup is usable only after
   decrypt + hash verification succeeds; failed restore preserves the
   target byte-identical and leaves no plaintext temp residue.
2. **Independent encrypted copies on separately qualified nodes** — the
   ciphertext payload (never plaintext, never keys) is transferred through
   `backupToPeer` / `restoreFromPeer` in `src/adapters/backup-remote.mjs`.
   The adapter fails closed unless the injected transport declares an
   authenticated channel, is bound to the expected peer ID, and
   `areIndependent` proves disjoint account/region/host/network/storage/
   control-plane domains and upstream dependencies. It verifies HEAD size,
   reads the exact ciphertext back, checks ciphertext SHA-256, decrypts and
   verifies plaintext SHA-256/size before accepting the copy. The receiver
   repeats identity and integrity checks before atomic restore.
   The receiving node re-verifies integrity before accepting the copy into
   its retention set (cross-adapter-instance restore + tamper refusal are
   regression-tested locally).
3. **Integrity manifests** — every backup carries a manifest with SHA-256
   of the ciphertext/plaintext lineage and `restore_verified` is set only
   after a verified restore. Retention (`planRetention`) never prunes the
   newest verified backup.
4. **Retention and corruption detection** — age/count retention is
   fail-safe toward keeping data (invalid policy inputs sanitize to
   keep-more), and any hash mismatch on restore refuses the copy and keeps
   the last good state.
5. **Atomic publication/restore** — same temp+rename discipline on the
   node; restore refuses while a live writer is RUNNING/STARTING or a stop
   is unconfirmed (single-writer invariant).
6. **Session database placement** — the OpenCode session DB is never placed
   in D1 or object storage; D1 remains the transactional coordinator
   ledger only, not a binary object store.

## Disaster recovery outline

- Node loss: promote standby only under the fencing rules (proof the old
  writer is terminated/isolated, epoch CAS, verified snapshot) — otherwise
  `FAIL_CLOSED_NO_PROMOTE`.
- Restore the newest verified node-local snapshot, else the peer-node
  ciphertext copy, on the promoted node; verify before serving.
- If no verified copy exists anywhere, restore from the oldest verified
  copy and record the data-loss window honestly; never fabricate a backup.

## Evidence

- Local: backup/restore/retention/DR-drill tests pass (L2, L3-local for the
  composed local drill).
- Peer adapter: L2 contract + in-memory transport tests, plus the concrete
  HTTP receiver (`src/adapters/peer-node-server.mjs`: `createPeerNodeServer`
  + `createHttpPeerTransport`, CLI `peer-node`) verified over real loopback
  HTTP incl. checkpoint spin-down roundtrip (L3-local transport). No real
  independent peer, mTLS termination, or G2 node has been qualified;
  therefore no deployed remote transfer or disaster-recovery claim is made.
- NOT claimed: real R2 (disabled legacy path only).

## Related code

- `src/backup.mjs` (encrypt/verify/retain), `src/adapters/backup-remote.mjs`
  (`backupToPeer`/`restoreFromPeer` contract plus optional legacy R2 path),
  `src/adapters/backup-peer.mjs` (`createPeerNodeStore` factory: authenticated
  peer objects over an injected transport, fail-closed `authHeader`),
  `src/adapters/peer-node-server.mjs` (HTTP receiver + transport factory),
  `src/deploy-plan.mjs` (no required R2 step),
  `workers/ingress/wrangler.toml` (no default R2 binding).
