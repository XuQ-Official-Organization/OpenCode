// Restore/verify a content manifest from the local blob store.
//
// verifyStore decrypts every chunk and checks both the chunk hash and the whole
// file hash before anything is written. assembleStore verifies first, then writes
// files atomically (temp + rename) and removes stale SQLite sidecars for restored
// DBs. A failure never writes the ready marker.

import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync,
  renameSync, rmSync, writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { normalizeRelPath, isExcluded } from "./config.mjs";
import { decryptBlob, readBlob, sha256Hex, verifyManifest } from "./crypto-store.mjs";

function assertSafeJoin(rootPath, relPath) {
  const root = resolve(rootPath);
  const rel = normalizeRelPath(relPath);
  const target = resolve(root, rel);
  if (target !== root && !target.startsWith(root.endsWith(sep) ? root : root + sep)) {
    throw new Error(`unsafe restore path: ${relPath}`);
  }
  return target;
}

function atomicWrite(file, data, mode = 0o600) {
  const tmp = join(dirname(file), `.${basename(file)}.tmp-${randomBytes(6).toString("hex")}`);
  writeFileSync(tmp, data, { mode });
  renameSync(tmp, file);
}

export function verifyStore(storeDir, manifest, key) {
  if (!verifyManifest(manifest)) throw new Error("manifest hash mismatch");
  let fileCount = 0;
  let bytes = 0;
  for (const entry of manifest.files ?? []) {
    // normalizeRelPath rejects traversal/absolute paths; the root check happens
    // at assembly time.
    normalizeRelPath(entry.path);
    const whole = createHash("sha256");
    let size = 0;
    for (const chunk of entry.chunks ?? []) {
      const plain = decryptBlob(readBlob(storeDir, chunk.cipherSha), key);
      if (sha256Hex(plain) !== chunk.plainSha) {
        throw new Error(`chunk plaintext mismatch: ${entry.root}/${entry.path}:${chunk.index}`);
      }
      whole.update(plain);
      size += plain.length;
    }
    if (size !== entry.size) throw new Error(`size mismatch: ${entry.root}/${entry.path}`);
    if (whole.digest("hex") !== entry.sha256) {
      throw new Error(`file hash mismatch: ${entry.root}/${entry.path}`);
    }
    fileCount += 1;
    bytes += entry.size;
  }
  return { fileCount, bytes };
}

export function assembleStore({ storeDir, manifest, key, roots, writeReady = true }) {
  if (!verifyManifest(manifest)) throw new Error("manifest hash mismatch");
  const rootByName = new Map(roots.map((r) => [r.name, r]));
  for (const entry of manifest.files ?? []) {
    if (!rootByName.has(entry.root)) throw new Error(`manifest references unknown root: ${entry.root}`);
  }

  // Verify every chunk/file before touching the target roots.
  verifyStore(storeDir, manifest, key);

  for (const entry of manifest.files ?? []) {
    const root = rootByName.get(entry.root);
    const target = assertSafeJoin(root.path, entry.path);
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    const tmp = `${target}.restoring-${process.pid}-${randomBytes(6).toString("hex")}`;
    let fd = null;
    try {
      fd = openSync(tmp, "w");
      const whole = createHash("sha256");
      let size = 0;
      for (const chunk of entry.chunks ?? []) {
        const plain = decryptBlob(readBlob(storeDir, chunk.cipherSha), key);
        writeFileSync(fd, plain);
        whole.update(plain);
        size += plain.length;
      }
      closeSync(fd);
      fd = null;
      if (size !== entry.size || whole.digest("hex") !== entry.sha256) {
        throw new Error(`restored hash mismatch: ${entry.root}/${entry.path}`);
      }
      renameSync(tmp, target);
      chmodSync(target, entry.mode ?? 0o600);
      if (/\.(db|sqlite|sqlite3)$/i.test(entry.path)) {
        // The manifest stores a self-contained VACUUM INTO snapshot; stale
        // WAL/SHM/journal files must not be replayed alongside it.
        rmSync(`${target}-wal`, { force: true });
        rmSync(`${target}-shm`, { force: true });
        rmSync(`${target}-journal`, { force: true });
      }
    } catch (e) {
      if (fd !== null) closeSync(fd);
      rmSync(tmp, { force: true });
      throw e;
    }
  }

  if (writeReady) {
    const ready = {
      manifestHash: manifest.hash,
      createdAt: manifest.createdAt,
      verifiedAt: new Date().toISOString(),
      nodeId: manifest.nodeId,
      fileCount: manifest.fileCount ?? manifest.files?.length ?? 0,
      bytes: manifest.bytes ?? 0,
      roots: manifest.roots ?? [],
    };
    atomicWrite(join(storeDir, "ready.json"), Buffer.from(JSON.stringify(ready, null, 2) + "\n", "utf8"), 0o600);
  }
  return { fileCount: manifest.fileCount ?? manifest.files?.length ?? 0, bytes: manifest.bytes ?? 0 };
}

export function readReady(storeDir) {
  const path = join(storeDir, "ready.json");
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

// Remove non-excluded files under the roots that are absent from the manifest.
// Used after a verified bootstrap so deletions propagate to the restored node.
// Excluded paths (caches, binaries, logs, unrelated trees) are never pruned.
export function pruneLocalRoots({ roots, manifest, excludeRules }) {
  const keep = new Set((manifest.files ?? []).map((e) => `${e.root}\0${e.path}`));
  let removed = 0;
  const visit = (root, dir, rel) => {
    let items;
    try {
      items = readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      if (e?.code === "ENOENT") return;
      throw e;
    }
    for (const ent of items) {
      const relPath = rel ? `${rel}/${ent.name}` : ent.name;
      const full = join(dir, ent.name);
      if (ent.isDirectory()) {
        if (isExcluded(root.name, relPath, true)) continue;
        visit(root, full, relPath);
        continue;
      }
      if (!ent.isFile()) continue;
      if (isExcluded(root.name, relPath, false)) continue;
      if (keep.has(`${root.name}\0${relPath}`)) continue;
      rmSync(full, { force: true });
      removed += 1;
    }
  };
  for (const root of roots) {
    if (!existsSync(root.path)) continue;
    visit(root, root.path, "");
  }
  return removed;
}