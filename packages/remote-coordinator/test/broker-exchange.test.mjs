import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createAppJwt, verifyAppJwt, createGitHubAppBroker, BrokerError } from "../src/adapters/github-app-broker.mjs";
import { buildCloudflaredConfig, buildOpenTunnelPlan, buildDnsPlan, buildRateLimitPlan } from "../src/tunnel-config.mjs";
import { buildDeploymentPlan, TARGET_ACCOUNT_ID } from "../src/deploy-plan.mjs";
import { Ledger } from "../src/ledger.mjs";

// LEVEL 2 evidence: real RS256 signing/verification; HTTP exchange via
// injected fetch double. LEVEL 3 needs the user's GitHub App key (G3).
// Audit 6.2: approvals are server-side ledger records bound to task scope at
// request time and consumed atomically — callers supply only approvalId+request.

const T = 1_700_000_700_000;
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const privatePem = privateKey.export({ type: "pkcs8", format: "pem" });
const request = { operation: "push", repoOwner: "o", repoName: "r", repositoryId: 101, branch: "main", baseCommit: "abc", environment: "staging" };

function ledgerWithApproval({ decision = "approved", expiresAt = T + 300_000 } = {}) {
  const l = new Ledger(":memory:");
  l.createTask({ taskId: "t1", idempotencyKey: "k1", repoOwner: "o", repoName: "r", repositoryId: 101, branch: "main", baseCommit: "abc", operation: "push" }, T);
  l.validateAndAuthorize("t1", T); // sensitive -> PENDING_APPROVAL
  l.requestApproval("t1", "appr-1", "coordinator", T, { environment: "staging", expiresAt });
  if (decision) l.decideApproval("appr-1", decision, "user", T);
  return l;
}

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
  const tampered = `${parts[0]}.${Buffer.from(JSON.stringify({ ...payload, iss: "999" })).toString("base64url")}.${parts[2]}`;
  assert.equal(verifyAppJwt(tampered, publicKey), false);
  assert.throws(() => createAppJwt({ appId: "1", privateKey: privatePem, expiresInSec: 3600 }), TypeError);
  // Fail-closed claim inputs: NaN/zero/negative/fractional expiry and malformed
  // now/appId are refused before signing (never mint exp=NaN/null claims).
  assert.throws(() => createAppJwt({ appId: "1", privateKey: privatePem, expiresInSec: Number.NaN }), TypeError);
  assert.throws(() => createAppJwt({ appId: "1", privateKey: privatePem, expiresInSec: 0 }), TypeError);
  assert.throws(() => createAppJwt({ appId: "1", privateKey: privatePem, expiresInSec: -60 }), TypeError);
  assert.throws(() => createAppJwt({ appId: "1", privateKey: privatePem, expiresInSec: 1.5 }), TypeError);
  assert.throws(() => createAppJwt({ appId: "1", privateKey: privatePem, now: Number.NaN }), TypeError);
  assert.throws(() => createAppJwt({ appId: "1", privateKey: privatePem, now: -1 }), TypeError);
  assert.throws(() => createAppJwt({ appId: "", privateKey: privatePem }), TypeError);
  assert.throws(() => createAppJwt({ appId: "12x", privateKey: privatePem }), TypeError);
  assert.throws(() => createAppJwt({ appId: 0, privateKey: privatePem }), TypeError);
  const numeric = createAppJwt({ appId: 12345, privateKey: privatePem, now: T, expiresInSec: 600 });
  assert.equal(JSON.parse(Buffer.from(numeric.jwt.split(".")[1], "base64url").toString("utf8")).iss, "12345");
});

test("broker requires a server-side ledger (caller boolean approval refused)", () => {
  assert.throws(() => createGitHubAppBroker({ appId: "1", privateKey: privatePem }), /ledger/);
});

test("broker mint: rejected/expired/wrong-branch approvals never reach the network", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return new Response("{}", { status: 200 }); };
  const mk = (ledger, nowFn = () => T) => createGitHubAppBroker({ appId: "12345", privateKey: privatePem, ledger, nowFn, fetchImpl });

  await assert.rejects(
    () => mk(ledgerWithApproval({ decision: "rejected" })).mintInstallationToken({ installationId: 42, approvalId: "appr-1", request }),
    (e) => e instanceof BrokerError && e.kind === "AUTH",
  );
  await assert.rejects(
    () => mk(ledgerWithApproval({ expiresAt: T - 1 })).mintInstallationToken({ installationId: 42, approvalId: "appr-1", request }),
    BrokerError,
  );
  await assert.rejects(
    () => mk(ledgerWithApproval()).mintInstallationToken({ installationId: 42, approvalId: "appr-1", request: { ...request, branch: "other" } }),
    BrokerError,
  );
  await assert.rejects(
    () => mk(ledgerWithApproval()).mintInstallationToken({ installationId: 42, approvalId: "missing", request }),
    BrokerError,
  );
  assert.equal(calls, 0);
});

test("broker mint: approved ledger approval exchanges JWT; second mint is replay-denied", async () => {
  const ledger = ledgerWithApproval();
  const seen = [];
  const broker = createGitHubAppBroker({
    appId: "12345", privateKey: privatePem, ledger, nowFn: () => T,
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
    approvalId: "appr-1",
    request,
  });
  assert.equal(r.token, "ghs_test_token_value");
  assert.equal(r.expiresAt, "2026-12-15T01:00:00Z");
  assert.equal(seen.length, 1);
  assert.match(seen[0].url, /\/app\/installations\/42\/access_tokens$/);
  assert.match(seen[0].init.headers.Authorization, /^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  const body = JSON.parse(seen[0].init.body);
  assert.deepEqual(body.repository_ids, [101]);
  assert.equal(body.permissions.contents, "read");

  // Replay: same approvalId must be denied (consumed server-side) with no network call.
  await assert.rejects(
    () => broker.mintInstallationToken({ installationId: 42, approvalId: "appr-1", request }),
    (e) => e instanceof BrokerError && /consumed|denied/.test(e.message),
  );
  assert.equal(seen.length, 1);
});

test("broker mint: repository_ids derived from approved scope; caller override refused without consuming", async () => {
  const ledger = ledgerWithApproval();
  const seen = [];
  const broker = createGitHubAppBroker({
    appId: "12345", privateKey: privatePem, ledger, nowFn: () => T,
    fetchImpl: async (url, init) => { seen.push({ url, init }); return new Response(JSON.stringify({ token: "ghs_test_token_value", expires_at: "2026-12-15T01:00:00Z" }), { status: 201, headers: { "content-type": "application/json" } }); },
  });
  // Caller tries to widen the token to a different repository: refused, no
  // network call, and the approval is NOT burned by the caller's mistake.
  await assert.rejects(
    () => broker.mintInstallationToken({ installationId: 42, repositoryIds: [999], approvalId: "appr-1", request }),
    (e) => e instanceof BrokerError && e.kind === "AUTH" && /repository-ids-mismatch/.test(e.message),
  );
  assert.equal(seen.length, 0);
  // No caller repositoryIds at all: body still scoped to the approved repo (101).
  const r = await broker.mintInstallationToken({ installationId: 42, approvalId: "appr-1", request });
  assert.equal(r.token, "ghs_test_token_value");
  assert.equal(seen.length, 1);
  assert.deepEqual(JSON.parse(seen[0].init.body).repository_ids, [101]);
  assert.deepEqual(JSON.parse(seen[0].init.body).permissions, { contents: "write", pull_requests: "write" });
});

test("broker mint: caller permissions cannot exceed server-derived operation policy (denied pre-consumption)", async () => {
  const ledger = ledgerWithApproval();
  const seen = [];
  const broker = createGitHubAppBroker({
    appId: "12345", privateKey: privatePem, ledger, nowFn: () => T,
    fetchImpl: async (url, init) => { seen.push({ url, init }); return new Response(JSON.stringify({ token: "ghs_test_token_value", expires_at: "2026-12-15T01:00:00Z" }), { status: 201, headers: { "content-type": "application/json" } }); },
  });
  await assert.rejects(
    () => broker.mintInstallationToken({ installationId: 42, permissions: { contents: "write", administration: "write", members: "write" }, approvalId: "appr-1", request }),
    (e) => e instanceof BrokerError && e.kind === "AUTH" && /permission-not-allowed/.test(e.message),
  );
  assert.equal(seen.length, 0);
  // Approval was not burned by the refused over-privileged request.
  const r = await broker.mintInstallationToken({ installationId: 42, permissions: { contents: "read" }, approvalId: "appr-1", request });
  assert.equal(r.token, "ghs_test_token_value");
  assert.deepEqual(JSON.parse(seen[0].init.body).permissions, { contents: "read" });
});

test("broker mint: oversize exchange response body refused (bounded read)", async () => {
  const broker = createGitHubAppBroker({
    appId: "12345", privateKey: privatePem, ledger: ledgerWithApproval(), nowFn: () => T,
    fetchImpl: async () => new Response(JSON.stringify({ token: "x".repeat(1_100_000) }), { status: 201, headers: { "content-type": "application/json" } }),
  });
  await assert.rejects(
    () => broker.mintInstallationToken({ installationId: 42, approvalId: "appr-1", request }),
    (e) => e instanceof BrokerError && /exchange-response-too-large/.test(e.message),
  );
});

test("broker mint: GitHub 401 surfaces as AUTH BrokerError without leaking token material", async () => {
  const broker = createGitHubAppBroker({
    appId: "12345", privateKey: privatePem, ledger: ledgerWithApproval(), nowFn: () => T,
    fetchImpl: async () => new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 }),
  });
  await assert.rejects(
    () => broker.mintInstallationToken({ installationId: 42, approvalId: "appr-1", request }),
    (e) => e instanceof BrokerError && e.kind === "AUTH" && e.status === 401,
  );
});

test("broker mint: network error text redacted (message and cause) before surfacing", async () => {
  const broker = createGitHubAppBroker({
    appId: "12345", privateKey: privatePem, ledger: ledgerWithApproval(), nowFn: () => T,
    fetchImpl: async () => { throw new Error("connect failed Authorization=Bearer fakeJwtLikeSecret7 token=fakeNetSecret7"); },
  });
  await assert.rejects(
    () => broker.mintInstallationToken({ installationId: 42, approvalId: "appr-1", request }),
    (e) => e instanceof BrokerError
      && !e.message.includes("fakeJwtLikeSecret7")
      && !e.message.includes("fakeNetSecret7")
      && !String(e.cause?.message ?? "").includes("fakeJwtLikeSecret7")
      && !String(e.cause?.message ?? "").includes("fakeNetSecret7"),
  );
});

// ---------- tunnel configs (audit 7.4: tunnel -> ingress 8080, never daemon 4096) ----------
test("cloudflared config: loopback ingress origin enforced, daemon port refused, 404 catch-all", () => {
  const ok = buildCloudflaredConfig({ tunnelId: "tid-1", hostname: "oc.example.com" });
  assert.equal(ok.ok, true);
  assert.match(ok.yaml, /hostname: oc\.example\.com/);
  assert.match(ok.yaml, /service: http:\/\/127\.0\.0\.1:8080/);
  assert.match(ok.yaml, /http_status:404/);
  const directDaemon = buildCloudflaredConfig({ hostname: "oc.example.com", originUrl: "http://127.0.0.1:4096" });
  assert.equal(directDaemon.ok, false);
  assert.ok(directDaemon.errors.some((e) => e.includes("auth bypass")));
  const bad = buildCloudflaredConfig({ hostname: "oc.example.com", originUrl: "http://0.0.0.0:8080" });
  assert.equal(bad.ok, false);
  // YAML scalar injection through interpolated fields is refused.
  assert.equal(buildCloudflaredConfig({ hostname: "oc.example.com\nservice: http://127.0.0.1:4096" }).ok, false);
  assert.equal(buildCloudflaredConfig({ tunnelId: "tid\ninjected: true", hostname: "oc.example.com" }).ok, false);
  assert.equal(buildCloudflaredConfig({ hostname: "oc.example.com", credentialsFile: "/tmp/creds.json\ninjected: true" }).ok, false);
});

test("DNS plan: proxied tunnel CNAME generated; invalid/injected names refused; no live write implied", () => {
  const ok = buildDnsPlan({ hostname: "oc.example.com", tunnelId: "tid-1" });
  assert.equal(ok.ok, true);
  assert.deepEqual(
    { type: ok.record.type, name: ok.record.name, content: ok.record.content, proxied: ok.record.proxied },
    { type: "CNAME", name: "oc.example.com", content: "tid-1.cfargotunnel.com", proxied: true },
  );
  assert.ok(ok.notes.some((n) => n.includes("G3")));
  assert.equal(buildDnsPlan({ hostname: "oc.example.com\ninjected: true", tunnelId: "tid-1" }).ok, false);
  assert.equal(buildDnsPlan({ hostname: "oc.example.com", tunnelId: "tid\ninjected" }).ok, false);
  assert.equal(buildDnsPlan({ hostname: "oc.example.com" }).ok, false);
});

test("deployment plan: gated ordered steps per environment; protected/cross-env/wrong-account refused", () => {
  const base = {
    accountId: TARGET_ACCOUNT_ID, hostname: "oc.example.com", tunnelId: "tid-1",
    workerName: "opencode-ingress-staging", d1Name: "oc-ledger-staging",
  };
  const staging = buildDeploymentPlan({ environment: "staging", ...base });
  assert.equal(staging.ok, true);
  assert.equal(staging.gated, true);
  assert.equal(staging.approvalPhrase, "staging approved");
  assert.ok(staging.steps.every((s) => s.gated === true && s.approval === "staging approved" && typeof s.rollback === "string" && s.rollback.length > 0));
  // No-card release path: R2 is NOT required — no R2 step when not supplied.
  assert.deepEqual(staging.steps.map((s) => s.id), ["create-d1", "apply-d1-migration", "deploy-worker", "route-tunnel-dns", "bind-and-smoke-test"]);
  assert.ok(staging.storage.includes("no-card"));
  assert.equal(staging.dns.content, "tid-1.cfargotunnel.com");

  // Legacy R2 supplied explicitly: validated, but only an optional step.
  const withR2 = buildDeploymentPlan({ environment: "staging", ...base, r2Bucket: "oc-backups-staging" });
  assert.equal(withR2.ok, true);
  const r2Step = withR2.steps.find((s) => s.id === "create-r2-bucket-optional");
  assert.equal(r2Step.optional, true);
  assert.ok(r2Step.detail.includes("NOT part of the required release path"));
  assert.equal(buildDeploymentPlan({ environment: "staging", ...base, r2Bucket: "auxqent-ai-office" }).ok, false);
  assert.equal(buildDeploymentPlan({ environment: "staging", ...base, r2Bucket: "oc-backups-prod" }).ok, false);

  const prod = buildDeploymentPlan({
    environment: "production", ...base,
    workerName: "opencode-ingress-prod", d1Name: "oc-ledger-prod",
  });
  assert.equal(prod.ok, true);
  assert.equal(prod.approvalPhrase, "production approved");

  // Protected unrelated-project resources refused even with env token present.
  assert.equal(buildDeploymentPlan({ environment: "staging", ...base, d1Name: "auxqent-ai-office-preview-db" }).ok, false);
  assert.equal(buildDeploymentPlan({ environment: "staging", ...base, workerName: "auxqent-ai-studio" }).ok, false);
  // Cross-environment naming refused (isolation).
  assert.equal(buildDeploymentPlan({ environment: "staging", ...base, d1Name: "oc-ledger-prod" }).ok, false);
  assert.equal(buildDeploymentPlan({ environment: "production", ...base, workerName: "opencode-ingress-prod", d1Name: "oc-ledger-prod", r2Bucket: "oc-backups-staging" }).ok, false);
  // Wrong account / unknown environment refused.
  assert.equal(buildDeploymentPlan({ environment: "staging", ...base, accountId: "0".repeat(32) }).ok, false);
  assert.equal(buildDeploymentPlan({ environment: "qa", ...base }).ok, false);
});

test("rate-limit plan: binding + zone ruleset generated per environment; invalid limits refused (§7 B7)", () => {
  const staging = buildRateLimitPlan({ environment: "staging", namespaceId: 7101 });
  assert.equal(staging.ok, true);
  assert.equal(staging.gated, true);
  assert.equal(staging.workerBinding.binding, "EDGE_RATE_LIMITER");
  assert.equal(staging.workerBinding.simple.limit, 120);
  assert.equal(staging.workerBinding.simple.period, 60);
  assert.match(staging.wranglerToml, /\[\[ratelimits\]\]/);
  assert.match(staging.wranglerToml, /name = "EDGE_RATE_LIMITER"/);
  const rules = staging.zoneRuleset.rules;
  assert.ok(rules.some((r) => r.action === "allow" && r.expression.includes("/healthz") && r.expression.includes("/livez")));
  assert.ok(rules.some((r) => r.action === "block" && r.expression.includes("/api/auth") && r.expression.includes("> 10")));
  assert.ok(rules.some((r) => r.action === "block" && r.expression.includes("> 120")));
  const prod = buildRateLimitPlan({ environment: "production", namespaceId: 7102, globalLimitPerMinute: 60, authLimitPerMinute: 5 });
  assert.equal(prod.ok, true);
  assert.notEqual(prod.workerBinding.namespace_id, staging.workerBinding.namespace_id);
  assert.equal(prod.workerBinding.namespace_id, 7102);
  assert.equal(buildRateLimitPlan({ environment: "qa", namespaceId: 7103 }).ok, false);
  assert.equal(buildRateLimitPlan({ environment: "staging", globalLimitPerMinute: 0, namespaceId: 7104 }).ok, false);
  assert.equal(buildRateLimitPlan({ environment: "staging", globalLimitPerMinute: 10, authLimitPerMinute: 10, namespaceId: 7105 }).ok, false);
  assert.equal(buildRateLimitPlan({ environment: "staging", periodSeconds: 30, namespaceId: 7106 }).ok, false);
  // No hardcoded namespace defaults: missing/malformed ids are refused.
  assert.equal(buildRateLimitPlan({ environment: "staging" }).ok, false);
  assert.equal(buildRateLimitPlan({ environment: "staging", namespaceId: 0 }).ok, false);
  assert.equal(buildRateLimitPlan({ environment: "staging", namespaceId: -1 }).ok, false);
  assert.equal(buildRateLimitPlan({ environment: "staging", namespaceId: 1.5 }).ok, false);
  assert.equal(buildRateLimitPlan({ environment: "staging", namespaceId: Number.NaN }).ok, false);
  assert.equal(buildRateLimitPlan({ environment: "staging", namespaceId: "7101" }).ok, false);
});

test("OpenTunnel plan: self-hosted requires DSN env name; independence warned; origin is ingress", () => {
  const hosted = buildOpenTunnelPlan({ mode: "hosted", hostname: "x.trycloudflare.com" });
  assert.equal(hosted.ok, true);
  assert.equal(hosted.plan.origin, "http://127.0.0.1:8080");
  assert.ok(hosted.warnings.some((w) => w.includes("third-party")));
  const missing = buildOpenTunnelPlan({ mode: "self-hosted", hostname: "oc.example.com" });
  assert.equal(missing.ok, false);
  const selfHosted = buildOpenTunnelPlan({ mode: "self-hosted", hostname: "oc.example.com", mysqlDsnEnv: "OPENTUNNEL_MYSQL_DSN" });
  assert.equal(selfHosted.ok, true);
  assert.ok(selfHosted.warnings.some((w) => w.includes("NOT independent")));
  // Fail-closed input discipline: malformed hostnames and DSN *values* (rather
  // than env names) are refused — never echoed into a generated plan.
  assert.equal(buildOpenTunnelPlan({ mode: "hosted", hostname: "bad host.example.com" }).ok, false);
  assert.equal(buildOpenTunnelPlan({ mode: "hosted", hostname: "oc.example.com\ninjected: 1" }).ok, false);
  assert.equal(buildOpenTunnelPlan({ mode: "self-hosted", hostname: "oc.example.com", mysqlDsnEnv: "mysql://u:p@db:3306/ot" }).ok, false);
  assert.equal(buildOpenTunnelPlan({ mode: "hosted", hostname: "oc.example.com", mysqlDsnEnv: "not an env name" }).ok, false);
});


test("broker pins App JWT and installation tokens to api.github.com", () => {
  const ledger = ledgerWithApproval();
  const options = { appId: "12345", privateKey: privatePem, ledger, fetchImpl: async () => new Response("{}", { status: 200 }) };
  assert.throws(() => createGitHubAppBroker({ ...options, apiBase: "https://attacker.example" }), /api.github.com/);
  assert.throws(() => createGitHubAppBroker({ ...options, apiBase: "https://user:pass@api.github.com" }), /api.github.com/);
  assert.throws(() => createGitHubAppBroker({ ...options, apiBase: "http://api.github.com" }), /api.github.com/);
  assert.throws(() => createGitHubAppBroker({ ...options, apiBase: "http://127.0.0.1:8787" }), /api.github.com/);
  assert.doesNotThrow(() => createGitHubAppBroker({ ...options, apiBase: "https://api.github.com" }));
});


test("broker mint: installation ID must be a positive safe integer before any request or approval consumption", async () => {
  let calls = 0;
  const ledger = ledgerWithApproval();
  const broker = createGitHubAppBroker({
    appId: "12345", privateKey: privatePem, ledger, nowFn: () => T,
    fetchImpl: async () => { calls++; return new Response(JSON.stringify({ token: "ghs_test_token_value", expires_at: "2026-12-15T01:00:00Z" }), { status: 201 }); },
  });
  for (const installationId of [0, -1, 1.5, Number.NaN, "42/../../app", "42"]) {
    await assert.rejects(() => broker.mintInstallationToken({ installationId, approvalId: "appr-1", request }), TypeError);
  }
  assert.equal(calls, 0);
  const valid = await broker.mintInstallationToken({ installationId: 42, approvalId: "appr-1", request });
  assert.equal(valid.installationId, 42);
  assert.equal(calls, 1);
});


test("broker mint: approval expiring during JWT signing is rejected at atomic consume boundary", async () => {
  const ledger = ledgerWithApproval({ expiresAt: T + 300_000 });
  let clockCalls = 0;
  let networkCalls = 0;
  const broker = createGitHubAppBroker({
    appId: "12345", privateKey: privatePem, ledger,
    nowFn: () => (++clockCalls < 3 ? T : T + 300_001),
    fetchImpl: async () => { networkCalls++; return new Response(JSON.stringify({ token: "ghs_test_token_value" }), { status: 201 }); },
  });
  await assert.rejects(
    () => broker.mintInstallationToken({ installationId: 42, approvalId: "appr-1", request }),
    (e) => e instanceof BrokerError && /consumed|denied/.test(e.message),
  );
  assert.equal(clockCalls, 3);
  assert.equal(networkCalls, 0, "expired approval must not reach GitHub");
  assert.equal(ledger.consumeApproval("appr-1", T + 1).ok, true, "rejected expiry race must not consume the approval");
});
