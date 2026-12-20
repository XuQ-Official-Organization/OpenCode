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
 * Race a promise against an AbortSignal. If the signal aborts before the
 * promise settles, the returned promise rejects with a checkpoint-timeout
 * error. This prevents runCheckpoint from being stuck on a hanging store
 * call after runBestEffortCheckpoint's budget has expired.
 */
function abortable(signal, promise) {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout"));
  }
  return new Promise((resolvePromise, rejectPromise) => {
    const cleanup = () => signal.removeEventListener("abort", rejectOnAbort);
    const rejectOnAbort = () => {
      cleanup();
      rejectPromise(new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout"));
    };
    signal.addEventListener("abort", rejectOnAbort, { once: true });
    Promise.resolve(promise).then(
      (value) => { cleanup(); resolvePromise(value); },
      (error) => { cleanup(); rejectPromise(error); },
    );
    if (signal.aborted) rejectOnAbort();
  });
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

function hasPeerAuthorityApi(store) {
  return store?.supportsFencingAuthority === true &&
    typeof store.getAuthority === "function" &&
    typeof store.advanceAuthority === "function" &&
    typeof store.getCheckpointManifest === "function" &&
    typeof store.publishCheckpointManifest === "function";
}

function assertD1WriterInput({ expectedWriterWorkerId, expectedFencingEpoch, verifyWriterAuthority } = {}) {
  if (typeof expectedWriterWorkerId !== "string" || expectedWriterWorkerId.length === 0 ||
      !Number.isSafeInteger(expectedFencingEpoch) || expectedFencingEpoch < 0 ||
      typeof verifyWriterAuthority !== "function") {
    throw new CheckpointError(
      "checkpoint recovery requires writer identity, fencing epoch, and a live independent D1 authority recheck",
      "fencing-authority-required",
    );
  }
}

function assertPeerAndD1Authority(peerAuthority, manifest, {
  expectedWriterWorkerId, expectedFencingEpoch, manifestSource,
} = {}) {
  if (!manifest || typeof manifest !== "object") return;
  if (peerAuthority) {
    if (peerAuthority.fencingEpoch > expectedFencingEpoch ||
        (peerAuthority.fencingEpoch === expectedFencingEpoch && peerAuthority.writerWorkerId !== expectedWriterWorkerId)) {
      throw new CheckpointError("peer authority is ahead of or conflicts with current D1 authority", "peer-authority-d1-mismatch");
    }
    if (manifest.fencingEpoch > peerAuthority.fencingEpoch ||
        (manifest.fencingEpoch === peerAuthority.fencingEpoch && manifest.writerWorkerId !== peerAuthority.writerWorkerId)) {
      throw new CheckpointError("checkpoint manifest is ahead of or conflicts with peer authority", "peer-authority-manifest-mismatch");
    }
  } else if (manifestSource === "peer-control") {
    throw new CheckpointError("peer manifest exists without its durable authority watermark", "peer-authority-missing");
  }
  if (manifest.fencingEpoch > expectedFencingEpoch) {
    throw new CheckpointError("checkpoint manifest fencing epoch is newer than current D1 authority", "checkpoint-epoch-mismatch");
  }
  if (manifest.fencingEpoch === expectedFencingEpoch && manifest.writerWorkerId !== expectedWriterWorkerId) {
    throw new CheckpointError("checkpoint manifest writer conflicts with current D1 authority", "checkpoint-writer-mismatch");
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
export async function runCheckpoint({
  ledgerPath, store, key, now = Date.now(), snapshotId,
  writerWorkerId = "checkpoint", fencingEpoch = 0,
  verifyWriterAuthority, requirePeerAuthority = false, signal,
} = {}) {
  if (signal?.aborted) {
    throw new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout");
  }
  assertStore(store);
  if (typeof ledgerPath !== "string" || ledgerPath.length === 0) {
    throw new TypeError("runCheckpoint requires a ledgerPath");
  }
  if (probeLocalLedger(ledgerPath) !== "valid") {
    throw new CheckpointError("refusing to checkpoint a missing/corrupt local ledger", "local-ledger-not-valid");
  }

  const peerAuthorityApi = hasPeerAuthorityApi(store);
  if (requirePeerAuthority && !peerAuthorityApi) {
    throw new CheckpointError("checkpoint store lacks transactional peer authority and manifest operations", "peer-authority-unavailable");
  }
  if (peerAuthorityApi) {
    if (typeof verifyWriterAuthority !== "function") {
      throw new CheckpointError("peer-authority checkpoint requires an independent live D1 writer recheck", "fencing-authority-required");
    }
    if (signal?.aborted) throw new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout");
    if (await verifyWriterAuthority({ signal }) !== true) {
      throw new CheckpointError("writer authority changed before peer authority advancement", "writer-authority-changed");
    }
  } else if (typeof store.headObject !== "function" || typeof store.compareAndSwapObject !== "function") {
    throw new CheckpointError("checkpoint store lacks atomic manifest compare-and-swap", "manifest-cas-unavailable");
  }

  // Capture the current manifest version before snapshot work. With the
  // authority API this record and its ETag come from the peer SQLite control
  // DB; legacy stores retain the object-CAS path for test/migration use.
  let expectedManifestEtag = null;
  let previousManifest = null;
  if (peerAuthorityApi) {
    let record;
    if (signal?.aborted) throw new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout");
    try { record = await abortable(signal, store.getCheckpointManifest({ signal })); }
    catch (error) {
      const status = Number.isFinite(error?.status) ? error.status : null;
      const code = status === 401 ? "peer-unauthorized"
        : status === 503 ? "peer-authority-unavailable"
        : "manifest-read-failed";
      throw new CheckpointError("peer checkpoint manifest read failed", code);
    }
    if (record) {
      expectedManifestEtag = record.etag;
      previousManifest = parseManifest(Buffer.from(JSON.stringify(record.manifest)));
      if (typeof expectedManifestEtag !== "string" || !/^"[0-9a-f]{64}"$/.test(expectedManifestEtag)) {
        throw new CheckpointError("existing peer manifest has no strong version token", "manifest-cas-unavailable");
      }
      if (!previousManifest) {
        throw new CheckpointError("existing peer checkpoint manifest is invalid; refusing to replace it", "manifest-existing-invalid");
      }
    } else {
      if (signal?.aborted) throw new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout");
      const legacyRaw = await abortable(signal, store.getObject(CHECKPOINT_MANIFEST_KEY, { signal }));
      previousManifest = parseManifest(legacyRaw);
      if (legacyRaw && !previousManifest) {
        throw new CheckpointError("legacy checkpoint manifest is invalid; refusing to replace it", "manifest-existing-invalid");
      }
    }
  } else {
    if (signal?.aborted) throw new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout");
    const manifestHead = await abortable(signal, store.headObject(CHECKPOINT_MANIFEST_KEY, { signal }));
    expectedManifestEtag = manifestHead?.etag ?? null;
    if (manifestHead && (typeof expectedManifestEtag !== "string" || expectedManifestEtag.length === 0)) {
      throw new CheckpointError("existing checkpoint manifest has no strong version token", "manifest-cas-unavailable");
    }
    if (signal?.aborted) throw new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout");
    previousManifest = manifestHead ? parseManifest(await abortable(signal, store.getObject(CHECKPOINT_MANIFEST_KEY, { signal }))) : null;
    if (manifestHead && !previousManifest) {
      throw new CheckpointError("existing checkpoint manifest is invalid; refusing to replace it", "manifest-existing-invalid");
    }
  }
  if (previousManifest && (
    fencingEpoch < previousManifest.fencingEpoch ||
    (fencingEpoch === previousManifest.fencingEpoch && writerWorkerId !== previousManifest.writerWorkerId)
  )) {
    throw new CheckpointError("checkpoint writer is older than or conflicts with the published fencing authority", "manifest-stale-writer");
  }

  if (peerAuthorityApi) {
    if (signal?.aborted) throw new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout");
    if (await verifyWriterAuthority({ signal }) !== true) {
      throw new CheckpointError("writer authority changed before peer authority advancement", "writer-authority-changed");
    }
    try {
      if (signal?.aborted) throw new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout");
      const advanced = await abortable(signal, store.advanceAuthority({ writerWorkerId, fencingEpoch, now }, { signal }));
      if (!advanced || advanced.ok !== true ||
          advanced.authority?.writerWorkerId !== writerWorkerId ||
          advanced.authority?.fencingEpoch !== fencingEpoch) {
        throw new Error("peer authority advancement was not confirmed");
      }
    } catch (error) {
      const status = Number.isFinite(error?.status) ? error.status : null;
      const code = status === 401 ? "peer-unauthorized"
        : status === 403 ? "peer-authority-rejected"
        : status === 503 ? "peer-authority-unavailable"
        : status === 409 ? "peer-authority-conflict"
        : "peer-authority-advance-failed";
      throw new CheckpointError("peer authority advancement failed; writer activation is refused", code);
    }
  }

  const resolvedSnapshotId = snapshotId ?? `checkpoint-${now}-${randomUUID()}`;
  const payloadObjectKey = checkpointPayloadKey(resolvedSnapshotId);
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
    if (signal?.aborted) throw new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout");
    await abortable(signal, store.putObject(payloadObjectKey, payload, { sha256: manifest.sha256 }, { signal }));
    if (signal?.aborted) throw new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout");
    const storedPayload = await abortable(signal, store.getObject(payloadObjectKey, { signal }));
    if (!storedPayload || storedPayload.length === 0) {
      throw new CheckpointError("checkpoint read-back returned no payload", "readback-missing");
    }
    writeFileSync(tmpVerify, storedPayload);
    if (verifyRestore(tmpVerify, key, manifest) !== true) {
      throw new CheckpointError("checkpoint read-back verification failed", "readback-verify-failed");
    }
    if (typeof verifyWriterAuthority === "function") {
      if (signal?.aborted) throw new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout");
      if (await verifyWriterAuthority({ signal }) !== true) {
        throw new CheckpointError("writer authority changed before checkpoint publication", "writer-authority-changed");
      }
    }

    let cas;
    if (peerAuthorityApi) {
      if (signal?.aborted) throw new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout");
      try {
        cas = await abortable(signal, store.publishCheckpointManifest(storedManifest, expectedManifestEtag, { signal }));
      } catch (error) {
        const status = Number.isFinite(error?.status) ? error.status : null;
        const code = status === 412 ? "manifest-cas-conflict"
          : status === 401 ? "peer-unauthorized"
          : status === 403 ? "writer-authority-changed"
          : status === 503 ? "peer-authority-unavailable"
          : status === 409 ? "peer-authority-conflict"
          : "manifest-publish-failed";
        throw new CheckpointError("transactional peer checkpoint manifest publication failed", code);
      }
    } else {
      if (signal?.aborted) throw new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout");
      cas = await abortable(signal, store.compareAndSwapObject(
        CHECKPOINT_MANIFEST_KEY,
        Buffer.from(JSON.stringify(storedManifest), "utf8"),
        expectedManifestEtag,
        { signal },
      ));
    }
    if (!cas || cas.ok !== true || typeof cas.etag !== "string" || cas.etag.length === 0) {
      throw new CheckpointError("checkpoint manifest changed concurrently; immutable payload left unreferenced", "manifest-cas-conflict");
    }

    let storedManifestNow;
    let readBackEtag;
    if (peerAuthorityApi) {
      if (signal?.aborted) throw new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout");
      const record = await abortable(signal, store.getCheckpointManifest({ signal }));
      storedManifestNow = record
        ? parseManifest(Buffer.from(JSON.stringify(record.manifest)))
        : null;
      readBackEtag = record?.etag ?? null;
    } else {
      if (signal?.aborted) throw new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout");
      storedManifestNow = parseManifest(await abortable(signal, store.getObject(CHECKPOINT_MANIFEST_KEY, { signal })));
      readBackEtag = (await abortable(signal, store.headObject(CHECKPOINT_MANIFEST_KEY, { signal })))?.etag ?? null;
    }
    if (!storedManifestNow || readBackEtag !== cas.etag) {
      throw new CheckpointError("checkpoint manifest changed after compare-and-swap", "manifest-cas-readback-mismatch");
    }
    if (
      storedManifestNow.sha256 !== manifest.sha256 ||
      storedManifestNow.size !== manifest.size ||
      storedManifestNow.snapshotId !== manifest.snapshotId ||
      storedManifestNow.writerWorkerId !== manifest.writerWorkerId ||
      storedManifestNow.fencingEpoch !== manifest.fencingEpoch ||
      storedManifestNow.takenAt !== manifest.takenAt ||
      storedManifestNow.objectKey !== payloadObjectKey
    ) {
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
  requirePeerAuthority = false,
} = {}) {
  assertStore(store);
  if (typeof ledgerPath !== "string" || ledgerPath.length === 0) {
    throw new TypeError("runBootRecovery requires a ledgerPath");
  }
  const peerAuthorityApi = hasPeerAuthorityApi(store);
  if (requirePeerAuthority && !peerAuthorityApi) {
    throw new CheckpointError("boot recovery requires transactional peer authority and manifest operations", "peer-authority-unavailable");
  }
  if (requirePeerAuthority) {
    assertD1WriterInput({ expectedWriterWorkerId, expectedFencingEpoch, verifyWriterAuthority });
  }

  const localState = probeLocalLedger(ledgerPath);
  if (localState === "valid") {
    // A valid local SQLite file proves structural integrity, not current
    // writer ownership. Production boot must still consult the independent
    // D1 writer and peer authority before accepting this filesystem.
    if (requirePeerAuthority) {
      let authority;
      try {
        authority = await store.getAuthority();
      } catch {
        throw new CheckpointError("peer authority read failed; local boot refused", "peer-authority-read-failed");
      }
      if (!authority || typeof authority.writerWorkerId !== "string" ||
          !Number.isSafeInteger(authority.fencingEpoch) || authority.fencingEpoch < 0) {
        throw new CheckpointError("peer writer authority is missing or malformed; local boot refused", "peer-authority-missing");
      }
      if (authority.fencingEpoch !== expectedFencingEpoch ||
          authority.writerWorkerId !== expectedWriterWorkerId) {
        throw new CheckpointError("peer authority does not exactly match current D1 writer and fencing epoch", "peer-authority-d1-mismatch");
      }
      if (await verifyWriterAuthority() !== true) {
        throw new CheckpointError("live D1 writer authority could not be verified; local boot refused", "writer-authority-changed");
      }
    }
    return { action: "keep-local", authorityVerified: requirePeerAuthority };
  }
  mkdirSync(dirname(ledgerPath), { recursive: true });

  let peerAuthority = null;
  let manifest = null;
  let manifestSource = "legacy-object";
  if (peerAuthorityApi) {
    let record;
    try {
      peerAuthority = await store.getAuthority();
      record = await store.getCheckpointManifest();
    } catch {
      throw new CheckpointError("peer authority or manifest read failed; boot recovery refused", "peer-authority-read-failed");
    }
    if (record) {
      manifest = parseManifest(Buffer.from(JSON.stringify(record.manifest)));
      manifestSource = "peer-control";
      if (!manifest) {
        throw new CheckpointError("peer checkpoint manifest is malformed", "checkpoint-manifest-invalid");
      }
      if (!peerAuthority) {
        throw new CheckpointError("peer manifest exists without its durable authority watermark", "peer-authority-missing");
      }
    } else {
      // Upgrade path: a prior version stored the manifest as an ordinary
      // object. It may be restored only as a verified baseline; the caller
      // must advance peer authority and publish a fresh control manifest
      // before enabling the daemon.
      const legacyRaw = await store.getObject(CHECKPOINT_MANIFEST_KEY);
      manifest = parseManifest(legacyRaw);
      if (legacyRaw && !manifest) {
        throw new CheckpointError("legacy checkpoint manifest is malformed", "checkpoint-manifest-invalid");
      }
      if (manifest) manifestSource = "legacy-object";
    }
  } else {
    const manifestRaw = await store.getObject(CHECKPOINT_MANIFEST_KEY);
    manifest = parseManifest(manifestRaw);
    if (manifestRaw && !manifest) {
      throw new CheckpointError("checkpoint manifest is malformed or references an invalid immutable payload key", "checkpoint-manifest-invalid");
    }
  }

  if (manifest) {
    assertD1WriterInput({ expectedWriterWorkerId, expectedFencingEpoch, verifyWriterAuthority });
    if (peerAuthorityApi) {
      assertPeerAndD1Authority(peerAuthority, manifest, {
        expectedWriterWorkerId,
        expectedFencingEpoch,
        manifestSource,
      });
    } else if (manifest.writerWorkerId !== expectedWriterWorkerId) {
      throw new CheckpointError("checkpoint writer identity does not match the accepted D1 writer", "checkpoint-writer-mismatch");
    } else if (manifest.fencingEpoch !== expectedFencingEpoch) {
      throw new CheckpointError("checkpoint fencing epoch does not match the accepted D1 writer", "checkpoint-epoch-mismatch");
    }
  } else if (peerAuthorityApi && peerAuthority) {
    // Even without a manifest, a peer watermark ahead of D1 means the
    // authoritative source has rolled back or the wrong D1 database is
    // configured. Do not bootstrap under that ambiguity.
    assertD1WriterInput({ expectedWriterWorkerId, expectedFencingEpoch, verifyWriterAuthority });
    if (peerAuthority.fencingEpoch > expectedFencingEpoch ||
        (peerAuthority.fencingEpoch === expectedFencingEpoch && peerAuthority.writerWorkerId !== expectedWriterWorkerId)) {
      throw new CheckpointError("peer authority is ahead of or conflicts with current D1 authority", "peer-authority-d1-mismatch");
    }
  }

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
    manifestSource,
    peerAuthority: peerAuthority ?? null,
  };
}

/**
 * Best-effort checkpoint for shutdown/interval triggers: races
 * runCheckpoint against a timeout and NEVER throws — a shutdown path
 * must not hang or crash the exit sequence on a dead peer. Returns
 * { ok: true, sha256, size, readBackVerified } or { ok: false, reason }
 * where reason is a stable code (never raw error text, which could
 * embed paths). Callers must serialize invocations: an aborted runCheckpoint
 * stops at its next await, but underlying store calls that ignore the signal
 * may continue as detached promises; checkpoint writes are idempotent
 * overwrites of the same keys.
 */
export async function runBestEffortCheckpoint({ ledgerPath, store, key, timeoutMs = 10_000, now, snapshotId, writerWorkerId = "checkpoint-auto", fencingEpoch = 0, verifyWriterAuthority, requirePeerAuthority = false, signal } = {}) {
  const budget = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.floor(timeoutMs) : 10_000;
  const controller = new AbortController();
  const abortSignal = controller.signal;
  const forwardAbort = () => controller.abort(signal?.reason);
  if (signal?.aborted) controller.abort(signal.reason);
  else signal?.addEventListener("abort", forwardAbort, { once: true });
  let timer = null;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort(new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout"));
        reject(new CheckpointError("best-effort checkpoint timed out", "checkpoint-timeout"));
      }, budget);
    });
    const runCheckpointPromise = runCheckpoint({ ledgerPath, store, key, now, snapshotId, writerWorkerId, fencingEpoch, verifyWriterAuthority, requirePeerAuthority, signal: abortSignal });
    // Swallow rejection from the loser of the race so an aborted runCheckpoint
    // never surfaces as an unhandled rejection once the race has settled.
    runCheckpointPromise.catch(() => {});
    const manifest = await Promise.race([runCheckpointPromise, timeout]);
    return { ok: true, sha256: manifest.sha256, size: manifest.size, readBackVerified: manifest.readBackVerified === true };
  } catch (e) {
    const code = e && typeof e.code === "string" && e.code ? e.code : "checkpoint-failed";
    return { ok: false, reason: code };
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  }
}
