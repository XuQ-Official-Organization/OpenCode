// Writer lease stored in the content remote.
//
// Only one node may run the destructive content-sync watcher at a time.
// The lease holder runs destructive sync; all other nodes poll for the
// lease and take over if the holder stops renewing. This keeps the
// content-addressed store consistent without a single point of failure:
//
//   - bootstrap may run on any node (restores; does not write the remote).
//   - destructive sync requires holding the lease on the primary remote.
//   - the lease has a TTL and a heartbeat, so a dead holder expires.
//
// Stored at <primary-remote>/_coordinator/writer.json
//   {"token": "...", "nodeId": "...", "expiresAt": <epoch-ms>}

import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  readRemoteJson,
  runRclone,
} from "./remote.mjs";

export class LeaseError extends Error {
  constructor(message) { super(message); this.name = "LeaseError"; }
}

export function createLease({
  remote,                // already-rooted remote string, e.g. "b2:bucket/coord-content/store"
  remotePath = "_coordinator/writer.json",
  nodeId = require("node:os").hostname(),
  ttlMs = 60_000,
  now = Date.now,
} = {}) {
  const token = randomUUID();
  let held = false;
  let lost = false;

  function url() {
    return `${remote.replace(/\/+$/, "")}/${remotePath.replace(/^\/+/, "")}`;
  }

  async function read() {
    try {
      const v = await Promise.resolve(readRemoteJson(remote, remotePath));
      return v ?? null;
    } catch {
      return null;
    }
  }

  function writeJson(value) {
    const dir = mkdtempSync(join(tmpdir(), "content-lease-"));
    try {
      const file = join(dir, "lease.json");
      writeFileSync(file, Buffer.from(JSON.stringify(value) + "\n", "utf8"), { mode: 0o600 });
      runRclone(["copyto", file, url()]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  async function acquire() {
    const existing = await read();
    if (
      existing &&
      typeof existing.expiresAt === "number" &&
      existing.expiresAt > now() &&
      existing.token !== token
    ) {
      return false; // valid lease held by someone else
    }
    try {
      writeJson({ token, nodeId, expiresAt: now() + ttlMs });
    } catch (e) {
      throw new LeaseError(`lease acquire write failed: ${e.message}`);
    }
    const check = await read();
    held = check != null && check.token === token && typeof check.expiresAt === "number" && check.expiresAt > now();
    return held;
  }

  async function renew() {
    if (!held) return false;
    const existing = await read();
    if (!existing || existing.token !== token || typeof existing.expiresAt !== "number") {
      held = false; lost = true;
      return false;
    }
    try {
      writeJson({ token, nodeId, expiresAt: now() + ttlMs });
    } catch (e) {
      // Treat a transient renewal failure as losing the lease; stop to let
      // another node take over.
      held = false; lost = true;
      return false;
    }
    held = true;
    return true;
  }

  async function release() {
    if (!held) return;
    const existing = await read();
    if (existing && existing.token === token) {
      try {
        runRclone(["deletefile", url()]);
      } catch { /* ignore */ }
    }
    held = false;
  }

  return {
    acquire,
    renew,
    release,
    isHeld: () => held,
    isLost: () => lost,
    nodeId,
  };
}
