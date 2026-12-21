// v1 owner action queue: enqueue, resolve gating, wake summary, integrity.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, verifyAuditChainV1 } from "../src/v1-store.mjs";
import {
  enqueueOwnerAction, listOwnerQueue, resolveOwnerAction, supersedeOwnerAction,
  ownerWakeSummary, verifyOwnerQueueIntegrity,
  buildEscalationPacket, enqueueEscalationPacket, ESCALATION_PACKET_VERSION,
} from "../src/v1-owner-queue.mjs";

const NOW = 1_800_000_000_000;
const isOwner = (p) => p === "principal-owner";

function setup() {
  const { db } = openV1MemoryStore();
  return { db };
}

test("owner queue: enqueue validates kind/title/urgency", () => {
  const { db } = setup();
  assert.throws(() => enqueueOwnerAction(db, { kind: "nonsense", title: "x", now: NOW }), { code: "VALIDATION_ERROR" });
  assert.throws(() => enqueueOwnerAction(db, { kind: "device_capture", title: "", now: NOW }), { code: "VALIDATION_ERROR" });
  assert.throws(() => enqueueOwnerAction(db, { kind: "device_capture", title: "x", urgency: "urgent", now: NOW }), { code: "VALIDATION_ERROR" });
  const item = enqueueOwnerAction(db, { kind: "device_capture", title: "PIN-001..012 real-device capture", evidenceRefs: ["EV-NFR-COMP-001-BND"], urgency: "high", now: NOW });
  assert.equal(item.status, "pending");
  assert.equal(item.urgency, "high");
  assert.equal(verifyAuditChainV1(db).ok, true);
});

test("owner queue: list orders by urgency then age", () => {
  const { db } = setup();
  enqueueOwnerAction(db, { kind: "custom", title: "low item", urgency: "low", now: NOW });
  enqueueOwnerAction(db, { kind: "custom", title: "normal item", urgency: "normal", now: NOW + 1 });
  enqueueOwnerAction(db, { kind: "custom", title: "critical item", urgency: "critical", now: NOW + 2 });
  const pending = listOwnerQueue(db, { status: "pending" });
  assert.equal(pending.length, 3);
  assert.equal(pending[0].title, "critical item");
  assert.equal(pending[1].title, "normal item");
  assert.equal(pending[2].title, "low item");
  // kind filter
  const filtered = listOwnerQueue(db, { status: "pending", kind: "custom" });
  assert.equal(filtered.length, 3);
});

test("owner queue: resolve requires owner principal; non-owner denied", () => {
  const { db } = setup();
  const item = enqueueOwnerAction(db, { kind: "budget_approval", title: "Tier-B benchmark budget", now: NOW });
  // Non-owner cannot resolve
  assert.throws(() => resolveOwnerAction(db, { id: item.id, resolution: "approved", actor: "random-service", isOwnerPrincipal: isOwner, now: NOW + 1 }), { code: "AUTHZ_DENIED" });
  // Owner can
  const resolved = resolveOwnerAction(db, { id: item.id, resolution: "approved with cap", actor: "principal-owner", isOwnerPrincipal: isOwner, now: NOW + 2 });
  assert.equal(resolved.status, "resolved");
  assert.equal(resolved.resolved_by, "principal-owner");
  // Double-resolve refused
  assert.throws(() => resolveOwnerAction(db, { id: item.id, resolution: "again", actor: "principal-owner", isOwnerPrincipal: isOwner, now: NOW + 3 }), { code: "CONFLICT" });
  // Missing resolution refused
  assert.throws(() => resolveOwnerAction(db, { id: item.id, resolution: "", actor: "principal-owner", isOwnerPrincipal: isOwner, now: NOW + 4 }), { code: "VALIDATION_ERROR" });
});

test("owner queue: supersede marks item superseded, owner-only", () => {
  const { db } = setup();
  const item = enqueueOwnerAction(db, { kind: "policy_decision", title: "old decision", now: NOW });
  assert.throws(() => supersedeOwnerAction(db, { id: item.id, actor: "service-x", isOwnerPrincipal: isOwner, now: NOW + 1 }), { code: "AUTHZ_DENIED" });
  const result = supersedeOwnerAction(db, { id: item.id, replacesId: "owner-new-1", actor: "principal-owner", isOwnerPrincipal: isOwner, now: NOW + 2 });
  assert.equal(result.superseded, true);
  assert.equal(listOwnerQueue(db, { status: "superseded" }).length, 1);
  assert.equal(listOwnerQueue(db, { status: "pending" }).length, 0);
});

test("owner queue: wake summary aggregates pending work", () => {
  const { db } = setup();
  enqueueOwnerAction(db, { kind: "device_capture", title: "PIN capture", urgency: "high", now: NOW });
  enqueueOwnerAction(db, { kind: "budget_approval", title: "Tier-B budget", urgency: "critical", now: NOW + 1 });
  enqueueOwnerAction(db, { kind: "improvement_adoption", title: "adoption X", urgency: "normal", now: NOW + 2 });
  const done = enqueueOwnerAction(db, { kind: "custom", title: "done", now: NOW + 3 });
  resolveOwnerAction(db, { id: done.id, resolution: "closed", actor: "principal-owner", isOwnerPrincipal: isOwner, now: NOW + 4 });
  const summary = ownerWakeSummary(db, { now: NOW + 5 });
  assert.equal(summary.pending_total, 3);
  assert.equal(summary.pending_by_urgency.critical, 1);
  assert.equal(summary.pending_by_urgency.high, 1);
  assert.equal(summary.pending_by_kind.device_capture, 1);
  assert.equal(summary.pending_approvals, 0);
  assert.equal(summary.active_emergency_stops, 0);
  assert.equal(summary.items.length, 3);
  // Summary itself is audit-chained
  const rows = db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_audit WHERE action='owner.wake_summary'").get();
  assert.equal(Number(rows.c), 1);
});

test("owner queue: integrity verification passes clean, detects tampering", () => {
  const { db } = setup();
  const item = enqueueOwnerAction(db, { kind: "custom", title: "t", now: NOW });
  let integrity = verifyOwnerQueueIntegrity(db);
  assert.equal(integrity.ok, true);
  // Tamper: resolve without timestamp
  db.prepare("UPDATE ioais_v1_owner_actions SET status='resolved' WHERE id=?").run(item.id);
  integrity = verifyOwnerQueueIntegrity(db);
  assert.equal(integrity.ok, false);
  assert.ok(integrity.problems.some((p) => p.kind === "resolved_without_timestamp"));
});
// ---------------- automatic escalation wiring ----------------
import { activateEmergencyStop, enqueueTask, claimNextTask, registerWorker } from "../src/v1-runtime.mjs";
import { recordRiskVeto } from "../src/v1-ops.mjs";
import { seedOwnerPrincipal } from "../src/v1-store.mjs";

function setupAuth() {
  const { db } = openV1MemoryStore();
  seedOwnerPrincipal(db, { principalId: "principal-owner", now: NOW });
  return { db };
}

test("escalation: emergency stop auto-enqueues critical owner review", () => {
  const { db } = setupAuth();
  enqueueTask(db, { id: "task-esc-1", now: NOW });
  const claim = claimNextTask(db, { workerId: "wrk-esc", principalId: "principal-owner", capabilities: ["*"], now: NOW });
  assert.equal(claim.claimed, true);
  activateEmergencyStop(db, { reason: "synthetic drill", actor: "principal-owner", role: "owner", now: NOW + 1 });
  const queue = listOwnerQueue(db, { status: "pending", kind: "emergency_review" });
  assert.equal(queue.length, 1);
  assert.equal(queue[0].urgency, "critical");
  assert.ok(queue[0].title.includes("emergency stop"));
  // The stop itself still works (escalation is post-tx, never rolls back the stop)
  const events = db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_audit WHERE action='emergency_stop.activate'").get();
  assert.equal(Number(events.c), 1);
});

test("escalation: security veto auto-enqueues high-urgency owner review", () => {
  const { db } = setupAuth();
  enqueueTask(db, { id: "task-esc-2", now: NOW });
  const veto = recordRiskVeto(db, { taskId: "task-esc-2", reason: "synthetic veto drill", now: NOW + 1 });
  assert.ok(veto.id);
  const queue = listOwnerQueue(db, { status: "pending", kind: "emergency_review" });
  assert.equal(queue.length, 1);
  assert.equal(queue[0].urgency, "high");
  assert.ok(queue[0].title.includes("security veto"));
  // Task blocked by veto (primary behavior unchanged)
  const tasks = db.prepare("SELECT status FROM ioais_v1_tasks WHERE id='task-esc-2'").get();
  assert.equal(tasks.status, "blocked");
});

test("escalation: wake summary reflects auto-enqueued escalations", () => {
  const { db } = setupAuth();
  activateEmergencyStop(db, { reason: "drill A", actor: "principal-owner", role: "owner", now: NOW });
  const summary = ownerWakeSummary(db, { now: NOW + 1 });
  assert.ok(summary.pending_total >= 1);
  assert.equal(summary.active_emergency_stops, 1);
  assert.equal(summary.pending_by_urgency.critical >= 1, true);
});

// --- P1 escalation packets --------------------------------------------------

test("P1 packet: deterministic pure builder, validation, caps", () => {
  const input = { kind: "budget_approval", title: "OA-4 Tier-B budget", summary: "Decide cap", evidenceRefs: ["EV-1"], urgency: "high", suggestedActions: ["approve $50", { label: "defer", detail: "keep $0" }], taskRef: "task-9", now: NOW };
  const a = buildEscalationPacket(input);
  const b = buildEscalationPacket(input);
  assert.deepEqual(a, b, "same input → identical packet");
  assert.equal(a.packetVersion, ESCALATION_PACKET_VERSION);
  assert.equal(a.suggestedActions[1].detail, "keep $0");
  assert.throws(() => buildEscalationPacket({ kind: "nope", title: "x" }), { code: "VALIDATION_ERROR" });
  assert.throws(() => buildEscalationPacket({ kind: "custom", title: "" }), { code: "VALIDATION_ERROR" });
  const many = buildEscalationPacket({ kind: "custom", title: "t", suggestedActions: Array.from({ length: 20 }, (_, i) => `a${i}`) });
  assert.equal(many.suggestedActions.length, 8, "suggested actions capped at 8");
});

test("P1 packet: enqueue persists standardized detail through the queue (audit-chained)", () => {
  const { db } = setup();
  const { action, packet } = enqueueEscalationPacket(db, { kind: "policy_decision", title: "Pick tunnel", summary: "Tailscale vs CF", evidenceRefs: ["doc:tunnel"], urgency: "normal", suggestedActions: ["Tailscale"], now: NOW });
  assert.equal(action.status, "pending");
  assert.equal(action.kind, "policy_decision");
  const detail = JSON.parse(action.detail_json);
  assert.equal(detail.packetVersion, packet.packetVersion);
  assert.equal(detail.summary, "Tailscale vs CF");
  assert.deepEqual(detail.suggestedActions, [{ label: "Tailscale" }]);
  const queued = listOwnerQueue(db, { kind: "policy_decision" });
  assert.equal(queued.length, 1);
  assert.equal(verifyAuditChainV1(db).ok, true);
});
