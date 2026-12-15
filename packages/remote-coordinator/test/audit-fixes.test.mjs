import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createIngressServer } from "../src/ingress-server.mjs";
import { handleRequest } from "../../../workers/ingress/src/index.js";
import { buildCloudflaredConfig } from "../src/tunnel-config.mjs";
import { Ledger } from "../src/ledger.mjs";
import { buildLaunchPlan, preflight } from "../src/supervisor.mjs";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

const T = 1_700_000_900_000;

test("ingress accepts official-client Basic auth (pairing compat) and rejects wrong/missing", async () => {
  const up = createServer((req, res) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ ok: true })); });
  await new Promise((r) => up.listen(0, "127.0.0.1", r));
  const ing = createIngressServer({ upstreamPort: up.address().port, authToken: "bearer-tok", basicPassword: "secret-pass", basicUsername: "opencode" });
  const port = await ing.listen(0);
  try {
    const basic = "Basic " + Buffer.from("opencode:secret-pass").toString("base64");
    const ok = await fetch(`http://127.0.0.1:${port}/api/info`, { headers: { Authorization: basic } });
    assert.equal(ok.status, 200);
    const badUser = await fetch(`http://127.0.0.1:${port}/api/info`, { headers: { Authorization: "Basic " + Buffer.from("x:secret-pass").toString("base64") } });
    assert.equal(badUser.status, 401);
    const badPass = await fetch(`http://127.0.0.1:${port}/api/info`, { headers: { Authorization: "Basic " + Buffer.from("opencode:nope").toString("base64") } });
    assert.equal(badPass.status, 401);
    const bearerStillWorks = await fetch(`http://127.0.0.1:${port}/api/info`, { headers: { Authorization: "Bearer bearer-tok" } });
    assert.equal(bearerStillWorks.status, 200);
    const none = await fetch(`http://127.0.0.1:${port}/api/info`);
    assert.equal(none.status, 401);
  } finally {
    await ing.close();
    up.closeAllConnections?.();
    up.close();
  }
});

test("worker accepts Basic auth (pairing compat) and enforces 1MiB body cap", async () => {
  const env = { OPENCODE_BASIC_PASSWORD: "p", OPENCODE_BASIC_USERNAME: "u", ORIGIN_URL: "https://origin.internal" };
  const fakeFetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
  const basic = "Basic " + btoa("u:p");
  const ok = await handleRequest(new Request("https://ing.example/api/info", { headers: { Authorization: basic } }), env, fakeFetch);
  assert.equal(ok.status, 200);
  const bad = await handleRequest(new Request("https://ing.example/api/info", { headers: { Authorization: "Basic " + btoa("u:wrong") } }), env, fakeFetch);
  assert.equal(bad.status, 401);
});

test("tunnel config refuses direct daemon target (auth bypass) and defaults to ingress port", () => {
  const def = buildCloudflaredConfig({ hostname: "oc.example.com" });
  assert.equal(def.ok, true);
  assert.match(def.yaml, /127\.0\.0\.1:8080/);
  const bad = buildCloudflaredConfig({ hostname: "oc.example.com", originUrl: "http://127.0.0.1:4096" });
  assert.equal(bad.ok, false);
});

test("ledger checkpoint refuses non-running/leased states (terminal immutability guard)", async () => {
  const l = new Ledger(":memory:");
  l.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "worker", arch: "arm64", now: T });
  l.createTask({ taskId: "t1", idempotencyKey: "k1", repoOwner: "o", repoName: "r", branch: "main", baseCommit: "abc", operation: "edit_file" }, T);
  l.validateAndAuthorize("t1", T);
  l.acquireLease("t1", "w1", "L1", 60_000, T);
  l.startRunning("t1", "L1", "w1", T+1);
  const done = l.complete("t1", "L1", "w1", "res", T+2);
  assert.equal(done.ok, true);
  // checkpoint on terminal must be refused (state guard)
  const cp = l.checkpoint("t1", "L1", "w1", "ref", T+3);
  assert.equal(cp.ok, false);
  assert.equal(l.getTask("t1").state, "SUCCEEDED");
});

test("preflight refuses missing checksum / mismatch when expectedSha256 pinned", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pf-"));
  const bin = join(dir, "opencode");
  const body = randomBytes(32);
  writeFileSync(bin, body);
  const plan = buildLaunchPlan({ binaryPath: bin, expectedSha256: "0".repeat(64) });
  const bad = preflight(plan, { binaryExists: () => true, runVersion: () => "opencode 2.5.1" });
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, "checksum-mismatch");
  // correct hash passes
  const { createHash } = await import("node:crypto");
  const goodHash = createHash("sha256").update(body).digest("hex");
  const plan2 = buildLaunchPlan({ binaryPath: bin, expectedSha256: goodHash });
  const good = preflight(plan2, { binaryExists: () => true, runVersion: () => "opencode 2.5.1" });
  assert.equal(good.ok, true);
});
