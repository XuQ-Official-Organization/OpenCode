// Deployment plan generator tests (§8G deployment parity, code-side only).
// Pure function — performs NO live writes. Tests validate gating, approval
// phrases, protected resource refusal, environment isolation, and rollback
// step presence.
import test from "node:test";
import assert from "node:assert/strict";
import { buildDeploymentPlan, TARGET_ACCOUNT_ID, PROTECTED_RESOURCE_NAMES, ENVIRONMENT_APPROVALS } from "../src/deploy-plan.mjs";

const BASE = {
  environment: "staging",
  accountId: TARGET_ACCOUNT_ID,
  workerName: "staging-remote-coordinator",
  d1Name: "staging-remote-coordinator-db",
  hostname: "staging.example.com",
  tunnelId: "tunnel-abc123",
};

test("deploy-plan: generates a valid staging plan with all steps", () => {
  const plan = buildDeploymentPlan(BASE);
  assert.equal(plan.ok, true);
  assert.equal(plan.environment, "staging");
  assert.equal(plan.accountId, TARGET_ACCOUNT_ID);
  assert.equal(plan.approvalPhrase, "staging approved");
  assert.equal(plan.gated, true);
  assert.ok(Array.isArray(plan.steps));
  assert.ok(plan.steps.length >= 5);
  // All steps carry the staging approval phrase and are gated
  for (const s of plan.steps) {
    assert.equal(s.gated, true);
    assert.equal(s.approval, "staging approved");
    assert.ok(s.id);
    assert.ok(s.action);
    assert.ok(s.detail);
    assert.ok(s.rollback);
  }
  // Step ids in order
  const ids = plan.steps.map((s) => s.id);
  assert.ok(ids.includes("create-d1"));
  assert.ok(ids.includes("apply-d1-migration"));
  assert.ok(ids.includes("deploy-worker"));
  assert.ok(ids.includes("route-tunnel-dns"));
  assert.ok(ids.includes("bind-and-smoke-test"));
  // R2 is optional — absent when not supplied
  assert.ok(!ids.includes("create-r2-bucket-optional"));
});

test("deploy-plan: production plan uses production approval phrase", () => {
  const plan = buildDeploymentPlan({ ...BASE, environment: "production", workerName: "prod-remote-coordinator", d1Name: "prod-remote-coordinator-db", hostname: "prod.example.com" });
  assert.equal(plan.ok, true);
  assert.equal(plan.approvalPhrase, "production approved");
  for (const s of plan.steps) {
    assert.equal(s.approval, "production approved");
    assert.ok(!s.detail.includes("staging"), `production step should not reference staging: ${s.id} — ${s.detail}`);
  }
});

test("deploy-plan: R2 is optional — included only when supplied, marked optional", () => {
  const plan = buildDeploymentPlan({ ...BASE, r2Bucket: "staging-backup-bucket" });
  assert.equal(plan.ok, true);
  const ids = plan.steps.map((s) => s.id);
  assert.ok(ids.includes("create-r2-bucket-optional"));
  const r2Step = plan.steps.find((s) => s.id === "create-r2-bucket-optional");
  assert.equal(r2Step.optional, true);
  assert.ok(r2Step.action.includes("OPTIONAL"));
  assert.ok(r2Step.action.includes("disabled by default"));
});

test("deploy-plan: missing environment fails", () => {
  const plan = buildDeploymentPlan({ ...BASE, environment: undefined });
  assert.equal(plan.ok, false);
  assert.ok(plan.errors.some((e) => e.includes("environment must be")));
});

test("deploy-plan: invalid environment fails", () => {
  const plan = buildDeploymentPlan({ ...BASE, environment: "other" });
  assert.equal(plan.ok, false);
  assert.ok(plan.errors.some((e) => e.includes("staging") && e.includes("production")));
});

test("deploy-plan: invalid accountId fails", () => {
  const plan = buildDeploymentPlan({ ...BASE, accountId: "not-hex" });
  assert.equal(plan.ok, false);
  assert.ok(plan.errors.some((e) => e.includes("32-hex")));

  const plan2 = buildDeploymentPlan({ ...BASE, accountId: "0".repeat(31) });
  assert.equal(plan2.ok, false);

  const plan3 = buildDeploymentPlan({ ...BASE, accountId: "0".repeat(33) });
  assert.equal(plan3.ok, false);
});

test("deploy-plan: wrong accountId is refused", () => {
  const plan = buildDeploymentPlan({ ...BASE, accountId: "a".repeat(32) });
  assert.equal(plan.ok, false);
  assert.ok(plan.errors.some((e) => e.includes("not the authorized target account")));
});

test("deploy-plan: missing required resource names fail", () => {
  const plan = buildDeploymentPlan({ ...BASE, workerName: undefined });
  assert.equal(plan.ok, false);
  assert.ok(plan.errors.some((e) => e.includes("workerName")));

  const plan2 = buildDeploymentPlan({ ...BASE, d1Name: undefined });
  assert.equal(plan2.ok, false);
  assert.ok(plan2.errors.some((e) => e.includes("d1Name")));
});

test("deploy-plan: resource names must contain environment token", () => {
  const plan = buildDeploymentPlan({ ...BASE, workerName: "wrong-name" });
  assert.equal(plan.ok, false);
  assert.ok(plan.errors.some((e) => e.includes("staging")));

  const plan2 = buildDeploymentPlan({ ...BASE, environment: "production", d1Name: "staging-db" });
  assert.equal(plan2.ok, false);
  assert.ok(plan2.errors.some((e) => e.includes("prod")));
});

test("deploy-plan: protected resource names are refused", () => {
  for (const protectedName of PROTECTED_RESOURCE_NAMES) {
    const plan = buildDeploymentPlan({ ...BASE, workerName: protectedName });
    assert.equal(plan.ok, false, `${protectedName} should be refused`);
    assert.ok(plan.errors.some((e) => e.includes("protected resource")), `should mention protected resource for ${protectedName}`);

    const plan2 = buildDeploymentPlan({ ...BASE, d1Name: protectedName });
    assert.equal(plan2.ok, false, `${protectedName} as d1Name should be refused`);
  }
});

test("deploy-plan: invalid resource name format fails", () => {
  const plan = buildDeploymentPlan({ ...BASE, workerName: "A" }); // uppercase
  assert.equal(plan.ok, false);
  assert.ok(plan.errors.some((e) => e.includes("workerName")));

  const plan2 = buildDeploymentPlan({ ...BASE, workerName: "ab" }); // too short
  assert.equal(plan2.ok, false);

  const plan3 = buildDeploymentPlan({ ...BASE, workerName: "-bad" }); // starts with hyphen
  assert.equal(plan3.ok, false);
});

test("deploy-plan: missing hostname or tunnelId fails DNS plan", () => {
  const plan = buildDeploymentPlan({ ...BASE, hostname: undefined });
  assert.equal(plan.ok, false);
  assert.ok(plan.errors.length > 0);

  const plan2 = buildDeploymentPlan({ ...BASE, tunnelId: undefined });
  assert.equal(plan2.ok, false);
});

test("deploy-plan: no resources created — plan is code-side only", () => {
  const plan = buildDeploymentPlan(BASE);
  assert.equal(plan.ok, true);
  assert.ok(plan.note.includes("no resource was created"));
  assert.ok(plan.note.includes("approval phrase"));
  assert.ok(plan.storage.includes("no-card"));
  assert.ok(!plan.storage.includes("R2 required"));
});

test("deploy-plan: each step has a rollback instruction", () => {
  const plan = buildDeploymentPlan(BASE);
  for (const s of plan.steps) {
    assert.ok(s.rollback, `${s.id} missing rollback`);
    assert.ok(s.rollback.length > 10, `${s.id} rollback too short`);
  }
});

test("deploy-plan: TARGET_ACCOUNT_ID is 32-hex", () => {
  assert.equal(typeof TARGET_ACCOUNT_ID, "string");
  assert.equal(TARGET_ACCOUNT_ID.length, 32);
  assert.ok(/^[0-9a-f]{32}$/.test(TARGET_ACCOUNT_ID));
});

test("deploy-plan: PROTECTED_RESOURCE_NAMES contains the known protected names", () => {
  assert.ok(PROTECTED_RESOURCE_NAMES.has("auxqent-ai-office"));
  assert.ok(PROTECTED_RESOURCE_NAMES.has("auxqent-ai-studio"));
  assert.ok(PROTECTED_RESOURCE_NAMES.has("auxqent-ai-office-preview-db"));
  assert.ok(PROTECTED_RESOURCE_NAMES.has("xuq-nexus-db"));
});

test("deploy-plan: ENVIRONMENT_APPROVALS has staging and production", () => {
  assert.equal(ENVIRONMENT_APPROVALS.staging, "staging approved");
  assert.equal(ENVIRONMENT_APPROVALS.production, "production approved");
});
