// Build a content manifest from the configured roots, snapshotting live SQLite
// files consistently and reusing already-encrypted blobs for unchanged chunks.
//
// Reuse discipline:
//   - non-DB: size + mtimeMs + ctimeMs + mode must match the previous entry and
//     every referenced blob must still exist locally; otherwise re-read.
//   - DB: the live DB/WAL stat signature must match the previous entry's
//     dbSource; otherwise VACUUM INTO a fresh snapshot and chunk it (chunks are
//     still reused by index+plaintext hash when possible).
//
// A failure while snapshotting/reading a .db is fail-closed: we do not publish a
// partial recovery point.

import { createHash } from "node:crypto";
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, openSync, closeSync, readSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { snapshotSqlite, sha256Hex } from "../backup.mjs";
import { EXCLUDE_RULES, isExcluded, normalizeRelPath } from "./config.mjs";
import {
  blobExists, writeBlob, encryptBlob, finalizeManifest,
} from "./crypto-store.mjs";

const DB_RE = /\.(db|sqlite|sqlite3)$/i;

function isDbPath(path) {
  return DB_RE.test(path);
}

function dbSourceStats(dbPath) {
  const db = statSync(dbPath);
  const walPath = `${dbPath}-wal`;
  let wal = null;
  if (existsSync(walPath)) {
    const w = statSync(walPath);
    wal = { size: w.size, mtimeMs: w.mtimeMs, ctimeMs: w.ctimeMs };
  }
  return {
    dbSize: db.size,
    dbMtimeMs: db.mtimeMs,
    dbCtimeMs: db.ctimeMs,
    wal,
  };
}

function dbSourceMatches(oldSource, current) {
  if (!oldSource) return false;
  if (oldSource.dbSize !== current.dbSize) return false;
  if (oldSource.dbMtimeMs !== current.dbMtimeMs) return false;
  if (oldSource.dbCtimeMs !== current.dbCtimeMs) return false;
  if (oldSource.wal === null && current.wal !== null) return false;
  if (oldSource.wal !== null && current.wal === null) return false;
  if (oldSource.wal && current.wal) {
    return oldSource.wal.size === current.wal.size
      && oldSource.wal.mtimeMs === current.wal.mtimeMs
      && oldSource.wal.ctimeMs === current.wal.ctimeMs;
  }
  return true;
}

function chunksExist(storeDir, entry) {
  for (const chunk of entry.chunks ?? []) {
    if (!blobExists(storeDir, chunk.cipherSha)) return false;
  }
  return true;
}

function sameNonDbStat(oldEntry, stat) {
  return Boolean(oldEntry)
    && oldEntry.mode === (stat.mode & 0o777)
    && oldEntry.size === stat.size
    && oldEntry.mtimeMs === stat.mtimeMs
    && oldEntry.ctimeMs === stat.ctimeMs;
}

async function streamFile({ fullPath, displayPath, root, mode, oldEntry, key, storeDir, chunkSize }) {
  const fd = openSync(fullPath, "r");
  const chunks = [];
  const whole = createHash("sha256");
  let size = 0;
  let index = 0;
  try {
    for (;;) {
      const buf = Buffer.allocUnsafe(chunkSize);
      const read = readSync(fd, buf, 0, chunkSize, null);
      if (read <= 0) break;
      const slice = buf.subarray(0, read);
      whole.update(slice);
      size += read;
      const plainSha = sha256Hex(slice);
      const oldChunk = oldEntry?.chunks?.[index];
      let cipherSha = null;
      if (oldChunk && oldChunk.plainSha === plainSha && blobExists(storeDir, oldChunk.cipherSha)) {
        cipherSha = oldChunk.cipherSha;
      } else {
        const { blob, cipherSha: newSha } = encryptBlob(slice, key);
        writeBlob(storeDir, newSha, blob);
        cipherSha = newSha;
      }
      chunks.push({ index, size: read, plainSha, cipherSha });
      index += 1;
      if (read < chunkSize) break;
    }
  } finally {
    closeSync(fd);
  }
  return {
    root: root.name,
    path: displayPath,
    mode: mode & 0o777,
    size,
    sha256: whole.digest("hex"),
    mtimeMs: statSync(fullPath).mtimeMs,
    ctimeMs: statSync(fullPath).ctimeMs,
    chunks,
    ...(oldEntry?.dbSource ? { dbSource: oldEntry.dbSource } : {}),
  };
}

async function processDbSnapshot({ dbPath, displayPath, root, oldEntry, key, storeDir, chunkSize, tmpDir }) {
  const snapshotPath = join(tmpDir, `snapshot-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
  try {
    snapshotSqlite(dbPath, snapshotPath);
    const entry = await streamFile({
      fullPath: snapshotPath,
      displayPath,
      root,
      mode: statSync(dbPath).mode,
      oldEntry,
      key,
      storeDir,
      chunkSize,
    });
    const live = statSync(dbPath);
    entry.mtimeMs = live.mtimeMs;
    entry.ctimeMs = live.ctimeMs;
    entry.dbSource = dbSourceStats(dbPath);
    return entry;
  } finally {
    rmSync(snapshotPath, { force: true });
  }
}

async function processFile({ root, fullPath, displayPath, oldEntry, key, storeDir, chunkSize, tmpDir }) {
  const stat = statSync(fullPath);
  const mode = stat.mode & 0o777;
  if (isDbPath(displayPath)) {
    const source = dbSourceStats(fullPath);
    if (oldEntry?.dbSource && dbSourceMatches(oldEntry.dbSource, source) && chunksExist(storeDir, oldEntry)) {
      return {
        ...oldEntry,
        root: root.name,
        path: displayPath,
        mode,
        mtimeMs: stat.mtimeMs,
        ctimeMs: stat.ctimeMs,
      };
    }
    return processDbSnapshot({
      dbPath: fullPath,
      displayPath,
      root,
      oldEntry,
      key,
      storeDir,
      chunkSize,
      tmpDir,
    });
  }

  if (oldEntry && sameNonDbStat(oldEntry, stat) && chunksExist(storeDir, oldEntry)) {
    return {
      ...oldEntry,
      root: root.name,
      path: displayPath,
      mode,
      mtimeMs: stat.mtimeMs,
      ctimeMs: stat.ctimeMs,
    };
  }

  return streamFile({
    fullPath,
    displayPath,
    root,
    mode,
    oldEntry,
    key,
    storeDir,
    chunkSize,
  });
}

function walkRoot(root, onFile) {
  const visit = (dir, parentRel) => {
    let items;
    try {
      items = readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      if (e?.code === "ENOENT") return;
      throw e;
    }
    for (const ent of items) {
      const relPath = parentRel ? `${parentRel}/${ent.name}` : ent.name;
      if (isExcluded(root.name, relPath, ent.isDirectory())) {
        continue;
      }
      const full = join(dir, ent.name);
      if (ent.isDirectory()) {
        visit(full, relPath);
        continue;
      }
      if (!ent.isFile()) {
        continue;
      }
      onFile({ root, fullPath: full, displayPath: normalizeRelPath(relPath) });
    }
  };
  visit(root.path, "");
}

export async function buildManifest({
  roots,
  key,
  storeDir,
  oldManifest = null,
  chunkSize = 4 * 1024 * 1024,
  now = new Date().toISOString(),
  nodeId = "unknown",
  keyId = "default",
  git = null,
  excludeRules = EXCLUDE_RULES,
}) {
  mkdirSync(storeDir, { recursive: true, mode: 0o700 });
  const tmpDir = mkdtempSync(join(tmpdir(), "content-snapshot-"));
  const oldByPath = new Map(
    (oldManifest?.files ?? []).map((entry) => [`${entry.root}\0${entry.path}`, entry]),
  );
  const collected = [];
  const skipped = [];
  try {
    for (const root of roots) {
      await new Promise((resolve, reject) => {
        // walkRoot is synchronous; the promise boundary keeps the API async.
        try {
          walkRoot(root, (file) => collected.push(file));
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    }
    collected.sort((a, b) => {
      const ak = `${a.root.name}\0${a.displayPath}`;
      const bk = `${b.root.name}\0${b.displayPath}`;
      return ak < bk ? -1 : ak > bk ? 1 : 0;
    });

    const files = [];
    for (const file of collected) {
      const oldEntry = oldByPath.get(`${file.root.name}\0${file.displayPath}`) ?? null;
      try {
        files.push(await processFile({
          root: file.root,
          fullPath: file.fullPath,
          displayPath: file.displayPath,
          oldEntry,
          key,
          storeDir,
          chunkSize,
          tmpDir,
        }));
      } catch (e) {
        // Fail closed: do not publish a manifest that silently omits a file.
        const err = new Error(`failed to process ${file.root.name}/${file.displayPath}: ${e?.message ?? e}`);
        err.code = "content-process-failed";
        throw err;
      }
    }

    const manifest = {
      schema: 1,
      kind: "content-snapshot",
      createdAt: now,
      nodeId,
      keyId,
      chunkSize,
      roots: roots.map((r) => r.name),
      excludesHash: sha256Hex(Buffer.from(JSON.stringify(excludeRules), "utf8")),
      git,
      fileCount: files.length,
      bytes: files.reduce((sum, f) => sum + f.size, 0),
      files,
      skippedCount: skipped.length,
      skippedSample: skipped.slice(0, 200),
    };
    return { manifest: finalizeManifest(manifest) };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}