import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { Ledger } from "../src/ledger.mjs";
import { createEncryptedBackup, verifyRestore, snapshotSqlite, encryptBytes, decryptBytes } from "../src/backup.mjs";
import { deriveProviderStates, stateForProvider, classifyFailure } from "../src/monitor.mjs";
import { buildLaunchPlan, preflight, PINNED_OPENCODE_VERSION } from "../src/supervisor.mjs";
import { validateTokenRequest, issueBrokerTokenRef, redactSecrets } from "../src/broker.mjs";

const T = 1_700_000_100_000;

// ---------- backup (WS-08/13) ----------
test("encrypted backup roundtrip: snapshot->encrypt->restore verifies hash", () => {
  const dir = mkdtempSync(join(tmpdir(), "coord-bk-"));
  try {
    const src = join(dir, "ledger.db");
    const l = new Ledger(src);
    l.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "primary", arch: "arm64", now: T });
    l.recordQuota("prov-a", "cpu", 5, 100, T);
    l.close(); // snapshot requires closed/checkpointed source ordering handled by VACUUM INTO

    const key = randomBytes(32);
    const payload = join(dir, "snap.enc.json");
    const manifest = createEncryptedBackup(src, payload, key, {
      snapshotId: "s1", writerWorkerId: "w1", fencingEpoch: 0, now: T,
    });
    assert.equal(manifest.restoreVerified, false);
    assert.equal(manifest.encrypted, true);
    assert.equal(verifyRestore(payload, key, manifest), true);

    // restored bytes are a real SQLite DB with the data
    const enc = JSON.parse(readFileSync(payload, "utf8"));
    const plain = decryptBytes(enc, key);
    const restoredPath = join(dir, "restored.db");
    writeFileSync(restoredPath, plain);
    const db = new DatabaseSync(restoredPath, { readOnly: true });
    const row = db.prepare("SELECT used FROM quota_records WHERE provider_id='prov-a'").get();
    assert.equal(row.used, 5);
    db.close();

    // tamper detection: flip a ciphertext char -> GCM must reject
    const tampered = join(dir, "tampered.json");
    const bad = JSON.parse(readFileSync(payload, "utf8"));
    bad.ciphertext = (bad.ciphertext[0] === "A" ? "B" : "A") + bad.ciphertext.slice(1);
    writeFileSync(tampered, JSON.stringify(bad));
    assert.throws(() => verifyRestore(tampered, key, manifest));
    // wrong key rejected
    assert.throws(() => verifyRestore(payload, randomBytes(32), manifest));
    // snapshot of missing source refused
    assert.throws(() => snapshotSqlite(join(dir, "nope.db"), join(dir, "x.db")));
    // bad key length refused
    assert.throws(() => encryptBytes(Buffer.from("x"), Buffer.alloc(8)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- monitor (WS-12) ----------
test("monitor is fail-closed: no probe / stale probe / no quota => UNAVAILABLE", () => {
  const states = deriveProviderStates([
    { providerId: "fresh", at: T, healthy: true, quota: { used: 10, limit: 100 } },
    { providerId: "noquota", at: T, healthy: true },
    { providerId: "stale", at: T - 60 * 60 * 1000, healthy: true, quota: { used: 0, limit: 100 } },
    { providerId: "down", at: T, healthy: false },
    { providerId: "negative-quota", at: T, healthy: true, quota: { used: -1, limit: 100 } },
  ], T);
  assert.equal(stateForProvider(states, "fresh").quotaState, "NORMAL");
  assert.equal(stateForProvider(states, "noquota").quotaState, "UNAVAILABLE");
  assert.equal(stateForProvider(states, "stale").quotaState, "UNAVAILABLE");
  assert.equal(stateForProvider(states, "down").quotaState, "UNAVAILABLE");
  assert.equal(stateForProvider(states, "negative-quota").quotaState, "UNAVAILABLE");
  assert.equal(stateForProvider(states, "ghost").source, "no-probe");

  // Malformed inputs fail closed instead of throwing or reading fresh:
  // invalid TTL (NaN) must not bypass staleness; non-array/null entries and
  // unattributable probes are skipped; a malformed states map reads UNAVAILABLE.
  const nanTtl = deriveProviderStates([{ providerId: "fresh", at: T, healthy: true, quota: { used: 0, limit: 100 } }], T, Number.NaN);
  assert.equal(stateForProvider(nanTtl, "fresh").quotaState, "UNAVAILABLE");
  assert.equal(deriveProviderStates(null, T).size, 0);
  assert.equal(deriveProviderStates([null, 42, { at: T, healthy: true }], T).size, 0);
  assert.equal(stateForProvider(null, "fresh").quotaState, "UNAVAILABLE");
  assert.equal(stateForProvider({ get: () => "garbage" }, "fresh").source, "no-probe");
});

test("failure classification routes quota/auth/network/corruption distinctly", () => {
  assert.equal(classifyFailure(new Error("429 rate limit exceeded")), "QUOTA_EXHAUSTED");
  assert.equal(classifyFailure(new Error("401 unauthorized: bad credential")), "AUTH");
  assert.equal(classifyFailure(new Error("connect ECONNREFUSED timeout")), "NETWORK");
  assert.equal(classifyFailure(new Error("sha256 mismatch: integrity")), "DATA_CORRUPTION");
  assert.equal(classifyFailure(new Error("something odd")), "UNKNOWN");
});

// ---------- supervisor (WS-01) ----------
test("launch plan: pinned version, loopback only, non-loopback refused", () => {
  const ok = buildLaunchPlan({ binaryPath: "/opt/opencode", port: 4096 });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.argv, ["serve", "--hostname", "127.0.0.1", "--port", "4096", "--service"]);
  assert.equal(buildLaunchPlan({ binaryPath: "/x", hostname: "0.0.0.0" }).ok, false);
  assert.equal(buildLaunchPlan({ binaryPath: "/x", port: 99999 }).ok, false);
  assert.equal(buildLaunchPlan({}).ok, false);
  assert.equal(PINNED_OPENCODE_VERSION, "2.6.4");
});

test("preflight: missing binary / wrong version refused; match passes", () => {
  const plan = buildLaunchPlan({ binaryPath: "/opt/opencode" });
  assert.equal(preflight(plan, { binaryExists: () => false }).reason, "binary-missing");
  const mismatch = preflight(plan, { binaryExists: () => true, runVersion: () => "opencode 2.4.0" });
  assert.equal(mismatch.reason, "version-mismatch");
  const good = preflight(plan, { binaryExists: () => true, runVersion: () => `opencode ${PINNED_OPENCODE_VERSION}` });
  assert.equal(good.ok, true);
  // Substring look-alikes are not the pinned version: a leading digit makes
  // "12.6.4" a different release, and "2.6.40" is not "2.6.4".
  for (const lookalike of ["opencode 12.6.4", "opencode 2.6.40", "opencode 2.6.4.4"]) {
    const rejected = preflight(plan, { binaryExists: () => true, runVersion: () => lookalike });
    assert.equal(rejected.reason, "version-mismatch", lookalike);
  }
  assert.equal(preflight(plan, { binaryExists: () => true, runVersion: () => "opencode v2.6.4\n" }).ok, true);
  const boom = preflight(plan, { binaryExists: () => true, runVersion: () => { throw new Error("exec failed"); } });
  assert.equal(boom.reason, "version-probe-failed");
});

// ---------- broker (WS-10) ----------
function approval(over = {}) {
  return { operation: "push", decision: "approved", decidedBy: "user", decidedAt: T, expiresAt: T + 300_000, ...over };
}
function req(over = {}) {
  return { operation: "push", repoOwner: "o", repoName: "r", repositoryId: 424242, branch: "main", baseCommit: "abc", environment: "staging", ...over };
}
const scope = { repoOwner: "o", repoName: "r", repositoryId: 424242, branch: "main", baseCommit: "abc", environment: "staging" };

test("broker: only approved, in-scope, unexpired, unconsumed approvals pass", () => {
  assert.equal(validateTokenRequest({ approval: approval(), scope, request: req(), now: T }).allowed, true);
  assert.equal(validateTokenRequest({ approval: null, scope, request: req(), now: T }).reason, "no-approval");
  assert.equal(validateTokenRequest({ approval: approval({ decision: "rejected" }), scope, request: req(), now: T }).reason, "not-approved");
  assert.equal(validateTokenRequest({ approval: approval(), scope, request: req(), now: T, consumed: true }).reason, "approval-already-consumed");
  assert.equal(validateTokenRequest({ approval: approval(), scope, request: req(), now: T + 999_999 }).reason, "approval-expired");
  assert.equal(validateTokenRequest({ approval: approval(), scope, request: req({ branch: "other" }), now: T }).reason, "scope-mismatch:branch");
  assert.equal(validateTokenRequest({ approval: approval(), scope, request: req({ baseCommit: "zzz" }), now: T }).reason, "scope-mismatch:baseCommit");
  assert.equal(validateTokenRequest({ approval: approval({ decidedBy: null }), scope, request: req(), now: T }).reason, "approval-missing-field:decidedBy");
  // audit 6.2 strictness: missing scope/request/expiry fields are denied, never defaulted
  assert.equal(validateTokenRequest({ approval: approval(), scope: { ...scope, branch: undefined }, request: req(), now: T }).reason, "scope-missing-field:branch");
  assert.equal(validateTokenRequest({ approval: approval(), scope, request: req({ environment: undefined }), now: T }).reason, "request-missing-field:environment");
  assert.equal(validateTokenRequest({ approval: approval({ expiresAt: undefined }), scope, request: req(), now: T }).reason, "approval-missing-field:expiresAt");
  // exact repository-ID binding: renamable owner/name strings are not enough
  assert.equal(validateTokenRequest({ approval: approval(), scope: { ...scope, repositoryId: undefined }, request: req(), now: T }).reason, "scope-missing-field:repositoryId");
  assert.equal(validateTokenRequest({ approval: approval(), scope, request: req({ repositoryId: undefined }), now: T }).reason, "request-missing-field:repositoryId");
  assert.equal(validateTokenRequest({ approval: approval(), scope, request: req({ repositoryId: 777 }), now: T }).reason, "scope-mismatch:repositoryId");
  assert.equal(validateTokenRequest({ approval: approval(), scope, request: req({ repositoryId: "424242" }), now: T }).reason, "request-missing-field:repositoryId");
});

test("broker token refs are scoped metadata; secrets redacted from text", () => {
  const ref = issueBrokerTokenRef({ taskId: "t1", operation: "push", repoOwner: "o", repoName: "r", branch: "main", baseCommit: "abc", now: T });
  assert.match(ref.tokenRef, /^brk_[a-f0-9]{24}$/);
  assert.equal(ref.expiresAt - ref.issuedAt, 15 * 60 * 1000);
  const clean = redactSecrets("token ghp_1234567890abcd password: hunter2 ref brk_deadbeefcafe ok");
  assert.ok(!clean.includes("ghp_1234567890abcd"));
  assert.ok(!clean.includes("hunter2"));
  assert.ok(clean.includes("[REDACTED-GITHUB-TOKEN]"));

  // Extended shapes: auth schemes, JWT, SigV4 Credential/Signature, generic
  // key=value secrets (quoted + bare), URL userinfo, AWS key id, private-key
  // block. Fragments are joined so no literal secret shape lands in this
  // file (the CI secret-scan must stay clean on fixtures).
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJ0ZXN0In0.fakeSignaturePart";
  const akid = "AKIA" + "FAKEFAKEFAKE1234";
  const pk = "-----" + "BEGIN PRIVATE KEY" + "-----" + "\nFAKEKEYMATERIAL\n" + "-----" + "END PRIVATE KEY" + "-----";
  const sha = "a".repeat(40);
  const dirty = [
    "Authorization: Bearer fakeBearerSecretValue1",
    "Basic Zm9vOmJhcg==",
    jwt,
    `Credential=${akid}/20261215/auto/s3/aws4_request, Signature=fakeSignatureValue123`,
    "api_key=fakeApiKeyValue9",
    'password: "quoted pass phrase"',
    "https://user:fakePass123@nas.example.com/path",
    pk,
    `commit ${sha} merged`,
  ].join("\n");
  const cleaned = redactSecrets(dirty);
  for (const secret of ["fakeBearerSecretValue1", "Zm9vOmJhcg", "eyJhbGciOiJIUzI1NiJ9", "fakeSignatureValue123", akid, "fakeApiKeyValue9", "quoted pass phrase", "fakePass123", "FAKEKEYMATERIAL"]) {
    assert.ok(!cleaned.includes(secret), `redaction leaked a secret value (len ${secret.length})`);
  }
  assert.ok(cleaned.includes("Bearer [REDACTED]"));
  assert.ok(cleaned.includes("[REDACTED-JWT]"));
  assert.ok(cleaned.includes("[REDACTED-PRIVATE-KEY]"));
  assert.ok(cleaned.includes(sha)); // bare commit SHA is not secret-shaped: untouched
  assert.ok(cleaned.includes("https://[REDACTED]@nas.example.com/path"));
});

// ---------- separation of duties (prompt §7 B2) ----------
test("broker: self-approval denied; distinct approver allowed", () => {
  const approval = { operation: "push", decision: "approved", decidedBy: "alice", requestedBy: "alice", decidedAt: T, expiresAt: T + 300_000 };
  const scope = { repoOwner: "o", repoName: "r", repositoryId: 424242, branch: "main", baseCommit: "abc", environment: "staging" };
  const request = { operation: "push", ...scope };
  assert.equal(validateTokenRequest({ approval, scope, request, now: T }).reason, "self-approval");
  assert.equal(validateTokenRequest({ approval: { ...approval, requestedBy: "coordinator" }, scope, request, now: T }).allowed, true);
});

test("ledger: self-approval rejected at decision time; distinct approver succeeds; self-rejection allowed", () => {
  const l = new Ledger(":memory:");
  l.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "primary", arch: "arm64", now: T });
  const mk = (taskId, key) => l.createTask({ taskId, idempotencyKey: key, repoOwner: "o", repoName: "r", repositoryId: 101, branch: "main", baseCommit: "abc", operation: "push" }, T);
  mk("t1", "k-sa");
  l.validateAndAuthorize("t1", T);
  l.requestApproval("t1", "appr-sa", "alice", T, { environment: "staging", expiresAt: T + 300_000 });
  const self = l.decideApproval("appr-sa", "approved", "alice", T + 1);
  assert.equal(self.ok, false);
  assert.equal(self.reason, "self-approval");
  assert.equal(l.getTask("t1").state, "PENDING_APPROVAL");
  assert.ok(l.auditEvents("approval.decision_rejected").length >= 1);
  assert.equal(l.decideApproval("appr-sa", "approved", "bob", T + 2).ok, true);
  assert.equal(l.getTask("t1").state, "SCHEDULED");
  // Self-rejection (requester withdrawing their own request) remains allowed.
  mk("t2", "k-sb");
  l.validateAndAuthorize("t2", T);
  l.requestApproval("t2", "appr-sb", "alice", T, { environment: "staging", expiresAt: T + 300_000 });
  assert.equal(l.decideApproval("appr-sb", "rejected", "alice", T + 1).ok, true);
  assert.equal(l.getTask("t2").state, "CANCELLED");
  l.close();
});

test("ledger: reconcileDecidedApprovals heals crash-window stuck tasks (§7 B3)", () => {
  const l = new Ledger(":memory:");
  l.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "primary", arch: "arm64", now: T });
  const mk = (taskId, key) => l.createTask({ taskId, idempotencyKey: key, repoOwner: "o", repoName: "r", repositoryId: 101, branch: "main", baseCommit: "abc", operation: "push" }, T);
  mk("t1", "k-rec1");
  l.validateAndAuthorize("t1", T);
  l.requestApproval("t1", "appr-r1", "alice", T, { environment: "staging", expiresAt: T + 300_000 });
  // Simulate the crash window: decision persisted, task transition lost.
  l.db.prepare("UPDATE approvals SET decision='approved', decided_by='bob', decided_at=? WHERE approval_id='appr-r1'").run(T + 1);
  assert.equal(l.getTask("t1").state, "PENDING_APPROVAL");
  assert.deepEqual(l.reconcileDecidedApprovals(T + 2), { fixed: 1 });
  assert.equal(l.getTask("t1").state, "SCHEDULED");
  assert.ok(l.auditEvents("approval.reconciled").length >= 1);
  assert.deepEqual(l.reconcileDecidedApprovals(T + 3), { fixed: 0 }); // idempotent
  // Rejected-decision window heals to CANCELLED.
  mk("t2", "k-rec2");
  l.validateAndAuthorize("t2", T);
  l.requestApproval("t2", "appr-r2", "alice", T, { environment: "staging", expiresAt: T + 300_000 });
  l.db.prepare("UPDATE approvals SET decision='rejected', decided_by='bob', decided_at=? WHERE approval_id='appr-r2'").run(T + 1);
  assert.deepEqual(l.reconcileDecidedApprovals(T + 4), { fixed: 1 });
  assert.equal(l.getTask("t2").state, "CANCELLED");
  l.close();
});
