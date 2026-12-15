import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createAppJwt, verifyAppJwt, createGitHubAppBroker, BrokerError } from "../src/adapters/github-app-broker.mjs";
import { buildCloudflaredConfig, buildOpenTunnelPlan } from "../src/tunnel-config.mjs";

// LEVEL 2 evidence: real RS256 signing/verification; HTTP exchange via
// injected fetch double. LEVEL 3 needs the user's GitHub App key (G3).

const T = 1_700_000_700_000;
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const privatePem = privateKey.export({ type: "pkcs8", format: "pem" });

function approval(over = {}) {
  return { operation: "push", decision: "approved", decidedBy: "user", decidedAt: T, expiresAt: T + 300_000, ...over };
}
const scope = { repoOwner: "o", repoName: "r", branch: "main", baseCommit: "abc", environment: "staging" };
const request = { operation: "push", repoOwner: "o", repoName: "r", branch: "main", baseCommit: "abc", environment: "staging" };

test("App JWT: structure, claims (exp<=600s), and valid RS256 signature", () => {
  const { jwt, iat, exp } = createAppJwt({ appId: "12345", privateKey: privatePem, now: T });
  const parts = jwt.split(".");
  assert.equal(parts.length, 3);
  const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  assert.equal(header.alg, "RS256");
  assert.equal(payload.iss, "12345");
  assert.equal(payload.iat, iat);
  assert.ok(exp - iat <= 600);
  assert.equal(verifyAppJwt(jwt, publicKey), true);
  // tampered payload must not verify
  const tampered = `${parts[0]}.${Buffer.from(JSON.stringify({ ...payload, iss: "999" })).toString("base64url")}.${parts[2]}`;
  assert.equal(verifyAppJwt(tampered, publicKey), false);
  assert.throws(() => createAppJwt({ appId: "1", privateKey: privatePem, expiresInSec: 3600 }), TypeError);
});

test("broker mint: approval-denied requests never reach the network", async () => {
  let calls = 0;
  const broker = createGitHubAppBroker({
    appId: "12345", privateKey: privatePem, nowFn: () => T,
    fetchImpl: async () => { calls++; return new Response("{}", { status: 200 }); },
  });
  await assert.rejects(
    () => broker.mintInstallationToken({
      installationId: 42, approval: approval({ decision: "rejected" }), scope, request,
    }),
    (e) => e instanceof BrokerError && e.kind === "AUTH",
  );
  await assert.rejects(
    () => broker.mintInstallationToken({
      installationId: 42, approval: approval(), scope, request: { ...request, branch: "other" },
    }),
    BrokerError,
  );
  assert.equal(calls, 0);
});

test("broker mint: approved+scoped request exchanges JWT for installation token", async () => {
  const seen = [];
  const broker = createGitHubAppBroker({
    appId: "12345", privateKey: privatePem, nowFn: () => T,
    fetchImpl: async (url, init) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({
        token: "ghs_test_token_value",
        expires_at: "2026-12-15T01:00:00Z",
        permissions: { contents: "read" },
        repository_selection: "selected",
      }), { status: 201, headers: { "content-type": "application/json" } });
    },
  });
  const r = await broker.mintInstallationToken({
    installationId: 42,
    permissions: { contents: "read", pull_requests: "write" },
    repositoryIds: [101],
    approval: approval(), scope, request,
  });
  assert.equal(r.token, "ghs_test_token_value");
  assert.equal(r.expiresAt, "2026-12-15T01:00:00Z");
  assert.equal(seen.length, 1);
  assert.match(seen[0].url, /\/app\/installations\/42\/access_tokens$/);
  assert.match(seen[0].init.headers.Authorization, /^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  const body = JSON.parse(seen[0].init.body);
  assert.deepEqual(body.repository_ids, [101]);
  assert.equal(body.permissions.contents, "read");
});

test("broker mint: GitHub 401 surfaces as AUTH BrokerError without leaking token material", async () => {
  const broker = createGitHubAppBroker({
    appId: "12345", privateKey: privatePem, nowFn: () => T,
    fetchImpl: async () => new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 }),
  });
  await assert.rejects(
    () => broker.mintInstallationToken({ installationId: 42, approval: approval(), scope, request }),
    (e) => e instanceof BrokerError && e.kind === "AUTH" && e.status === 401,
  );
});

// ---------- tunnel configs ----------
test("cloudflared config: loopback origin enforced, 404 catch-all present", () => {
  const ok = buildCloudflaredConfig({ tunnelId: "tid-1", hostname: "oc.example.com", originUrl: "http://127.0.0.1:4096" });
  assert.equal(ok.ok, true);
  assert.match(ok.yaml, /hostname: oc\.example\.com/);
  assert.match(ok.yaml, /service: http:\/\/127\.0\.0\.1:4096/);
  assert.match(ok.yaml, /http_status:404/);
  const bad = buildCloudflaredConfig({ hostname: "oc.example.com", originUrl: "http://0.0.0.0:4096" });
  assert.equal(bad.ok, false);
});

test("OpenTunnel plan: self-hosted requires DSN env name; independence warned", () => {
  const hosted = buildOpenTunnelPlan({ mode: "hosted", hostname: "x.trycloudflare.com" });
  assert.equal(hosted.ok, true);
  assert.ok(hosted.warnings.some((w) => w.includes("third-party")));
  const missing = buildOpenTunnelPlan({ mode: "self-hosted", hostname: "oc.example.com" });
  assert.equal(missing.ok, false);
  const selfHosted = buildOpenTunnelPlan({ mode: "self-hosted", hostname: "oc.example.com", mysqlDsnEnv: "OPENTUNNEL_MYSQL_DSN" });
  assert.equal(selfHosted.ok, true);
  assert.ok(selfHosted.warnings.some((w) => w.includes("NOT independent")));
});
