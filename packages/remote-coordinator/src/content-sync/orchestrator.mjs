// Orchestration: build/upload a content manifest to B2, prune old blobs,
// bootstrap/restore from B2, verify, and poll/watch for changes.
//
// Writer policy: sync() runs only on the active writer and uses rclone sync
// (destructive) to prune remote orphans. Followers/bootstrap use copy/fetch only.
// This is why the active writer is a temporary role, not a single point of
// failure: all data is in the two external stores, and any node can bootstrap.

import { randomBytes, createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hostname } from "node:os";
import { EXCLUDE_RULES, defaultRoots, isExcluded, normalizeRelPath } from "./config.mjs";
import { buildManifest } from "./builder.mjs";
import {
  ensureStore, listBlobFiles, listManifestFiles, readCurrent, readManifest, removeBlob,
  removeManifest, referencedBlobs, writeCurrent, writeManifest,
} from "./crypto-store.mjs";
import { rcloneCopy, rcloneFetch, rcloneSync, readRemoteJson } from "./remote.mjs";
import { assembleStore, pruneLocalRoots, readReady, verifyStore } from "./restore.mjs";
import { gitInfo, gitSync } from "./git-sync.mjs";

function atomicWriteJson(file, value) {
  const tmp = `${file}.tmp-${randomBytes(6).toString("hex")}`;
  writeFileSync(tmp, Buffer.from(JSON.stringify(value, null, 2) + "\n", "utf8"), { mode: 0o600 });
  renameSync(tmp, file);
}

function remoteRoot(remote, path) {
  const r = String(remote).replace(/\/+$/, "");
  const p = String(path ?? "").replace(/^\/+/, "");
  return p ? `${r}/${p}` : r;
}

function parseSecondaryRemotes(opts) {
  const parsed = [];
  const secondaryList = String(opts.secondaryRemotes ?? process.env.CONTENT_SECONDARY_REMOTES ?? "").trim();
  if (!secondaryList) return parsed;
  // Parse comma-separated entries, each like "remoteName:subPath" or just "remoteName"
  let index = 0;
  for (const entry of secondaryList.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(":");
    const remote = colonIdx === -1 ? trimmed : trimmed.slice(0, colonIdx);
    const path = colonIdx === -1 ? undefined : trimmed.slice(colonIdx + 1);
    if (!remote || !remote.trim()) continue;
    index += 1;
    parsed.push({
      name: `secondary-${index}`,
      remote: remote.trim(),
      path: path ? path.trim() : opts.secondaryPath ?? process.env.CONTENT_SECONDARY_PATH ?? "coord-content/store",
    });
  }
  return parsed;
}

function resolveTargets(opts) {
  const targets = [];
  const b2Remote = opts.b2Remote ?? process.env.CONTENT_B2_REMOTE;
  if (b2Remote && String(b2Remote).trim()) {
    targets.push({
      name: "b2",
      remote: b2Remote,
      path: opts.b2Path ?? process.env.CONTENT_B2_PATH ?? "coord-content/store",
    });
  }
  // Multi-secondary support via CONTENT_SECONDARY_REMOTES (comma-separated)
  // e.g. CONTENT_SECONDARY_REMOTES="dropbox:OpenCode,protondrive:OpenCode,pcloud:OpenCode"
  const multiSecondaries = parseSecondaryRemotes(opts);
  targets.push(...multiSecondaries);

  // Backward compatibility: single CONTENT_SECONDARY_REMOTE
  // Only add if no multi-secondaries were configured
  if (multiSecondaries.length === 0) {
    const secondaryRemote = opts.secondaryRemote ?? process.env.CONTENT_SECONDARY_REMOTE;
    if (secondaryRemote && String(secondaryRemote).trim()) {
      targets.push({
        name: "secondary",
        remote: secondaryRemote,
        path: opts.secondaryPath ?? process.env.CONTENT_SECONDARY_PATH ?? "coord-content/store",
      });
    }
  }
  return targets;
}

function resolveKey(opts) {
  const raw = opts.key ?? process.env.CONTENT_KEY_B64 ?? "";
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("CONTENT_KEY_B64 must decode to exactly 32 bytes (base64)");
  }
  return key;
}

function resolveStore(opts) {
  return opts.storeDir
    ?? process.env.CONTENT_STORE_DIR
    ?? (existsSync("/data") ? "/data/.content-sync/store" : join(tmpdir(), "content-sync-store"));
}

function readManifestSafe(storeDir, hash) {
  try {
    return readManifest(storeDir, hash);
  } catch {
    return null;
  }
}

function writeReadyMarker(storeDir, data) {
  atomicWriteJson(join(storeDir, "ready.json"), {
    ...data,
    verifiedAt: new Date().toISOString(),
  });
}

function pruneStore(storeDir, keepHashes) {
  const keep = new Set(keepHashes.filter(Boolean));
  const keepBlobs = new Set();
  for (const hash of keep) {
    const manifest = readManifestSafe(storeDir, hash);
    if (!manifest) continue;
    for (const blob of referencedBlobs(manifest)) keepBlobs.add(blob);
  }
  const removedManifests = [];
  const removedBlobs = [];
  for (const hash of listManifestFiles(storeDir)) {
    if (keep.has(hash)) continue;
    removeManifest(storeDir, hash);
    removedManifests.push(hash);
  }
  for (const blob of listBlobFiles(storeDir)) {
    if (keepBlobs.has(blob)) continue;
    removeBlob(storeDir, blob);
    removedBlobs.push(blob);
  }
  return { removedManifests, removedBlobs };
}

export async function syncOnce(opts) {
  const roots = opts.roots ?? defaultRoots();
  const storeDir = resolveStore(opts);
  const key = resolveKey(opts);
  const targets = resolveTargets(opts);
  if (targets.length === 0 && !opts.allowLocal) {
    throw new Error("no remotes configured (set CONTENT_B2_REMOTE or pass --b2-remote)");
  }
  // `destructive` (rclone sync) prunes remote orphans and must only run on the
  // active writer. Standby nodes use additive `rcloneCopy` (no prune) so two
  // nodes never delete each other's referenced blobs.
  const destructive = opts.destructive !== false;
  const doPrune = opts.prune !== false;
  ensureStore(storeDir);

  const previousCurrent = readCurrent(storeDir);
  const previousManifest = previousCurrent?.hash ? readManifestSafe(storeDir, previousCurrent.hash) : null;

  let gitResult = { ok: true, changed: false, skipped: !opts.gitRepo };
  let info = null;
  if (opts.gitRepo) {
    if (opts.git !== false) {
      gitResult = gitSync(opts.gitRepo, {
        remote: opts.gitRemote ?? "origin",
        message: opts.gitMessage ?? `content sync ${new Date().toISOString()}`,
      });
    }
    info = gitInfo(opts.gitRepo);
  }

  const now = opts.now ?? new Date().toISOString();
  const { manifest } = await buildManifest({
    roots,
    key,
    storeDir,
    oldManifest: previousManifest,
    chunkSize: opts.chunkSize ?? 4 * 1024 * 1024,
    now,
    nodeId: opts.nodeId ?? process.env.CONTENT_NODE_ID ?? hostname(),
    keyId: opts.keyId ?? process.env.CONTENT_KEY_ID ?? "default",
    git: info,
    excludeRules: EXCLUDE_RULES,
  });

  writeManifest(storeDir, manifest);
  writeCurrent(storeDir, {
    schema: 1,
    hash: manifest.hash,
    previous: previousManifest?.hash ?? null,
    createdAt: manifest.createdAt,
    nodeId: manifest.nodeId,
    fileCount: manifest.fileCount,
    bytes: manifest.bytes,
  });

  const uploads = {};
  const verified = {};
  for (const target of targets) {
    const remote = remoteRoot(target.remote, target.path);
    try {
      (destructive ? rcloneSync : rcloneCopy)(storeDir, remote);
      uploads[target.name] = destructive ? "synced" : "copied";
    } catch (e) {
      uploads[target.name] = `failed: ${e.message}`;
    }
  }
  for (const target of targets) {
    const remote = remoteRoot(target.remote, target.path);
    try {
      const remoteCurrent = readRemoteJson(remote, "current.json");
      verified[target.name] = remoteCurrent?.hash === manifest.hash;
    } catch {
      verified[target.name] = false;
    }
  }

  const allVerified = targets.length > 0 && targets.every((t) => verified[t.name] === true);
  let pruned = { removedManifests: [], removedBlobs: [] };
  let resync = {};
  if (allVerified && doPrune) {
    pruned = pruneStore(storeDir, [manifest.hash, previousManifest?.hash].filter(Boolean));
    for (const target of targets) {
      const remote = remoteRoot(target.remote, target.path);
      try {
        (destructive ? rcloneSync : rcloneCopy)(storeDir, remote);
        resync[target.name] = destructive ? "synced+pruned" : "copied";
      } catch (e) {
        resync[target.name] = `prune-sync-failed: ${e.message}`;
      }
    }
  }

  const ready = allVerified || targets.some((t) => verified[t.name] === true);
  if (ready) {
    writeReadyMarker(storeDir, {
      manifestHash: manifest.hash,
      previous: previousManifest?.hash ?? null,
      createdAt: manifest.createdAt,
      nodeId: manifest.nodeId,
      fileCount: manifest.fileCount,
      bytes: manifest.bytes,
      complete: allVerified,
      stores: uploads,
      verified,
      pruned,
      resync,
      git: gitResult,
    });
  }

  return {
    ok: ready,
    complete: allVerified,
    manifestHash: manifest.hash,
    previous: previousManifest?.hash ?? null,
    createdAt: manifest.createdAt,
    fileCount: manifest.fileCount,
    bytes: manifest.bytes,
    uploads,
    verified,
    pruned,
    resync,
    git: gitResult,
    storeDir,
  };
}

export function bootstrapOnce(opts) {
  const roots = opts.roots ?? defaultRoots();
  const storeDir = resolveStore(opts);
  const key = resolveKey(opts);
  const targets = resolveTargets(opts);
  if (targets.length === 0) throw new Error("no remotes configured to bootstrap from");

  if (opts.skipIfReady) {
    const ready = readReady(storeDir);
    const current = readCurrent(storeDir);
    if (ready?.manifestHash && current?.hash && existsSync(join(storeDir, "manifests", `${current.hash}.json`))) {
      return { ok: true, skipped: true, ready, storeDir };
    }
  }

  ensureStore(storeDir);
  let lastError = null;
  for (const target of targets) {
    const remote = remoteRoot(target.remote, target.path);
    const staging = mkdtempSync(join(tmpdir(), "content-bootstrap-"));
    try {
      rcloneFetch(remote, staging);
      const current = readCurrent(staging);
      if (!current?.hash) throw new Error("remote store has no current.json");
      const manifest = readManifest(staging, current.hash);
      verifyStore(staging, manifest, key);
      assembleStore({ storeDir: staging, manifest, key, roots, writeReady: false });
      // Materialize the blob/manifest store locally so future syncs can reuse
      // blobs, then mark this node ready with the restored manifest.
      rcloneCopy(staging, storeDir);
      writeCurrent(storeDir, current);
      writeManifest(storeDir, manifest);
      if (opts.prune !== false) {
        pruneLocalRoots({ roots, manifest, excludeRules: EXCLUDE_RULES });
      }
      writeReadyMarker(storeDir, {
        manifestHash: manifest.hash,
        previous: current.previous ?? null,
        createdAt: manifest.createdAt,
        nodeId: manifest.nodeId,
        fileCount: manifest.fileCount,
        bytes: manifest.bytes,
        complete: true,
        bootstrappedFrom: target.name,
      });
      return {
        ok: true,
        source: target.name,
        manifestHash: manifest.hash,
        previous: current.previous ?? null,
        fileCount: manifest.fileCount,
        bytes: manifest.bytes,
        storeDir,
      };
    } catch (e) {
      lastError = e;
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }
  throw new Error(`bootstrap failed from all remotes: ${lastError?.message ?? lastError}`);
}

export function verifyLocal(opts) {
  const storeDir = resolveStore(opts);
  const key = resolveKey(opts);
  const current = readCurrent(storeDir);
  if (!current?.hash) return { ok: false, error: "no current manifest" };
  let manifest;
  try {
    manifest = readManifest(storeDir, current.hash);
  } catch (e) {
    return { ok: false, error: `manifest unreadable: ${e.message}` };
  }
  try {
    const result = verifyStore(storeDir, manifest, key);
    return { ok: true, manifestHash: manifest.hash, ...result, ready: readReady(storeDir) };
  } catch (e) {
    return { ok: false, error: e.message, manifestHash: manifest.hash };
  }
}

export function verifyRemotes(opts) {
  const targets = resolveTargets(opts);
  const out = {};
  for (const target of targets) {
    const remote = remoteRoot(target.remote, target.path);
    try {
      const current = readRemoteJson(remote, "current.json");
      out[target.name] = { ok: true, hash: current?.hash ?? null, previous: current?.previous ?? null };
    } catch (e) {
      out[target.name] = { ok: false, error: e.message };
    }
  }
  return out;
}

function signatureWalk(root, sink) {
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
      const full = join(dir, ent.name);
      const isDir = ent.isDirectory();
      if (!isDir && !ent.isFile()) continue;
      const isSidecar = /\.(db|sqlite|sqlite3)-(wal|shm|journal)$/i.test(relPath);
      if (!isDir && isExcluded(root.name, relPath, false) && !isSidecar) continue;
      if (isDir && isExcluded(root.name, relPath, true)) continue;
      let stat;
      try {
        stat = statSync(full);
      } catch {
        continue;
      }
      if (isDir) {
        visit(full, relPath);
      } else {
        sink.push(`${root.name}\0${relPath}\0${stat.size}\0${stat.mtimeMs}\0${stat.ctimeMs}`);
      }
    }
  };
  visit(root.path, "");
}

export function computeSignature(roots = defaultRoots()) {
  const parts = [];
  for (const root of roots) {
    if (!existsSync(root.path)) {
      parts.push(`${root.name}\0MISSING`);
      continue;
    }
    signatureWalk(root, parts);
  }
  return createHash("sha256").update(parts.join("\n"), "utf8").digest("hex");
}

export function status(opts) {
  const storeDir = resolveStore(opts);
  const current = readCurrent(storeDir);
  const ready = readReady(storeDir);
  const remotes = verifyRemotes(opts);
  return {
    local: current ? { hash: current.hash, previous: current.previous, fileCount: current.fileCount, bytes: current.bytes, createdAt: current.createdAt } : null,
    ready,
    remotes,
    storeDir,
  };
}

export async function watchOnce(opts, { shouldStop = () => false, log = console.error } = {}) {
  const roots = opts.roots ?? defaultRoots();
  let lastGood = opts.initialSignature ?? computeSignature(roots);
  let failures = 0;
  while (!shouldStop()) {
    const signature = computeSignature(roots);
    if (signature !== lastGood) {
      // Debounce: wait for the app to settle before snapshotting.
      await new Promise((r) => setTimeout(r, opts.debounceMs ?? 5000));
      if (shouldStop()) return { ok: true, stopped: true };
      try {
        const result = await syncOnce(opts);
        if (result.ok) {
          lastGood = computeSignature(roots);
          failures = 0;
          log(`content-sync: ${result.manifestHash} files=${result.fileCount} bytes=${result.bytes} complete=${result.complete}`);
        } else {
          failures += 1;
          log(`content-sync: degraded/failed complete=${result.complete} verified=${JSON.stringify(result.verified)} (${failures})`);
        }
      } catch (e) {
        failures += 1;
        log(`content-sync: error: ${e.message}`);
      }
    } else if (failures > 0 && opts.retryEveryMs) {
      await new Promise((r) => setTimeout(r, opts.retryEveryMs));
      try {
        const result = await syncOnce(opts);
        if (result.ok) {
          lastGood = computeSignature(roots);
          failures = 0;
          log(`content-sync: recovered ${result.manifestHash}`);
        }
      } catch (e) {
        log(`content-sync: retry error: ${e.message}`);
      }
    } else {
      await new Promise((r) => setTimeout(r, opts.intervalMs ?? 5000));
    }
  }
  return { ok: true, stopped: true };
}