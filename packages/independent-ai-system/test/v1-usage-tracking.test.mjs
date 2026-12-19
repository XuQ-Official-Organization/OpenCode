// v1 usage tracking: dispatch → cost ledger + metrics, best-effort guarantees.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, verifyAuditChainV1 } from "../src/v1-store.mjs";
import { registerProvider, createQuotaBucket, createMockGatewayAdapter } from "../src/v1-gateway.mjs";
import { dispatchWithUsageTracking } from "../src/v1-usage-tracking.mjs";
import { getTaskCost, auditCostLedger } from "../src/v1-cost-ledger.mjs";
import { createRuntimeMetrics } from "../src/v1-observability.mjs";

const NOW = 1_800_000_000_000;

function setupTracking() {
  const { db } = openV1MemoryStore();
  const reg = registerProvider(db, {
    providerId: "prov-track", displayName: "Tracking Provider",
    freeStatus: "verified_free_no_card", cardRequired: false, billingProhibited: true,
    regions: ["global"], dataClasses: ["D0_PUBLIC", "D1_INTERNAL"], capabilities: ["text"],
    modalities: ["text"], models: [{ modelId: "mock-model", dataClassMax: "D1_INTERNAL" }],
    termsDigest: "t-track", evidenceRef: "EV-NFR-COST-001-POS",
    checkedAt: NOW, expiresAt: NOW + 86_400_000, now: NOW,
  });
  createQuotaBucket(db, { providerId: "prov-track", resetAt: NOW + 86_400_000, limit: 1000, now: NOW });
  const adapter = createMockGatewayAdapter({ mode: "ok", providerId: "prov-track", modelId: null, chunks: ["Hi", " there"], tokens: { in: 12, out: 34 } });
  return { db, reg, adapter };
}

test("usage tracking: successful dispatch records cost ledger entries", async () => {
  const { db, reg, adapter } = setupTracking();
  const result = await dispatchWithUsageTracking(db, {
    adapter, request: { prompt: "hello" }, taskId: "task-track", dataClass: "D0_PUBLIC",
    qualificationRef: reg.qualification.id, providerId: "prov-track", now: NOW,
  });
  assert.equal(result.status, "completed");
  const cost = getTaskCost(db, { taskId: "task-track", now: NOW });
  assert.equal(cost.totals.tokens_in, 12);
  assert.equal(cost.totals.tokens_out, 34);
  assert.equal(cost.totals.model_calls, 1);
  const audit = auditCostLedger(db, { now: NOW });
  assert.equal(audit.ok, true);
  assert.equal(audit.entries >= 3, true);
  assert.equal(verifyAuditChainV1(db).ok, true);
});

test("usage tracking: metrics recorded when provided", async () => {
  const { db, reg, adapter } = setupTracking();
  const metrics = createRuntimeMetrics({ now: NOW });
  await dispatchWithUsageTracking(db, {
    adapter, request: { prompt: "hello" }, taskId: "task-track-2", dataClass: "D0_PUBLIC",
    qualificationRef: reg.qualification.id, providerId: "prov-track", now: NOW,
  }, { metrics });
  const snap = metrics.snapshot();
  const tracked = snap.counters.find((c) => c.key.includes("dispatch.tracked"));
  assert.ok(tracked, "dispatch.tracked counter recorded");
  assert.equal(tracked.count, 1);
  const costEntries = snap.counters.find((c) => c.key.includes("cost.entries"));
  assert.ok(costEntries);
  const amountHists = snap.histograms.filter((h) => h.key.includes("cost.amounts"));
  assert.ok(amountHists.length >= 2, "per-kind cost.amounts series recorded");
  assert.equal(amountHists.reduce((a, h) => a + h.count, 0) >= 2, true);
});

test("usage tracking: ledger outage never corrupts a successful dispatch (best-effort + audited)", async () => {
  const { db, reg, adapter } = setupTracking();
  // Simulate a ledger outage: drop the cost table (in-memory test store only)
  db.exec("DROP TABLE ioais_v1_cost_entries");
  const result = await dispatchWithUsageTracking(db, {
    adapter, request: { prompt: "hello" }, taskId: "task-track-3", dataClass: "D0_PUBLIC",
    qualificationRef: reg.qualification.id, providerId: "prov-track", now: NOW,
  });
  // Dispatch still succeeded — tracking is best-effort
  assert.equal(result.status, "completed");
  assert.equal(result.output, "Hi there");
  // The tracking gap is audited, never silent
  const rows = db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_audit WHERE action='usage.tracking_failed'").get();
  assert.equal(Number(rows.c), 1);
  assert.equal(verifyAuditChainV1(db).ok, true);
});

test("usage tracking: egress denial propagates (no tracking of denied dispatches)", async () => {
  const { db, adapter } = setupTracking();
  // No qualificationRef → egress default-deny before any adapter call
  await assert.rejects(
    dispatchWithUsageTracking(db, {
      adapter, request: { prompt: "hello" }, taskId: "task-track-4", dataClass: "D0_PUBLIC",
      providerId: "prov-track", now: NOW,
    }),
    (e) => e.code === "QUALIFICATION_REQUIRED" || e.code === "NO_FREE_PROVIDER_AVAILABLE",
  );
  // Denied dispatch records no cost entries
  const rows = db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_cost_entries").get();
  assert.equal(Number(rows.c), 0);
});

test("usage tracking: invalid db rejected", async () => {
  await assert.rejects(dispatchWithUsageTracking(null, {}), (e) => e.code === "VALIDATION_ERROR");
});