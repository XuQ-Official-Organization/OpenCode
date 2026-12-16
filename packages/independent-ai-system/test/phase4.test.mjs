import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/db.mjs";
import { MockAdapter } from "../src/termux-adapter.mjs";
import { classifyTask, assertEgress } from "../src/egress.mjs";
import { seedVerifiedProviders, routeTask, assertRoutable, consumeQuota, createDomain, attachDomainEvidence, transitionDomain, effectiveIndependence, getModel } from "../src/registry.mjs";
import { registerTechnology, transitionTechnology, setSecurityStatus } from "../src/ecosystem.mjs";

function setup(seed = true) {
  const d = mkdtempSync(join(tmpdir(), "ioais-p4-"));
  const store = openStore({ primaryPath: join(d, "primary.db") });
  if (seed) seedVerifiedProviders(store.db);
  return { d, store, adapter: new MockAdapter(store) };
}
let n = 0; const key = () => `k4-${++n}-${Date.now()}`;
const taskRow = (db, title = "Public docs task") => ({
  id: "t-x", title, data_class: "PUBLIC", verification_class: "standard", capability: "coding",
  criteria_json: JSON.stringify([{ id: "c1", text: "done", required: true }]),
});
function setQuota(db, providerId, modelId, remaining, now = Date.now()) {
  const day = 86400000, start = now - (now % day);
  db.prepare("INSERT INTO ioais_quota_snapshots VALUES ('qs-x'||?,?,?,?,?,?,?,?,?,?)").run(String(Math.random()), providerId, modelId, start, start + day, 50 - remaining, 50, remaining, "test", now);
}

test("egress classifier: secrets rejected, hints floor to CONFIDENTIAL, free providers PUBLIC/INTERNAL only", () => {
  assert.equal(classifyTask({ dataClass: "INTERNAL", text: "api_key = abcdef123456" }).effectiveClass, "SECRET");
  assert.equal(classifyTask({ dataClass: "PUBLIC", text: "customer records export" }).effectiveClass, "CONFIDENTIAL");
  assert.equal(classifyTask({ dataClass: "PUBLIC", text: "write a readme" }).effectiveClass, "PUBLIC");
  const freeModel = { free_eligible: 1, data_class_max: "INTERNAL" };
  assert.throws(() => assertEgress({ title: "t", data_class: "CONFIDENTIAL", criteria_json: "[]" }, freeModel), (e) => e.code === "DATA_CLASS_BLOCKED");
  assert.throws(() => assertEgress({ title: "sk-1234567890abcdefghij", data_class: "INTERNAL", criteria_json: "[]" }, freeModel), (e) => e.code === "SECRET_REJECTED");
  assert.equal(assertEgress({ title: "hello", data_class: "PUBLIC", criteria_json: "[]" }, freeModel).allowed, true);
});

test("seed + router: free verified route chosen; paid/unverified never routed; quota exhaustion fail-closed", () => {
  const { d, store } = setup();
  const db = store.db, task = taskRow(db);
  const routed = routeTask(db, task, [
    { providerId: "openai", modelId: "gpt-6.3-astra" },
    { providerId: "zen", modelId: ":free" },
    { providerId: "openrouter", modelId: ":free pool" },
  ]);
  assert.equal(routed.provider.id, "openrouter");
  consumeQuota(db, "openrouter", ":free pool", 50);
  assert.throws(() => routeTask(db, task, [{ providerId: "openrouter", modelId: ":free pool" }]), (e) => e.code === "QUOTA_EXHAUSTED");
  assert.throws(() => assertRoutable(db, task, { providerId: "anthropic", modelId: "claude-fable-5.2" }), (e) => e.code === "NO_FREE_PROVIDER_AVAILABLE");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("independence: UNKNOWN sticky, verified domains independent, disputed unknown, lifecycle gated by evidence", () => {
  const { d, store } = setup(false);
  const db = store.db, now = Date.now();
  createDomain(db, { id: "da", label: "A" }, now);
  createDomain(db, { id: "dbb", label: "B" }, now);
  assert.equal(effectiveIndependence(db, "da", "dbb"), "PARTIALLY_INDEPENDENT");
  assert.equal(effectiveIndependence(db, null, "dbb"), "UNKNOWN");
  assert.equal(effectiveIndependence(db, "da", "da"), "NON_INDEPENDENT");
  assert.throws(() => transitionDomain(db, "da", "verified", now), (e) => e.code === "INVALID_TRANSITION");
  transitionDomain(db, "da", "researched", now);
  assert.throws(() => transitionDomain(db, "da", "verified", now), (e) => e.code === "INDEPENDENCE_UNKNOWN");
  attachDomainEvidence(db, { domainId: "da", aspect: "upstream", sourceUri: "https://example.test/dom-a", sourceKind: "doc", confidence: "high", evidenceHash: "h1", createdBy: "test" }, now);
  attachDomainEvidence(db, { domainId: "dbb", aspect: "upstream", sourceUri: "https://example.test/dom-b", sourceKind: "doc", confidence: "high", evidenceHash: "h2", createdBy: "test" }, now);
  transitionDomain(db, "dbb", "researched", now);
  transitionDomain(db, "da", "verified", now); transitionDomain(db, "dbb", "verified", now);
  assert.equal(effectiveIndependence(db, "da", "dbb"), "INDEPENDENT");
  transitionDomain(db, "da", "disputed", now);
  assert.equal(effectiveIndependence(db, "da", "dbb"), "UNKNOWN");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("dispatch integration: registered provider consumes quota; CONFIDENTIAL task blocked fail-closed", async () => {
  const { d, store, adapter } = setup();
  const mk = async (dataClass) => {
    const { task } = await adapter.enqueue({
      idempotencyKey: key(), title: "T", role: "r", capability: "coding",
      acceptanceCriteria: [{ id: "c1", text: "ok", required: true }], dataClass, verificationClass: "standard",
    });
    const lease = await adapter.claim(task.id, "w1", 60000, key());
    return { task, lease };
  };
  const a = await mk("PUBLIC");
  const before = store.db.prepare("SELECT remaining FROM ioais_quota_snapshots WHERE provider_id='openrouter' ORDER BY captured_at DESC LIMIT 1").get().remaining;
  await adapter.dispatch(a.lease, { providerId: "openrouter", modelId: ":free pool" }, key());
  const afterRow = store.db.prepare("SELECT remaining FROM ioais_quota_snapshots WHERE provider_id='openrouter' ORDER BY captured_at DESC LIMIT 1").get();
  assert.equal(afterRow.remaining, before - 1);
  const b = await mk("CONFIDENTIAL");
  await assert.rejects(adapter.dispatch(b.lease, { providerId: "openrouter", modelId: ":free pool" }, key()), (e) => e.code === "DATA_CLASS_BLOCKED");
  const t = await adapter.getTask(b.task.id);
  assert.equal(t.status, "ASSIGNED"); // not RUNNING — fail closed
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("Module 23 registry: lifecycle enforced; copyleft needs license review; security gate before integration", () => {
  const { d, store } = setup(false);
  const db = store.db;
  const t = registerTechnology(db, { name: "SomeTool", sourceUri: "https://github.com/x/y", license: "AGPL-3.0", category: "testing" });
  assert.equal(t.status, "DISCOVERED");
  assert.throws(() => transitionTechnology(db, t.id, "INTEGRATED"), (e) => e.code === "INVALID_TRANSITION");
  transitionTechnology(db, t.id, "UNDER_REVIEW");
  assert.throws(() => transitionTechnology(db, t.id, "APPROVED"), (e) => e.code === "APPROVAL_REQUIRED");
  transitionTechnology(db, t.id, "APPROVED", { licenseReviewed: true });
  transitionTechnology(db, t.id, "SANDBOX_TESTED");
  assert.throws(() => transitionTechnology(db, t.id, "INTEGRATED"), (e) => e.code === "VERIFICATION_REQUIRED");
  setSecurityStatus(db, t.id, "reviewed-pass");
  transitionTechnology(db, t.id, "INTEGRATED");
  transitionTechnology(db, t.id, "VERIFIED");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("seeded reference models registered paid-only with domains; free pool eligible", () => {
  const { d, store } = setup();
  assert.equal(getModel(store.db, "openai", "gpt-6.3-astra").free_eligible, 0);
  assert.equal(getModel(store.db, "openai", "gpt-6.3-astra").independence_domain_id, "dom-openai");
  assert.equal(getModel(store.db, "openrouter", ":free pool").free_eligible, 1);
  store.close(); rmSync(d, { recursive: true, force: true });
});
