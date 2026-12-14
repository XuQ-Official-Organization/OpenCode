import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCallback, createHash, generateKeyPairSync, createPrivateKey, createPublicKey } from "node:crypto";
import { promisify } from "node:util";
import { mkdir, open, readFile, lstat, rename, chmod, unlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const scrypt = promisify(scryptCallback);
const STORE_VERSION = 1;
const AAD = Buffer.from("auxqent-bridge-task-store-v1", "utf8");
const MAX_TASKS = 48;
const TASK_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_PLAINTEXT_BYTES = 2 * 1024 * 1024;
const MAX_STORE_FILE_BYTES = 3 * 1024 * 1024;
const STATES = new Set(["staged", "received", "queued", "completed", "failed", "cancelled", "rejected"]);
const TRANSITIONS = {
  staged: new Set(["received", "failed", "rejected"]),
  received: new Set(["queued", "failed", "cancelled", "rejected"]),
  queued: new Set(["completed", "failed", "cancelled"]),
  failed: new Set(),
  completed: new Set(),
  cancelled: new Set(),
  rejected: new Set(),
};

function validatePassphrase(passphrase) {
  if (typeof passphrase !== "string" || Buffer.byteLength(passphrase, "utf8") < 12) {
    throw new Error("task_store_passphrase_too_short");
  }
}

function validateTask(task) {
  return task && typeof task === "object" &&
    typeof task.id === "string" && /^[A-Za-z0-9_-]{12,80}$/.test(task.id) &&
    ["diagnostic", "task.plan", "task.execute"].includes(task.action) &&
    typeof task.repository === "string" &&
    Number.isSafeInteger(task.issuedAt) &&
    Number.isSafeInteger(task.expiresAt) &&
    task.expiresAt > task.issuedAt &&
    task.payload && typeof task.payload === "object" && !Array.isArray(task.payload) &&
    Buffer.byteLength(JSON.stringify(task), "utf8") <= 32 * 1024;
}

function validateState(state) {
  if (!state || state.version !== STORE_VERSION || !Array.isArray(state.tasks) || state.tasks.length > MAX_TASKS) {
    return false;
  }
  const keypair = state.taskKeypair ?? null;
  if (keypair !== null) {
    if (!keypair || typeof keypair.publicKey !== "string" || typeof keypair.privateKey !== "string") return false;
    try {
      const privateKey = createPrivateKey(keypair.privateKey);
      const publicKey = createPublicKey(keypair.publicKey);
      if (privateKey.asymmetricKeyType !== "x25519" || publicKey.asymmetricKeyType !== "x25519") return false;
      const derived = createPublicKey(privateKey).export({ type: "spki", format: "pem" });
      if (derived !== keypair.publicKey) return false;
    } catch { return false; }
  }
  const ids = new Set();
  return state.tasks.every((entry) => {
    if (!entry || !validateTask(entry.task) || !STATES.has(entry.state) ||
        !Number.isSafeInteger(entry.receivedAt) || !Number.isSafeInteger(entry.updatedAt) ||
        (entry.sessionId !== null && typeof entry.sessionId !== "string") ||
        (entry.messageId !== null && typeof entry.messageId !== "string")) return false;
    if (ids.has(entry.task.id)) return false;
    ids.add(entry.task.id);
    return true;
  });
}

function taskDigest(task) {
  return createHash("sha256").update(JSON.stringify(task), "utf8").digest("hex");
}

function retainTaskEntry(entry, now) {
  if (["staged", "received"].includes(entry.state) && entry.task.expiresAt <= now) return false;
  if (["queued", "completed", "failed", "cancelled", "rejected"].includes(entry.state) &&
      now - entry.updatedAt > TASK_RETENTION_MS) return false;
  return true;
}

export class EncryptedTaskStore {
  constructor(filePath, salt, key, state) {
    this.filePath = resolve(filePath);
    this.salt = salt;
    this.key = key;
    this.state = state;
    this.closed = false;
  }

  static async open(filePath, passphrase) {
    validatePassphrase(passphrase);
    const target = resolve(filePath);
    const directory = dirname(target);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const directoryInfo = await lstat(directory);
    if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) {
      throw new Error("task_store_directory_unsafe");
    }
    await chmod(directory, 0o700);

    let salt;
    let key;
    let state = { version: STORE_VERSION, tasks: [], taskKeypair: null };
    try {
      const info = await lstat(target);
      if (!info.isFile() || info.isSymbolicLink()) throw new Error("task_store_file_unsafe");
      if (info.size > MAX_STORE_FILE_BYTES) throw new Error("task_store_file_too_large");
      await chmod(target, 0o600);
      const record = JSON.parse(await readFile(target, "utf8"));
      if (record?.version !== STORE_VERSION || record?.kdf !== "scrypt-16384-8-1" ||
          record?.cipher !== "aes-256-gcm") throw new Error("task_store_unsupported_format");
      salt = Buffer.from(record.salt, "base64");
      const iv = Buffer.from(record.iv, "base64");
      const tag = Buffer.from(record.tag, "base64");
      const ciphertext = Buffer.from(record.ciphertext, "base64");
      if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16 || ciphertext.length > MAX_PLAINTEXT_BYTES) {
        throw new Error("task_store_corrupt");
      }

      const input = Buffer.from(passphrase, "utf8");
      try {
        key = await scrypt(input, salt, 32, { N: 16_384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 });
      } finally {
        input.fill(0);
      }

      let plaintext;
      try {
        const decipher = createDecipheriv("aes-256-gcm", key, iv);
        decipher.setAAD(AAD);
        decipher.setAuthTag(tag);
        plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      } catch {
        throw new Error("task_store_unlock_failed");
      }
      try {
        state = JSON.parse(plaintext.toString("utf8"));
      } finally {
        plaintext.fill(0);
      }
      if (!validateState(state)) throw new Error("task_store_state_invalid");
    } catch (error) {
      if (error?.code === "ENOENT") {
        salt = randomBytes(16);
        const input = Buffer.from(passphrase, "utf8");
        try {
          key = await scrypt(input, salt, 32, { N: 16_384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 });
        } finally {
          input.fill(0);
        }
      } else {
        key?.fill(0);
        throw error;
      }
    }

    const store = new EncryptedTaskStore(target, salt, key, state);
    if (state.tasks.length === 0) {
      try {
        await store.#persist();
      } catch (error) {
        key.fill(0);
        throw error;
      }
    }
    return store;
  }

  async put(task, now = Date.now()) {
    this.#assertOpen();
    if (!validateTask(task) || task.expiresAt <= now) throw new Error("task_store_invalid_or_expired_task");

    const originalTasks = this.state.tasks;
    const retainedTasks = originalTasks.filter((entry) => retainTaskEntry(entry, now));
    this.state.tasks = retainedTasks;
    const existing = retainedTasks.find((entry) => entry.task.id === task.id);
    if (existing) {
      if (taskDigest(existing.task) !== taskDigest(task)) {
        this.state.tasks = originalTasks;
        throw new Error("task_store_task_id_conflict");
      }
      if (retainedTasks.length !== originalTasks.length) {
        try {
          await this.#persist();
        } catch (error) {
          this.state.tasks = originalTasks;
          throw error;
        }
      }
      return { stored: false, existing: true, state: existing.state };
    }
    if (retainedTasks.length >= MAX_TASKS) {
      this.state.tasks = originalTasks;
      throw new Error("task_store_capacity_reached");
    }
    this.state.tasks.push({
      task: JSON.parse(JSON.stringify(task)),
      state: "staged",
      receivedAt: now,
      updatedAt: now,
      sessionId: null,
      messageId: null,
      resultCode: null,
    });
    try {
      await this.#persist();
    } catch (error) {
      this.state.tasks = originalTasks;
      throw error;
    }
    return { stored: true, existing: false, state: "staged" };
  }

  async removeStaged(taskId) {
    this.#assertOpen();
    const index = this.state.tasks.findIndex((entry) => entry.task.id === taskId);
    if (index < 0 || this.state.tasks[index].state !== "staged") return false;
    const previous = this.state.tasks;
    this.state.tasks = previous.filter((entry) => entry.task.id !== taskId);
    try {
      await this.#persist();
    } catch (error) {
      this.state.tasks = previous;
      throw error;
    }
    return true;
  }

  async getOrCreateTaskKeypair() {
    this.#assertOpen();
    if (!this.state.taskKeypair) {
      const pair = generateKeyPairSync("x25519");
      const previous = this.state.taskKeypair;
      this.state.taskKeypair = {
        publicKey: pair.publicKey.export({ type: "spki", format: "pem" }),
        privateKey: pair.privateKey.export({ type: "pkcs8", format: "pem" }),
      };
      try {
        await this.#persist();
      } catch (error) {
        this.state.taskKeypair = previous;
        throw error;
      }
    }
    return { ...this.state.taskKeypair };
  }

  get(taskId) {
    this.#assertOpen();
    const entry = this.state.tasks.find((item) => item.task.id === taskId);
    return entry ? JSON.parse(JSON.stringify(entry)) : null;
  }

  listPending(now = Date.now()) {
    this.#assertOpen();
    return this.state.tasks
      .filter((entry) => entry.state === "received" && entry.task.expiresAt > now)
      .map((entry) => JSON.parse(JSON.stringify(entry)));
  }

  async transition(taskId, nextState, details = {}, now = Date.now()) {
    this.#assertOpen();
    const entry = this.state.tasks.find((item) => item.task.id === taskId);
    if (!entry) throw new Error("task_store_task_not_found");
    if (!STATES.has(nextState) || !TRANSITIONS[entry.state].has(nextState)) {
      throw new Error("task_store_invalid_state_transition");
    }
    const previous = JSON.parse(JSON.stringify(entry));
    if (nextState === "queued") {
      if (typeof details.sessionId !== "string" || !/^ses_[A-Za-z0-9_-]{8,100}$/.test(details.sessionId) ||
          typeof details.messageId !== "string" || !/^msg_[A-Za-z0-9_-]{8,100}$/.test(details.messageId)) {
        throw new Error("task_store_queue_reference_invalid");
      }
      entry.sessionId = details.sessionId;
      entry.messageId = details.messageId;
    }
    if (["failed", "rejected"].includes(nextState)) {
      if (typeof details.resultCode !== "string" || !/^[a-z0-9_:-]{1,80}$/i.test(details.resultCode)) {
        throw new Error("task_store_result_code_invalid");
      }
      entry.resultCode = details.resultCode;
    }
    if (nextState === "completed" && details.resultCode !== undefined) {
      if (typeof details.resultCode !== "string" || !/^[a-z0-9_:-]{1,80}$/i.test(details.resultCode)) {
        throw new Error("task_store_result_code_invalid");
      }
      entry.resultCode = details.resultCode;
    }
    entry.state = nextState;
    entry.updatedAt = now;
    try {
      await this.#persist();
    } catch (error) {
      Object.assign(entry, previous);
      throw error;
    }
    return JSON.parse(JSON.stringify(entry));
  }

  async #persist() {
    const plaintext = JSON.stringify(this.state);
    if (Buffer.byteLength(plaintext, "utf8") > MAX_PLAINTEXT_BYTES) {
      throw new Error("task_store_capacity_reached");
    }
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(AAD);
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const record = JSON.stringify({
      version: STORE_VERSION,
      kdf: "scrypt-16384-8-1",
      cipher: "aes-256-gcm",
      salt: this.salt.toString("base64"),
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64"),
    });
    ciphertext.fill(0);
    const temporary = `${this.filePath}.${randomBytes(8).toString("hex")}.tmp`;
    let renamed = false;
    let handle;
    try {
      handle = await open(temporary, "wx", 0o600);
      await handle.writeFile(record, "utf8");
      await handle.sync();
      await handle.close();
      handle = null;
      await rename(temporary, this.filePath);
      renamed = true;
      const directoryHandle = await open(dirname(this.filePath), "r");
      try {
        await directoryHandle.sync();
      } finally {
        await directoryHandle.close();
      }
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      if (!renamed) await unlink(temporary).catch(() => {});
      throw error;
    }
  }

  #assertOpen() {
    if (this.closed) throw new Error("task_store_closed");
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.key.fill(0);
    this.salt.fill(0);
    this.state = { version: STORE_VERSION, tasks: [], taskKeypair: null };
  }
}
