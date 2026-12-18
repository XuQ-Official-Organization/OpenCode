import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { D1Ledger } from "../src/adapters/d1-ledger.mjs";
import { createIngressServer } from "../src/ingress-server.mjs";
import { quotaTrend } from "../src/monitor.mjs";

const T = 1_700_000_900_000;
const ORIGIN_AUTH_TOKEN = "hardening-origin-auth-token-0123456789-ABCDEFGH";
const DAEMON_AUTH_HEADER = "Basic " + Buffer.from("opencode:daemon-password").toString("base64");

// local SQLite-backed D1 transport double (same as d1-ledger.test.mjs)
function fakeD1() {
  const db = new DatabaseSync(":memory:");
  const run = (sql, params = []) => {
    const stmt = db.prepare(sql);
    if (/^\s*(SELECT|WITH)/i.test(sql)) return { results: stmt.all(...params), meta: { changes: 0 } };
    const r = stmt.run(...params);
    return { results: [], meta: { changes: Number(r.changes) } };
  };
  return {
    async query(sql, params = []) { return run(sql, params); },
    async batch(statements) {
      db.exec("BEGIN");
      try { const out = statements.map((s) => run(s.sql, s.params ?? [])); db.exec("COMMIT"); return out; }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  };
}

test("D1Ledger.cancel parity: non-terminal cancels, terminal refused", async () => {
  const l = new D1Ledger(fakeD1());
  await l.init();
  await l.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "worker", arch: "arm64", now: T });
  await l.createTask({ taskId: "t1", idempotencyKey: "k1", repoOwner: "o", repoName: "r", branch: "main", baseCommit: "abc", operation: "edit_file" }, T);
  const c = await l.cancel("t1", T + 1);
  assert.equal(c.ok, true);
  assert.equal((await l.getTask("t1")).state, "CANCELLED");
  assert.equal((await l.cancel("t1", T + 2)).ok, false); // already terminal

  await l.createTask({ taskId: "t2", idempotencyKey: "k2", repoOwner: "o", repoName: "r", branch: "main", baseCommit: "abc", operation: "edit_file" }, T);
  await l.validateAndAuthorize("t2", T);
  await l.acquireLease("t2", "w1", "L", 60_000, T);
  assert.equal((await l.complete("t2", "L", "w1", "res", T + 1)).ok, true);
  assert.equal((await l.cancel("t2", T + 2)).ok, false); // SUCCEEDED is terminal
  assert.equal((await l.getTask("t2")).state, "SUCCEEDED");
});

test("ingress: oversized bodies refused with 413 before proxying (declared + streamed)", async () => {
  let upstreamHits = 0;
  const up = createServer((req, res) => { upstreamHits++; res.writeHead(200); res.end("{}"); });
  await new Promise((r) => up.listen(0, "127.0.0.1", r));
  let ing;
  try {
    ing = createIngressServer({
      upstreamPort: up.address().port, originAuthToken: ORIGIN_AUTH_TOKEN, daemonAuthHeader: DAEMON_AUTH_HEADER, maxBodyBytes: 1024,
      rateLimit: { max: 100, windowMs: 60_000 },
    });
    const port = await ing.listen(0);
    const big = Buffer.alloc(4096, "x");
    const r1 = await fetch(`http://127.0.0.1:${port}/api/x`, {
      method: "POST", headers: { "x-origin-auth": ORIGIN_AUTH_TOKEN, Authorization: "Bearer tok", "Content-Type": "application/octet-stream" }, body: big,
    });
    assert.equal(r1.status, 413);
    assert.equal(upstreamHits, 0);

    const small = await fetch(`http://127.0.0.1:${port}/api/x`, {
      method: "POST", headers: { "x-origin-auth": ORIGIN_AUTH_TOKEN, Authorization: "Bearer tok" }, body: Buffer.alloc(128, "y"),
    });
    assert.equal(small.status, 200);
    assert.equal(upstreamHits, 1);
  } finally {
    if (ing) await ing.close();
    up.closeAllConnections?.();
    await new Promise((resolve) => up.close(resolve));
  }
});

test("quotaTrend: burn rate + exhaustion projection; flat/insufficient data -> nulls", () => {
  const limit = 1000;
  const samples = [
    { at: T, used: 100 },
    { at: T + 10_000, used: 300 },
    { at: T + 20_000, used: 500 },
  ];
  const tr = quotaTrend(samples, { limit });
  assert.ok(Math.abs(tr.burnPerMs - 0.02) < 1e-9);
  assert.equal(tr.projectedExhaustionAt, T + 20_000 + 25_000); // 500 remaining at 0.02/ms

  assert.equal(quotaTrend([{ at: T, used: 5 }], { limit }).projectedExhaustionAt, null);
  assert.equal(quotaTrend([{ at: T, used: 5 }, { at: T + 1000, used: 5 }], { limit }).projectedExhaustionAt, null);
  assert.equal(quotaTrend(samples, { limit: 0 }).burnPerMs, null);
  // already exhausted -> projection is last sample time, not future
  const done = quotaTrend([{ at: T, used: 900 }, { at: T + 1000, used: 1000 }], { limit });
  assert.equal(done.projectedExhaustionAt, T + 1000);
  // Malformed samples are skipped fail-cold (no throw, no phantom burn rate).
  assert.equal(quotaTrend([null, { at: T, used: -5 }, "x"], { limit }).burnPerMs, null);
  assert.equal(quotaTrend(null, { limit }).samples, 0);
  assert.ok(Math.abs(quotaTrend([null, ...samples], { limit }).burnPerMs - 0.02) < 1e-9);
});
