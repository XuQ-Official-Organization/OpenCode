import { randomBytes, createCipheriv, createDecipheriv, scrypt as scryptCallback } from "node:crypto";
import { promisify } from "node:util";
import { mkdir, open, readFile, lstat, rename, unlink, chmod } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const scrypt = promisify(scryptCallback);
const STORE_VERSION = 1;
const AAD = Buffer.from("auxqent-bridge-credentials-v1", "utf8");

function validateCredentials(credentials) {
  return credentials && typeof credentials === "object" &&
    typeof credentials.accessToken === "string" && credentials.accessToken.length > 0 &&
    typeof credentials.refreshToken === "string" && credentials.refreshToken.length > 0 &&
    Number.isSafeInteger(credentials.accessTokenExpiresAt) &&
    Number.isSafeInteger(credentials.refreshTokenExpiresAt) &&
    credentials.accessTokenExpiresAt > 0 &&
    credentials.refreshTokenExpiresAt > credentials.accessTokenExpiresAt &&
    credentials.tokenType === "bearer";
}

function validatePassphrase(passphrase) {
  if (typeof passphrase !== "string" || Buffer.byteLength(passphrase, "utf8") < 12) {
    throw new Error("credential_store_passphrase_too_short");
  }
}

async function deriveKey(passphrase, salt) {
  const input = Buffer.from(passphrase, "utf8");
  try {
    return await scrypt(input, salt, 32, { N: 16_384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 });
  } finally {
    input.fill(0);
  }
}

export class EncryptedCredentialStore {
  constructor(filePath) {
    this.filePath = resolve(filePath);
  }

  async save(credentials, passphrase) {
    validatePassphrase(passphrase);
    if (!validateCredentials(credentials)) throw new Error("credential_store_invalid_credentials");

    const directory = dirname(this.filePath);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const directoryInfo = await lstat(directory);
    if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) {
      throw new Error("credential_store_directory_unsafe");
    }
    await chmod(directory, 0o700);

    try {
      const current = await lstat(this.filePath);
      if (!current.isFile() || current.isSymbolicLink()) throw new Error("credential_store_file_unsafe");
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }

    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = await deriveKey(passphrase, salt);
    let ciphertext;
    let tag;
    try {
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(AAD);
      ciphertext = Buffer.concat([
        cipher.update(JSON.stringify(credentials), "utf8"),
        cipher.final(),
      ]);
      tag = cipher.getAuthTag();
    } finally {
      key.fill(0);
    }

    const serialized = JSON.stringify({
      version: STORE_VERSION,
      kdf: "scrypt-16384-8-1",
      cipher: "aes-256-gcm",
      salt: salt.toString("base64"),
      iv: iv.toString("base64"),
      tag: tag.toString("base64"),
      ciphertext: ciphertext.toString("base64"),
    });

    const temporary = `${this.filePath}.${randomBytes(8).toString("hex")}.tmp`;
    let handle;
    try {
      handle = await open(temporary, "wx", 0o600);
      await handle.writeFile(serialized, "utf8");
      await handle.sync();
      await handle.close();
      handle = null;
      await rename(temporary, this.filePath);
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      await unlink(temporary).catch(() => {});
      throw error;
    }
    const directoryHandle = await open(directory, "r");
    try {
      await directoryHandle.sync();
    } finally {
      await directoryHandle.close();
    }
  }

  async load(passphrase) {
    validatePassphrase(passphrase);
    let info;
    try {
      info = await lstat(this.filePath);
    } catch (error) {
      if (error?.code === "ENOENT") throw new Error("credential_store_not_found");
      throw error;
    }
    if (!info.isFile() || info.isSymbolicLink()) throw new Error("credential_store_file_unsafe");
    if (info.size > 128 * 1024) throw new Error("credential_store_file_too_large");
    await chmod(this.filePath, 0o600);

    let record;
    try {
      record = JSON.parse(await readFile(this.filePath, "utf8"));
    } catch {
      throw new Error("credential_store_corrupt");
    }
    if (record?.version !== STORE_VERSION || record?.kdf !== "scrypt-16384-8-1" ||
        record?.cipher !== "aes-256-gcm") {
      throw new Error("credential_store_unsupported_format");
    }

    let salt, iv, tag, ciphertext;
    try {
      salt = Buffer.from(record.salt, "base64");
      iv = Buffer.from(record.iv, "base64");
      tag = Buffer.from(record.tag, "base64");
      ciphertext = Buffer.from(record.ciphertext, "base64");
      if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16 || ciphertext.length > 64 * 1024) {
        throw new Error("invalid");
      }
    } catch {
      throw new Error("credential_store_corrupt");
    }

    const key = await deriveKey(passphrase, salt);
    try {
      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAAD(AAD);
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      let credentials;
      try {
        credentials = JSON.parse(plaintext.toString("utf8"));
      } finally {
        plaintext.fill(0);
      }
      if (!validateCredentials(credentials)) throw new Error("credential_store_invalid_credentials");
      return credentials;
    } catch {
      throw new Error("credential_store_unlock_failed");
    } finally {
      key.fill(0);
    }
  }

  async clear() {
    try {
      const info = await lstat(this.filePath);
      if (!info.isFile() || info.isSymbolicLink()) throw new Error("credential_store_file_unsafe");
      await unlink(this.filePath);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
}
