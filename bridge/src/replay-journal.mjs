import { createHash, randomBytes } from "node:crypto";
import { mkdir, open, readFile, lstat, rename, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import process from "node:process";

const STATE_VERSION = 1;
const MAX_ENTRIES = 20_000;
const MAX_STATE_FILE_BYTES = 4 * 1024 * 1024;

function nonceDigest(nonce) {
  return createHash("sha256").update(nonce, "utf8").digest("hex");
}

async function processStartToken(pid) {
  try {
    const stat = await readFile(`/proc/${pid}/stat`, "utf8");
    const end = stat.lastIndexOf(")");
    if (end < 0) return null;
    const fields = stat.slice(end + 1).trim().split(/\s+/);
    return fields[19] || null;
  } catch {
    return null;
  }
}

async function lockOwnerIsAlive(lock) {
  if (!Number.isSafeInteger(lock?.pid) || lock.pid <= 0) return false;
  try {
    process.kill(lock.pid, 0);
  } catch (error) {
    if (error?.code === "ESRCH") return false;
    if (error?.code !== "EPERM") return false;
  }
  if (typeof lock.processStart !== "string") return true;
  const actualStart = await processStartToken(lock.pid);
  return actualStart === null || actualStart === lock.processStart;
}

function validateState(state) {
  return state && state.version === STATE_VERSION && Array.isArray(state.entries) &&
    state.entries.length <= MAX_ENTRIES && state.entries.every((entry) =>
      typeof entry.id === "string" &&
      typeof entry.nonceHash === "string" &&
      /^[a-f0-9]{64}$/.test(entry.nonceHash) &&
      Number.isSafeInteger(entry.expiresAt) &&
      Number.isSafeInteger(entry.acceptedAt)
    );
}

export class ReplayJournal {
  constructor(directory, state, lockPath, lockToken) {
    this.directory = directory;
    this.statePath = join(directory, "replay-journal.json");
    this.lockPath = lockPath;
    this.lockToken = lockToken;
    this.state = state;
    this.closed = false;
  }

  static async open(directory) {
    const resolvedDirectory = resolve(directory);
    await mkdir(resolvedDirectory, { recursive: true, mode: 0o700 });
    const dirInfo = await lstat(resolvedDirectory);
    if (!dirInfo.isDirectory() || dirInfo.isSymbolicLink()) {
      throw new Error("Journal directory must be a real directory");
    }
    await import("node:fs/promises").then(({ chmod }) => chmod(resolvedDirectory, 0o700));

    const lockPath = join(resolvedDirectory, "replay-journal.lock");
    const lockToken = randomBytes(24).toString("hex");
    const lockPayload = {
      pid: process.pid,
      processStart: await processStartToken(process.pid),
      createdAt: Date.now(),
      token: lockToken,
    };

    let lockHandle;
    try {
      lockHandle = await open(lockPath, "wx", 0o600);
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      let existing;
      try {
        const lockInfo = await lstat(lockPath);
        if (!lockInfo.isFile() || lockInfo.isSymbolicLink() || lockInfo.size > 4096) {
          throw new Error("unsafe_lock_file");
        }
        existing = JSON.parse(await readFile(lockPath, "utf8"));
      } catch {
        throw new Error("Journal lock is unreadable; refusing unsafe recovery");
      }
      if (await lockOwnerIsAlive(existing)) throw new Error("Replay journal is already in use");
      await unlink(lockPath);
      lockHandle = await open(lockPath, "wx", 0o600);
    }

    try {
      await lockHandle.writeFile(JSON.stringify(lockPayload), "utf8");
      await lockHandle.sync();
    } finally {
      await lockHandle.close();
    }

    try {
      const statePath = join(resolvedDirectory, "replay-journal.json");
      let state = { version: STATE_VERSION, entries: [] };
      try {
        const fileInfo = await lstat(statePath);
        if (!fileInfo.isFile() || fileInfo.isSymbolicLink()) {
          throw new Error("Replay journal state must be a regular file");
        }
        if (fileInfo.size > MAX_STATE_FILE_BYTES) {
          throw new Error("Replay journal state is too large");
        }
        await import("node:fs/promises").then(({ chmod }) => chmod(statePath, 0o600));
        state = JSON.parse(await readFile(statePath, "utf8"));
        if (!validateState(state)) throw new Error("Replay journal state is invalid");
      } catch (error) {
        if (error?.code !== "ENOENT") throw error;
      }
      return new ReplayJournal(resolvedDirectory, state, lockPath, lockToken);
    } catch (error) {
      await unlink(lockPath).catch(() => {});
      throw error;
    }
  }

  hasTaskId(id, now = Date.now()) {
    if (this.closed) throw new Error("Replay journal is closed");
    return this.state.entries.some((entry) => entry.id === id && entry.expiresAt > now);
  }

  async consume({ id, nonce, expiresAt }, now = Date.now()) {
    if (this.closed) throw new Error("Replay journal is closed");
    if (typeof id !== "string" || !id || typeof nonce !== "string" || !nonce ||
        !Number.isSafeInteger(expiresAt) || expiresAt <= now) {
      return { accepted: false, reason: "invalid_replay_record" };
    }

    this.state.entries = this.state.entries.filter((entry) => entry.expiresAt > now);
    const digest = nonceDigest(nonce);
    if (this.state.entries.some((entry) => entry.id === id || entry.nonceHash === digest)) {
      return { accepted: false, reason: "replay_detected" };
    }
    if (this.state.entries.length >= MAX_ENTRIES) {
      return { accepted: false, reason: "journal_capacity_reached" };
    }

    this.state.entries.push({ id, nonceHash: digest, expiresAt, acceptedAt: now });
    await this.#persist();
    return { accepted: true };
  }

  async #persist() {
    const target = this.statePath;
    const temporary = `${target}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`;
    let handle;
    try {
      handle = await open(temporary, "wx", 0o600);
      await handle.writeFile(JSON.stringify(this.state), "utf8");
      await handle.sync();
      await handle.close();
      handle = null;
      await rename(temporary, target);
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      await unlink(temporary).catch(() => {});
      throw error;
    }
    const directoryHandle = await open(dirname(target), "r");
    try {
      await directoryHandle.sync();
    } finally {
      await directoryHandle.close();
    }
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    try {
      const lock = JSON.parse(await readFile(this.lockPath, "utf8"));
      if (lock.token === this.lockToken) await unlink(this.lockPath);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
}
