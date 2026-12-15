// Remote backup wiring (WS-08/WS-13): encrypted snapshot -> R2 (ciphertext
// only) -> restore-verify. The R2 adapter is injected (createR2Adapter in
// production; a labeled in-memory double in tests — LEVEL 2 until G3).
// Keys never leave the coordinator: R2 only ever sees AES-GCM ciphertext.

import { createEncryptedBackup, verifyRestore, decryptBytes, sha256Hex } from "../backup.mjs";
import { readFileSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { areIndependent } from "../registry.mjs";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

function validatePeerTransport(peer, localNode, peerNode) {
  if (!peer || peer.authenticated !== true || peer.peerId !== peerNode?.id ||
      typeof peer.putObject !== "function" ||
      typeof peer.getObject !== "function" ||
      typeof peer.headObject !== "function") {
    throw new TypeError("peer backup requires an authenticated transport with putObject/getObject/headObject");
  }
  if (!areIndependent(localNode, peerNode)) {
    throw new Error("peer backup refused: source and destination failure domains are not proven independent");
  }
}

function safeSnapshotId(snapshotId) {
  if (typeof snapshotId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(snapshotId) || snapshotId.includes("..")) {
    throw new TypeError("snapshotId must be a safe single path segment");
  }
}

function bytesOf(value, label) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  throw new TypeError(`${label} must return Buffer or Uint8Array`);
}

function verifyPeerPayload(bytes, key, manifest) {
  let encrypted;
  try { encrypted = JSON.parse(bytes.toString("utf8")); }
  catch { throw new Error("peer backup payload is not valid encrypted JSON"); }
  const plain = decryptBytes(encrypted, key);
  if (sha256Hex(plain) !== manifest.sha256) throw new Error("peer backup integrity failure: sha256 mismatch");
  if (plain.length !== manifest.size) throw new Error("peer backup integrity failure: size mismatch");
  return plain;
}

/**
 * Send only AES-256-GCM ciphertext to a separately qualified peer node.
 * The injected transport must provide authenticated channel semantics; this
 * module checks its declared authenticated contract and verifies the exact
 * bytes after read-back. Real network transport remains a separate L3 gate.
 */
export async function backupToPeer({
  sourceDbPath, workDir, key, peer, localNode, peerNode,
  snapshotId, writerWorkerId, fencingEpoch, now,
}) {
  validatePeerTransport(peer, localNode, peerNode);
  safeSnapshotId(snapshotId);
  mkdirSync(workDir, { recursive: true });
  const payloadPath = `${workDir}/${snapshotId}.peer.enc.json`;
  const manifest = createEncryptedBackup(sourceDbPath, payloadPath, key, {
    snapshotId, writerWorkerId, fencingEpoch, now,
  });
  const objectKey = `backups/${snapshotId}.enc.json`;
  const payloadBytes = readFileSync(payloadPath);
  await peer.putObject(objectKey, payloadBytes, {
      contentType: "application/vnd.auxqent.encrypted-backup+json",
      snapshotId,
      sha256Ciphertext: createHash("sha256").update(payloadBytes).digest("hex"),
  });
  const head = await peer.headObject(objectKey);
  if (!head || head.size !== payloadBytes.length) {
    throw new Error("peer backup upload size verification failed");
  }
  const readBack = bytesOf(await peer.getObject(objectKey), "peer.getObject");
  if (!readBack.equals(payloadBytes)) throw new Error("peer backup ciphertext read-back mismatch");
  verifyPeerPayload(readBack, key, manifest);
  return {
    ...manifest,
    objectKey,
    peerId: peerNode.id,
    remoteVerified: false,
    transportReadbackVerified: true,
    ciphertextSha256: createHash("sha256").update(readBack).digest("hex"),
  };
}

/** Restore peer ciphertext only after independence and integrity checks pass. */
export async function restoreFromPeer({ peer, localNode, peerNode, manifest, key, targetDbPath }) {
  validatePeerTransport(peer, localNode, peerNode);
  if (!manifest || typeof manifest.objectKey !== "string" || !manifest.objectKey.startsWith("backups/") || manifest.peerId !== peerNode.id) {
    throw new TypeError("peer restore requires a valid backup manifest bound to the configured peer identity");
  }
  const bytes = bytesOf(await peer.getObject(manifest.objectKey), "peer.getObject");
  if (manifest.ciphertextSha256 && createHash("sha256").update(bytes).digest("hex") !== manifest.ciphertextSha256) {
    throw new Error("peer backup ciphertext integrity failure: sha256 mismatch");
  }
  if (!bytes.length) throw new Error("peer backup not found or empty");
  const plain = verifyPeerPayload(bytes, key, manifest);
  const tmpPath = `${targetDbPath}.restore.tmp`;
  mkdirSync(dirname(targetDbPath), { recursive: true });
  try {
    writeFileSync(tmpPath, plain, { flag: "wx" });
    renameSync(tmpPath, targetDbPath);
  } catch (e) {
    try { rmSync(tmpPath, { force: true }); } catch { /* ignore */ }
    throw e;
  }
  return {
    restoredPath: targetDbPath,
    sha256: manifest.sha256,
    bytes: plain.length,
    peerId: peerNode.id,
    restoreVerified: true,
  };
}


/** Create encrypted backup locally, upload ciphertext, confirm size via HEAD. */
export async function backupToR2({ sourceDbPath, workDir, key, r2, snapshotId, writerWorkerId, fencingEpoch, now }) {
  if (!r2 || typeof r2.putObject !== "function") throw new TypeError("backupToR2 requires an R2 adapter");
  // snapshotId becomes both a local filename segment and an object-key
  // segment; refuse separators/traversal before touching either store.
  if (typeof snapshotId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(snapshotId) || snapshotId.includes("..")) {
    throw new TypeError("snapshotId must be a safe single path segment");
  }
  const payloadPath = `${workDir}/${snapshotId}.enc.json`;
  const manifest = createEncryptedBackup(sourceDbPath, payloadPath, key, { snapshotId, writerWorkerId, fencingEpoch, now });
  const objectKey = `backups/${snapshotId}.enc.json`;
  const payloadBytes = readFileSync(payloadPath);
  await r2.putObject(objectKey, payloadBytes);
  const head = await r2.headObject(objectKey);
  if (!head || head.size !== payloadBytes.length) {
    const down = await r2.getObject(objectKey);
    if (!down || down.length !== payloadBytes.length) throw new Error("R2 upload size verification failed");
  }
  return { ...manifest, objectKey, remoteVerified: false };
}

/** Download ciphertext, verify integrity in memory, then write restored DB. */
export async function restoreFromR2({ r2, manifest, key, targetDbPath }) {
  const bytes = await r2.getObject(manifest.objectKey);
  if (!bytes) throw new Error(`remote backup not found: ${manifest.objectKey}`);
  const plain = decryptBytes(JSON.parse(bytes.toString("utf8")), key);
  if (sha256Hex(plain) !== manifest.sha256) throw new Error("restore integrity failure: sha256 mismatch");
  if (plain.length !== manifest.size) throw new Error("restore integrity failure: size mismatch");
  // Atomic publish, parity with supervisor.restoreSnapshot: verification is
  // complete in memory; write a temp sibling and rename so an interrupted
  // restore can never leave a partial database at the target path.
  const tmpPath = `${targetDbPath}.restore.tmp`;
  try {
    writeFileSync(tmpPath, plain);
    renameSync(tmpPath, targetDbPath);
  } catch (e) {
    try { rmSync(tmpPath, { force: true }); } catch { /* ignore */ }
    throw e;
  }
  return { restoredPath: targetDbPath, sha256: manifest.sha256, bytes: plain.length, restoreVerified: true };
}

export { verifyRestore };
