// rclone-backed remote store. The same content-addressed store directory is
// mirrored to B2 and Proton Drive. rclone handles provider credentials/transport;
// this module only wraps sync/copy/current reads/checks and keeps errors typed.
//
// Writer policy: `sync` is destructive by design and must only run on the active
// writer. Followers use `fetchStore`/`remoteCurrent` (non-destructive).

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export class RcloneError extends Error {
  constructor(message, { stderr = null, code = null } = {}) {
    super(message);
    this.name = "RcloneError";
    this.code = code ?? "rclone-failed";
    this.stderr = stderr;
  }
}

export function runRclone(args, { timeout = 30 * 60 * 1000 } = {}) {
  const result = spawnSync("rclone", args, {
    encoding: "utf8",
    timeout,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) {
    throw new RcloneError(`rclone did not run: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new RcloneError(`rclone ${args[0] ?? ""} exited ${result.status}`, {
      stderr: (result.stderr ?? "").trim().slice(0, 4000) || null,
      code: result.status,
    });
  }
  return result.stdout ?? "";
}

export function rcloneSync(localDir, remote, { timeout } = {}) {
  // Destructive sync: removes remote objects absent locally. Writer only.
  runRclone(["sync", localDir, remote, "--transfers", "4", "--checkers", "8", "--retries", "3", "--low-level-retries", "10", "--timeout", "60s"], { timeout });
}

export function rcloneCopy(localDir, remote, { timeout } = {}) {
  // Non-destructive copy: never deletes remote objects. Follower/bootstrap helper.
  runRclone(["copy", localDir, remote, "--transfers", "4", "--checkers", "8", "--retries", "3", "--low-level-retries", "10", "--timeout", "60s"], { timeout });
}
export function rcloneFetch(remote, localDir, { timeout } = {}) {
  // Download a remote store into a fresh/local directory. Non-destructive to the remote.
  runRclone(["sync", remote, localDir, "--transfers", "4", "--checkers", "8", "--retries", "3", "--low-level-retries", "10", "--timeout", "60s"], { timeout });
}

export function readRemoteJson(remote, remotePath, { timeout } = {}) {
  const out = runRclone(["cat", `${remote}/${remotePath}`], { timeout });
  try {
    return JSON.parse(out);
  } catch {
    throw new RcloneError(`remote JSON is not valid: ${remotePath}`);
  }
}

export function rcloneCheck(localDir, remote, { sizeOnly = true, timeout } = {}) {
  const args = ["check", localDir, remote, "--one-way"];
  if (sizeOnly) args.push("--size");
  runRclone(args, { timeout });
}

export function remoteHas(remote, remotePath, { timeout } = {}) {
  const result = spawnSync("rclone", ["lsf", "--json", `${remote}/${remotePath}`], {
    encoding: "utf8",
    timeout,
    maxBuffer: 1024 * 1024,
  });
  if (result.error || result.status !== 0) return false;
  try {
    const entries = JSON.parse(result.stdout || "[]");
    return Array.isArray(entries) && entries.length > 0;
  } catch {
    return false;
  }
}

export function rclonePutJson(remote, remotePath, value) {
  const dir = mkdtempSync(join(tmpdir(), "rclone-put-"));
  try {
    const file = join(dir, "payload.json");
    writeFileSync(file, Buffer.from(JSON.stringify(value) + "\n", "utf8"), { mode: 0o600 });
    runRclone(["copyto", file, `${remote}/${remotePath}`]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function rcloneDeleteFile(remotePath, { timeout } = {}) {
  runRclone(["deletefile", remotePath], { timeout });
}
