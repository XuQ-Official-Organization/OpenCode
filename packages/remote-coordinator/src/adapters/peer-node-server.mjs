// Peer-node HTTP receiver (WS-08) — the server side of the authenticated
// peer object contract used by checkpoint Peer stores and backupToPeer.
// The CLI client transport lives in this module as createHttpPeerTransport
// (PUT/GET/HEAD {origin}/objects/{url-encoded-key}, 404 = absent); this
// server is its counterpart. Until a qualified node runs it at G3 this is
// exercised over real loopback HTTP in tests (LEVEL 3-local transport
// evidence) — no deployed peer node is claimed.
//
// Security posture (fail closed):
//   - Authentication is mandatory: the caller supplies the expected
//     Authorization value (exact header, or a Bearer token) and every
//     /objects/* request must match in constant time. Missing/empty
//     expected credentials refuse construction — an unauthenticated peer
//     store cannot be built by accident.
//   - Binds loopback only (127.0.0.1/localhost/::1). A deployed peer sits
//     behind a tunnel/ingress exactly like the daemon; never public.
//   - Keys are validated segment-by-segment (same safe-segment discipline
//     as backup-peer.mjs) and resolved under the root directory; traversal,
//     absolute paths, backslashes, and control characters are refused.
//   - PUT is size-bounded (declared-length refusal plus streaming count)
//     and publishes via temp-file + rename in the destination directory,
//     so an oversize/aborted upload never leaves a partial object.
//   - Error bodies carry stable reason codes only — never paths, keys, or
//     the presented credential.

import { createServer } from "node:http";
import { createReadStream, createWriteStream, mkdirSync, renameSync, rmSync, statSync, readFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { PeerAuthorityStore, PeerAuthorityError } from "./peer-authority.mjs";

const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
export const DEFAULT_PEER_MAX_BYTES = 128 * 1024 * 1024;
const MAX_KEY_CHARS = 1024;

function constantTimeTextEqual(a, b) {
  const da = createHash("sha256").update(String(a)).digest();
  const db = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(da, db);
}

function validateKey(key) {
  if (typeof key !== "string" || key.length === 0 || key.length > MAX_KEY_CHARS) return null;
  if (key.includes("\\") || /[\0-\x1f\x7f]/.test(key)) return null;
  const segments = key.split("/");
  if (segments.some((s) => !SAFE_SEGMENT.test(s) || s === "." || s === "..")) return null;
  return segments;
}

function sendJson(res, status, body, extraHeaders = {}) {
  const payload = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": payload.length,
    "cache-control": "no-store",
    ...extraHeaders,
  });
  res.end(payload);
}

const CONTROL_BODY_MAX_BYTES = 16 * 1024;
async function readControlJson(req) {
  const contentType = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    const error = new Error("invalid-content-type");
    error.status = 415;
    throw error;
  }
  const declared = Number(req.headers["content-length"] ?? 0);
  if (Number.isFinite(declared) && declared > CONTROL_BODY_MAX_BYTES) {
    const error = new Error("payload-too-large");
    error.status = 413;
    throw error;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > CONTROL_BODY_MAX_BYTES) {
      const error = new Error("payload-too-large");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid-json");
    return value;
  } catch {
    const error = new Error("invalid-json");
    error.status = 400;
    throw error;
  }
}

function peerAuthorityHttpStatus(error) {
  if (error instanceof PeerAuthorityError) {
    if (error.code === "manifest-cas-conflict") return 412;
    if (error.code?.startsWith("authority-")) return 409;
    if (error.code === "manifest-corrupt") return 500;
  }
  if (error instanceof TypeError) return 400;
  return 500;
}

/**
 * Create the peer-node receiver. Exactly one credential source is expected:
 *   { directory, token }        -> expects `Authorization: Bearer <token>`
 *   { directory, authHeader }   -> expects that exact Authorization value
 * `directory` is the object root (created on demand). `maxBytes` bounds a
 * single PUT (default 128 MiB).
 */
export function createPeerNodeServer({ directory, token, authHeader, maxBytes = DEFAULT_PEER_MAX_BYTES, authorityVerifier } = {}) {
  if (typeof directory !== "string" || directory.length === 0) {
    throw new TypeError("peer node server requires a root directory");
  }
  if (token !== undefined && authHeader !== undefined) {
    throw new TypeError("peer node server accepts either token or authHeader, not both");
  }
  let expectedAuthorization = null;
  if (authHeader !== undefined) {
    if (typeof authHeader !== "string" || authHeader.trim() === "" || /[\r\n\0]/.test(authHeader)) {
      throw new TypeError("peer node server requires a non-empty authHeader (fail closed: no unauthenticated peer)");
    }
    expectedAuthorization = authHeader;
  } else if (token !== undefined) {
    if (typeof token !== "string" || token.trim() === "" || /[\r\n\0]/.test(token)) {
      throw new TypeError("peer node server requires a non-empty token (fail closed: no unauthenticated peer)");
    }
    expectedAuthorization = `Bearer ${token}`;
  } else {
    throw new TypeError("peer node server requires token or authHeader (fail closed: no unauthenticated peer)");
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new TypeError("peer node maxBytes must be a positive integer");
  }
  if (authorityVerifier !== undefined && typeof authorityVerifier !== "function") {
    throw new TypeError("authorityVerifier must be a function when configured");
  }
  const root = resolve(directory);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  if ((statSync(root).mode & 0o077) !== 0) {
    throw new TypeError("peer node root directory must be owner-only (mode 0700)");
  }
  // The control DB is a hidden sibling of the object namespace. Safe object
  // keys cannot address dot-prefixed files, so HTTP object APIs cannot read
  // or overwrite the SQLite authority watermark or its WAL sidecars.
  const authorityStore = authorityVerifier
    ? new PeerAuthorityStore({ databasePath: join(root, ".peer-authority.sqlite") })
    : null;
  let authorityStoreClosed = false;
  let tmpCounter = 0;
  let server = null;
  const objectLocks = new Map();
  // Temp files must never outlive a failed/aborted PUT: every failure path
  // removes them before responding (see handlePut).
  const removeQuietly = (path) => { try { rmSync(path, { force: true }); } catch { /* ignore */ } };

  const etagForPath = (path) => `"${createHash("sha256").update(readFileSync(path)).digest("hex")}"`;
  async function withObjectLock(path, operation) {
    const previous = objectLocks.get(path) ?? Promise.resolve();
    let release;
    const current = new Promise((resolveLock) => { release = resolveLock; });
    objectLocks.set(path, current);
    await previous;
    try { return await operation(); }
    finally {
      release();
      if (objectLocks.get(path) === current) objectLocks.delete(path);
    }
  }

  function resolveObjectPath(segments) {
    const dest = resolve(join(root, ...segments));
    if (dest !== root && !dest.startsWith(root + sep)) return null;
    return dest;
  }

  async function handlePut(req, res, dest) {
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > maxBytes) {
      // Refuse without reading the body: respond, THEN destroy — destroying
      // first resets the socket and the client never sees the 413.
      res.once("finish", () => { try { req.destroy(); } catch { /* ignore */ } });
      return sendJson(res, 413, { ok: false, reason: "payload-too-large" }, { connection: "close" });
    }
    try {
      mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
    } catch (error) {
      // An ancestor path component that is a regular file (or an unwritable
      // parent) must not surface as a generic 500: classify path conflicts
      // explicitly. No temp file exists yet on this path, so nothing leaks.
      if (!res.headersSent && (error?.code === "EEXIST" || error?.code === "ENOTDIR")) {
        return sendJson(res, 409, { ok: false, reason: "object-conflict" });
      }
      if (!res.headersSent) return sendJson(res, 500, { ok: false, reason: "storage-error" });
      throw error;
    }
    const tmp = `${dest}.tmp-${process.pid}-${tmpCounter++}-${randomBytes(6).toString("hex")}`;
    const ws = createWriteStream(tmp, { flags: "wx", mode: 0o600 });
    // Contain temp-stream errors (never an uncaughtException) and track
    // failure so publishing only proceeds on a clean stream completion.
    let wsFailed = false;
    let resolveWsSettled = null;
    const wsSettled = new Promise((resolve) => { resolveWsSettled = resolve; });
    ws.on("error", () => { wsFailed = true; resolveWsSettled(); });
    ws.on("finish", () => resolveWsSettled());
    ws.on("close", () => resolveWsSettled());
    // Bounded settle used on abort/oversize paths where the stream is
    // destroyed without end(); the backstop timer is unref'd so it cannot
    // hold the process, and it is cleared by the primary settlement.
    const settleTempStream = (timeoutMs = 5_000) => Promise.race([
      wsSettled,
      new Promise((resolve) => { const t = setTimeout(resolve, timeoutMs); if (typeof t.unref === "function") t.unref(); }),
    ]);
    let total = 0;
    let tooLarge = false;
    let discardOver = 0;
    try {
      for await (const chunk of req) {
        if (tooLarge) {
          // Drain-and-discard so the 413 can be delivered cleanly; bound the
          // drain so a never-ending body cannot hang the handler forever
          // (this path is authenticated-only by construction).
          discardOver += chunk.length;
          if (discardOver > maxBytes) break;
          continue;
        }
        total += chunk.length;
        if (total > maxBytes) {
          // Stop the temp stream now; it is settled and its temp path removed
          // after the body loop completes (below), never racing async I/O.
          tooLarge = true;
          ws.destroy();
          continue;
        }
        if (!ws.write(chunk)) await once(ws, "drain");
      }
    } catch {
      try { ws.destroy(); } catch { /* ignore */ }
      await settleTempStream();
      try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
      if (!res.headersSent) return sendJson(res, 400, { ok: false, reason: "request-aborted" });
      return;
    }
    if (tooLarge) {
      // Settle the temp stream (close/error) BEFORE removing the temp path,
      // so cleanup cannot race the async open/close; then reject once with
      // 413 and no partial publish.
      await settleTempStream();
      try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
      res.once("finish", () => { try { req.destroy(); } catch { /* ignore */ } });
      return sendJson(res, 413, { ok: false, reason: "payload-too-large" }, { connection: "close" });
    }
    ws.end();
    await wsSettled;
    if (wsFailed) {
      try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
      if (!res.headersSent) return sendJson(res, 500, { ok: false, reason: "storage-error" });
      return;
    }
    const ifMatch = req.headers["if-match"];
    const ifNoneMatch = req.headers["if-none-match"];
    if (ifMatch !== undefined && ifNoneMatch !== undefined) {
      removeQuietly(tmp);
      return sendJson(res, 400, { ok: false, reason: "invalid-precondition" });
    }
    if (ifMatch !== undefined && (typeof ifMatch !== "string" || !/^"[0-9a-f]{64}"$/.test(ifMatch))) {
      removeQuietly(tmp);
      return sendJson(res, 400, { ok: false, reason: "invalid-precondition" });
    }
    if (ifNoneMatch !== undefined && ifNoneMatch !== "*") {
      removeQuietly(tmp);
      return sendJson(res, 400, { ok: false, reason: "invalid-precondition" });
    }
    // Compute the new ETag before publishing: it is content-based, so the
    // temp file's ETag equals the destination's after the rename. This
    // avoids a post-rename read that could fail after the object became
    // visible (which would leave the object published but the client told 500).
    let newEtag;
    try { newEtag = etagForPath(tmp); }
    catch {
      removeQuietly(tmp);
      if (!res.headersSent) return sendJson(res, 500, { ok: false, reason: "storage-error" });
      throw new Error("etag computation failed after write");
    }
    try {
      const published = await withObjectLock(dest, async () => {
        let currentEtag = null;
        try { currentEtag = etagForPath(dest); }
        catch (e) { if (e?.code !== "ENOENT") throw e; }
        if ((ifMatch !== undefined && currentEtag !== ifMatch) ||
            (ifNoneMatch === "*" && currentEtag !== null)) {
          return { conflict: true, etag: currentEtag };
        }
        renameSync(tmp, dest);
        return { conflict: false, etag: newEtag };
      });
      if (published.conflict) {
        removeQuietly(tmp);
        return sendJson(res, 412, { ok: false, reason: "precondition-failed" },
          published.etag ? { etag: published.etag } : {});
      }
      return sendJson(res, 201, { ok: true, size: total }, { etag: published.etag });
    } catch (error) {
      // Any publish failure must not leave the temp file behind: clean it and
      // return a stable status (path conflict vs storage error) instead of a
      // generic 500 "internal" that hides the cause.
      removeQuietly(tmp);
      if (!res.headersSent) {
        const code = error?.code;
        if (code === "EEXIST" || code === "EISDIR" || code === "ENOTDIR") {
          return sendJson(res, 409, { ok: false, reason: "object-conflict" });
        }
        return sendJson(res, 500, { ok: false, reason: "storage-error" });
      }
      throw error;
    }
  }

  function handleGetOrHead(req, res, dest) {
    let st;
    try { st = statSync(dest); } catch { return sendJson(res, 404, { ok: false, reason: "not-found" }); }
    if (!st.isFile()) return sendJson(res, 404, { ok: false, reason: "not-found" });
    let etag;
    try { etag = etagForPath(dest); }
    catch { return sendJson(res, 404, { ok: false, reason: "not-found" }); }
    res.writeHead(200, {
      "content-type": "application/octet-stream",
      "content-length": st.size,
      "cache-control": "no-store",
      etag,
    });
    if (req.method === "HEAD") { res.end(); return; }
    const rs = createReadStream(dest);
    rs.on("error", () => res.destroy());
    rs.pipe(res);
  }

  async function handler(req, res) {
    try {
      const url = new URL(req.url ?? "/", "http://peer.local");
      if (url.pathname === "/livez" && (req.method === "GET" || req.method === "HEAD")) {
        return req.method === "HEAD"
          ? sendJson(res, 200, { ok: true })
          : sendJson(res, 200, { ok: true, liveness: true });
      }

      const isAuthorityRoute = url.pathname === "/authority";
      const isManifestRoute = url.pathname === "/checkpoint-manifest";
      const isObjectRoute = url.pathname.startsWith("/objects/");
      if (!isAuthorityRoute && !isManifestRoute && !isObjectRoute) {
        return sendJson(res, 404, { ok: false, reason: "not-found" });
      }

      const presented = req.headers.authorization ?? "";
      if (!constantTimeTextEqual(presented, expectedAuthorization)) {
        return sendJson(res, 401, { ok: false, reason: "unauthorized" }, { "www-authenticate": 'Bearer realm="peer-node"' });
      }

      if (isAuthorityRoute || isManifestRoute) {
        if (url.search || url.hash) return sendJson(res, 400, { ok: false, reason: "invalid-control-url" });
        if (!authorityStore || !authorityVerifier) {
          return sendJson(res, 503, { ok: false, reason: "authority-control-not-configured" });
        }

        if (isAuthorityRoute) {
          if (req.method === "GET") {
            return sendJson(res, 200, { ok: true, authority: authorityStore.getAuthority() });
          }
          if (req.method !== "PUT") {
            return sendJson(res, 405, { ok: false, reason: "method-not-allowed" }, { allow: "GET, PUT" });
          }
          let body;
          try { body = await readControlJson(req); }
          catch (error) {
            if (error.status === 413) res.once("finish", () => { try { req.destroy(); } catch { /* ignore */ } });
            return sendJson(res, error.status ?? 400, { ok: false, reason: error.status === 413 ? "payload-too-large" : error.status === 415 ? "invalid-content-type" : "invalid-json" }, error.status === 413 ? { connection: "close" } : {});
          }
          let verified = false;
          try {
            verified = await authorityVerifier({
              writerWorkerId: body.writerWorkerId,
              fencingEpoch: body.fencingEpoch,
              operation: "advance",
            });
          } catch {
            return sendJson(res, 503, { ok: false, reason: "external-authority-unavailable" });
          }
          if (verified !== true) return sendJson(res, 403, { ok: false, reason: "external-authority-rejected" });
          try {
            const result = authorityStore.advanceAuthority({
              writerWorkerId: body.writerWorkerId,
              fencingEpoch: body.fencingEpoch,
              now: body.now ?? Date.now(),
            });
            return sendJson(res, 200, result);
          } catch (error) {
            return sendJson(res, peerAuthorityHttpStatus(error), {
              ok: false,
              reason: error instanceof PeerAuthorityError ? error.code : "invalid-authority-request",
            });
          }
        }

        if (req.method === "GET") {
          try {
            const record = authorityStore.getManifest();
            if (!record) return sendJson(res, 404, { ok: false, reason: "manifest-not-found" });
            const manifest = JSON.parse(record.body.toString("utf8"));
            return sendJson(res, 200, { ok: true, manifest, etag: record.etag }, { etag: record.etag });
          } catch {
            return sendJson(res, 500, { ok: false, reason: "manifest-read-failed" });
          }
        }
        if (req.method !== "PUT") {
          return sendJson(res, 405, { ok: false, reason: "method-not-allowed" }, { allow: "GET, PUT" });
        }
        let body;
        try { body = await readControlJson(req); }
        catch (error) {
          if (error.status === 413) res.once("finish", () => { try { req.destroy(); } catch { /* ignore */ } });
          return sendJson(res, error.status ?? 400, { ok: false, reason: error.status === 413 ? "payload-too-large" : error.status === 415 ? "invalid-content-type" : "invalid-json" }, { connection: error.status === 413 ? "close" : undefined });
        }
        const manifest = body.manifest;
        let verified = false;
        try {
          verified = await authorityVerifier({
            writerWorkerId: manifest?.writerWorkerId,
            fencingEpoch: manifest?.fencingEpoch,
            operation: "publish-manifest",
          });
        } catch {
          return sendJson(res, 503, { ok: false, reason: "external-authority-unavailable" });
        }
        if (verified !== true) return sendJson(res, 403, { ok: false, reason: "external-authority-rejected" });
        try {
          const result = authorityStore.publishManifest({
            manifest,
            expectedEtag: body.expectedEtag ?? null,
          });
          return sendJson(res, 200, result, { etag: result.etag });
        } catch (error) {
          return sendJson(res, peerAuthorityHttpStatus(error), {
            ok: false,
            reason: error instanceof PeerAuthorityError ? error.code : "invalid-manifest-request",
          });
        }
      }

      let key;
      try { key = decodeURIComponent(url.pathname.slice("/objects/".length)); }
      catch { return sendJson(res, 400, { ok: false, reason: "invalid-key" }); }
      const segments = validateKey(key);
      if (!segments) return sendJson(res, 400, { ok: false, reason: "invalid-key" });
      const dest = resolveObjectPath(segments);
      if (!dest) return sendJson(res, 400, { ok: false, reason: "invalid-key" });
      if (req.method === "PUT") return await handlePut(req, res, dest);
      if (req.method === "GET" || req.method === "HEAD") return handleGetOrHead(req, res, dest);
      return sendJson(res, 405, { ok: false, reason: "method-not-allowed" }, { allow: "PUT, GET, HEAD" });
    } catch {
      if (!res.headersSent) return sendJson(res, 500, { ok: false, reason: "internal" });
      res.destroy();
    }
  }

  return {
    /** Bind loopback (default) and start listening. Resolves { host, port }. */
    listen({ port = 0, host = "127.0.0.1" } = {}) {
      if (!LOOPBACK_HOSTS.has(host)) {
        return Promise.reject(new TypeError("peer node server binds loopback only (127.0.0.1/localhost/::1) — expose it via tunnel/ingress, never a public bind"));
      }
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        return Promise.reject(new TypeError("peer node port must be an integer 0..65535"));
      }
      server = createServer(handler);
      return new Promise((resolveListen, rejectListen) => {
        server.once("error", rejectListen);
        server.listen(port, host, () => {
          server.removeListener("error", rejectListen);
          resolveListen({ host, port: server.address().port });
        });
      });
    },
    /** Gracefully close (waits for in-flight requests). Safe if never listened. */
    async close() {
      if (server?.listening) {
        await new Promise((resolveClose) => server.close(() => resolveClose()));
      }
      if (authorityStore && !authorityStoreClosed) {
        authorityStoreClosed = true;
        authorityStore.close();
      }
    },
    get listening() { return Boolean(server?.listening); },
  };
}

/**
 * HTTP transport for createPeerNodeStore: PUT/GET/HEAD against
 * `{baseUrl}/objects/{url-encoded-key}` with the caller's Authorization
 * header passed through per-call. 404 on GET/HEAD means absent (null);
 * other non-2xx responses throw an Error carrying the numeric `status`
 * (message carries no URLs, keys, or credentials).
 */
export function createHttpPeerTransport({ baseUrl, fetchImpl = fetch } = {}) {
  let base;
  try { base = new URL(baseUrl); } catch { throw new TypeError("peer transport requires a valid baseUrl"); }
  if (base.protocol !== "https:" && base.protocol !== "http:") {
    throw new TypeError("peer transport baseUrl must be http(s)");
  }
  if (typeof fetchImpl !== "function") throw new TypeError("peer transport requires a fetch implementation");
  // Join paths under the configured base instead of resetting it: a peer URL
  // may carry a path prefix (e.g. the Worker /peer/ route). A leading "/" on
  // the URL would discard that prefix and target the wrong origin path.
  const joinBase = (path) => {
    const baseWithSlash = base.pathname.endsWith("/") ? base : new URL(`${base.href}/`);
    return new URL(`${path.replace(/^\/+/, "")}`, baseWithSlash);
  };
  const objectUrl = (key) => joinBase(`/objects/${encodeURIComponent(key)}`);
  const controlUrl = (path) => joinBase(path);
  const failStatus = (op, status) => {
    const e = new Error(`peer ${op} failed`);
    e.status = status;
    throw e;
  };
  async function controlJson(path, method, body, authorization, op) {
    const r = await fetchImpl(controlUrl(path), {
      method,
      headers: { authorization, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (r.status === 404 && method === "GET") return null;
    if (!r.ok) failStatus(op, r.status);
    try { return await r.json(); }
    catch { failStatus(`${op}-response`, 502); }
  }
  return {
    async getAuthority({ authorization } = {}) {
      const data = await controlJson("/authority", "GET", undefined, authorization, "get-authority");
      if (!data || !Object.hasOwn(data, "authority")) failStatus("get-authority-response", 502);
      return data.authority;
    },
    async advanceAuthority(authority, { authorization } = {}) {
      const data = await controlJson("/authority", "PUT", authority, authorization, "advance-authority");
      if (!data || data.ok !== true || !data.authority) failStatus("advance-authority-response", 502);
      return data;
    },
    async getCheckpointManifest({ authorization } = {}) {
      const data = await controlJson("/checkpoint-manifest", "GET", undefined, authorization, "get-checkpoint-manifest");
      if (data === null) return null;
      if (!data || !data.manifest || typeof data.etag !== "string") failStatus("get-checkpoint-manifest-response", 502);
      return { manifest: data.manifest, etag: data.etag };
    },
    async publishCheckpointManifest(payload, { authorization } = {}) {
      const data = await controlJson("/checkpoint-manifest", "PUT", payload, authorization, "publish-checkpoint-manifest");
      if (!data || data.ok !== true || typeof data.etag !== "string") failStatus("publish-checkpoint-manifest-response", 502);
      return data;
    },
    async put(key, bytes, { authorization } = {}) {
      const r = await fetchImpl(objectUrl(key), {
        method: "PUT",
        headers: { authorization, "content-type": "application/octet-stream" },
        body: bytes,
      });
      if (!r.ok) failStatus("put", r.status);
    },
    async get(key, { authorization } = {}) {
      const r = await fetchImpl(objectUrl(key), { headers: { authorization } });
      if (r.status === 404) return null;
      if (!r.ok) failStatus("get", r.status);
      return Buffer.from(await r.arrayBuffer());
    },
    async head(key, { authorization } = {}) {
      const r = await fetchImpl(objectUrl(key), { method: "HEAD", headers: { authorization } });
      if (r.status === 404) return null;
      if (!r.ok) failStatus("head", r.status);
      const n = Number(r.headers.get("content-length"));
      const etag = r.headers.get("etag");
      return Number.isFinite(n) && etag ? { size: n, etag } : null;
    },
    async putConditional(key, bytes, { authorization, ifMatch = null } = {}) {
      const headers = { authorization, "content-type": "application/octet-stream" };
      if (ifMatch === null) headers["if-none-match"] = "*";
      else headers["if-match"] = ifMatch;
      const r = await fetchImpl(objectUrl(key), { method: "PUT", headers, body: bytes });
      if (r.status === 412) return { ok: false };
      if (!r.ok) failStatus("conditional-put", r.status);
      return { ok: true, etag: r.headers.get("etag") };
    },
  };
}
