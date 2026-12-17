// Ephemeral-host checkpoint/recovery (WS-08/WS-13): Free-tier hosts such as
// Render spin down idle services and lose their local filesystem, so durable
// state must survive outside the instance. A checkpoint is the existing
// encrypted-backup payload (backup.mjs: VACUUM snapshot -> sha256 ->
// AES-256-GCM) stored on an authenticated peer node (backup-peer.mjs
// contract: putObject/getObject, ciphertext only) under two fixed keys.
// Boot recovery is fail-closed:
//   - a valid local ledger is never downgraded to an older checkpoint;
//   - a corrupt local file is quarantined (renamed, never deleted);
//   - checkpoint bytes must pass GCM + sha256 + size verification before
//     they replace anything, and the restored file must probe valid;
//   - a partial checkpoint (payload without manifest, or vice versa) is
//     corruption: boot refuses instead of falling through to bootstrap;
//   - with neither a valid local ledger nor a checkpoint, boot refuses
//     unless bootstrap-empty was explicitly allowed by the caller.
// Evidence: LEVEL 2 (local files + in-memory/peer-double stores in tests);
// no real Render service or network peer is claimed. Server-side peer
// endpoint contract: see docs/implementation/RENDER_FREE_DEPLOYMENT.md.

import { DatabaseSync } from "node:sqlite";
import { existsSync, readFileSync, writeFileSync, renameSync, rmSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { Ledger } from "./ledger.mjs";
import { createEncryptedBackup, verifyRestore, decryptBytes, sha256Hex } from "./backup.mjs";

// The manifest is the atomic "latest" pointer. Payloads are immutable and
// snapshot-scoped, so overlapping writers can never overwrite one another's
// bytes while publishing a manifest.
export const CHECKPOINT_PAYLOAD_KEY = "checkpoints/latest.enc.json"; // legacy key: recognized only as an incomplete old-format checkpoint
export const CHECKPOINT_MANIFEST_KEY = "checkpoints/latest.manifest.json";
export const CHECKPOINT_PAYLOAD_PREFIX = "checkpoints/snapshots/";
export function checkpointPayloadKey(snapshotId) {
  if (typeof snapshotId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(snapshotId) || snapshotId.includes("..")) {
    throw new TypeError("snapshotId must be a safe bounded identifier");
  }
  return `${CHECKPOINT_PAYLOAD_PREFIX}${snapshotId}.enc.json`;
}

export class CheckpointError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "CheckpointError";
    this.code = code ?? null;
  }
}

/**
 * Local ledger classification: "missing" | "valid" | "corrupt".
 * "valid" requires SQLite integrity_check == ok AND the tasks table to
 * exist (an empty/foreign SQLite file is not a coordinator ledger).
 * Anything unprobeable fails toward "corrupt" (never boots on doubt).
 */
export function probeLocalLedger(path) {
  if (typeof path !== "string" || path.length === 0) return "corrupt";
  if (!existsSync(path)) return "missing";
  let db = null;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    const row = db.prepare("PRAGMA integrity_check").get();
    if (!row || row.integrity_check !== "ok") return "corrupt";
    const t = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tasks'").get();
    return t ? "valid" : "corrupt";
  } catch {
    return "corrupt";
  } finally {
    try { db?.close(); } catch { /* ignore */ }
  }
}

/**
 * Pure boot decision. Fail-closed on unknown state; only an explicit
 * allowBootstrap === true permits starting from an empty ledger.
 */
export function planBootRecovery({ localState, hasCheckpoint, allowBootstrap } = {}) {
  if (localState === "valid") return { action: "keep-local" };
  if (localState !== "missing" && localState !== "corrupt") {
    return { action: "fail-closed", reason: "unknown-local-state" };
  }
  if (hasCheckpoint === true) return { action: "restore-checkpoint" };
  if (allowBootstrap === true) return { action: "bootstrap-empty" };
  return { action: "fail-closed", reason: "no-valid-local-ledger-no-checkpoint" };
}

function assertStore(store) {
  if (!store || typeof store.putObject !== "function" || typeof store.getObject !== "function") {
    throw new TypeError("checkpoint store requires putObject/getObject functions (peer-store contract)");
  }
}

function parseManifest(raw) {
  if (!raw) return null;
  try {
    const m = JSON.parse(Buffer.from(raw).toString("utf8"));
    if (!m || typeof m !== "object") return null;
    if (!/^[0-9a-f]{64}$/.test(m.sha256 ?? "")) return null;
    if (!Number.isInteger(m.size) || m.size <= 0) return null;
    if (!Number.isFinite(m.takenAt)) return null;
    if (typeof m.snapshotId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(m.snapshotId) || m.snapshotId.includes("..")) return null;
    if (typeof m.writerWorkerId !== "string" || m.writerWorkerId.length === 0 || m.writerWorkerId.length > 256) return null;
    if (!Number.isSafeInteger(m.fencingEpoch) || m.fencingEpoch < 0) return null;
    if (m.objectKey !== checkpointPayloadKey(m.snapshotId)) return null;
    return m;
  } catch {
    return null;
  }
}

/**
 * Snapshot the local ledger, encrypt, store payload+manifest on the peer,
 * then read both back and verify (decrypt + sha256 + size). Returns the
 * manifest plus readBackVerified: true. Refuses missing/corrupt locals.
 */
export async function runCheckpoint({ ledgerPath, store, key, now = Date.now(), snapshotId, writerWorkerId = "checkpoint", fencingEpoch = 0, verifyWriterAuthority } = {}) {
  assertStore(store);
  if (typeof ledgerPath !== "string" || ledgerPath.length === 0) {
    throw new TypeError("runCheckpoint requires a ledgerPath");
  }
  if (probeLocalLedger(ledgerPath) !== "valid") {
    throw new CheckpointError("refusing to checkpoint a missing/corrupt local ledger", "local-ledger-not-valid");
  }
  if (typeof store.headObject !== "function" || typeof store.compareAndSwapObject !== "function") {
    throw new CheckpointError("checkpoint store lacks atomic manifest compare-and-swap", "manifest-cas-unavailable");
  }
  // Capture the manifest version before snapshot work. Concurrent publishers
  // must compete against this same version; a later blind overwrite is unsafe.
  const manifestHead = await store.headObject(CHECKPOINT_MANIFEST_KEY);
  const expectedManifestEtag = manifestHead?.etag ?? null;
  if (manifestHead && (typeof expectedManifestEtag !== "string" || expectedManifestEtag.length === 0)) {
    throw new CheckpointError("existing checkpoint manifest has no strong version token", "manifest-cas-unavailable");
  }
  const previousManifest = manifestHead ? parseManifest(await store.getObject(CHECKPOINT_MANIFEST_KEY)) : null;
  if (manifestHead && !previousManifest) {
    throw new CheckpointError("existing checkpoint manifest is invalid; refusing to replace it", "manifest-existing-invalid");
  }
  if (previousManifest && (
    fencingEpoch < previousManifest.fencingEpoch ||
    (fencingEpoch === previousManifest.fencingEpoch && writerWorkerId !== previousManifest.writerWorkerId)
  )) {
    throw new CheckpointError("checkpoint writer is older than or conflicts with the published fencing authority", "manifest-stale-writer");
  }
  const resolvedSnapshotId = snapshotId ?? `checkpoint-${now}-${randomUUID()}`;
  const payloadObjectKey = checkpointPayloadKey(resolvedSnapshotId);
  // Snapshot/encryption temp files must also be per-snapshot. Unique remote
  // keys alone are insufficient if concurrent calls share local temp paths.
  const tmpPayload = `${ledgerPath}.${resolvedSnapshotId}.checkpoint.enc.tmp`;
  const tmpVerify = `${ledgerPath}.${resolvedSnapshotId}.checkpoint.verify.tmp`;
  try {
    const manifest = createEncryptedBackup(ledgerPath, tmpPayload, key, {
      snapshotId: resolvedSnapshotId,
      writerWorkerId,
      fencingEpoch,
      now,
    });
    const storedManifest = { ...manifest, objectKey: payloadObjectKey };
    const payload = readFileSync(tmpPayload);
    await store.putObject(payloadObjectKey, payload, { sha256: manifest.sha256 });
    const storedPayload = await store.getObject(payloadObjectKey);
    if (!storedPayload || storedPayload.length === 0) {
      throw new CheckpointError("checkpoint read-back returned no payload", "readback-missing");
    }
    writeFileSync(tmpVerify, storedPayload);
    // Throws on GCM/sha256/size mismatch — a checkpoint that does not
    // verify on read-back is never reported as taken.
    if (verifyRestore(tmpVerify, key, manifest) !== true) {
      throw new CheckpointError("checkpoint read-back verification failed", "readback-verify-failed");
    }
    // Publish the latest pointer only after immutable payload verification
    // and an independent recheck of the exact active writer lease.
    if (typeof verifyWriterAuthority === "function" && await verifyWriterAuthority() !== true) {
      throw new CheckpointError("writer authority changed before checkpoint publication", "writer-authority-changed");
    }
    const cas = await store.compareAndSwapObject(
      CHECKPOINT_MANIFEST_KEY,
      Buffer.from(JSON.stringify(storedManifest), "utf8"),
      expectedManifestEtag,
    );
    if (!cas || cas.ok !== true || typeof cas.etag !== "string" || cas.etag.length === 0) {
      throw new CheckpointError("checkpoint manifest changed concurrently; immutable payload left unreferenced", "manifest-cas-conflict");
    }
    const storedManifestNow = parseManifest(await store.getObject(CHECKPOINT_MANIFEST_KEY));
    const manifestHeadNow = await store.headObject(CHECKPOINT_MANIFEST_KEY);
    if (!manifestHeadNow || manifestHeadNow.etag !== cas.etag) {
      throw new CheckpointError("checkpoint manifest changed after compare-and-swap", "manifest-cas-readback-mismatch");
    }
    if (!storedManifestNow ||
        storedManifestNow.sha256 !== manifest.sha256 ||
        storedManifestNow.size !== manifest.size ||
        storedManifestNow.snapshotId !== manifest.snapshotId ||
        storedManifestNow.writerWorkerId !== manifest.writerWorkerId ||
        storedManifestNow.fencingEpoch !== manifest.fencingEpoch ||
        storedManifestNow.takenAt !== manifest.takenAt ||
        storedManifestNow.objectKey !== payloadObjectKey) {
      throw new CheckpointError("checkpoint manifest read-back mismatch", "manifest-readback-mismatch");
    }
    return { ...manifest, readBackVerified: true };
  } finally {
    rmSync(tmpPayload, { force: true });
    rmSync(tmpVerify, { force: true });
  }
}

/**
 * Boot-time recovery for ephemeral filesystems. Order matters: valid
 * local wins without any store round-trip; corrupt local is quarantined
 * before restore; unverifiable checkpoints throw and leave no ledger
 * masquerading as good. Returns { action, sha256?, quarantinedPath? }.
 */
export async function runBootRecovery({
  ledgerPath, store, key, allowBootstrap = false, now = Date.now(),
  expectedWriterWorkerId, expectedFencingEpoch, verifyWriterAuthority,
} = {}) {
  assertStore(store);
  if (typeof ledgerPath !== "string" || ledgerPath.length === 0) {
    throw new TypeError("runBootRecovery requires a ledgerPath");
  }
  const localState = probeLocalLedger(ledgerPath);
  if (localState === "valid") return { action: "keep-local" };
  mkdirSync(dirname(ledgerPath), { recursive: true });
  const manifestRaw = await store.getObject(CHECKPOINT_MANIFEST_KEY);
  const manifest = parseManifest(manifestRaw);
  if (manifestRaw && !manifest) {
    throw new CheckpointError("checkpoint manifest is malformed or references an invalid immutable payload key", "checkpoint-manifest-invalid");
  }
  // Legacy fixed-key payloads without a manifest are incomplete. New-format
  // unreferenced immutable payloads are harmless orphans: only the manifest
  // pointer makes a snapshot eligible for restore.
  if (!manifest) {
    const legacyPayload = await store.getObject(CHECKPOINT_PAYLOAD_KEY);
    if (legacyPayload && legacyPayload.length > 0) {
      throw new CheckpointError("checkpoint store holds a legacy payload without its manifest; refusing to boot", "checkpoint-partial");
    }
  }
  const payload = manifest ? await store.getObject(manifest.objectKey) : null;
  if (manifest && (!payload || payload.length === 0)) {
    throw new CheckpointError("checkpoint manifest points to a missing payload; refusing to boot", "checkpoint-partial");
  }
  const hasManifest = manifest !== null;
  const hasPayload = !!payload && payload.length > 0;
  if (hasManifest && hasPayload) {
    if (typeof expectedWriterWorkerId !== "string" || expectedWriterWorkerId.length === 0 ||
        !Number.isSafeInteger(expectedFencingEpoch) || expectedFencingEpoch < 0 ||
        typeof verifyWriterAuthority !== "function") {
      throw new CheckpointError(
        "checkpoint restore requires writer identity, fencing epoch, and a live authority recheck from an independent authoritative fencing source",
        "fencing-authority-required",
      );
    }
    if (manifest.writerWorkerId !== expectedWriterWorkerId) {
      throw new CheckpointError("checkpoint writer identity does not match the accepted writer", "checkpoint-writer-mismatch");
    }
    if (manifest.fencingEpoch !== expectedFencingEpoch) {
      throw new CheckpointError("checkpoint fencing epoch does not match the accepted epoch", "checkpoint-epoch-mismatch");
    }
  }
  const plan = planBootRecovery({ localState, hasCheckpoint: hasManifest && hasPayload, allowBootstrap });
  if (plan.action === "fail-closed") {
    throw new CheckpointError(`boot recovery refused: ${plan.reason}`, plan.reason);
  }
  if (plan.action === "bootstrap-empty") {
    const ledger = new Ledger(ledgerPath);
    ledger.close();
    if (probeLocalLedger(ledgerPath) !== "valid") {
      throw new CheckpointError("bootstrap did not produce a valid ledger", "bootstrap-invalid");
    }
    return { action: "bootstrap-empty" };
  }
  // restore-checkpoint: quarantine corrupt local first (evidence retained),
  // verify before publish, atomic rename, re-probe before reporting success.
  let quarantinedPath = null;
  if (localState === "corrupt") {
    quarantinedPath = `${ledgerPath}.corrupt-${now}`;
    renameSync(ledgerPath, quarantinedPath);
  }
  const tmpEnc = `${ledgerPath}.restore.enc.tmp`;
  const tmpPlain = `${ledgerPath}.restore.tmp`;
  try {
    writeFileSync(tmpEnc, payload);
    if (verifyRestore(tmpEnc, key, manifest) !== true) {
      throw new CheckpointError("checkpoint verification failed", "verify-failed");
    }
    const plain = decryptBytes(JSON.parse(readFileSync(tmpEnc, "utf8")), key);
    if (sha256Hex(plain) !== manifest.sha256 || plain.length !== manifest.size) {
      throw new CheckpointError("checkpoint plaintext mismatch", "plaintext-mismatch");
    }
    writeFileSync(tmpPlain, plain);
    // Revalidate the live D1 writer lease after potentially slow download,
    // decrypt, and integrity checks, immediately before publishing the DB.
    if (typeof verifyWriterAuthority === "function" && await verifyWriterAuthority() !== true) {
      throw new CheckpointError("writer authority changed before checkpoint restore publication", "writer-authority-changed");
    }
    renameSync(tmpPlain, ledgerPath);
  } finally {
    rmSync(tmpEnc, { force: true });
    rmSync(tmpPlain, { force: true });
  }
  if (probeLocalLedger(ledgerPath) !== "valid") {
    throw new CheckpointError("restored checkpoint is not a valid ledger; refusing to boot", "restored-invalid");
  }
  return {
    action: "restore-checkpoint",
    sha256: manifest.sha256,
    snapshotId: manifest.snapshotId,
    writerWorkerId: manifest.writerWorkerId,
    fencingEpoch: manifest.fencingEpoch,
    takenAt: manifest.takenAt,
    quarantinedPath,
  };
}

/**
 * Best-effort checkpoint for shutdown/interval triggers: races
 * runCheckpoint against a timeout and NEVER throws — a shutdown path
 * must not hang or crash the exit sequence on a dead peer. Returns
 * { ok: true, sha256, size, readBackVerified } or { ok: false, reason }
 * where reason is a stable code (never raw error text, which could
 * embed paths). Callers must serialize invocations: the loser of the
 * race keeps running in the background, and checkpoint writes are
 * idempotent overwrites of the same keys.
 */
export async function runBestEffortCheckpoint({ ledgerPath, store, key, timeoutMs = 10_000, now, snapshotId, writerWorkerId = "checkpoint-auto", fencingEpoch = 0, verifyWriterAuthority } = {}) {
  const budget = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.floor(timeoutMs) : 10_000;
  let timer = null;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout")),
        budget,
      );
      timer.unref?.();
    });
    const manifest = await Promise.race([
      runCheckpoint({ ledgerPath, store, key, now, snapshotId, writerWorkerId, fencingEpoch, verifyWriterAuthority }),
      timeout,
    ]);
    return { ok: true, sha256: manifest.sha256, size: manifest.size, readBackVerified: manifest.readBackVerified === true };
  } catch (e) {
    const code = e && typeof e.code === "string" && e.code ? e.code : "checkpoint-failed";
    return { ok: false, reason: code };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
