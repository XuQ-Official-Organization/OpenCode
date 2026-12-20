# Session 1 — Recovery Replication and Provider Qualification

Status: implementation contract documented; no external provider is yet qualified for durable recovery.

## Recovery adapter contract

The coordinator exports `createPeerRecoverySnapshotAdapter` from
`packages/remote-coordinator/src/adapters/backup-remote.mjs`. It adapts the
authenticated peer-backup transport to the federation snapshot contract.

A snapshot is accepted as durable only when all of the following are true:

1. Source and target provider IDs exactly match the configured local and peer
   node identities.
2. The peer transport is authenticated and the source and destination have
   independently proven failure domains.
3. A provider-specific `verifyDurability` callback returns a proof for the
   target provider with a non-empty volume ID, `persistent: true`,
   `survivedRestart: true`, and a safe-integer `verifiedAt` timestamp.
4. The proof is not from the future and is no older than seven days by default.
5. The encrypted backup is uploaded, then read back byte-for-byte and
   decrypted/checked against the source manifest's SHA-256 and size.
6. The ciphertext is restored into an isolated temporary SQLite database and
   `PRAGMA integrity_check` returns `ok`.

Only then does the adapter emit federation evidence with provider identities,
source epoch, snapshot ID, plaintext SHA-256, encryption, durability,
read-back, and restore verification fields. A provider assertion or
`{ ok: true }` by itself is insufficient evidence.

The adapter removes its local encrypted staging payload and temporary restore
database in a `finally` path. The remote encrypted backup remains available
for recovery.

## Required real-provider durability qualification

A provider is not a recovery peer merely because it offers a volume or reports
a successful write. Before configuring its `verifyDurability` callback:

- identify the actual provider, service, volume, and mount path;
- write a uniquely identified encrypted test object/database to that volume;
- restart or recreate the service using the provider's supported restart path;
- read the exact object back after restart;
- compare its digest with the pre-restart digest;
- record provider ID, volume ID, restart evidence, and UTC verification time;
- repeat after any material change to volume, service, region, or storage
  configuration.

Keep the proof current; the adapter rejects proofs older than seven days.
A failed, unavailable, ambiguous, or stale proof must fail closed.

## Provider-specific limits and current disposition

### Render Free

Render Free is temporary compute, not durable recovery storage. Its filesystem
is ephemeral and must not hold the only copy of the authoritative ledger,
checkpoint, encryption key, or recovery payload. Free services may sleep after
inactivity and wake with latency. Treat the Render Free service as a reusable
temporary OpenCode endpoint / compute candidate only. Do not claim it provides
durable peer backup and do not use it as the target of a successful durability
proof unless a separately qualified persistent storage service is actually
attached and independently tested.

### Railway Free

Railway may be evaluated as a temporary compute and persistent-volume
candidate, subject to current plan limits and free-credit availability. Do not
assume persistence from the existence of a volume. It remains unqualified until
a real write → restart → read-back digest test passes on the exact volume and
service intended for recovery. Free-tier sleep/credit limits mean it is not an
always-on 24/7 guarantee.

## Epoch and replication rules

- Failover promotion requires independently proven failure domains before
  fencing epoch advancement.
- Recovery replication after promotion must be stamped with the promoted
  writer epoch, not the previous epoch.
- Replication evidence must bind the exact source provider, target provider,
  epoch, snapshot ID, digest, encryption, durability, read-back, and restore
  verification.
- Missing or invalid evidence records a replication failure; it must never be
  silently counted as a durable replica.

## Safety and release gates

- No provider service, volume, or deployment is created by this document.
- No secrets, API tokens, or encryption keys belong in source control or chat.
- No production database, production setting, or production deployment may be
  changed without explicit owner approval.
- Keep PR #8 draft and unmerged until the full source review, provider
  qualification, staging acceptance, security review, and release checklist
  are complete.

## Recovery staging path hardening — verified in source

The recovery adapter validates the snapshot ID as a safe single path segment
and validates the source epoch before deriving or creating any snapshot path.
Each invocation creates a unique, private staging directory beneath the
configured work directory. Cleanup removes only that invocation's staging
directory; it does not delete a deterministic path derived from caller input.
Regression tests cover traversal-shaped snapshot IDs, invalid epochs, and
preservation of pre-existing files at a colliding deterministic filename.

The filesystem snapshot helper also rejects symlinked source/destination
paths, non-regular files, same-inode paths, existing destinations, and
symlinked/non-directory ancestor components. Component checks reduce path
redirection risk but are not an atomic openat/directory-handle design; a
concurrent filesystem mutation between validation and use remains a
time-of-check/time-of-use limitation. Do not describe this as race-free.

## Latest verification record

- Commit: `bf63a43e4b4e300373fb620b9a33d8dd49c4777a`
- GitHub Actions run: `50631989312`
- Coordinator test job: success.
- ARM64 runtime smoke job: success.
- Workerd SDK qualification job: success, including upstream Effect
  Workerd/WorkspaceDriver tests, packed SDK consumer/Miniflare verification,
  and native D1 adapter verification against local Workerd/Miniflare.
- Full workflow conclusion: success.

This CI result verifies the tested code and local runtime contracts only. It
does not qualify a live provider volume, prove independent provider failure
domains, validate live D1 credentials/authority, or pass Android App
connectivity acceptance.

## Temporary provider plan refresh

The Render Blueprint was replanned against the commit above. The plan proposes
one Free web service on branch `fix/session1-recovery-security`, with automatic
deploy disabled and eight required manual secrets/credentials. The plan is
unapplied. A read-only account inventory returned no Render services. The
Railway project/environment inventory returned no services, volumes, buckets,
or staged changes. Neither provider currently supplies a live recovery target.

Do not approve/apply the Render plan or create Railway resources until the
owner explicitly approves the staging write and the exact service/volume
qualification procedure, including the expected free-tier usage, is reviewed.
