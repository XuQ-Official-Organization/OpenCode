// Remote backup wiring (WS-08/WS-13): encrypted snapshot -> R2 (ciphertext
// only) -> restore-verify. The R2 adapter is injected (createR2Adapter in
// production; a labeled in-memory double in tests — LEVEL 2 until G3).
// Keys never leave the coordinator: R2 only ever sees AES-GCM ciphertext.

import { createEncryptedBackup, verifyRestore, decryptBytes, sha256Hex } from "../backup.mjs";
import { readFileSync, writeFileSync, renameSync, rmSync } from "node:fs";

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
