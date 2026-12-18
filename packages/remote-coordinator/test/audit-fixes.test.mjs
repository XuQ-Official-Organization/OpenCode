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
const TEST_ORIGIN_AUTH = "origin-auth-token-0123456789-ABCDEFGH";
const TEST_CLIENT_BASIC = "Basic " + Buffer.from("opencode:secret-pass").toString("base64");
const TEST_DAEMON_BASIC = "Basic " + Buffer.from("opencode:daemon-password").toString("base64");

test("ingress preserves official-client Basic/Bearer auth and rejects missing private origin auth", async () => {
  let upstreamCalls = 0;
  const up = createServer((req, res) => {
    upstreamCalls++;
    const authorization = req.headers.authorization ?? null;
    const accepted = authorization === TEST_CLIENT_BASIC || authorization === "Bearer bearer-tok";
    res.writeHead(accepted ? 200 : 401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: accepted, authorization, originAuth: req.headers["x-origin-auth"] ?? null }));
  });
  await new Promise((resolve, reject) => {
    up.once("error", reject);
    up.listen(0, "127.0.0.1", resolve);
  });

  let ing;
  try {
    ing = createIngressServer({
      upstreamPort: up.address().port,
      originAuthToken: TEST_ORIGIN_AUTH,
      daemonAuthHeader: TEST_DAEMON_BASIC,
    });
    const port = await ing.listen(0);
    const base = `http://127.0.0.1:${port}/api/info`;
    const withOrigin = (authorization) => ({
      headers: {
        "x-origin-auth": TEST_ORIGIN_AUTH,
        ...(authorization ? { Authorization: authorization } : {}),
      },
    });

    const basic = await fetch(base, withOrigin(TEST_CLIENT_BASIC));
    assert.equal(basic.status, 200);
    assert.equal((await basic.json()).authorization, TEST_CLIENT_BASIC);

    const badUser = await fetch(base, withOrigin("Basic " + Buffer.from("x:secret-pass").toString("base64")));
    assert.equal(badUser.status, 401);

    const badPass = await fetch(base, withOrigin("Basic " + Buffer.from("opencode:nope").toString("base64")));
    assert.equal(badPass.status, 401);

    const bearerStillWorks = await fetch(base, withOrigin("Bearer bearer-tok"));
    assert.equal(bearerStillWorks.status, 200);
    assert.equal((await bearerStillWorks.json()).authorization, "Bearer bearer-tok");

    const callsBeforeMissingOrigin = upstreamCalls;
    const none = await fetch(base);
    assert.equal(none.status, 401);
    assert.equal(upstreamCalls, callsBeforeMissingOrigin, "requests without private origin auth must not reach upstream");
  } finally {
    if (ing) await ing.close();
    up.closeAllConnections?.();
    await new Promise((resolve) => up.close(resolve));
  }
});

test("worker forwards client Basic auth and replaces spoofed private origin auth", async () => {
  const env = {
    ORIGIN_URL: "https://origin.internal",
    ORIGIN_AUTH_TOKEN: "worker-origin-auth-token-0123456789-ABCDEFGH",
  };
  const basic = "Basic " + btoa("u:p");
  const seen = [];
  const fakeFetch = async (_url, init) => {
    const headers = new Headers(init.headers);
    const authorization = headers.get("authorization");
    seen.push({
      authorization,
      originAuth: headers.get("x-origin-auth"),
    });
    const accepted = authorization === basic;
    return new Response(JSON.stringify({ ok: accepted }), {
      status: accepted ? 200 : 401,
      headers: { "content-type": "application/json" },
    });
  };
  const ok = await handleRequest(new Request("https://ing.example/api/info", {
    headers: { Authorization: basic, "x-origin-auth": "caller-spoofed-value" },
  }), env, fakeFetch);
  assert.equal(ok.status, 200);
  assert.deepEqual(seen[0], {
    authorization: basic,
    originAuth: env.ORIGIN_AUTH_TOKEN,
  });

  const bad = await handleRequest(new Request("https://ing.example/api/info", {
    headers: { Authorization: "Basic " + btoa("u:wrong") },
  }), env, fakeFetch);
  assert.equal(bad.status, 401);
  assert.equal(seen[1].authorization, "Basic " + btoa("u:wrong"));
  assert.equal(seen[1].originAuth, env.ORIGIN_AUTH_TOKEN);
});

test("tunnel config refuses direct daemon target (auth bypass) and defaults to ingress port", () => {
  const def = buildCloudflaredConfig({ hostname: "oc.example.com" });
  assert.equal(def.ok, true);
  assert.match(def.yaml, /127.0.0.1:8080/);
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
  const bad = preflight(plan, { binaryExists: () => true, runVersion: () => "opencode 2.6.4" });
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, "checksum-mismatch");
  // correct hash passes
  const { createHash } = await import("node:crypto");
  const goodHash = createHash("sha256").update(body).digest("hex");
  const plan2 = buildLaunchPlan({ binaryPath: bin, expectedSha256: goodHash });
  const good = preflight(plan2, { binaryExists: () => true, runVersion: () => "opencode 2.6.4" });
  assert.equal(good.ok, true);
});
