import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runProbes } from "../scripts/probe-providers.mjs";
import { backoffMs } from "../scripts/supervise.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Status enum per spec §4: VERIFIED_AVAILABLE, VERIFIED_UNAVAILABLE,
// UNVERIFIED_NO_CREDENTIALS, QUOTA_EXHAUSTED, PROVIDER_ERROR, TERMS_UNVERIFIED
const STATUSES = {
  UNVERIFIED_NO_CREDENTIALS: "UNVERIFIED_NO_CREDENTIALS",
  VERIFIED_AVAILABLE: "VERIFIED_AVAILABLE",
  QUOTA_EXHAUSTED: "QUOTA_EXHAUSTED",
  PROVIDER_ERROR: "PROVIDER_ERROR",
};

test("probe workflow: no credentials => UNVERIFIED_NO_CREDENTIALS, no network, no secrets", async () => {
  let called = false;
  const report = await runProbes({}, async () => { called = true; throw new Error("must not be called"); });
  assert.equal(called, false);
  assert.equal(report.providers.length, 3);
  for (const p of report.providers) {
    assert.equal(p.status, STATUSES.UNVERIFIED_NO_CREDENTIALS);
    assert.equal(p.attempted, false);
  }
  assert.match(report.policy, /fail-closed/);
});

test("probe workflow: with credentials, models-list probe recorded and secret never echoed", async () => {
  const secret = "sk-fake-secret-value-for-test";
  const calls = [];
  const fakeFetch = async (url, opts) => {
    calls.push({ url, auth: opts.headers.authorization });
    return { ok: true, status: 200 };
  };
  const report = await runProbes({ OPENROUTER_API_KEY: secret, GROQ_API_KEY: secret }, fakeFetch);
  assert.equal(calls.length, 2);
  assert.ok(!JSON.stringify(report).includes(secret), "probe report must never contain credentials");
  const or = report.providers.find((p) => p.provider === "openrouter");
  assert.equal(or.status, STATUSES.VERIFIED_AVAILABLE);
  assert.equal(or.credentialPresent.OPENROUTER_API_KEY, true);
  assert.equal(calls[0].auth, `Bearer ${secret}`);
  assert.match(calls[0].url, /^https:\/\/openrouter\.ai\//);
});

test("probe workflow: HTTP error and fetch failure degrade to honest unverified states", async () => {
  const httpErr = await runProbes({ GROQ_API_KEY: "k" }, async () => ({ ok: false, status: 429 }));
  assert.equal(httpErr.providers.find((p) => p.provider === "groq").status, STATUSES.QUOTA_EXHAUSTED);
  const netErr = await runProbes({ GROQ_API_KEY: "k" }, async () => { const e = new Error("boom"); e.name = "TypeError"; throw e; });
  const g = netErr.providers.find((p) => p.provider === "groq");
  assert.equal(g.status, STATUSES.PROVIDER_ERROR);
  assert.equal(g.errorName, "TypeError");
});

test("probe CLI runs with empty provider env and prints UNVERIFIED (no fabrication)", () => {
  const env = { ...process.env };
  delete env.OPENROUTER_API_KEY; delete env.GROQ_API_KEY; delete env.CLOUDFLARE_API_TOKEN; delete env.CLOUDFLARE_ACCOUNT_ID;
  const r = spawnSync(process.execPath, [join(root, "scripts/probe-providers.mjs")], { encoding: "utf8", env });
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.ok(report.providers.every((p) => p.status === STATUSES.UNVERIFIED_NO_CREDENTIALS));
});

test("supervisor backoff: exponential, deterministic, capped, negative-safe", () => {
  assert.equal(backoffMs(0), 1000);
  assert.equal(backoffMs(1), 2000);
  assert.equal(backoffMs(2), 4000);
  assert.equal(backoffMs(3), 8000);
  assert.equal(backoffMs(10), 30000);
  assert.equal(backoffMs(-5), 1000);
  assert.equal(backoffMs(2, 500, 10000), 2000);
});

// Real crash/restart validation is performed via smoke test:
// `node scripts/supervise.mjs 18987 <db>` → health 200, clean shutdown,
// port released, supervisor restarts child on exit with exponential backoff
// (see scripts/supervise.mjs smoke log).