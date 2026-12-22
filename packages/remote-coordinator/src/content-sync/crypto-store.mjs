// Content-addressed encrypted blob store + manifest hashing.
//
// Blob format (binary): "OCBLB01" | iv(12) | tag(16) | ciphertext
// AES-256-GCM; the blob filename is sha256(whole blob file). The manifest maps
// logical file/chunk plaintext hashes to those blob filenames. Unchanged chunks
// are reused across syncs, so a small DB edit does not re-upload the database.
//
// The manifest hash is computed over canonical JSON without the hash field.

import { createHash, randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import {
  existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, chmodSync,
} from "node:fs";
import { join } from "node:path";

const BLOB_MAGIC = Buffer.from("OCBLB01");
const IV_LEN = 12;
const TAG_LEN = 16;

export function sha256Hex(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

export function encryptBlob(plaintext, key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new TypeError("encryption key must be 32 bytes");
  if (!Buffer.isBuffer(plaintext)) throw new TypeError("plaintext must be a Buffer");
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const blob = Buffer.concat([BLOB_MAGIC, iv, tag, ciphertext]);
  return { blob, cipherSha: sha256Hex(blob) };
}

export function decryptBlob(blob, key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new TypeError("encryption key must be 32 bytes");
  if (!Buffer.isBuffer(blob)) throw new TypeError("blob must be a Buffer");
  const min = BLOB_MAGIC.length + IV_LEN + TAG_LEN;
  if (blob.length < min || !blob.subarray(0, BLOB_MAGIC.length).equals(BLOB_MAGIC)) {
    throw new Error("invalid content blob");
  }
  const iv = blob.subarray(BLOB_MAGIC.length, BLOB_MAGIC.length + IV_LEN);
  const tag = blob.subarray(BLOB_MAGIC.length + IV_LEN, BLOB_MAGIC.length + IV_LEN + TAG_LEN);
  const ciphertext = blob.subarray(BLOB_MAGIC.length + IV_LEN + TAG_LEN);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function canonicalStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalStringify(v)).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(value[k])}`).join(",")}}`;
}

export function manifestHash(manifest) {
  const copy = { ...manifest };
  delete copy.hash;
  return sha256Hex(Buffer.from(canonicalStringify(copy), "utf8"));
}

export function finalizeManifest(manifest) {
  return { ...manifest, hash: manifestHash(manifest) };
}

export function verifyManifest(manifest) {
  return Boolean(manifest && typeof manifest.hash === "string" && manifestHash(manifest) === manifest.hash);
}

export function ensureStore(storeDir) {
  mkdirSync(join(storeDir, "objects"), { recursive: true, mode: 0o700 });
  mkdirSync(join(storeDir, "manifests"), { recursive: true, mode: 0o700 });
  try {
    // The store can contain encrypted content and manifests; keep it owner-only.
    requireOwnerOnly(storeDir);
  } catch {
    // Best effort: the directory may be on a mount that does not honor modes.
  }
}

function requireOwnerOnly(dir) {
  try {
    chmodSync(dir, 0o700);
  } catch {
    // Best effort: some mounts do not honor modes.
  }
}

export function blobPath(storeDir, cipherSha) {
  if (typeof cipherSha !== "string" || !/^[a-f0-9]{64}$/.test(cipherSha)) {
    throw new TypeError("invalid cipherSha");
  }
  return join(storeDir, "objects", cipherSha);
}

export function manifestPath(storeDir, hash) {
  if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) {
    throw new TypeError("invalid manifest hash");
  }
  return join(storeDir, "manifests", `${hash}.json`);
}

function atomicWriteFile(file, data, mode = 0o600) {
  const tmp = join(file + `.tmp-${randomBytes(6).toString("hex")}`);
  writeFileSync(tmp, data, { mode });
  renameSync(tmp, file);
}

export function writeBlob(storeDir, cipherSha, blob) {
  if (!Buffer.isBuffer(blob)) throw new TypeError("blob must be a Buffer");
  const dest = blobPath(storeDir, cipherSha);
  if (existsSync(dest)) return dest;
  atomicWriteFile(dest, blob, 0o600);
  return dest;
}

export function readBlob(storeDir, cipherSha) {
  const path = blobPath(storeDir, cipherSha);
  if (!existsSync(path)) throw new Error(`missing blob: ${cipherSha}`);
  return readFileSync(path);
}

export function blobExists(storeDir, cipherSha) {
  return existsSync(blobPath(storeDir, cipherSha));
}

export function writeManifest(storeDir, manifest) {
  if (!verifyManifest(manifest)) throw new Error("refusing to write manifest with invalid hash");
  const path = manifestPath(storeDir, manifest.hash);
  atomicWriteFile(path, Buffer.from(JSON.stringify(manifest, null, 2) + "\n", "utf8"), 0o600);
  return path;
}

export function readManifest(storeDir, hash) {
  const path = manifestPath(storeDir, hash);
  if (!existsSync(path)) throw new Error(`missing manifest: ${hash}`);
  const parsed = JSON.parse(readFileSync(path, "utf8"));
  if (!verifyManifest(parsed)) throw new Error(`manifest hash mismatch: ${hash}`);
  return parsed;
}

export function readCurrent(storeDir) {
  const path = join(storeDir, "current.json");
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf8"));
}

export function writeCurrent(storeDir, current) {
  atomicWriteFile(join(storeDir, "current.json"), Buffer.from(JSON.stringify(current, null, 2) + "\n", "utf8"), 0o600);
}

export function listManifestFiles(storeDir) {
  const dir = join(storeDir, "manifests");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
}

export function listBlobFiles(storeDir) {
  const dir = join(storeDir, "objects");
  if (!existsSync(dir)) return [];
  return readdirSync(dir);
}

export function removeManifest(storeDir, hash) {
  rmSync(manifestPath(storeDir, hash), { force: true });
}

export function removeBlob(storeDir, cipherSha) {
  rmSync(blobPath(storeDir, cipherSha), { force: true });
}

export function referencedBlobs(manifest) {
  const out = new Set();
  for (const file of manifest.files ?? []) {
    for (const chunk of file.chunks ?? []) out.add(chunk.cipherSha);
  }
  return out;
}