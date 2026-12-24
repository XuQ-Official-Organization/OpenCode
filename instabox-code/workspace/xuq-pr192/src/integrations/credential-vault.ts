import type { Env } from "../types";

const LEGACY_KEY_VERSION = 1;
const SUPPORTED_KEY_VERSIONS = [1, 2] as const;
type KeyVersion = typeof SUPPORTED_KEY_VERSIONS[number];
const ALGORITHM = "AES-256-GCM";
const MAX_CREDENTIAL_BYTES = 16_384;

export interface EncryptedCredentialRecord {
  id: string;
  owner_id: string;
  connection_id: string;
  ciphertext_b64: string;
  iv_b64: string;
  algorithm: string;
  key_version: number;
}

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
};

const decodeBase64Url = (value: string): Uint8Array => {
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) {
    throw new Error("Credential encoding is invalid.");
  }
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};

const encodeBase64Url = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

const activeKeyVersion = (env: Env): KeyVersion => {
  const configured = env.PROVIDER_CREDENTIAL_ENCRYPTION_KEY_VERSION;
  if (configured === undefined || configured === "") return LEGACY_KEY_VERSION;
  if (configured === "1") return 1;
  if (configured === "2") return 2;
  throw new Error("Credential vault key version is invalid.");
};

const loadVaultKey = async (env: Env, version: KeyVersion, usage: KeyUsage[]): Promise<CryptoKey> => {
  const encoded = version === 1
    ? env.PROVIDER_CREDENTIAL_ENCRYPTION_KEY_V1?.trim() || env.PROVIDER_CREDENTIAL_ENCRYPTION_KEY?.trim()
    : env.PROVIDER_CREDENTIAL_ENCRYPTION_KEY_V2?.trim();
  if (!encoded) throw new Error(`Provider credential vault key version ${version} is not configured.`);
  const raw = decodeBase64Url(encoded);
  if (raw.byteLength !== 32) throw new Error("Credential vault key is invalid.");
  return crypto.subtle.importKey("raw", toArrayBuffer(raw), { name: "AES-GCM" }, false, usage);
};

const associatedData = (
  ownerId: string, connectionId: string, keyVersion: KeyVersion, scope = "provider-credential"
): ArrayBuffer => toArrayBuffer(new TextEncoder().encode(JSON.stringify([
  "xuq-central-command-center", scope, keyVersion, ownerId, connectionId
])));

const encryptForVersion = async (
  env: Env, ownerId: string, connectionId: string, credentialPayload: string,
  keyVersion: KeyVersion, scope: string
): Promise<Omit<EncryptedCredentialRecord, "id" | "owner_id" | "connection_id">> => {
  const key = await loadVaultKey(env, keyVersion, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({
    name: "AES-GCM", iv: toArrayBuffer(iv),
    additionalData: associatedData(ownerId, connectionId, keyVersion, scope), tagLength: 128
  }, key, toArrayBuffer(new TextEncoder().encode(credentialPayload)));
  return {
    ciphertext_b64: encodeBase64Url(new Uint8Array(ciphertext)),
    iv_b64: encodeBase64Url(iv), algorithm: ALGORITHM, key_version: keyVersion
  };
};

export async function encryptProviderCredential(
  env: Env, ownerId: string, connectionId: string, credentialPayload: string,
  scope = "provider-credential"
): Promise<Omit<EncryptedCredentialRecord, "id" | "owner_id" | "connection_id">> {
  if (!ownerId || !connectionId) throw new Error("Credential owner and connection are required.");
  if (!credentialPayload || new TextEncoder().encode(credentialPayload).byteLength > MAX_CREDENTIAL_BYTES) {
    throw new Error("Provider credential payload is invalid or too large.");
  }
  return encryptForVersion(env, ownerId, connectionId, credentialPayload, activeKeyVersion(env), scope);
}

export async function decryptProviderCredential(
  env: Env, record: EncryptedCredentialRecord, scope = "provider-credential"
): Promise<string> {
  if (record.algorithm !== ALGORITHM || !SUPPORTED_KEY_VERSIONS.includes(record.key_version as KeyVersion)) {
    throw new Error("Provider credential uses an unsupported encryption version.");
  }
  const keyVersion = record.key_version as KeyVersion;
  const iv = decodeBase64Url(record.iv_b64);
  if (iv.byteLength !== 12) throw new Error("Provider credential record is invalid.");
  const ciphertext = decodeBase64Url(record.ciphertext_b64);
  if (ciphertext.byteLength < 17 || ciphertext.byteLength > MAX_CREDENTIAL_BYTES + 16) {
    throw new Error("Provider credential record is invalid.");
  }
  const key = await loadVaultKey(env, keyVersion, ["decrypt"]);
  try {
    const plaintext = await crypto.subtle.decrypt({
      name: "AES-GCM", iv: toArrayBuffer(iv),
      additionalData: associatedData(record.owner_id, record.connection_id, keyVersion, scope), tagLength: 128
    }, key, toArrayBuffer(ciphertext));
    return new TextDecoder().decode(plaintext);
  } catch {
    throw new Error("Provider credential could not be decrypted.");
  }
}

/** Re-encrypts one record under the configured active key without persisting it. */
export async function reencryptProviderCredential(
  env: Env, record: EncryptedCredentialRecord, scope = "provider-credential"
): Promise<Omit<EncryptedCredentialRecord, "id" | "owner_id" | "connection_id">> {
  const plaintext = await decryptProviderCredential(env, record, scope);
  const targetVersion = activeKeyVersion(env);
  if (record.key_version === targetVersion) {
    throw new Error("Provider credential already uses the active encryption key version.");
  }
  return encryptForVersion(env, record.owner_id, record.connection_id, plaintext, targetVersion, scope);
}

/**
 * Persist a credential payload only after server-side encryption.
 * The caller must never log credentialPayload or return it to browser code.
 */
export async function storeProviderCredential(
  env: Env, ownerId: string, connectionId: string, credentialPayload: string
): Promise<string> {
  const connection = await env.DB.prepare(
    "SELECT id, provider_key FROM provider_connections WHERE id = ? AND owner_id = ?"
  ).bind(connectionId, ownerId).first<{ id: string; provider_key: string }>();
  if (!connection) throw new Error("Provider connection not found.");
  const encrypted = await encryptProviderCredential(env, ownerId, connectionId, credentialPayload);
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO provider_credentials (id, owner_id, connection_id, ciphertext_b64, iv_b64, algorithm, key_version) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_id, connection_id) DO UPDATE SET ciphertext_b64 = excluded.ciphertext_b64, iv_b64 = excluded.iv_b64, algorithm = excluded.algorithm, key_version = excluded.key_version, updated_at = CURRENT_TIMESTAMP"
    ).bind(id, ownerId, connectionId, encrypted.ciphertext_b64, encrypted.iv_b64, encrypted.algorithm, encrypted.key_version),
    env.DB.prepare(
      "UPDATE provider_connections SET credential_ref = (SELECT id FROM provider_credentials WHERE owner_id = ? AND connection_id = ?), updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ?"
    ).bind(ownerId, connectionId, connectionId, ownerId),
    env.DB.prepare(
      "INSERT INTO audit_events (id, owner_id, actor_id, action, target_type, target_id, provider_key, result, details_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), ownerId, ownerId, "provider.credential.store", "provider_connection", connectionId, connection.provider_key, "succeeded", JSON.stringify({ algorithm: ALGORITHM, key_version: encrypted.key_version }))
  ]);
  const stored = await env.DB.prepare(
    "SELECT id FROM provider_credentials WHERE owner_id = ? AND connection_id = ?"
  ).bind(ownerId, connectionId).first<{ id: string }>();
  if (!stored) throw new Error("Provider credential could not be stored.");
  return stored.id;
}

export async function loadProviderCredential(
  env: Env, ownerId: string, connectionId: string
): Promise<string | null> {
  const record = await env.DB.prepare(
    "SELECT id, owner_id, connection_id, ciphertext_b64, iv_b64, algorithm, key_version FROM provider_credentials WHERE owner_id = ? AND connection_id = ?"
  ).bind(ownerId, connectionId).first<EncryptedCredentialRecord>();
  return record ? decryptProviderCredential(env, record) : null;
}

export async function deleteProviderCredential(
  env: Env, ownerId: string, connectionId: string
): Promise<void> {
  const connection = await env.DB.prepare(
    "SELECT provider_key FROM provider_connections WHERE id = ? AND owner_id = ?"
  ).bind(connectionId, ownerId).first<{ provider_key: string }>();
  if (!connection) return;
  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM provider_credentials WHERE owner_id = ? AND connection_id = ?"
    ).bind(ownerId, connectionId),
    env.DB.prepare(
      "INSERT INTO audit_events (id, owner_id, actor_id, action, target_type, target_id, provider_key, result, details_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), ownerId, ownerId, "provider.credential.delete", "provider_connection", connectionId, connection.provider_key, "succeeded", JSON.stringify({ storage: "encrypted_credential_removed" }))
  ]);
}

export async function encryptMCPServerCredential(
  env: Env, ownerId: string, serverId: string, credentialPayload: string
): Promise<Omit<EncryptedCredentialRecord, "id" | "owner_id" | "connection_id">> {
  return encryptProviderCredential(env, ownerId, serverId, credentialPayload, "mcp-server-credential");
}

export async function decryptMCPServerCredential(
  env: Env, record: Omit<EncryptedCredentialRecord, "connection_id"> & { server_id: string }
): Promise<string> {
  return decryptProviderCredential(env, {
    id: record.id, owner_id: record.owner_id, connection_id: record.server_id,
    ciphertext_b64: record.ciphertext_b64, iv_b64: record.iv_b64,
    algorithm: record.algorithm, key_version: record.key_version
  }, "mcp-server-credential");
}

export async function getCredentialVaultStatus(
  env: Env,
  ownerId: string
): Promise<Record<string, unknown>> {
  if (!ownerId || ownerId.length > 255) throw new Error("Credential vault owner is invalid.");

  let activeVersion: KeyVersion | null = null;
  try {
    activeVersion = activeKeyVersion(env);
  } catch {
    activeVersion = null;
  }

  const inspectKey = (version: KeyVersion): "ready" | "missing" | "invalid" => {
    const encoded = version === 1
      ? env.PROVIDER_CREDENTIAL_ENCRYPTION_KEY_V1?.trim() || env.PROVIDER_CREDENTIAL_ENCRYPTION_KEY?.trim()
      : env.PROVIDER_CREDENTIAL_ENCRYPTION_KEY_V2?.trim();
    if (!encoded) return "missing";
    try {
      if (decodeBase64Url(encoded).byteLength !== 32) return "invalid";
      return "ready";
    } catch {
      return "invalid";
    }
  };
  const keyV1Status = inspectKey(1);
  const keyV2Status = inspectKey(2);
  const activeKeyStatus = activeVersion === 1 ? keyV1Status : activeVersion === 2 ? keyV2Status : "invalid";

  const [provider, aiProvider, mcp] = await Promise.all([
    env.DB.prepare(
      "SELECT key_version, COUNT(*) AS total FROM provider_credentials WHERE owner_id = ? GROUP BY key_version ORDER BY key_version"
    ).bind(ownerId).all<{ key_version: number; total: number }>(),
    env.DB.prepare(
      "SELECT key_version, COUNT(*) AS total FROM ai_provider_credentials WHERE owner_id = ? GROUP BY key_version ORDER BY key_version"
    ).bind(ownerId).all<{ key_version: number; total: number }>(),
    env.DB.prepare(
      "SELECT key_version, COUNT(*) AS total FROM mcp_server_credentials WHERE owner_id = ? GROUP BY key_version ORDER BY key_version"
    ).bind(ownerId).all<{ key_version: number; total: number }>()
  ]);

  const normalize = (rows: Array<{ key_version: number; total: number }>) =>
    rows.map((row) => ({ key_version: Number(row.key_version), count: Number(row.total) }));
  const records = {
    provider: normalize(provider.results),
    ai_provider: normalize(aiProvider.results),
    mcp: normalize(mcp.results)
  };
  const all = [...records.provider, ...records.ai_provider, ...records.mcp];
  const totalCredentials = all.reduce((sum, item) => sum + item.count, 0);
  const rotationRequired = activeVersion === null
    ? totalCredentials
    : all.filter((item) => item.key_version !== activeVersion).reduce((sum, item) => sum + item.count, 0);
  const keyStatusForVersion = (version: number): "ready" | "missing" | "invalid" =>
    version === 1 ? keyV1Status : version === 2 ? keyV2Status : "invalid";
  const unavailableCredentialCount = all
    .filter((item) => keyStatusForVersion(item.key_version) !== "ready")
    .reduce((sum, item) => sum + item.count, 0);

  let configurationStatus: "ready" | "missing_active_key" | "missing_credential_key" | "invalid" = "ready";
  if (activeVersion === null || activeKeyStatus === "invalid") {
    configurationStatus = "invalid";
  } else if (activeKeyStatus === "missing") {
    configurationStatus = "missing_active_key";
  } else if (unavailableCredentialCount > 0) {
    configurationStatus = "missing_credential_key";
  }

  return {
    algorithm: ALGORITHM,
    active_key_version: activeVersion,
    configuration_status: configurationStatus,
    key_configuration: {
      version_1_configured: keyV1Status === "ready",
      version_2_configured: keyV2Status === "ready",
      version_1_status: keyV1Status,
      version_2_status: keyV2Status,
      active_key_configured: activeKeyStatus === "ready"
    },
    credential_counts: records,
    total_credentials: totalCredentials,
    rotation_required_count: rotationRequired,
    unavailable_credential_count: unavailableCredentialCount,
    rotation_execution_enabled: false
  };
}
