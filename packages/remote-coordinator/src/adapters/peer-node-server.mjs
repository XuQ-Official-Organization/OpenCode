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

/**
 * Create the peer-node receiver. Exactly one credential source is expected:
 *   { directory, token }        -> expects `Authorization: Bearer <token>`
 *   { directory, authHeader }   -> expects that exact Authorization value
 * `directory` is the object root (created on demand). `maxBytes` bounds a
 * single PUT (default 128 MiB).
 */
export function createPeerNodeServer({ directory, token, authHeader, maxBytes = DEFAULT_PEER_MAX_BYTES } = {}) {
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
  const root = resolve(directory);
  mkdirSync(root, { recursive: true });
  let tmpCounter = 0;
  let server = null;
  const objectLocks = new Map();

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
    mkdirSync(dirname(dest), { recursive: true });
    const tmp = `${dest}.tmp-${process.pid}-${tmpCounter++}-${randomBytes(6).toString("hex")}`;
    const ws = createWriteStream(tmp, { flags: "wx" });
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
          tooLarge = true;
          ws.destroy();
          try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
          continue;
        }
        if (!ws.write(chunk)) await once(ws, "drain");
      }
    } catch {
      try { ws.destroy(); } catch { /* ignore */ }
      try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
      if (!res.headersSent) return sendJson(res, 400, { ok: false, reason: "request-aborted" });
      return;
    }
    if (tooLarge) {
      try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
      res.once("finish", () => { try { req.destroy(); } catch { /* ignore */ } });
      return sendJson(res, 413, { ok: false, reason: "payload-too-large" }, { connection: "close" });
    }
    ws.end();
    await once(ws, "finish");
    const ifMatch = req.headers["if-match"];
    const ifNoneMatch = req.headers["if-none-match"];
    if (ifMatch !== undefined && ifNoneMatch !== undefined) {
      rmSync(tmp, { force: true });
      return sendJson(res, 400, { ok: false, reason: "invalid-precondition" });
    }
    if (ifMatch !== undefined && (typeof ifMatch !== "string" || !/^"[0-9a-f]{64}"$/.test(ifMatch))) {
      rmSync(tmp, { force: true });
      return sendJson(res, 400, { ok: false, reason: "invalid-precondition" });
    }
    if (ifNoneMatch !== undefined && ifNoneMatch !== "*") {
      rmSync(tmp, { force: true });
      return sendJson(res, 400, { ok: false, reason: "invalid-precondition" });
    }
    const published = await withObjectLock(dest, async () => {
      let currentEtag = null;
      try { currentEtag = etagForPath(dest); }
      catch (e) { if (e?.code !== "ENOENT") throw e; }
      if ((ifMatch !== undefined && currentEtag !== ifMatch) ||
          (ifNoneMatch === "*" && currentEtag !== null)) {
        return { conflict: true, etag: currentEtag };
      }
      renameSync(tmp, dest);
      return { conflict: false, etag: etagForPath(dest) };
    });
    if (published.conflict) {
      rmSync(tmp, { force: true });
      return sendJson(res, 412, { ok: false, reason: "precondition-failed" },
        published.etag ? { etag: published.etag } : {});
    }
    return sendJson(res, 201, { ok: true, size: total }, { etag: published.etag });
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
      if (!url.pathname.startsWith("/objects/")) {
        return sendJson(res, 404, { ok: false, reason: "not-found" });
      }
      const presented = req.headers.authorization ?? "";
      if (!constantTimeTextEqual(presented, expectedAuthorization)) {
        return sendJson(res, 401, { ok: false, reason: "unauthorized" }, { "www-authenticate": 'Bearer realm="peer-node"' });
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
    close() {
      if (!server || !server.listening) return Promise.resolve();
      return new Promise((resolveClose) => server.close(() => resolveClose()));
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
  const objectUrl = (key) => new URL(`/objects/${encodeURIComponent(key)}`, base);
  const failStatus = (op, status) => {
    const e = new Error(`peer ${op} failed`);
    e.status = status;
    throw e;
  };
  return {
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
