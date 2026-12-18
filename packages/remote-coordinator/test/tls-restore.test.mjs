import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { request as httpsRequest } from "node:https";
import { request as httpRequest } from "node:http";
import { connect as netConnect } from "node:net";
import { mkdtempSync, writeFileSync, existsSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { selfSignedPair } from "./helpers/cert.mjs";
import { DatabaseSync } from "node:sqlite";
import { createIngressServer } from "../src/ingress-server.mjs";
import { buildLaunchPlan, createSupervisor } from "../src/supervisor.mjs";
import { createEncryptedBackup } from "../src/backup.mjs";

const ORIGIN_AUTH_TOKEN = "tls-origin-auth-token-0123456789-ABCDEFGH";
const CLIENT_AUTH = "Bearer tls-token";
const DAEMON_AUTH_HEADER = "Basic " + Buffer.from("opencode:daemon-password").toString("base64");


function rawRequest(requestFn, port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = requestFn({ host: "127.0.0.1", port, path, method: "GET", headers, rejectUnauthorized: false }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function startStub() {
  const server = createServer((req, res) => {
    const authorization = req.headers.authorization ?? "";
    if (authorization !== CLIENT_AUTH && authorization !== DAEMON_AUTH_HEADER) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ upstream: true, path: req.url }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { server, port: server.address().port };
}

test("TLS ingress: https terminates at ingress, auth still enforced, plain HTTP to TLS port fails", async () => {
  const up = await startStub();
  let ing;
  try {
    const { key, cert } = selfSignedPair();
    ing = createIngressServer({ upstreamPort: up.port, originAuthToken: ORIGIN_AUTH_TOKEN, daemonAuthHeader: DAEMON_AUTH_HEADER, tls: { key, cert }, rateLimit: { max: 50, windowMs: 60_000 } });
    const port = await ing.listen(0);
    const unauth = await rawRequest(httpsRequest, port, "/api/info", { "x-origin-auth": ORIGIN_AUTH_TOKEN });
    assert.equal(unauth.status, 401);

    const ok = await rawRequest(httpsRequest, port, "/api/info", { "x-origin-auth": ORIGIN_AUTH_TOKEN, Authorization: CLIENT_AUTH });
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(ok.body).upstream, true);

    const health = await rawRequest(httpsRequest, port, "/healthz", { "x-origin-auth": ORIGIN_AUTH_TOKEN });
    assert.equal(health.status, 200);

    await assert.rejects(() => rawRequest(httpRequest, port, "/healthz"));
  } finally {
    if (ing) await ing.close();
    up.server.closeAllConnections?.();
    await new Promise((resolve) => up.server.close(resolve));
  }
});

test("supervisor restoreSnapshot: verified restore writes session DB; guards refuse unsafe cases", async () => {
  const dir = mkdtempSync(join(tmpdir(), "coord-restore-"));
  try {
    // fake "session" DB with a marker row
    const srcPath = join(dir, "session.db");
    const db = new DatabaseSync(srcPath);
    db.exec("CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT)");
    db.prepare("INSERT INTO sessions (id, title) VALUES (?,?)").run("s1", "hello");
    db.close();

    const key = randomBytes(32);
    const payload = join(dir, "session.enc.json");
    const manifest = createEncryptedBackup(srcPath, payload, key, {
      snapshotId: "sess-1", writerWorkerId: "w1", fencingEpoch: 3, now: 1700000400000,
    });

    const plan = buildLaunchPlan({ binaryPath: "/opt/opencode" });
    let runningChild = null;
    const sup = createSupervisor({
      plan,
      spawnImpl: () => { runningChild = { pid: 777, on() {}, kill() {} }; return runningChild; },
      preflightImpl: () => ({ ok: true, reported: "opencode 2.6.4" }),
      healthProbe: async () => ({ ok: true, status: 200 }),
    });

    // happy path while STOPPED
    const target = join(dir, "restored-session.db");
    const r = sup.restoreSnapshot({ payloadPath: payload, key, manifest, targetPath: target });
    assert.equal(r.sha256, manifest.sha256);
    assert.equal(existsSync(target), true);
    const db2 = new DatabaseSync(target, { readOnly: true });
    assert.equal(db2.prepare("SELECT title FROM sessions WHERE id='s1'").get().title, "hello");
    db2.close();
    assert.ok(sup.events.some((e) => e.event === "snapshot.restored"));

    // refuse overwrite without force
    assert.throws(() => sup.restoreSnapshot({ payloadPath: payload, key, manifest, targetPath: target }), /overwrite/);

    // tampered manifest hash refused
    assert.throws(
      () => sup.restoreSnapshot({ payloadPath: payload, key, manifest: { ...manifest, sha256: "0".repeat(64) }, targetPath: join(dir, "x.db") }),
      /integrity/,
    );

    // refuse while STARTING/RUNNING (live-writer protection) — audit 6.4:
    // start() stays STARTING until a real readiness probe succeeds.
    sup.start();
    assert.equal(sup.state, "STARTING");
    assert.throws(
      () => sup.restoreSnapshot({ payloadPath: payload, key, manifest, targetPath: join(dir, "y-start.db") }),
      /STARTING/,
    );
    const ready = await sup.waitReady({ timeoutMs: 5_000, intervalMs: 10 });
    assert.equal(ready.ready, true);
    assert.equal(sup.state, "RUNNING");
    assert.throws(
      () => sup.restoreSnapshot({ payloadPath: payload, key, manifest, targetPath: join(dir, "y.db") }),
      /RUNNING/,
    );
    await sup.stop();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
