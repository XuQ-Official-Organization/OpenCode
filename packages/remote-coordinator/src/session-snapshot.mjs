// OpenCode session-data snapshot/restore to an authenticated peer node.
//
// The coordinator ledger checkpoint (checkpoint.mjs) covers coordination facts
// only; it deliberately does NOT contain OpenCode session content (separate
// SQLite DB). This module closes that gap: it snapshots the live OpenCode data
// directory (opencode.db and friends) and the service config directory, encrypts
// the archive with AES-256-GCM, stores it on the authenticated peer node, and
// restores it at boot when the local copy is missing/corrupt. It is data
// replication, NOT fencing authority: promotion/writer authority still requires
// the independent D1 ledger (G3/G6-gated). A snapshot failure never blocks
// periodic operation; boot restore is fail-closed.
//
// Archive format (uncompressed, then gzip, then AES-GCM):
//   magic "OCSNAP02" | version u16 | rootCount u16
//   roots: nameLen u16, name, kind u8 (1=data, 2=config), pathLen u32, path
//   entryCount u32
//   entries: rootIndex u16, pathLen u32, path, mode u32, size u64,
//            sha256 ascii 64, data bytes
// Paths are relative and traversal-safe; symlinks/special files are skipped and
// recorded in the manifest's skipped list. Every *.db is replaced by a
// consistent `VACUUM INTO` copy so the live WAL/shm files are never copied
// mid-write. Log/tmp/tmpfiles/lockfiles are excluded by default.

import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import {
  existsSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync,
  renameSync, rmSync, mkdtempSync, chmodSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, basename } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { decryptBytes, encryptBytes, sha256Hex } from "./backup.mjs";

export const SESSION_PAYLOAD_KEY = "sessions/latest.payload.json";
export const SESSION_MANIFEST_KEY = "sessions/latest.manifest.json";
export const SESSION_PAYLOAD_PREFIX = "sessions/snapshots/";

export function sessionPayloadKey(snapshotId) {
  if (typeof snapshotId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(snapshotId) || snapshotId.includes("..")) {
    throw new TypeError("snapshotId must be a safe bounded identifier");
  }
  return `${SESSION_PAYLOAD_PREFIX}${snapshotId}.payload.json`;
}

export class SessionSnapshotError extends Error {
  constructor(message, code = null) {
    super(message);
    this.name = "SessionSnapshotError";
    this.code = code ?? null;
  }
}

const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const ARCHIVE_MAGIC = "OCSNAP02";
const ARCHIVE_VERSION = 2;
const MAX_SKIPPED_LISTED = 500;
const MAX_PATH_CHARS = 1024;

function assertStore(store) {
  if (!store || typeof store.putObject !== "function" || typeof store.getObject !== "function") {
    throw new TypeError("session peer store requires putObject/getObject functions");
  }
}

function safeRelativePath(path, label = "path") {
  if (typeof path !== "string" || path.length === 0 || path.length > MAX_PATH_CHARS) {
    throw new SessionSnapshotError(`${label} must be a non-empty string <= 1024 chars`, "invalid-path");
  }
  if (path.startsWith("/") || path.includes("\\") || path.includes("\0")) {
    throw new SessionSnapshotError(`${label} must be relative and use "/" separators`, "invalid-path");
  }
  const segments = path.split("/");
  if (segments.some((s) => s === "" || s === "." || s === ".." || !SAFE_SEGMENT.test(s))) {
    throw new SessionSnapshotError(`${label} contains an unsafe segment: ${path}`, "invalid-path");
  }
  return path;
}

function safeRootName(name) {
  if (typeof name !== "string" || !SAFE_SEGMENT.test(name) || name.includes("..") || name.length > 128) {
    throw new SessionSnapshotError("root name must be a safe single path segment", "invalid-root");
  }
  return name;
}

function u16(n) { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; }
function u32(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }
function u64(n) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; }

function isExcluded(name, rel, kind, opts) {
  if (name === "log" && kind === "data") return true; // daemon logs are volatile/large
  if (rel === "tmp" || rel.startsWith("tmp/")) return true;
  if (name.endsWith(".tmp") || name.endsWith(".swp") || name.endsWith("*~")) return true;
  if (name.endsWith("-wal") || name.endsWith("-shm") || name.endsWith("-journal")) return true;
  if (name === ".git" && !opts.includeGit) return true;
  if (opts.includeRepos === false && (rel === "repos" || rel.startsWith("repos/"))) return true;
  return false;
}

function snapshotSqliteFile(sourcePath, destPath) {
  const db = new DatabaseSync(sourcePath, { readOnly: true });
  try {
    db.exec(`VACUUM INTO '${destPath.replaceAll("'", "''")}'`);
  } finally {
    db.close();
  }
}

function walkRoot(root, tmpDir, entries, skipped, opts) {
  const visit = (dir, rel) => {
    let items;
    try {
      items = readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      if (e?.code === "ENOENT") return;
      skipped.push({ root: root.name, path: rel || ".", reason: `read-error:${e?.code ?? "unknown"}` });
      return;
    }
    for (const ent of items) {
      const p = rel ? `${rel}/${ent.name}` : ent.name;
      if (isExcluded(ent.name, p, root.kind, opts)) {
        skipped.push({ root: root.name, path: p, reason: "excluded" });
        continue;
      }
      const full = join(dir, ent.name);
      if (ent.isDirectory()) {
        visit(full, p);
        continue;
      }
      if (ent.isSymbolicLink() || !ent.isFile()) {
        skipped.push({ root: root.name, path: p, reason: ent.isSymbolicLink() ? "symlink" : "special-file" });
        continue;
      }
      let data;
      let mode;
      try {
        mode = statSync(full).mode & 0o777;
        if (ent.name.endsWith(".db")) {
          // Consistent snapshot of a live DB; WAL/SHM sidecars are not copied.
          const snap = join(tmpDir, `${root.name}-${Buffer.from(p).toString("base64url").replace(/[^A-Za-z0-9]/g, "").slice(0, 80)}-${randomBytes(6).toString("hex")}.db`);
          snapshotSqliteFile(full, snap);
          data = readFileSync(snap);
          rmSync(snap, { force: true });
        } else {
          data = readFileSync(full);
        }
      } catch (e) {
        // A DB that cannot be consistently snapshotted fails the whole snapshot
        // (fail closed): never publish an incomplete recovery point.
        throw new SessionSnapshotError(`failed to read ${root.name}/${p}: ${e?.code ?? e?.message ?? "error"}`, "snapshot-read-failed");
      }
      entries.push({
        root: root.name,
        path: p,
        mode,
        size: data.length,
        sha256: sha256Hex(data),
        data,
      });
    }
  };
  visit(root.path, "");
}

export function encodeArchive(roots, entries) {
  const index = new Map(roots.map((r, i) => [r.name, i]));
  const chunks = [Buffer.from(ARCHIVE_MAGIC, "utf8"), u16(ARCHIVE_VERSION), u16(roots.length)];
  for (const r of roots) {
    const name = Buffer.from(r.name, "utf8");
    const rootPath = r.archivePath ?? r.name;
    safeRelativePath(rootPath, "root path");
    const path = Buffer.from(rootPath, "utf8");
    chunks.push(u32(name.length), name, u8(r.kind === "config" ? 2 : 1), u32(path.length), path);
  }
  chunks.push(u32(entries.length));
  for (const e of entries) {
    const path = Buffer.from(e.path, "utf8");
    const rootIndex = index.get(e.root);
    if (rootIndex === undefined) throw new SessionSnapshotError("entry references unknown root", "invalid-archive");
    chunks.push(u16(rootIndex), u32(path.length), path, u32(e.mode), u64(e.size), Buffer.from(e.sha256, "ascii"), e.data);
  }
  return Buffer.concat(chunks);
}

function u8(n) { const b = Buffer.alloc(1); b.writeUInt8(n); return b; }

function decodeString(buf, offset, maxBytes) {
  if (offset + 4 > buf.length) throw new SessionSnapshotError("truncated archive header", "invalid-archive");
  const len = buf.readUInt32LE(offset);
  offset += 4;
  if (len > maxBytes || offset + len > buf.length) throw new SessionSnapshotError("invalid string length in archive", "invalid-archive");
  const value = buf.subarray(offset, offset + len).toString("utf8");
  return { value, offset: offset + len };
}

export function parseArchive(buf) {
  if (buf.length < 12 || buf.subarray(0, 8).toString("utf8") !== ARCHIVE_MAGIC) {
    throw new SessionSnapshotError("archive magic mismatch", "invalid-archive");
  }
  let off = 8;
  if (buf.readUInt16LE(off) !== ARCHIVE_VERSION) throw new SessionSnapshotError("unsupported archive version", "invalid-archive");
  off += 2;
  const rootCount = buf.readUInt16LE(off); off += 2;
  if (rootCount === 0 || rootCount > 64) throw new SessionSnapshotError("invalid root count", "invalid-archive");
  const roots = [];
  for (let i = 0; i < rootCount; i += 1) {
    const name = (() => { const r = decodeString(buf, off, 128); off = r.offset; return r.value; })();
    safeRootName(name);
    const kind = buf.readUInt8(off); off += 1;
    if (kind !== 1 && kind !== 2) throw new SessionSnapshotError("invalid root kind", "invalid-archive");
    const path = (() => { const r = decodeString(buf, off, MAX_PATH_CHARS); off = r.offset; return r.value; })();
    safeRelativePath(path, "root path");
    roots.push({ name, kind: kind === 2 ? "config" : "data", path });
  }
  const entryCount = buf.readUInt32LE(off); off += 4;
  if (entryCount === 0 || entryCount > 20_000) throw new SessionSnapshotError("invalid entry count", "invalid-archive");
  const entries = [];
  const seen = new Set();
  for (let i = 0; i < entryCount; i += 1) {
    const rootIndex = buf.readUInt16LE(off); off += 2;
    if (rootIndex >= roots.length) throw new SessionSnapshotError("entry root index out of range", "invalid-archive");
    const path = (() => { const r = decodeString(buf, off, MAX_PATH_CHARS); off = r.offset; return r.value; })();
    safeRelativePath(path, "entry path");
    const mode = buf.readUInt32LE(off); off += 4;
    const size = Number(buf.readBigUInt64LE(off)); off += 8;
    if (!Number.isSafeInteger(size) || size < 0 || size > 512 * 1024 * 1024) {
      throw new SessionSnapshotError("invalid entry size in archive", "invalid-archive");
    }
    if (off + size + 64 > buf.length) throw new SessionSnapshotError("truncated archive entry", "invalid-archive");
    const sha256 = buf.subarray(off, off + 64).toString("ascii"); off += 64;
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw new SessionSnapshotError("invalid entry sha256", "invalid-archive");
    const data = buf.subarray(off, off + size); off += size;
    const key = `${roots[rootIndex].name}\u0000${path}`;
    if (seen.has(key)) throw new SessionSnapshotError("duplicate archive entry", "invalid-archive");
    seen.add(key);
    entries.push({ root: roots[rootIndex].name, path, mode, size, sha256, data: Buffer.from(data) });
  }
  if (off !== buf.length) throw new SessionSnapshotError("trailing bytes in archive", "invalid-archive");
  return { roots, entries };
}

function validateRootList(roots) {
  if (!Array.isArray(roots) || roots.length === 0 || roots.length > 16) {
    throw new TypeError("roots must be a non-empty array of at most 16 descriptors");
  }
  const seen = new Set();
  return roots.map((r) => {
    if (!r || typeof r !== "object") throw new TypeError("each root descriptor must be an object");
    const name = safeRootName(r.name);
    if (seen.has(name)) throw new TypeError(`duplicate root name: ${name}`);
    seen.add(name);
    const kind = r.kind === "config" ? "config" : "data";
    const path = resolve(String(r.path ?? ""));
    if (typeof r.path !== "string" || r.path.length === 0) throw new TypeError(`root ${name}: path required`);
    const dbPath = r.dbPath ? resolve(String(r.dbPath)) : join(path, "opencode.db");
    // The archive/manifest stores a logical root label (default: the root name),
    // never a host absolute path, so the same snapshot restores on another
    // provider that mounts the data at a different path.
    return { name, kind, path, dbPath, archivePath: r.archivePath ?? r.name };
  });
}

/**
 * Classify a root: "missing" | "valid" | "corrupt".
 * Data root requires a probeable opencode.db (or dbPath) with a clean integrity
 * check and at least one table; a missing/corrupt DB is never "valid".
 * Config root requires a parseable service.json.
 */
export function probeRootState(root) {
  if (!root || typeof root.path !== "string" || root.path.length === 0) return "corrupt";
  if (!existsSync(root.path)) return "missing";
  if (root.kind === "config") {
    try {
      const parsed = JSON.parse(readFileSync(join(root.path, "service.json"), "utf8"));
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? "valid" : "corrupt";
    } catch {
      return "corrupt";
    }
  }
  const dbPath = root.dbPath ?? join(root.path, "opencode.db");
  if (!existsSync(dbPath)) return "missing";
  let db = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const integrity = db.prepare("PRAGMA integrity_check").get()?.integrity_check;
    const tables = db.prepare("SELECT count(*) AS c FROM sqlite_master WHERE type='table'").get()?.c ?? 0;
    return integrity === "ok" && tables > 0 ? "valid" : "corrupt";
  } catch {
    return "corrupt";
  } finally {
    try { db?.close(); } catch { /* ignore */ }
  }
}

export function defaultRoots({ dataDir, configDir, dbPath } = {}) {
  if (typeof dataDir !== "string" || dataDir.length === 0) throw new TypeError("defaultRoots requires dataDir");
  if (typeof configDir !== "string" || configDir.length === 0) throw new TypeError("defaultRoots requires configDir");
  return [
    { name: "data", kind: "data", path: resolve(dataDir), dbPath: dbPath ? resolve(dbPath) : join(resolve(dataDir), "opencode.db") },
    { name: "config", kind: "config", path: resolve(configDir) },
  ];
}

export function planSessionBoot({ rootStates, hasSnapshot, allowBootstrap = false } = {}) {
  const states = Array.isArray(rootStates) ? rootStates : [];
  if (states.length === 0 || states.some((s) => s !== "valid" && s !== "missing" && s !== "corrupt")) {
    return { action: "fail-closed", reason: "unknown-local-state" };
  }
  if (states.every((s) => s === "valid")) return { action: "keep-local" };
  if (hasSnapshot) return { action: "restore" };
  if (allowBootstrap) return { action: "bootstrap-empty" };
  return { action: "fail-closed", reason: "no-valid-local-roots-no-snapshot" };
}

function buildArchive(roots, opts) {
  const entries = [];
  const skipped = [];
  const tmpDir = mkdtempSync(join(tmpdir(), "oc-session-snapshot-"));
  const includeRepos = opts.includeRepos !== false;
  const includeGit = opts.includeGit === true;
  const maxUncompressed = opts.maxUncompressedBytes ?? 512 * 1024 * 1024;
  const maxFiles = opts.maxFiles ?? 20_000;
  const archiveRoots = roots.map((r) => ({ name: r.name, kind: r.kind, path: r.archivePath ?? r.name }));
  let total = 0;
  try {
    for (const root of roots) {
      if (!existsSync(root.path)) {
        skipped.push({ root: root.name, path: ".", reason: "root-missing" });
        continue;
      }
      walkRoot(root, tmpDir, entries, skipped, { includeRepos, includeGit });
      total += entries.reduce((sum, e) => (e.root === root.name ? sum + e.size : sum), 0);
      if (total > maxUncompressed) throw new SessionSnapshotError("session snapshot exceeds size limit", "snapshot-too-large");
      if (entries.length > maxFiles) throw new SessionSnapshotError("session snapshot exceeds file count limit", "snapshot-too-large");
    }
    const archive = encodeArchive(archiveRoots, entries);
    const gzip = gzipSync(archive, { level: 6 });
    return {
      archive, gzip,
      archiveSha256: sha256Hex(archive), archiveSize: archive.length,
      gzipSha256: sha256Hex(gzip), gzipSize: gzip.length,
      entries, skipped: skipped.slice(0, MAX_SKIPPED_LISTED), skippedCount: skipped.length,
      roots: archiveRoots.map((r) => ({
        name: r.name, kind: r.kind, path: r.path,
        files: entries.filter((e) => e.root === r.name).length,
        bytes: entries.filter((e) => e.root === r.name).reduce((s, e) => s + e.size, 0),
      })),
    };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

/**
 * Snapshot the local roots, encrypt, store an immutable payload plus a latest
 * manifest on the peer, and read both back for verification. The manifest is
 * published last only after the payload decrypt/hash verifies.
 */
export async function snapshotSessionToPeer({
  roots, store, key, snapshotId = randomUUID(), now = Date.now(),
  writerWorkerId = "local", fencingEpoch = 0,
  includeRepos = true, includeGit = false,
  maxUncompressedBytes, maxFiles,
} = {}) {
  assertStore(store);
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new TypeError("snapshot key must be 32 bytes");
  const normalized = validateRootList(roots);
  const built = buildArchive(normalized, { includeRepos, includeGit, maxUncompressedBytes, maxFiles });
  const encrypted = encryptBytes(built.gzip, key);
  const payloadBuf = Buffer.from(JSON.stringify(encrypted));
  const payloadKey = sessionPayloadKey(snapshotId);
  const manifest = {
    kind: "opencode-session-snapshot",
    version: 2,
    snapshotId,
    takenAt: now,
    writerWorkerId,
    fencingEpoch,
    payloadKey,
    payloadSha256: sha256Hex(payloadBuf),
    payloadSize: payloadBuf.length,
    gzipSha256: built.gzipSha256,
    gzipSize: built.gzipSize,
    archiveSha256: built.archiveSha256,
    archiveSize: built.archiveSize,
    entryCount: built.entries.length,
    roots: built.roots,
    skippedCount: built.skippedCount,
    skipped: built.skipped,
  };
  await store.putObject(payloadKey, payloadBuf);
  const readBack = await store.getObject(payloadKey);
  if (!readBack || sha256Hex(readBack) !== manifest.payloadSha256) {
    throw new SessionSnapshotError("session payload read-back mismatch", "read-back-mismatch");
  }
  const parsed = JSON.parse(readBack.toString("utf8"));
  if (sha256Hex(decryptBytes(parsed, key)) !== built.gzipSha256) {
    throw new SessionSnapshotError("session payload read-back decrypt mismatch", "read-back-mismatch");
  }
  const manifestBuf = Buffer.from(JSON.stringify(manifest));
  await store.putObject(SESSION_MANIFEST_KEY, manifestBuf);
  const manifestReadBack = await store.getObject(SESSION_MANIFEST_KEY);
  if (!manifestReadBack || sha256Hex(manifestReadBack) !== sha256Hex(manifestBuf)) {
    throw new SessionSnapshotError("session manifest read-back mismatch", "read-back-mismatch");
  }
  return { ok: true, command: "session-snapshot", ...manifest, readBackVerified: true };
}

function parseSessionManifest(raw) {
  let m;
  try { m = JSON.parse(Buffer.from(raw).toString("utf8")); } catch { throw new SessionSnapshotError("session manifest is not JSON", "manifest-corrupt"); }
  if (!m || typeof m !== "object" || Array.isArray(m)) throw new SessionSnapshotError("session manifest invalid", "manifest-corrupt");
  if (m.kind !== "opencode-session-snapshot") throw new SessionSnapshotError("session manifest kind mismatch", "manifest-corrupt");
  if (m.version !== 2) throw new SessionSnapshotError("unsupported session manifest version", "manifest-corrupt");
  if (typeof m.snapshotId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(m.snapshotId) || m.snapshotId.includes("..")) {
    throw new SessionSnapshotError("session manifest snapshotId invalid", "manifest-corrupt");
  }
  if (m.payloadKey !== sessionPayloadKey(m.snapshotId)) throw new SessionSnapshotError("session manifest payloadKey mismatch", "manifest-corrupt");
  for (const field of ["payloadSha256", "gzipSha256", "archiveSha256"]) {
    if (typeof m[field] !== "string" || !/^[0-9a-f]{64}$/.test(m[field])) throw new SessionSnapshotError("session manifest hash invalid", "manifest-corrupt");
  }
  for (const field of ["payloadSize", "gzipSize", "archiveSize", "entryCount"]) {
    if (!Number.isSafeInteger(m[field]) || m[field] < 0) throw new SessionSnapshotError("session manifest size invalid", "manifest-corrupt");
  }
  if (m.payloadSize <= 0 || m.gzipSize <= 0 || m.archiveSize <= 0) throw new SessionSnapshotError("session manifest sizes must be positive", "manifest-corrupt");
  if (!Array.isArray(m.roots) || m.roots.length === 0) throw new SessionSnapshotError("session manifest roots invalid", "manifest-corrupt");
  const roots = m.roots.map((r) => {
    if (!r || typeof r.name !== "string" || (r.kind !== "data" && r.kind !== "config") || typeof r.path !== "string") {
      throw new SessionSnapshotError("session manifest root invalid", "manifest-corrupt");
    }
    safeRootName(r.name);
    safeRelativePath(r.path, "manifest root path");
    return r;
  });
  if (typeof m.takenAt !== "number" || !Number.isFinite(m.takenAt)) throw new SessionSnapshotError("session manifest takenAt invalid", "manifest-corrupt");
  if (typeof m.writerWorkerId !== "string" || m.writerWorkerId.length === 0) throw new SessionSnapshotError("session manifest writer invalid", "manifest-corrupt");
  if (!Number.isSafeInteger(m.fencingEpoch) || m.fencingEpoch < 0) throw new SessionSnapshotError("session manifest epoch invalid", "manifest-corrupt");
  return { ...m, roots };
}

/**
 * Restore the latest session snapshot when local roots are missing/corrupt.
 * - all local roots valid -> keep-local (never downgrade)
 * - snapshot present and some root missing/corrupt -> restore those roots,
 *   quarantining the existing local root (never deleting), verifying every
 *   file after extraction, and re-probing before returning
 * - no snapshot and local incomplete -> fail-closed unless allowBootstrap
 */
export async function restoreSessionFromPeer({
  roots, store, key, allowBootstrap = false, now = Date.now(),
} = {}) {
  assertStore(store);
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new TypeError("restore key must be 32 bytes");
  const normalized = validateRootList(roots);
  const states = normalized.map((r) => ({ ...r, state: probeRootState(r) }));
  const allValid = states.every((s) => s.state === "valid");

  const manifestRaw = await store.getObject(SESSION_MANIFEST_KEY);
  if (!manifestRaw) {
    if (allValid) return { ok: true, action: "keep-local", restoredRoots: [], states: states.map((s) => s.state) };
    if (allowBootstrap) {
      return { ok: true, action: "bootstrap-empty", restoredRoots: [], states: states.map((s) => s.state) };
    }
    throw new SessionSnapshotError(
      "no session snapshot on peer and local roots are missing/corrupt; refusing to start empty (use --allow-session-bootstrap for a first deploy)",
      "no-snapshot-no-bootstrap",
    );
  }

  const manifest = parseSessionManifest(manifestRaw);
  if (allValid) {
    return { ok: true, action: "keep-local", snapshotId: manifest.snapshotId, restoredRoots: [], states: states.map((s) => s.state) };
  }

  const payloadRaw = await store.getObject(manifest.payloadKey);
  if (!payloadRaw) throw new SessionSnapshotError("session payload missing from peer", "payload-missing");
  let encrypted;
  try { encrypted = JSON.parse(payloadRaw.toString("utf8")); } catch { throw new SessionSnapshotError("session payload is not JSON", "payload-corrupt"); }
  const gzipBuf = decryptBytes(encrypted, key);
  if (sha256Hex(gzipBuf) !== manifest.gzipSha256 || gzipBuf.length !== manifest.gzipSize) {
    throw new SessionSnapshotError("session gzip integrity failure", "payload-integrity-failed");
  }
  const archive = gunzipSync(gzipBuf);
  if (sha256Hex(archive) !== manifest.archiveSha256 || archive.length !== manifest.archiveSize) {
    throw new SessionSnapshotError("session archive integrity failure", "archive-integrity-failed");
  }
  const parsed = parseArchive(archive);
  if (parsed.entries.length !== manifest.entryCount) {
    throw new SessionSnapshotError("session entry count mismatch", "archive-integrity-failed");
  }
  if (parsed.roots.length !== manifest.roots.length) {
    throw new SessionSnapshotError("session root count mismatch", "archive-integrity-failed");
  }
  for (let i = 0; i < manifest.roots.length; i += 1) {
    const a = manifest.roots[i];
    const b = parsed.roots[i];
    if (a.name !== b.name || a.kind !== b.kind || a.path !== b.path) {
      throw new SessionSnapshotError("session manifest/archive root mismatch", "archive-integrity-failed");
    }
  }

  const restoredRoots = [];
  const quarantined = [];
  for (const root of normalized) {
    if (probeRootState(root) === "valid") continue;
    const rootEntries = parsed.entries.filter((e) => e.root === root.name);
    if (rootEntries.length === 0) {
      throw new SessionSnapshotError(`snapshot has no files for root ${root.name}`, "snapshot-root-empty");
    }
    const tmp = mkdtempSync(join(dirname(root.path), `.${basename(root.path)}.restore-`));
    try {
      for (const e of rootEntries) {
        const dest = join(tmp, e.path);
        mkdirSync(dirname(dest), { recursive: true, mode: 0o755 });
        writeFileSync(dest, e.data, { mode: e.mode });
        chmodSync(dest, e.mode);
        if (e.data.length !== e.size || sha256Hex(e.data) !== e.sha256) {
          throw new SessionSnapshotError(`restored file verification failed: ${root.name}/${e.path}`, "file-verify-failed");
        }
      }
      if (existsSync(root.path)) {
        const q = `${root.path}.corrupt-${now}-${randomBytes(4).toString("hex")}`;
        renameSync(root.path, q);
        quarantined.push(q);
      }
      renameSync(tmp, root.path);
      restoredRoots.push(root.name);
    } catch (e) {
      rmSync(tmp, { recursive: true, force: true });
      throw e;
    }
  }

  const after = normalized.map((r) => probeRootState(r));
  if (after.some((s) => s !== "valid")) {
    throw new SessionSnapshotError("restored roots failed validation", "restore-invalid");
  }
  return {
    ok: true,
    action: "restored",
    restoredRoots,
    quarantined,
    snapshotId: manifest.snapshotId,
    takenAt: manifest.takenAt,
    writerWorkerId: manifest.writerWorkerId,
    fencingEpoch: manifest.fencingEpoch,
    states: after,
  };
}