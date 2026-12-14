import {
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
} from "node:crypto";

export const ENCRYPTED_TASK_SCHEMA = "auxqent.task.enc.v1";
export const TASK_PAYLOAD_ALGORITHM = "x25519-hkdf-sha256-aes-256-gcm";
const KDF_INFO = Buffer.from("auxqent-task-payload-v1", "utf8");
const MAX_PAYLOAD_BYTES = 32 * 1024;
const ENCRYPTION_KEYS = ["algorithm", "ephemeralPublicKey", "salt", "iv", "tag", "ciphertext"];

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function canonicalize(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
  if (isRecord(value)) {
    return "{" + Object.keys(value).sort().map((key) =>
      JSON.stringify(key) + ":" + canonicalize(value[key])
    ).join(",") + "}";
  }
  return JSON.stringify(value);
}

function validateMetadata(metadata) {
  if (!isRecord(metadata) ||
      typeof metadata.id !== "string" || !/^[A-Za-z0-9_-]{12,80}$/.test(metadata.id) ||
      !Number.isSafeInteger(metadata.issuedAt) || !Number.isSafeInteger(metadata.expiresAt) ||
      typeof metadata.nonce !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(metadata.nonce) ||
      !["diagnostic", "task.plan", "task.execute"].includes(metadata.action) ||
      typeof metadata.repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(metadata.repository)) {
    throw new Error("task_payload_metadata_invalid");
  }
}

function associatedData(metadata, encryption) {
  return Buffer.from(canonicalize({
    metadata: {
      schema: ENCRYPTED_TASK_SCHEMA,
      id: metadata.id,
      issuedAt: metadata.issuedAt,
      expiresAt: metadata.expiresAt,
      nonce: metadata.nonce,
      action: metadata.action,
      repository: metadata.repository,
    },
    encryption: {
      algorithm: encryption.algorithm,
      ephemeralPublicKey: encryption.ephemeralPublicKey,
      salt: encryption.salt,
      iv: encryption.iv,
    },
  }), "utf8");
}

function decodeBase64(value, expectedLength, maximumLength = expectedLength) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new Error("task_payload_encoding_invalid");
  }
  const decoded = Buffer.from(value, "base64");
  if ((maximumLength === expectedLength && decoded.length !== expectedLength) ||
      (maximumLength !== expectedLength && (decoded.length < 1 || decoded.length > maximumLength))) {
    throw new Error("task_payload_encoding_invalid");
  }
  if (decoded.toString("base64") !== value) throw new Error("task_payload_encoding_invalid");
  return decoded;
}

export function generateTaskEncryptionKeypair() {
  const pair = generateKeyPairSync("x25519");
  return {
    publicKey: pair.publicKey.export({ type: "spki", format: "pem" }),
    privateKey: pair.privateKey.export({ type: "pkcs8", format: "pem" }),
  };
}

export function encryptTaskPayload(metadata, payload, recipientPublicKey) {
  validateMetadata(metadata);
  if (!isRecord(payload) || Buffer.byteLength(JSON.stringify(payload), "utf8") > MAX_PAYLOAD_BYTES) {
    throw new Error("task_payload_invalid_or_too_large");
  }

  let recipient;
  try {
    recipient = createPublicKey(recipientPublicKey);
  } catch {
    throw new Error("task_payload_recipient_key_invalid");
  }
  if (recipient.asymmetricKeyType !== "x25519") throw new Error("task_payload_recipient_key_invalid");
  const ephemeral = generateKeyPairSync("x25519");
  const ephemeralPublicKey = ephemeral.publicKey.export({ type: "spki", format: "pem" });
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const encryption = {
    algorithm: TASK_PAYLOAD_ALGORITHM,
    ephemeralPublicKey,
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
  };

  const shared = diffieHellman({ privateKey: ephemeral.privateKey, publicKey: recipient });
  const key = Buffer.from(hkdfSync("sha256", shared, salt, KDF_INFO, 32));
  shared.fill(0);
  try {
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(associatedData(metadata, encryption));
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(payload), "utf8"),
      cipher.final(),
    ]);
    return {
      ...encryption,
      tag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64"),
    };
  } finally {
    key.fill(0);
    salt.fill(0);
    iv.fill(0);
  }
}

export function decryptTaskPayload(metadata, encryption, recipientPrivateKey) {
  validateMetadata(metadata);
  if (!isRecord(encryption) || Object.keys(encryption).length !== ENCRYPTION_KEYS.length ||
      ENCRYPTION_KEYS.some((key) => !Object.hasOwn(encryption, key)) ||
      encryption.algorithm !== TASK_PAYLOAD_ALGORITHM ||
      typeof encryption.ephemeralPublicKey !== "string") {
    throw new Error("task_payload_encryption_invalid");
  }

  let shared;
  let key;
  let plaintext;
  let salt;
  let iv;
  let tag;
  let ciphertext;
  try {
    const recipient = createPrivateKey(recipientPrivateKey);
    const ephemeral = createPublicKey(encryption.ephemeralPublicKey);
    if (recipient.asymmetricKeyType !== "x25519" || ephemeral.asymmetricKeyType !== "x25519") {
      throw new Error("task_payload_key_type_invalid");
    }
    salt = decodeBase64(encryption.salt, 16);
    iv = decodeBase64(encryption.iv, 12);
    tag = decodeBase64(encryption.tag, 16);
    ciphertext = decodeBase64(encryption.ciphertext, 0, MAX_PAYLOAD_BYTES);
    shared = diffieHellman({ privateKey: recipient, publicKey: ephemeral });
    key = Buffer.from(hkdfSync("sha256", shared, salt, KDF_INFO, 32));

    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(associatedData(metadata, encryption));
    decipher.setAuthTag(tag);
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    if (plaintext.length > MAX_PAYLOAD_BYTES) throw new Error("task_payload_too_large");
    const payload = JSON.parse(plaintext.toString("utf8"));
    if (!isRecord(payload)) throw new Error("task_payload_not_object");
    return payload;
  } catch {
    throw new Error("task_payload_decryption_failed");
  } finally {
    shared?.fill(0);
    key?.fill(0);
    plaintext?.fill(0);
    salt?.fill(0);
    iv?.fill(0);
    tag?.fill(0);
    ciphertext?.fill(0);
  }
}
