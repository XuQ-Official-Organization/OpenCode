// P4 merge queue (queue+state only, no push) + supplement #3 data-terms registry.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openV1MemoryStore, verifyAuditChainV1 } from "../src/v1-store.mjs";
import { enqueueTask } from "../src/v1-runtime.mjs";
import { enqueueMerge, claimNextMerge, transitionMerge, abortMerge, getMerge, listMergeQueue } from "../src/v1-merge-queue.mjs";
import { ensureSeedDataTerms, recordDataTerms, getDataTerms, listDataTerms, isDataTermsVerified, UNKNOWN_TERMS } from "../src/v1-data-terms.mjs";

const NOW = 1_800_000_000_000;

function setup() {
  const { db } = openV1MemoryStore();
  enqueueTask(db, { id: "task-mq-1", title: "Merge me", now: NOW });
  enqueueTask(db, { id: "task-mq-2", title: "Abort me", now: NOW });
  return { db };
}

test("P4 merge queue: enqueue validates branch convention + task existence + one active owner per branch", () => {
  const { db } = setup();
  assert.throws(() => enqueueMerge(db, { taskId: "task-mq-1", branch: "feature/x", now: NOW }), { code: "VALIDATION_ERROR" });
  assert.throws(() => enqueueMerge(db, { taskId: "nope", branch: "ioais/nope", now: NOW }), { code: "VALIDATION_ERROR" });
  const m = enqueueMerge(db, { taskId: "task-mq-1", branch: "ioais/task-mq-1", baseSha: "aaa", headSha: "bbb", now: NOW });
  assert.equal(m.state, "QUEUED_FOR_MERGE");
  assert.equal(m.fencing_epoch, 0);
  assert.throws(() => enqueueMerge(db, { taskId: "task-mq-2", branch: "ioais/task-mq-1", now: NOW + 1 }), { code: "CONFLICT" });
});

test("P4 merge queue: claim leases + fences; only legal edges; stale epoch refused; MERGED needs approval_ref; lease persists across steps", () => {
  const { db } = setup();
  const m = enqueueMerge(db, { taskId: "task-mq-1", branch: "ioais/task-mq-1", now: NOW });
  const claimed = claimNextMerge(db, { mergerId: "merger-1", now: NOW + 1 });
  assert.equal(claimed.id, m.id);
  assert.equal(claimed.state, "REBASING");
  assert.equal(claimed.fencingEpoch, 1);
  assert.throws(() => transitionMerge(db, { id: m.id, leaseId: claimed.leaseId, fencingEpoch: 1, to: "MERGED", now: NOW + 2 }), { code: "ILLEGAL_TRANSITION" });
  assert.throws(() => transitionMerge(db, { id: m.id, leaseId: claimed.leaseId, fencingEpoch: 0, to: "VERIFYING", now: NOW + 2 }), { code: "STALE_FENCING_EPOCH" });
  assert.throws(() => transitionMerge(db, { id: m.id, leaseId: "other-lease", fencingEpoch: 1, to: "VERIFYING", now: NOW + 2 }), { code: "LEASE_NOT_OWNED" });
  const verifying = transitionMerge(db, { id: m.id, leaseId: claimed.leaseId, fencingEpoch: 1, to: "VERIFYING", now: NOW + 3 });
  assert.equal(verifying.state, "VERIFYING");
  assert.equal(verifying.lease_id, claimed.leaseId, "lease persists across pipeline steps");
  const ready = transitionMerge(db, { id: m.id, leaseId: claimed.leaseId, fencingEpoch: 1, to: "READY", now: NOW + 4 });
  assert.equal(ready.state, "READY");
  assert.throws(() => transitionMerge(db, { id: m.id, leaseId: claimed.leaseId, fencingEpoch: 1, to: "MERGED", now: NOW + 5 }), { code: "APPROVAL_REF_REQUIRED" });
  const merged = transitionMerge(db, { id: m.id, leaseId: claimed.leaseId, fencingEpoch: 1, to: "MERGED", approvalRef: "appr-123", evidenceRefs: ["ev-merge-1"], now: NOW + 6 });
  assert.equal(merged.state, "MERGED");
  assert.equal(merged.approval_ref, "appr-123");
  assert.equal(merged.lease_id, null, "lease released at terminal");
  assert.equal(verifyAuditChainV1(db).ok, true);
});

test("P4 merge queue: expired mid-pipeline lease can be re-claimed (epoch bump fences the stale holder); abort path with reason", () => {
  const { db } = setup();
  enqueueMerge(db, { taskId: "task-mq-1", branch: "ioais/task-mq-1", now: NOW });
  enqueueMerge(db, { taskId: "task-mq-2", branch: "ioais/task-mq-2", now: NOW + 10 });
  const c1 = claimNextMerge(db, { mergerId: "merger-1", leaseTtlMs: 1000, now: NOW + 1 });
  transitionMerge(db, { id: c1.id, leaseId: c1.leaseId, fencingEpoch: c1.fencingEpoch, to: "VERIFYING", now: NOW + 2 });
  // Merger-1 "crashes"; after lease expiry merger-2 re-claims the VERIFYING row.
  const c2 = claimNextMerge(db, { mergerId: "merger-2", leaseTtlMs: 60_000, now: NOW + 5000 });
  assert.equal(c2.id, c1.id, "oldest available row is the expired VERIFYING one");
  assert.equal(c2.state, "VERIFYING", "re-claim keeps mid-pipeline state");
  assert.equal(c2.fencingEpoch, c1.fencingEpoch + 1);
  assert.throws(() => transitionMerge(db, { id: c1.id, leaseId: c1.leaseId, fencingEpoch: c1.fencingEpoch, to: "READY", now: NOW + 5001 }), { code: "LEASE_NOT_OWNED" });
  // Next claim takes mq-2 (c2's row is now leased), then abort it with reason.
  const c3 = claimNextMerge(db, { mergerId: "merger-2", now: NOW + 5002 });
  assert.equal(c3.task_id, "task-mq-2");
  const aborted = abortMerge(db, { id: c3.id, leaseId: c3.leaseId, fencingEpoch: c3.fencingEpoch, reason: "rebase conflict, escalate", now: NOW + 5003 });
  assert.equal(aborted.state, "ABORTED");
  assert.equal(aborted.abort_reason, "rebase conflict, escalate");
  assert.equal(listMergeQueue(db, { state: "ABORTED" }).length, 1);
  assert.equal(getMerge(db, c1.id).state, "VERIFYING");
  assert.equal(verifyAuditChainV1(db).ok, true);
});

test("data-terms: seeds are UNKNOWN_UNVERIFIED; recording requires provenance; verified flag flips only with all fields", () => {
  const { db } = openV1MemoryStore();
  ensureSeedDataTerms(db, { now: NOW });
  const groq = getDataTerms(db, "groq");
  assert.equal(groq.training_use, UNKNOWN_TERMS);
  assert.equal(isDataTermsVerified(groq), false);
  assert.equal(listDataTerms(db).length, 3);
  assert.throws(() => recordDataTerms(db, { providerId: "groq", terms: { training_use: "no", retention: "30d", data_handling: "tls" }, now: NOW }), { code: "VALIDATION_ERROR" }, "source is mandatory");
  assert.throws(() => recordDataTerms(db, { providerId: "groq", terms: { training_use: "no" }, source: "vendor-dpa-v1", now: NOW }), { code: "VALIDATION_ERROR" }, "all fields required");
  const rec = recordDataTerms(db, { providerId: "groq", terms: { training_use: "NO_TRAINING", retention: "30_DAYS", data_handling: "TLS1.3_AT_REST_ENCRYPTED" }, source: "owner-verified-dpa-groq-2026-12", now: NOW + 1 });
  assert.equal(rec.training_use, "NO_TRAINING");
  assert.equal(rec.verified_by, "principal-owner");
  assert.equal(isDataTermsVerified(rec), true);
  assert.equal(getDataTerms(db, "kilo").verified_at, null, "other providers stay unverified");
  assert.equal(verifyAuditChainV1(db).ok, true);
});
