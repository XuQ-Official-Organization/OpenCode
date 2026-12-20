// Authenticated peer-node store factory (WS-08/WS-13, §3.3) — the no-card
// remote backup path (see docs/implementation/NO_R2_STORAGE_AND_BACKUP.md).
// This factory builds the authenticated peer object that backupToPeer /
// restoreFromPeer (src/adapters/backup-remote.mjs) require
// ({ authenticated: true, peerId, putObject, getObject, headObject }),
// backed by an injected transport. Identity binding and the
// areIndependent failure-domain gate are enforced by backupToPeer itself;
// this layer enforces authenticated transport construction, so an
// unauthenticated peer cannot be built by accident.
//
// Authentication is fail-closed: a non-empty authHeader (supplied by the
// caller from the secret store, never from chat) is required and presented
// on every transport call. The header is never logged and never embedded
// in errors or results. Keys never leave the coordinator; the peer only
// ever sees AES-256-GCM ciphertext, stored under a `peer/<peerId>/`
// namespace. Manifest objectKeys stay relative (`backups/<id>.enc.json`),
// so a ciphertext copy copied to another qualified peer's namespace
// restores through that peer's store.
//
// Transport contract (all async):
//   put(key, bytes, { authorization, meta }) -> anything (ignored)
//   head(key, { authorization })             -> { size } | number | null
//   get(key, { authorization })              -> Buffer | Uint8Array | null
// Transports signal failure by throwing; a numeric `status` on the error
// is preserved on the PeerBackupError. Retry policy is the transport's
// concern. Evidence level: LEVEL 2 (authenticated transport double in
// tests) until qualified G2 nodes exist; no real network peer is claimed.

export class PeerBackupError extends Error {
  constructor(message, { status = null } = {}) {
    super(message);
    this.name = "PeerBackupError";
    this.status = status ?? null;
  }
}

const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function assertSafeKey(key) {
  if (
    typeof key !== "string" || key.length === 0 || key.startsWith("/") || key.includes("..") ||
    key.split("/").some((segment) => !SAFE_SEGMENT.test(segment))
  ) {
    throw new TypeError("peer object key must be a safe relative path");
  }
}

function wrapTransportError(op, e) {
  // Never embed the transport's original message: it could echo request
  // details. Surface only the operation and a numeric status if present.
  const status = e && Number.isFinite(e.status) ? e.status : null;
  return new PeerBackupError(
    `peer-node ${op} failed${status === null ? "" : ` (status ${status})`}`,
    { status },
  );
}

/**
 * Build an authenticated peer store satisfying the backupToPeer contract.
 * `peerId` must equal the peer node record's id passed to backupToPeer;
 * `authHeader` comes from the secret store by the caller.
 */
export function createPeerNodeStore({ transport, peerId, authHeader } = {}) {
  if (
    !transport || typeof transport.put !== "function" ||
    typeof transport.head !== "function" || typeof transport.get !== "function"
  ) {
    throw new TypeError("peer store requires a transport with put/head/get functions");
  }
  if (typeof peerId !== "string" || !SAFE_SEGMENT.test(peerId) || peerId.includes("..")) {
    throw new TypeError("peerId must be a safe single path segment");
  }
  if (typeof authHeader !== "string" || authHeader.trim() === "" || /[\r\n\0]/.test(authHeader)) {
    throw new TypeError("peer store requires a non-empty authHeader from the secret store (fail closed: no unauthenticated peer copies)");
  }
  const authorization = authHeader;
  const namespace = (key) => {
    assertSafeKey(key);
    return `peer/${peerId}/${key}`;
  };

  const supportsFencingAuthority =
    typeof transport.getAuthority === "function" &&
    typeof transport.advanceAuthority === "function" &&
    typeof transport.getCheckpointManifest === "function" &&
    typeof transport.publishCheckpointManifest === "function";
  const store = {
    authenticated: true,
    peerId,
    supportsFencingAuthority,
    async putObject(key, bytes, meta, { signal } = {}) {
      if (!Buffer.isBuffer(bytes) && !(bytes instanceof Uint8Array)) {
        throw new TypeError("peer putObject requires byte payload");
      }
      const namespacedKey = namespace(key);
      try {
        await transport.put(namespacedKey, bytes, { authorization, meta, signal });
      } catch (e) {
        throw wrapTransportError("put", e);
      }
      return { ok: true, size: bytes.length };
    },
    async headObject(key, { signal } = {}) {
      const namespacedKey = namespace(key);
      let result;
      try {
        result = await transport.head(namespacedKey, { authorization, signal });
      } catch (e) {
        throw wrapTransportError("head", e);
      }
      if (result === null || result === undefined) return null;
      if (typeof result === "number" && Number.isFinite(result)) return { size: result };
      if (Number.isFinite(result.size)) {
        const out = { size: result.size };
        if (typeof result.etag === "string" && /^"[0-9a-f]{64}"$/.test(result.etag)) out.etag = result.etag;
        return out;
      }
      throw new PeerBackupError("peer-node head returned a malformed result");
    },
    async compareAndSwapObject(key, bytes, expectedEtag, { signal } = {}) {
      if (!Buffer.isBuffer(bytes) && !(bytes instanceof Uint8Array)) {
        throw new TypeError("peer compareAndSwapObject requires byte payload");
      }
      if (expectedEtag !== null && (typeof expectedEtag !== "string" || !/^"[0-9a-f]{64}"$/.test(expectedEtag))) {
        throw new TypeError("peer compareAndSwapObject requires a strong ETag or null for create-only");
      }
      if (typeof transport.putConditional !== "function") {
        throw new PeerBackupError("peer transport does not support atomic conditional writes");
      }
      const namespacedKey = namespace(key);
      try {
        const result = await transport.putConditional(namespacedKey, bytes, { authorization, ifMatch: expectedEtag, signal });
        if (!result || result.ok !== true) return { ok: false };
        if (typeof result.etag !== "string" || !/^"[0-9a-f]{64}"$/.test(result.etag)) {
          throw new PeerBackupError("peer conditional write returned a malformed ETag");
        }
        return { ok: true, etag: result.etag };
      } catch (e) {
        throw wrapTransportError("conditional-put", e);
      }
    },
    async getObject(key, { signal } = {}) {
      const namespacedKey = namespace(key);
      let result;
      try {
        result = await transport.get(namespacedKey, { authorization, signal });
      } catch (e) {
        throw wrapTransportError("get", e);
      }
      if (result === null || result === undefined) return null;
      if (Buffer.isBuffer(result)) return result;
      if (result instanceof Uint8Array) return Buffer.from(result);
      throw new PeerBackupError("peer-node get returned a non-byte result");
    },
    ...(supportsFencingAuthority ? {
      async getAuthority({ signal } = {}) {
        let result;
        try { result = await transport.getAuthority({ authorization, signal }); }
        catch (e) { throw wrapTransportError("get-authority", e); }
        if (result === null || result === undefined) return null;
        if (typeof result.writerWorkerId !== "string" || !Number.isSafeInteger(result.fencingEpoch) || result.fencingEpoch < 0) {
          throw new PeerBackupError("peer authority endpoint returned a malformed result");
        }
        return result;
      },
      async advanceAuthority({ writerWorkerId, fencingEpoch, now = Date.now() } = {}, { signal } = {}) {
        let result;
        try { result = await transport.advanceAuthority({ writerWorkerId, fencingEpoch, now }, { authorization, signal }); }
        catch (e) { throw wrapTransportError("advance-authority", e); }
        if (!result || result.ok !== true || !result.authority ||
            result.authority.writerWorkerId !== writerWorkerId ||
            result.authority.fencingEpoch !== fencingEpoch) {
          throw new PeerBackupError("peer authority advancement was not confirmed");
        }
        return result;
      },
      async getCheckpointManifest({ signal } = {}) {
        let result;
        try { result = await transport.getCheckpointManifest({ authorization, signal }); }
        catch (e) { throw wrapTransportError("get-checkpoint-manifest", e); }
        if (result === null || result === undefined) return null;
        if (!result.manifest || typeof result.etag !== "string" || !/^"[0-9a-f]{64}"$/.test(result.etag)) {
          throw new PeerBackupError("peer checkpoint manifest endpoint returned a malformed result");
        }
        return { manifest: result.manifest, etag: result.etag };
      },
      async publishCheckpointManifest(manifest, expectedEtag = null, { signal } = {}) {
        if (expectedEtag !== null && (typeof expectedEtag !== "string" || !/^"[0-9a-f]{64}"$/.test(expectedEtag))) {
          throw new TypeError("peer manifest publication requires a strong ETag or null");
        }
        let result;
        try {
          result = await transport.publishCheckpointManifest({ manifest, expectedEtag }, { authorization, signal });
        } catch (e) { throw wrapTransportError("publish-checkpoint-manifest", e); }
        if (!result || result.ok !== true || typeof result.etag !== "string" || !/^"[0-9a-f]{64}"$/.test(result.etag)) {
          throw new PeerBackupError("peer checkpoint manifest publication was not confirmed");
        }
        return result;
      },
    } : {}),
  };
  return Object.freeze(store);
}
