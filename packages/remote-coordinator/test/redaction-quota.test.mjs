// Task F/J — Redaction and quota regression tests.
// Secret redaction (security review) and quota state machine (safety backstop).
import test from "node:test";
import assert from "node:assert/strict";
import { redactSecrets } from "../src/redact.mjs";
import { quotaState, isAssignable, shouldRedistribute, QUOTA_STATES } from "../src/quota.mjs";

// ---------- Redaction ----------

test("redact: non-string passthrough", () => {
  assert.equal(redactSecrets(null), null);
  assert.equal(redactSecrets(42), 42);
  assert.equal(redactSecrets(undefined), undefined);
});

test("redact: empty string", () => {
  assert.equal(redactSecrets(""), "");
});

test("redact: private key blocks", () => {
  const pem = ["-----BEGIN RSA ", "PRIVATE KEY-----\nMIIEogIBAAKCAQEA\n-----END RSA PRIVATE KEY-----"].join("");
  const out = redactSecrets(pem);
  assert.ok(out.includes("[REDACTED-PRIVATE-KEY]"));
  assert.ok(!out.includes("MIIEogIBAAKCAQEA"));
});

test("redact: EC private key", () => {
  const pem = ["-----BEGIN EC ", "PRIVATE KEY-----\nMHQCAQEEI...\n-----END EC PRIVATE KEY-----"].join("");
  const out = redactSecrets(pem);
  assert.ok(out.includes("[REDACTED-PRIVATE-KEY]"));
});

test("redact: GitHub tokens (ghp_, gho_, ghu_, ghs_, ghr_)", () => {
  for (const prefix of ["ghp_", "gho_", "ghu_", "ghs_", "ghr_"]) {
    const token = prefix + "A".repeat(20);
    const out = redactSecrets("token=" + token);
    assert.ok(out.includes("[REDACTED]"), `failed for ${prefix}: got ${out}`);
    assert.ok(!out.includes(token), `token not redacted for ${prefix}`);
  }
  // Short token without key= prefix passes through (no secret-shaped pattern).
  assert.equal(redactSecrets("ghp_ABC"), "ghp_ABC");
});

test("redact: broker refs (brk_)", () => {
  const out = redactSecrets("ref=brk_ABCDEFGH12345678");
  assert.ok(out.includes("[REDACTED-BROKER-REF]"), `got: ${out}`);
  assert.ok(!out.includes("brk_ABCDEFGH12345678"));
});

test("redact: AWS key IDs (AKIA, ASIA)", () => {
  assert.ok(redactSecrets("key=" + "AKIA" + "IOSFODNN7EXAMPLE").includes("[REDACTED-AWS-KEY-ID]"));
  assert.ok(redactSecrets("key=" + "ASIA" + "IOSFODNN7EXAMPLE").includes("[REDACTED-AWS-KEY-ID]"));
});

test("redact: JWTs", () => {
  const jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNtP";
  const out = redactSecrets("auth=" + jwt);
  assert.ok(out.includes("[REDACTED-JWT]"));
  assert.ok(!out.includes(jwt));
});

test("redact: URL userinfo passwords", () => {
  const out = redactSecrets("https://user:pass123@host.com/path");
  assert.ok(out.includes("[REDACTED]@"));
  assert.ok(!out.includes("user:pass123@"));
});

test("redact: Bearer and Basic auth", () => {
  assert.ok(redactSecrets("Authorization: Bearer abc123def456").includes("[REDACTED]"));
  assert.ok(redactSecrets("Authorization: Basic dXNlcjpwYXNz").includes("[REDACTED]"));
});

test("redact: key=value secret assignments (quoted)", () => {
  // Note: catch-all regex re-redacts already-redacted values, so output is
  // key=[REDACTED] (not key="[REDACTED]"). Original secret value is gone.
  assert.ok(redactSecrets('password="secret123"').includes("password=[REDACTED]"));
  assert.ok(!redactSecrets('password="secret123"').includes("secret123"));
  assert.ok(redactSecrets("api_key='abc123'").includes("api_key=[REDACTED]"));
  assert.ok(!redactSecrets("api_key='abc123'").includes("abc123"));
  assert.ok(redactSecrets("secret=mysecretvalue").includes("secret=[REDACTED]"));
  assert.ok(redactSecrets("access_token=tok123").includes("access_token=[REDACTED]"));
  assert.ok(redactSecrets("refresh_token=rtok456").includes("refresh_token=[REDACTED]"));
  assert.ok(redactSecrets("id_token=idtok789").includes("id_token=[REDACTED]"));
  assert.ok(redactSecrets("auth_token=authtok").includes("auth_token=[REDACTED]"));
  assert.ok(redactSecrets("client_secret=csec123").includes("client_secret=[REDACTED]"));
  assert.ok(redactSecrets("private_key=pkey123").includes("private_key=[REDACTED]"));
  assert.ok(redactSecrets("credential=cred123").includes("credential=[REDACTED]"));
  assert.ok(redactSecrets("signature=sig123").includes("signature=[REDACTED]"));
  assert.ok(redactSecrets("x-amz-signature=amsig").includes("x-amz-signature=[REDACTED]"));
  assert.ok(redactSecrets("x-amz-credential=amcred").includes("x-amz-credential=[REDACTED]"));
});

test("redact: bare 40-hex commit SHAs are NOT redacted (not secret-shaped)", () => {
  const sha = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2";
  const out = redactSecrets("commit=" + sha);
  assert.ok(out.includes(sha), "commit SHA should not be redacted");
});

test("redact: combined secrets in one line", () => {
  const combined = ['password="secret123" token=', "ghp_", "ABCDEFGHIJKLMNOPQRST aws=", "AKIA", "IOSFODNN7EXAMPLE"].join("");
  const out = redactSecrets(combined);
  assert.ok(out.includes("[REDACTED]"), "combined line should have redactions");
  assert.ok(!out.includes("secret123"));
  assert.ok(!out.includes("ghp_ABCDEFGHIJKLMNOPQRST"));
  assert.ok(!out.includes("AKIA" + "IOSFODNN7EXAMPLE"));
});

// ---------- Quota ----------

test("quota: QUOTA_STATES contains all expected states", () => {
  assert.deepEqual(QUOTA_STATES, ["NORMAL", "WARNING", "CRITICAL", "EXHAUSTED", "UNAVAILABLE"]);
});

test("quota: NORMAL below 70%", () => {
  assert.equal(quotaState(0, 100), "NORMAL");
  assert.equal(quotaState(69, 100), "NORMAL");
  assert.equal(quotaState(0, 1), "NORMAL");
});

test("quota: WARNING 70-84%", () => {
  assert.equal(quotaState(70, 100), "WARNING");
  assert.equal(quotaState(84, 100), "WARNING");
  assert.equal(quotaState(7, 10), "WARNING");
});

test("quota: CRITICAL 85-99%", () => {
  assert.equal(quotaState(85, 100), "CRITICAL");
  assert.equal(quotaState(99, 100), "CRITICAL");
  assert.equal(quotaState(17, 20), "CRITICAL"); // exactly 85%
});

test("quota: EXHAUSTED >=100%", () => {
  assert.equal(quotaState(100, 100), "EXHAUSTED");
  assert.equal(quotaState(150, 100), "EXHAUSTED");
  assert.equal(quotaState(1, 1), "EXHAUSTED"); // exactly 100%
});

test("quota: validates inputs", () => {
  assert.throws(() => quotaState(-1, 100), TypeError);
  assert.throws(() => quotaState(100, 0), TypeError);
  assert.throws(() => quotaState(100, -5), TypeError);
  assert.throws(() => quotaState(NaN, 100), TypeError);
  assert.throws(() => quotaState(100, Infinity), TypeError);
});

test("quota: isAssignable true for NORMAL and WARNING only", () => {
  assert.equal(isAssignable("NORMAL"), true);
  assert.equal(isAssignable("WARNING"), true);
  assert.equal(isAssignable("CRITICAL"), false);
  assert.equal(isAssignable("EXHAUSTED"), false);
  assert.equal(isAssignable("UNAVAILABLE"), false);
});

test("quota: shouldRedistribute true for WARNING+", () => {
  assert.equal(shouldRedistribute("WARNING"), true);
  assert.equal(shouldRedistribute("CRITICAL"), true);
  assert.equal(shouldRedistribute("EXHAUSTED"), true);
  assert.equal(shouldRedistribute("NORMAL"), false);
  assert.equal(shouldRedistribute("UNAVAILABLE"), false);
});

test("quota: boundary ratios", () => {
  // Exactly 0.70 → WARNING
  assert.equal(quotaState(7, 10), "WARNING");
  // Exactly 0.85 → CRITICAL
  assert.equal(quotaState(17, 20), "CRITICAL");
  // Exactly 1.00 → EXHAUSTED
  assert.equal(quotaState(10, 10), "EXHAUSTED");
  // Just below boundaries
  assert.equal(quotaState(6, 10), "NORMAL"); // 0.60
  assert.equal(quotaState(16, 20), "WARNING"); // 0.80
  assert.equal(quotaState(9, 10), "CRITICAL"); // 0.90
});
