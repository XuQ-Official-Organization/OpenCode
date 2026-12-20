// Backup core (WS-08/WS-13): consistent SQLite snapshot -> sha256 manifest ->
// AES-256-GCM encryption -> verified restore. Purely local/file-based here;
// remote copies (no-card peer-node encrypted copies — see
// docs/implementation/NO_R2_STORAGE_AND_BACKUP.md; R2 is optional/disabled
// legacy only) receive only ciphertext.
// A snapshot is NEVER marked verified until restore+hash-check succeeds.

import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, renameSync, rmSync, lstatSync } from "node:fs";
import { resolve, parse, sep } from "node:path";

function assertNoSymlinkAncestors(path) {
  const absolute = resolve(path);
  const root = parse(absolute).root;
  const parts = absolute.slice(root.length).split(sep).filter(Boolean);
  let current = root;
  // Check parent components only; the leaf is checked with lstat by the caller.
  for (const part of parts.slice(0, -1)) {
    current = current === root ? root + part : current + sep + part;
    let stat;
    try { stat = lstatSync(current); }
    catch (error) {
      if (error?.code === "ENOENT") return;
      throw error;
    }
    if (stat.isSymbolicLink()) {
      throw new Error("snapshot paths must not traverse symbolic-link directories");
    }
    if (!stat.isDirectory()) {
      throw new Error("snapshot path ancestors must be directories");
    }
  }
}

export function sha256Hex(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

/** Consistent snapshot of a SQLite file via VACUUM INTO (never a live copy). */
export function snapshotSqlite(sourcePath, destPath) {
  if (typeof sourcePath !== "string" || typeof destPath !== "string" || !sourcePath || !destPath) {
    throw new TypeError("snapshot source and destination paths are required");
  }
  const sourceResolved = resolve(sourcePath);
  const destResolved = resolve(destPath);
  assertNoSymlinkAncestors(sourceResolved);
  assertNoSymlinkAncestors(destResolved);
  if (sourceResolved === destResolved) {
    throw new Error("snapshot source and destination must be different paths");
  }
  if (!existsSync(sourcePath)) throw new Error(`snapshot source not found: ${sourcePath}`);
  const sourceStat = lstatSync(sourcePath);
  if (sourceStat.isSymbolicLink() || !sourceStat.isFile()) {
    throw new Error("snapshot source must be a regular non-symlink file");
  }
  let destStat = null;
  try {
    // lstat (not existsSync) also detects dangling symlinks, which existsSync
    // deliberately reports as absent.
    destStat = lstatSync(destPath);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  if (destStat) {
    if (destStat.isSymbolicLink() || !destStat.isFile()) {
      throw new Error("snapshot destination must not be a symlink or non-file");
    }
    if (sourceStat.dev === destStat.dev && sourceStat.ino === destStat.ino) {
      throw new Error("snapshot source and destination refer to the same file");
    }
    throw new Error("snapshot destination already exists; refusing destructive replacement");
  }
  const db = new DatabaseSync(sourcePath, { readOnly: true });
  try {
    db.exec(`VACUUM INTO '${destPath.replaceAll("'", "''")}'`);
  } finally {
    db.close();
  }
  const bytes = readFileSync(destPath);
  return { path: destPath, sha256: sha256Hex(bytes), bytes: bytes.length };
}

/** Encrypt bytes with AES-256-GCM. Key must be 32 bytes from the caller (broker/KMS at G3). */
export function encryptBytes(plaintext, key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new TypeError("encryption key must be 32 bytes");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ct.toString("base64"),
  };
}

export function decryptBytes({ iv, tag, ciphertext }, key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new TypeError("encryption key must be 32 bytes");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64")), decipher.final()]);
}

/**
 * Full local backup: snapshot -> hash -> encrypt -> manifest.
 * Returns manifest { sha256, size, encrypted } and writes the payload file
 * ({iv,tag,ciphertext} JSON). restore_verified stays false until verifyRestore.
 */
export function createEncryptedBackup(sourceDbPath, payloadPath, key, { snapshotId, writerWorkerId, fencingEpoch, now }) {
  const snapTmp = payloadPath + ".snap.tmp";
  const payloadTmp = payloadPath + ".enc.tmp";
  try {
    const snap = snapshotSqlite(sourceDbPath, snapTmp);
    const plain = readFileSync(snap.path);
    const enc = encryptBytes(plain, key);
    // Publish the ciphertext payload atomically: an interrupted backup can
    // leave a temp file, never a torn payload at the manifest's path.
    writeFileSync(payloadTmp, JSON.stringify(enc));
    renameSync(payloadTmp, payloadPath);
    return {
      snapshotId, writerWorkerId, fencingEpoch,
      sha256: snap.sha256, size: snap.bytes,
      objectKey: payloadPath, takenAt: now,
      restoreVerified: false, encrypted: true,
    };
  } finally {
    // Never leave plaintext snapshot residue behind, even on failure (§7 B4).
    rmSync(snapTmp, { force: true });
    rmSync(payloadTmp, { force: true });
  }
}

/**
 * Retention pruning (WS-13). Pure policy over manifests (newest first):
 * keep the newest `keepLatest` verified backups within `ttlMs` of `now`.
 * Safety invariants: never prune the newest verified backup, never prune
 * based solely on age when fewer than keepLatest verified copies exist.
 * Returns { keep: [ids], prune: [ids], reasons: {id: why} } — caller deletes.
 */
export function planRetention(manifests, { keepLatest = 3, ttlMs = 30 * 24 * 60 * 60 * 1000, now } = {}) {
  // Malformed-input discipline (fail-safe toward retention): non-array input
  // plans nothing; entries without a usable snapshotId/takenAt are excluded
  // from consideration entirely (never pruned — omission retains them); an
  // invalid keepLatest falls back to the minimum 1 and an invalid ttlMs to
  // "never expires" rather than silently degrading retention.
  const keepN = Number.isFinite(keepLatest) && keepLatest >= 1 ? Math.floor(keepLatest) : 1;
  const ttl = Number.isFinite(ttlMs) && ttlMs >= 0 ? ttlMs : Number.POSITIVE_INFINITY;
  const sorted = (Array.isArray(manifests) ? manifests : [])
    .filter((m) => m && typeof m === "object" && typeof m.snapshotId === "string" && m.snapshotId.length > 0 && Number.isFinite(m.takenAt))
    .sort((a, b) => b.takenAt - a.takenAt);
  const verified = sorted.filter((m) => m.restoreVerified === true);
  const keep = new Set(verified.slice(0, keepN).map((m) => m.snapshotId));
  const prune = [];
  const reasons = {};
  for (const m of sorted) {
    if (keep.has(m.snapshotId)) { reasons[m.snapshotId] = "within-keepLatest-verified"; continue; }
    if (m === verified[0]) { keep.add(m.snapshotId); reasons[m.snapshotId] = "newest-verified-never-pruned"; continue; }
    if (now - m.takenAt > ttl) { prune.push(m.snapshotId); reasons[m.snapshotId] = "expired-ttl"; }
    else if (m.restoreVerified !== true && verified.length >= keepN) { prune.push(m.snapshotId); reasons[m.snapshotId] = "unverified-superseded"; }
    else { keep.add(m.snapshotId); reasons[m.snapshotId] = "retained-safety"; }
  }
  // Last-copy invariant (§7 B4): never prune the only remaining backup,
  // even when nothing is verified and everything is past TTL — pruning
  // would leave zero recovery points.
  if (keep.size === 0 && sorted.length > 0) {
    const newest = sorted[0].snapshotId;
    keep.add(newest);
    const idx = prune.indexOf(newest);
    if (idx >= 0) prune.splice(idx, 1);
    reasons[newest] = "last-remaining-backup-never-pruned";
  }
  return { keep: [...keep], prune, reasons };
}

/** Decrypt + hash-check. Throws on tamper/corruption; returns true only on exact match. */
export function verifyRestore(payloadPath, key, manifest) {
  const enc = JSON.parse(readFileSync(payloadPath, "utf8"));
  const plain = decryptBytes(enc, key); // GCM tag failure throws here
  if (sha256Hex(plain) !== manifest.sha256) {
    throw new Error("backup integrity failure: sha256 mismatch after decryption");
  }
  if (plain.length !== manifest.size) {
    throw new Error("backup integrity failure: size mismatch after decryption");
  }
  return true;
}
