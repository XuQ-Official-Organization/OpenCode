// Peer-node HTTP receiver tests: the server side of the /objects contract
// exercised over REAL loopback HTTP (controlled env, L3-local transport).
// Covers: PUT/GET/HEAD roundtrip, constant-time auth refusal, key
// traversal refusal, bounded/atomic PUT (oversize never publishes),
// method/path discipline, checkpoint roundtrip through the network
// transport (spin-down simulation), and the CLI peer-node lifecycle.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync, existsSync, readdirSync, chmodSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { createPeerNodeServer, createHttpPeerTransport } from "../src/adapters/peer-node-server.mjs";
import { createPeerNodeStore } from "../src/adapters/backup-peer.mjs";
import { runCheckpoint, runBootRecovery } from "../src/checkpoint.mjs";
import { Ledger } from "../src/ledger.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const BIN = join(HERE, "..", "bin", "remote-coordinator.mjs");
const TOKEN = "peer-node-test-token";
const AUTH = { authorization: `Bearer ${TOKEN}` };
const T = 1_700_001_100_000;
const KEY = randomBytes(32);

async function startServer(t, opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), "coord-peer-"));
  const server = createPeerNodeServer({ directory: dir, token: TOKEN, ...opts });
  const { port } = await server.listen({ port: 0 });
  const base = `http://127.0.0.1:${port}`;
  t.after(async () => { await server.close(); rmSync(dir, { recursive: true, force: true }); });
  return { dir, server, base, obj: (k) => `${base}/objects/${encodeURIComponent(k)}` };
}

/** List every `.tmp-*` file anywhere under `dir` (failed-upload leftovers). */
function listTempFiles(dir) {
  const found = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.includes(".tmp-")) found.push(p);
    }
  };
  walk(dir);
  return found;
}

test("PUT/GET/HEAD roundtrip over loopback with namespaced keys", async (t) => {
  const { obj } = await startServer(t);
  const key = "peer/peer-node-1/checkpoints/latest.enc.json";
  const body = Buffer.from(JSON.stringify({ hello: "world", n: 42 }));
  const put = await fetch(obj(key), { method: "PUT", headers: { ...AUTH, "content-type": "application/octet-stream" }, body });
  assert.equal(put.status, 201);
  const head = await fetch(obj(key), { method: "HEAD", headers: AUTH });
  assert.equal(head.status, 200);
  assert.equal(Number(head.headers.get("content-length")), body.length);
  const get = await fetch(obj(key), { headers: AUTH });
  assert.equal(get.status, 200);
  assert.deepEqual(Buffer.from(await get.arrayBuffer()), body);
  const missing = await fetch(obj("peer/peer-node-1/checkpoints/nope.json"), { headers: AUTH });
  assert.equal(missing.status, 404);
});

test("conditional PUT uses strong ETags and rejects stale concurrent writers", async (t) => {
  const { obj } = await startServer(t);
  const key = "peer/p1/checkpoints/latest.manifest.json";
  const first = await fetch(obj(key), {
    method: "PUT", headers: { ...AUTH, "if-none-match": "*", "content-type": "application/octet-stream" },
    body: Buffer.from("epoch-1"),
  });
  assert.equal(first.status, 201);
  const etag = first.headers.get("etag");
  assert.match(etag, /^"[0-9a-f]{64}"$/);
  const stale = await fetch(obj(key), {
    method: "PUT", headers: { ...AUTH, "if-match": etag, "content-type": "application/octet-stream" },
    body: Buffer.from("epoch-2-a"),
  });
  assert.equal(stale.status, 201);
  const currentEtag = stale.headers.get("etag");
  assert.match(currentEtag, /^"[0-9a-f]{64}"$/);
  const [r1, r2] = await Promise.all([
    fetch(obj(key), { method: "PUT", headers: { ...AUTH, "if-match": currentEtag, "content-type": "application/octet-stream" }, body: Buffer.from("epoch-2-b") }),
    fetch(obj(key), { method: "PUT", headers: { ...AUTH, "if-match": currentEtag, "content-type": "application/octet-stream" }, body: Buffer.from("epoch-2-c") }),
  ]);
  assert.deepEqual([r1.status, r2.status].sort(), [201, 412]);
  const get = await fetch(obj(key), { headers: AUTH });
  const body = Buffer.from(await get.arrayBuffer()).toString();
  assert.ok(["epoch-2-b", "epoch-2-c"].includes(body));
  assert.equal(get.headers.get("etag"), r1.status === 201 ? r1.headers.get("etag") : r2.headers.get("etag"));
});

test("overwrite replaces atomically (second PUT wins)", async (t) => {
  const { obj } = await startServer(t);
  const key = "peer/p1/backups/s1.enc.json";
  await fetch(obj(key), { method: "PUT", headers: AUTH, body: Buffer.from("first") });
  await fetch(obj(key), { method: "PUT", headers: AUTH, body: Buffer.from("second-version") });
  const get = await fetch(obj(key), { headers: AUTH });
  assert.equal(Buffer.from(await get.arrayBuffer()).toString(), "second-version");
});

test("auth is mandatory and constant-time-shaped: missing/wrong token -> 401, no body leak", async (t) => {
  const { obj, base } = await startServer(t);
  const key = "peer/p1/x.bin";
  for (const headers of [{}, { authorization: "Bearer wrong" }, { authorization: "Basic cGVlcjpiZXQ=" }, { authorization: `Bearer ${TOKEN}x` }]) {
    const put = await fetch(obj(key), { method: "PUT", headers, body: Buffer.from("data") });
    assert.equal(put.status, 401, JSON.stringify(Object.keys(headers)));
    const bodyText = await put.text();
    assert.ok(!bodyText.includes(TOKEN), "error body must not echo credentials");
    const get = await fetch(obj(key), { headers });
    assert.equal(get.status, 401);
  }
  // Correct token still works after the refusals.
  const ok = await fetch(obj(key), { method: "PUT", headers: AUTH, body: Buffer.from("data") });
  assert.equal(ok.status, 201);
  // Liveness is unauthenticated by design and leaks nothing.
  const live = await fetch(`${base}/livez`);
  assert.equal(live.status, 200);
});

test("constructor fails closed without credentials; loopback-only bind enforced", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "coord-peer-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => createPeerNodeServer({ directory: dir }), /fail closed/);
  assert.throws(() => createPeerNodeServer({ directory: dir, token: "" }), /fail closed/);
  assert.throws(() => createPeerNodeServer({ directory: dir, token: "x", authHeader: "Bearer y" }), /either token or authHeader/);
  assert.throws(() => createPeerNodeServer({ directory: dir, token: TOKEN, maxBytes: 0 }), /maxBytes/);
  const server = createPeerNodeServer({ directory: dir, token: TOKEN });
  await assert.rejects(() => server.listen({ host: "0.0.0.0" }), /loopback only/);
  await assert.rejects(() => server.listen({ host: "203.0.113.10" }), /loopback only/);
  await server.close();
});

test("key traversal refused (400) and nothing escapes the root directory", async (t) => {
  const { dir, base } = await startServer(t);
  const attempts = [
    "/objects/..%2Fsecret.txt",
    "/objects/%2E%2E%2Fsecret.txt",
    "/objects/peer%2F..%2F..%2Fsecret.txt",
    "/objects/%2Fetc%2Fpasswd",
    "/objects/peer%5C..%5Csecret.txt",
    "/objects/peer%2F%2Fx.bin",
    "/objects/peer%2F..bin",
    "/objects/",
  ];
  for (const path of attempts) {
    const r = await fetch(`${base}${path}`, { method: "PUT", headers: AUTH, body: Buffer.from("escape") });
    assert.equal(r.status, 400, path);
  }
  assert.equal(existsSync(join(dir, "..", "secret.txt")), false);
  assert.deepEqual(readdirSync(dir), [], "no object or temp file may be created for refused keys");
});

test("oversize PUT refused (413) with no partial publish — declared and streamed", async (t) => {
  const { obj } = await startServer(t, { maxBytes: 16 });
  const key = "peer/p1/big.bin";
  // Declared-length path.
  const big = Buffer.alloc(1024, 0x61);
  const r1 = await fetch(obj(key), { method: "PUT", headers: AUTH, body: big });
  assert.equal(r1.status, 413);
  // Streamed path (chunked, no content-length): build via ReadableStream.
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(10));
      controller.enqueue(new Uint8Array(10));
      controller.close();
    },
  });
  const r2 = await fetch(obj(key), { method: "PUT", headers: AUTH, body: stream, duplex: "half" });
  assert.equal(r2.status, 413);
  const get = await fetch(obj(key), { headers: AUTH });
  assert.equal(get.status, 404, "oversize uploads must never publish a partial object");
});

test("regression: streamed oversize PUT settles temp stream — 413 once, no partial publish, no orphan temp", async (t) => {
  const { dir, obj } = await startServer(t, { maxBytes: 16 });
  const putOversize = async () => {
    const stream = new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(10)); controller.enqueue(new Uint8Array(10)); controller.close(); },
    });
    return fetch(obj("peer/p1/big.bin"), { method: "PUT", headers: AUTH, body: stream, duplex: "half" });
  };
  const r1 = await putOversize();
  const r2 = await putOversize();
  assert.equal(r1.status, 413);
  assert.equal(r2.status, 413);
  // Let any async stream I/O settle, then assert no partial publish and no orphan temps.
  await new Promise((r) => setTimeout(r, 250));
  const tmpOrphans = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.includes(".tmp-")) tmpOrphans.push(p); } };
  walk(dir);
  assert.deepEqual(tmpOrphans, [], "no orphan temp files after streamed oversize PUT");
  const get = await fetch(obj("peer/p1/big.bin"), { headers: AUTH });
  assert.equal(get.status, 404, "oversize uploads must never publish a partial object");
});

test("regression: client abort mid-stream is handled — server stays up, no orphan temp", async (t) => {
  const { dir, obj } = await startServer(t, { maxBytes: 1024 });
  const ac = new AbortController();
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(512));
      setTimeout(() => { ac.abort(); controller.close(); }, 50);
    },
  });
  try {
    await fetch(obj("peer/p1/abort.bin"), { method: "PUT", headers: AUTH, body, duplex: "half", signal: ac.signal });
  } catch { /* expected abort */ }
  await new Promise((r) => setTimeout(r, 250));
  // Server must remain functional after the abort.
  const ok = await fetch(obj("peer/p1/after.bin"), { method: "PUT", headers: AUTH, body: Buffer.from("fine") });
  assert.equal(ok.status, 201);
  // No orphan temp from the aborted upload.
  const tmpOrphans = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.includes(".tmp-")) tmpOrphans.push(p); } };
  walk(dir);
  assert.deepEqual(tmpOrphans, [], "no orphan temp after client abort");
});

test("regression: PUT onto a directory destination -> 409 object-conflict, no orphan temp, server stays up", async (t) => {
  const { dir, obj } = await startServer(t);
  const key = "peer/p1/dir";
  mkdirSync(join(dir, "peer/p1/dir"), { recursive: true, mode: 0o700 });
  const r = await fetch(obj(key), { method: "PUT", headers: AUTH, body: Buffer.from("x") });
  assert.equal(r.status, 409, "destination directory is a conflict, not a generic 500");
  assert.equal((await r.json()).reason, "object-conflict");
  // No temp leftovers, and the directory was not replaced by an object.
  assert.deepEqual(listTempFiles(dir), [], "failed publish must not leave temp files");
  const get = await fetch(obj(key), { headers: AUTH });
  assert.equal(get.status, 404, "a directory destination remains a directory, not a published object");
  // Server stays functional for a normal write and the directory is still usable.
  const ok = await fetch(obj("peer/p1/after-dir-conflict.bin"), { method: "PUT", headers: AUTH, body: Buffer.from("fine") });
  assert.equal(ok.status, 201);
  const back = await fetch(obj("peer/p1/after-dir-conflict.bin"), { headers: AUTH });
  assert.equal(back.status, 200);
});

test("regression: PUT whose parent path is a file -> 409 object-conflict, no orphan temp, server stays up", async (t) => {
  const { dir, obj } = await startServer(t);
  mkdirSync(join(dir, "peer/p1"), { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, "peer/p1/afile"), "not a directory");
  const r = await fetch(obj("peer/p1/afile/sub/key"), { method: "PUT", headers: AUTH, body: Buffer.from("x") });
  assert.equal(r.status, 409, "file ancestor is a conflict, not a generic 500");
  assert.equal((await r.json()).reason, "object-conflict");
  assert.deepEqual(listTempFiles(dir), [], "failed publish must not leave temp files");
  // The existing file is untouched and the server remains functional.
  const get = await fetch(obj("peer/p1/afile"), { headers: AUTH });
  assert.equal(get.status, 200);
  assert.equal(await get.text(), "not a directory");
  const ok = await fetch(obj("peer/p1/ok.bin"), { method: "PUT", headers: AUTH, body: Buffer.from("ok") });
  assert.equal(ok.status, 201);
  const back = await fetch(obj("peer/p1/ok.bin"), { headers: AUTH });
  assert.equal(await back.text(), "ok");
});

test("method and path discipline: POST/DELETE -> 405, unknown path -> 404", async (t) => {
  const { obj, base } = await startServer(t);
  const key = "peer/p1/x.bin";
  for (const method of ["POST", "DELETE", "PATCH"]) {
    const r = await fetch(obj(key), { method, headers: AUTH, body: Buffer.from("x") });
    assert.equal(r.status, 405, method);
    assert.match(r.headers.get("allow") ?? "", /PUT/);
  }
  const unknown = await fetch(`${base}/admin`, { headers: AUTH });
  assert.equal(unknown.status, 404);
  const objectsNoSlash = await fetch(`${base}/objects`, { headers: AUTH });
  assert.equal(objectsNoSlash.status, 404);
});

test("malformed percent-encoding in key -> 400", async (t) => {
  const { base } = await startServer(t);
  const r = await fetch(`${base}/objects/%E0%A4%A`, { method: "PUT", headers: AUTH, body: Buffer.from("x") });
  assert.equal(r.status, 400);
});

test("checkpoint roundtrip through real HTTP peer transport (spin-down simulation)", async (t) => {
  const { base } = await startServer(t, { authorityVerifier: async () => true });
  const work = mkdtempSync(join(tmpdir(), "coord-peer-ckpt-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const dbPath = join(work, "ledger.db");
  const ledger = new Ledger(dbPath);
  ledger.createTask(
    { taskId: "net-t1", idempotencyKey: "net-k1", repoOwner: "o", repoName: "r", branch: "main", baseCommit: "abc", operation: "edit_file" },
    T,
  );
  ledger.close();
  const store = createPeerNodeStore({
    peerId: "peer-node-1",
    authHeader: AUTH.authorization,
    transport: createHttpPeerTransport({ baseUrl: base }),
  });
  const beforeLedger = new Ledger(dbPath);
  const before = beforeLedger.getTask("net-t1");
  beforeLedger.close();
  const manifest = await runCheckpoint({
    ledgerPath: dbPath, store, key: KEY, now: T,
    verifyWriterAuthority: async () => true, requirePeerAuthority: true,
  });
  assert.equal(manifest.readBackVerified, true);
  // Simulate spin-down: local filesystem lost entirely.
  rmSync(dbPath, { force: true });
  rmSync(`${dbPath}-wal`, { force: true });
  rmSync(`${dbPath}-shm`, { force: true });
  const boot = await runBootRecovery({
    ledgerPath: dbPath, store, key: KEY,
    expectedWriterWorkerId: "checkpoint", expectedFencingEpoch: 0,
    verifyWriterAuthority: async () => true, requirePeerAuthority: true,
  });
  assert.equal(boot.action, "restore-checkpoint");
  const restored = new Ledger(dbPath);
  const task = restored.getTask("net-t1");
  restored.close();
  assert.equal(task?.task_id, "net-t1");
  assert.equal(task?.state, before.state);
  assert.equal(task?.repo_owner, before.repo_owner);
});

test("wrong-token client store fails checkpoint-take (401 surfaces, nothing stored)", async (t) => {
  const { base, obj } = await startServer(t, { authorityVerifier: async () => true });
  const work = mkdtempSync(join(tmpdir(), "coord-peer-ckpt-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const dbPath = join(work, "ledger.db");
  const ledger = new Ledger(dbPath);
  ledger.createTask(
    { taskId: "net-t2", idempotencyKey: "net-k2", repoOwner: "o", repoName: "r", branch: "main", baseCommit: "abc", operation: "edit_file" },
    T,
  );
  ledger.close();
  const badStore = createPeerNodeStore({
    peerId: "peer-node-1",
    authHeader: "Bearer wrong-token",
    transport: createHttpPeerTransport({ baseUrl: base }),
  });
  await assert.rejects(
    () => runCheckpoint({
      ledgerPath: dbPath, store: badStore, key: KEY, now: T,
      verifyWriterAuthority: async () => true, requirePeerAuthority: true,
    }),
    (e) => e?.code === "peer-unauthorized",
  );
  const probe = await fetch(obj("peer/peer-node-1/checkpoints/latest.enc.json"), { headers: AUTH });
  assert.equal(probe.status, 404);
});

test("createHttpPeerTransport validates baseUrl and maps 404 -> null", async (t) => {
  assert.throws(() => createHttpPeerTransport({ baseUrl: "not-a-url" }), /valid baseUrl/);
  assert.throws(() => createHttpPeerTransport({ baseUrl: "ftp://x.invalid" }), /http\(s\)/);
  const { base } = await startServer(t);
  const transport = createHttpPeerTransport({ baseUrl: base });
  assert.equal(await transport.get("peer/p1/missing.bin", { authorization: AUTH.authorization }), null);
  assert.equal(await transport.head("peer/p1/missing.bin", { authorization: AUTH.authorization }), null);
});

test("createHttpPeerTransport preserves a base path prefix", async (t) => {
  // Mimics the Railway ingress: it receives /peer/* and forwards the
  // remainder to the loopback peer. The transport must not reset the path.
  const seen = [];
  const objects = new Map();
  const server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    if (req.method === "GET" && req.url === "/peer/authority") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ authority: "epoch-7" }));
      return;
    }
    if (req.method === "PUT" && req.url.startsWith("/peer/objects/")) {
      const chunks = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => {
        objects.set(req.url, Buffer.concat(chunks));
        res.writeHead(201, { "content-length": "0" });
        res.end();
      });
      return;
    }
    if (req.method === "GET" && req.url.startsWith("/peer/objects/")) {
      const body = objects.get(req.url);
      if (!body) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { "content-length": String(body.length) });
      res.end(body);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/peer/`;
  const transport = createHttpPeerTransport({ baseUrl: base });
  assert.equal(await transport.getAuthority({ authorization: AUTH.authorization }), "epoch-7");
  await transport.put("peer/p1/x.bin", Buffer.from("hello"), { authorization: AUTH.authorization });
  assert.deepEqual(await transport.get("peer/p1/x.bin", { authorization: AUTH.authorization }), Buffer.from("hello"));
  assert.deepEqual(seen, [
    "GET /peer/authority",
    "PUT /peer/objects/peer%2Fp1%2Fx.bin",
    "GET /peer/objects/peer%2Fp1%2Fx.bin",
  ]);
});

test("CLI peer-node: starts loopback, serves objects, exits 0 on SIGTERM", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "coord-peer-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const child = spawn(process.execPath, [BIN, "peer-node", "--dir", dir, "--peer-token-env", "PEER_CLI_TOKEN", "--port", "0"], {
    env: { ...process.env, PEER_CLI_TOKEN: TOKEN },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => { try { child.kill("SIGKILL"); } catch { /* already gone */ } });
  const firstLine = await new Promise((resolvePromise, rejectPromise) => {
    let buf = "";
    const timer = setTimeout(() => rejectPromise(new Error("peer-node did not announce readiness")), 15000);
    child.stdout.on("data", (chunk) => {
      buf += chunk.toString();
      const nl = buf.indexOf("\n");
      if (nl >= 0) { clearTimeout(timer); resolvePromise(buf.slice(0, nl)); }
    });
    child.once("error", (e) => { clearTimeout(timer); rejectPromise(e); });
    child.once("exit", (code) => { clearTimeout(timer); rejectPromise(new Error(`peer-node exited early (${code}): ${buf}`)); });
  });
  const announcement = JSON.parse(firstLine);
  assert.equal(announcement.ok, true);
  assert.equal(announcement.command, "peer-node");
  assert.equal(announcement.host, "127.0.0.1");
  assert.ok(!firstLine.includes(TOKEN), "announcement must not print the token");
  const base = `http://127.0.0.1:${announcement.port}`;
  const put = await fetch(`${base}/objects/${encodeURIComponent("peer/p1/cli.bin")}`, {
    method: "PUT", headers: AUTH, body: Buffer.from("via-cli"),
  });
  assert.equal(put.status, 201);
  assert.equal(readFileSync(join(dir, "peer", "p1", "cli.bin"), "utf8"), "via-cli");
  const exitPromise = new Promise((r) => child.once("exit", (code, signal) => r({ code, signal })));
  child.kill("SIGTERM");
  const exited = await exitPromise;
  assert.equal(exited.code, 0);
});

test("CLI peer-node refuses without --dir / token env (exit 3)", async (t) => {
  const { spawnSync } = await import("node:child_process");
  const noDir = spawnSync(process.execPath, [BIN, "peer-node", "--peer-token-env", "PEER_CLI_TOKEN"], {
    encoding: "utf8", env: { ...process.env, PEER_CLI_TOKEN: TOKEN },
  });
  assert.equal(noDir.status, 3);
  assert.match(noDir.stdout, /--dir/);
  const noToken = spawnSync(process.execPath, [BIN, "peer-node", "--dir", "/nonexistent-x", "--peer-token-env", "PEER_CLI_TOKEN_UNSET_XYZ"], {
    encoding: "utf8", env: { ...process.env },
  });
  assert.equal(noToken.status, 3);
  assert.ok(!noToken.stdout.includes(TOKEN));
});

test("peer storage refuses a shared root and creates owner-only control and object files", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "coord-peer-permissions-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  chmodSync(dir, 0o755);
  assert.throws(
    () => createPeerNodeServer({ directory: dir, token: TOKEN, authorityVerifier: async () => true }),
    /owner-only \(mode 0700\)/,
  );

  chmodSync(dir, 0o700);
  const peer = createPeerNodeServer({ directory: dir, token: TOKEN, authorityVerifier: async () => true });
  const { port } = await peer.listen({ port: 0 });
  t.after(() => peer.close());
  assert.equal(statSync(join(dir, ".peer-authority.sqlite")).mode & 0o777, 0o600);

  const response = await fetch(`http://127.0.0.1:${port}/objects/private/state.bin`, {
    method: "PUT",
    headers: AUTH,
    body: "private-state",
  });
  assert.equal(response.status, 201);
  assert.equal(statSync(join(dir, "private")).mode & 0o777, 0o700);
  assert.equal(statSync(join(dir, "private", "state.bin")).mode & 0o777, 0o600);
});
