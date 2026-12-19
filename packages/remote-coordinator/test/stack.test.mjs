import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { request as httpsRequest } from "node:https";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Ledger } from "../src/ledger.mjs";
import { createEncryptedBackup } from "../src/backup.mjs";
import { buildLaunchPlan, createSupervisor } from "../src/supervisor.mjs";
import { createIngressServer } from "../src/ingress-server.mjs";
import { createLedgerBackedDaemonHandler } from "../src/daemon-stub.mjs";
import { selfSignedPair } from "./helpers/cert.mjs";

const ORIGIN_AUTH_TOKEN = "stack-origin-auth-token-0123456789-ABCDEFGH";
const DAEMON_AUTH_HEADER = "Basic " + Buffer.from("opencode:daemon-password").toString("base64");

// Composed-stack local integration (LEVEL 3-local): node-A ledger ->
// encrypted snapshot -> supervisor restore on node-B -> ledger-backed daemon
// -> HTTPS authenticated ingress -> client requests. The daemon binary is a
// labeled stand-in (real pinned Linux daemon arrives at G2); every other
// hop is the real component over real sockets/SQLite/TLS.

function httpsGet(port, path, token) {
  return new Promise((resolve, reject) => {
    const headers = { "x-origin-auth": ORIGIN_AUTH_TOKEN };
    if (token) headers.Authorization = `Bearer ${token}`;
    const req = httpsRequest({ host: "127.0.0.1", port, path, method: "GET", headers, rejectUnauthorized: false }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("composed stack: approve on A -> snapshot -> restore on B -> HTTPS ingress serves restored state -> complete", async () => {
  const dirA = mkdtempSync(join(tmpdir(), "stack-a-"));
  const dirB = mkdtempSync(join(tmpdir(), "stack-b-"));
  const T = 1_700_000_500_000;
  let daemon;
  let ing;
  let ledgerB;
  try {
    // --- Node A: task lifecycle up to a live lease
    const dbA = join(dirA, "ledger.db");
    const lA = new Ledger(dbA);
    lA.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "primary", arch: "arm64", now: T });
    lA.createTask({ taskId: "t1", idempotencyKey: "k1", repoOwner: "o", repoName: "r", branch: "main", baseCommit: "abc", operation: "push" }, T);
    assert.equal(lA.validateAndAuthorize("t1", T).state, "PENDING_APPROVAL");
    lA.requestApproval("t1", "appr-1", "coordinator", T);
    lA.decideApproval("appr-1", "approved", "user", T + 1);
    assert.equal(lA.acquireLease("t1", "w1", "L1", 600_000, T + 2).ok, true);
    lA.close();

    // --- Encrypted snapshot of A's ledger (epoch-0 writer lineage)
    const key = randomBytes(32);
    const payload = join(dirA, "ledger.enc.json");
    const manifest = createEncryptedBackup(dbA, payload, key, {
      snapshotId: "stack-snap-1", writerWorkerId: "w1", fencingEpoch: 0, now: T + 3,
    });

    // --- Node B: supervisor restores verified snapshot before serving
    const sup = createSupervisor({
      plan: buildLaunchPlan({ binaryPath: "/opt/opencode" }),
      spawnImpl: () => { throw new Error("daemon stand-in: spawn not used in composed test"); },
      preflightImpl: () => ({ ok: false, reason: "binary-missing" }),
    });
    const dbB = join(dirB, "ledger.db");
    const restored = sup.restoreSnapshot({ payloadPath: payload, key, manifest, targetPath: dbB });
    assert.equal(restored.sha256, manifest.sha256);
    ledgerB = new Ledger(dbB);
    assert.equal(ledgerB.getTask("t1").state, "LEASED");
    assert.equal(ledgerB.getTask("t1").worker_id, "w1");

    // --- Daemon stand-in backed by B's restored ledger, behind TLS ingress
    const daemonHandler = createLedgerBackedDaemonHandler(ledgerB);
    daemon = createServer((req, res) => {
      const authorization = req.headers.authorization ?? "";
      if (authorization !== "Bearer stack-token" && authorization !== DAEMON_AUTH_HEADER) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "unauthorized" }));
        return;
      }
      return daemonHandler(req, res);
    });
    await new Promise((r) => daemon.listen(0, "127.0.0.1", r));
    const { key: tlsKey, cert } = selfSignedPair();
    ing = createIngressServer({
      upstreamPort: daemon.address().port,
      originAuthToken: ORIGIN_AUTH_TOKEN,
      daemonAuthHeader: DAEMON_AUTH_HEADER,
      tls: { key: tlsKey, cert },
      rateLimit: { max: 100, windowMs: 60_000 },
    });
    const port = await ing.listen(0);

    // Private origin auth succeeds; the daemon rejects a missing client credential.
    assert.equal((await httpsGet(port, "/api/tasks")).status, 401);

    // authenticated: restored state visible through the stack
    const info = await httpsGet(port, "/api/info", "stack-token");
    assert.equal(info.status, 200);
    assert.equal(info.body.fencingEpoch, 0);

    const tasks1 = await httpsGet(port, "/api/tasks", "stack-token");
    assert.equal(tasks1.body.tasks.length, 1);
    assert.equal(tasks1.body.tasks[0].task_id, "t1");
    assert.equal(tasks1.body.tasks[0].state, "LEASED");

    // worker completes via restored lease; daemon reflects it immediately
    assert.equal(ledgerB.complete("t1", "L1", "w1", "res://stack", T + 10).ok, true);
    const tasks2 = await httpsGet(port, "/api/tasks", "stack-token");
    assert.equal(tasks2.body.tasks[0].state, "SUCCEEDED");

    const one = await httpsGet(port, "/api/tasks/t1", "stack-token");
    assert.equal(one.body.task.state, "SUCCEEDED");
    // Least exposure: fencing internals never leave the daemon stub.
    assert.equal(one.body.task.lease_id, undefined);
    assert.equal(one.body.task.lease_expires_at, undefined);
    assert.equal(one.body.task.checkpoint_ref, undefined);
    assert.equal(one.body.task.result_ref, "res://stack");
    assert.equal((await httpsGet(port, "/api/tasks/nope", "stack-token")).status, 404);
  } finally {
    if (ing) await ing.close();
    if (daemon) { daemon.closeAllConnections?.(); await new Promise((resolve) => daemon.close(resolve)); }
    ledgerB?.close();
    rmSync(dirA, { recursive: true, force: true });
    rmSync(dirB, { recursive: true, force: true });
  }
});

test("daemon stub: internal error messages are redacted from 500 responses", async () => {
  const handler = createLedgerBackedDaemonHandler({
    getEpoch() { throw new Error("sqlite disk I/O secret-path-detail"); },
  });
  let status = null;
  let body = null;
  const res = {
    writeHead(code) { status = code; },
    end(data) { body = data; },
  };
  await handler({ method: "GET", url: "/api/info" }, res);
  assert.equal(status, 500);
  assert.equal(JSON.parse(body).error, "daemon_error");
  assert.equal(body.includes("secret-path-detail"), false);
  assert.equal(body.includes("detail"), false);
});
