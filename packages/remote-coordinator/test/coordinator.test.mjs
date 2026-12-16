import test from "node:test";
import assert from "node:assert/strict";
import { Ledger, evaluatePlacement, migrationPlan, evaluatePromotion,
         quotaState, isAssignable, validateProviderRecord, areIndependent,
         eligibleProviders, createAdapter, adapterEligibleForScheduling,
         evaluateCircuitBreaker,
         UnsupportedCapability } from "../src/index.mjs";

const T = 1_700_000_000_000;

// ---------- quota (WS-11) ----------
test("quota thresholds: NORMAL/WARNING/CRITICAL/EXHAUSTED", () => {
  assert.equal(quotaState(10, 100), "NORMAL");
  assert.equal(quotaState(69, 100), "NORMAL");
  assert.equal(quotaState(70, 100), "WARNING");
  assert.equal(quotaState(84, 100), "WARNING");
  assert.equal(quotaState(85, 100), "CRITICAL");
  assert.equal(quotaState(99, 100), "CRITICAL");
  assert.equal(quotaState(100, 100), "EXHAUSTED");
  assert.equal(isAssignable("NORMAL"), true);
  assert.equal(isAssignable("WARNING"), true);
  assert.equal(isAssignable("CRITICAL"), false);
  assert.equal(isAssignable("EXHAUSTED"), false);
  assert.equal(isAssignable("UNAVAILABLE"), false);
  assert.throws(() => quotaState(1, 0), TypeError);
});

// ---------- registry (WS-02) ----------
function rec(over = {}) {
  return {
    id: "p1", type: "compute", service: "svc", workloadClasses: ["worker"],
    qualification: "CONDITIONALLY QUALIFIED", freeClass: "B",
    account: "acc-a", region: "eu", hostId: "host-a", ...over,
  };
}

test("registry validation and eligibility", () => {
  assert.equal(validateProviderRecord(rec()).id, "p1");
  assert.throws(() => validateProviderRecord(rec({ qualification: "MAYBE" })), TypeError);
  assert.throws(() => validateProviderRecord(rec({ freeClass: "Z" })), TypeError);
  assert.throws(() => validateProviderRecord({ id: "x" }), TypeError);
  assert.throws(() => validateProviderRecord(rec({ id: "  " })), TypeError); // whitespace id = no evidence
  assert.throws(() => validateProviderRecord(rec({ workloadClasses: ["worker", ""] })), TypeError);
  assert.throws(() => validateProviderRecord(rec({ workloadClasses: [42] })), TypeError);
  const list = [
    rec(),
    rec({ id: "p2", qualification: "UNVERIFIED" }),
    rec({ id: "p3", qualification: "BLOCKED" }),
    rec({ id: "p4", freeClass: "E" }),
    rec({ id: "p5", workloadClasses: ["backup"] }),
  ];
  assert.deepEqual(eligibleProviders(list, "worker").map((p) => p.id), ["p1"]);
  // Malformed list inputs fail closed ([]) instead of throwing; one bad
  // record never denies the valid providers behind it.
  assert.deepEqual(eligibleProviders(null, "worker"), []);
  assert.deepEqual(eligibleProviders(list, ""), []);
  assert.deepEqual(eligibleProviders([rec(), { bad: true }, null], "worker").map((p) => p.id), ["p1"]);
});

test("independence requires no shared account/region/host", () => {
  const full = (over = {}) => rec({ networkPath: "net-a", storageSystem: "store-a", controlPlane: "cp-a", upstreamDependencies: ["up-a1"], ...over });
  assert.equal(areIndependent(full(), full({ id: "p2", account: "acc-b", region: "us", hostId: "h2", networkPath: "net-b", storageSystem: "store-b", controlPlane: "cp-b", upstreamDependencies: ["up-b1"] })), true);
  assert.equal(areIndependent(rec(), rec({ id: "p2" })), false); // same account
  assert.equal(areIndependent(rec(), rec({ id: "p2", account: "acc-b", hostId: "h2" })), false); // same region
  assert.equal(areIndependent(rec(), rec()), false); // same id
});

test("independence fails closed on missing/empty failure-domain evidence (§7 B4)", () => {
  const full = (over = {}) => rec({ networkPath: "net-a", storageSystem: "store-a", controlPlane: "cp-a", upstreamDependencies: ["up-a1"], ...over });
  const peer = { id: "p2", account: "acc-b", region: "us", hostId: "h2", networkPath: "net-b", storageSystem: "store-b" };
  assert.equal(areIndependent(full(), rec({ id: "p2", account: "acc-b", region: "us", hostId: "h2" })), false); // peer missing network/storage evidence
  assert.equal(areIndependent(rec(full()), rec({ ...peer, networkPath: undefined })), false);
  assert.equal(areIndependent(full(), full({ ...peer, storageSystem: "" })), false); // empty = unknown
  assert.equal(areIndependent(full(), full({ ...peer, networkPath: "net-a" })), false); // shared network path
  assert.equal(areIndependent(full(), full({ ...peer, storageSystem: "store-a" })), false); // shared storage
  assert.equal(areIndependent(null, full(peer)), false);
  assert.equal(areIndependent(full(), undefined), false);
  assert.equal(areIndependent(full({ hostId: undefined }), full(peer)), false);
});

test("independence requires disjoint control plane and upstream dependencies (§5.4)", () => {
  const a = rec({ networkPath: "net-a", storageSystem: "store-a", controlPlane: "cp-a", upstreamDependencies: ["up-a1", "up-shared-base"] });
  const peer = { id: "p2", account: "acc-b", region: "us", hostId: "h2", networkPath: "net-b", storageSystem: "store-b", controlPlane: "cp-b", upstreamDependencies: ["up-b1"] };
  assert.equal(areIndependent(a, rec(peer)), true);
  assert.equal(areIndependent(a, rec({ ...peer, controlPlane: undefined })), false); // missing control-plane evidence = unknown
  assert.equal(areIndependent(a, rec({ ...peer, controlPlane: "cp-a" })), false); // shared control plane
  assert.equal(areIndependent(a, rec({ ...peer, upstreamDependencies: undefined })), false); // missing upstream evidence = unknown
  assert.equal(areIndependent(a, rec({ ...peer, upstreamDependencies: "up-b1" })), false); // malformed (non-array)
  assert.equal(areIndependent(a, rec({ ...peer, upstreamDependencies: ["up-b1", "up-shared-base"] })), false); // one shared upstream dependency defeats independence
  assert.equal(areIndependent(a, rec({ ...peer, upstreamDependencies: [""] })), false); // empty identifier = no evidence
  assert.equal(areIndependent(a, rec({ ...peer, upstreamDependencies: [] })), true); // explicit empty is disjoint
  assert.equal(areIndependent(rec({ ...a, upstreamDependencies: [] }), rec({ ...peer, upstreamDependencies: [] })), true);
  // Whitespace-only / whitespace-padded evidence is unknown or shared, never independent.
  assert.equal(areIndependent(a, rec({ ...peer, account: "  " })), false);
  assert.equal(areIndependent(a, rec({ ...peer, account: " acc-a " })), false);
  assert.equal(areIndependent(a, rec({ ...peer, id: " " })), false);
});

// ---------- scheduler (WS-05) ----------
function cap(over = {}) {
  return {
    id: "n1", freeClass: "A", healthy: true, persistentDisk: true,
    supportsDaemon: true, sleepPolicy: "none", quotaState: "NORMAL",
    archOk: true, daemonCapable: true, ...over,
  };
}

test("scheduler selects only daemon-capable persistent nodes for server", () => {
  const r = evaluatePlacement({ kind: "server" }, [
    cap(),
    cap({ id: "n2", sleepPolicy: "spin-down" }),
    cap({ id: "n3", persistentDisk: false }),
    cap({ id: "n4", quotaState: "EXHAUSTED" }),
    cap({ id: "n5", freeClass: "G" }),
    cap({ id: "n6", supportsDaemon: false }),
  ]);
  assert.deepEqual(r.selected, ["n1"]);
  assert.equal(r.degraded, false);
  const byId = Object.fromEntries(r.rejections.map((x) => [x.id, x.reasons]));
  assert.ok(byId.n2.some((s) => s.includes("sleep")));
  assert.ok(byId.n3.some((s) => s.includes("persistent")));
  assert.ok(byId.n4.some((s) => s.includes("EXHAUSTED")));
  assert.ok(byId.n5.some((s) => s.includes("forbidden")));
  assert.ok(byId.n6.some((s) => s.includes("daemon")));
});

test("scheduler degrades closed when nothing qualifies", () => {
  const r = evaluatePlacement({ kind: "worker" }, [cap({ id: "n1", quotaState: "UNAVAILABLE" })]);
  assert.deepEqual(r.selected, []);
  assert.equal(r.degraded, true);
  // Malformed inputs fail closed: id-less records are never selected (no
  // undefined-id placements), and a non-array provider list reads as none.
  const noId = evaluatePlacement({ kind: "worker" }, [cap({ id: undefined }), cap({ id: "" })]);
  assert.deepEqual(noId.selected, []);
  assert.equal(noId.degraded, true);
  assert.ok(noId.rejections.every((x) => x.reasons.includes("provider id missing")));
  assert.deepEqual(evaluatePlacement({ kind: "worker" }, "not-an-array").selected, []);
  assert.equal(evaluatePlacement({ kind: "worker" }, null).degraded, true);
});

test("migration: server never scheduler-migrated; no checkpoint => pause", () => {
  assert.equal(migrationPlan({ kind: "server" }, { selected: ["n1"] }).action, "PAUSE_AND_ALERT");
  assert.equal(migrationPlan({ kind: "worker" }, { selected: ["n1"] }).action, "PAUSE");
  assert.equal(migrationPlan({ kind: "worker", checkpointRef: "cp1" }, { selected: ["n1"] }).action, "REASSIGN");
  assert.equal(migrationPlan({ kind: "worker", checkpointRef: "cp1" }, { selected: [] }).action, "PAUSE");
  // Malformed workload/placement never throws and never REASSIGNs.
  assert.equal(migrationPlan(null, { selected: ["n1"] }).action, "PAUSE");
  assert.equal(migrationPlan({ kind: "bogus", checkpointRef: "cp1" }, { selected: ["n1"] }).action, "PAUSE");
  assert.equal(migrationPlan({ kind: "worker", checkpointRef: "cp1" }, null).action, "PAUSE");
  assert.equal(migrationPlan({ kind: "worker", checkpointRef: "cp1" }, { selected: "n1" }).action, "PAUSE");
});

// ---------- fencing (WS-07) ----------
test("promotion denied without demonstrable inability (D1 token insufficient)", () => {
  const bare = evaluatePromotion({ epochIncremented: true, ingressRevoked: true, snapshotVerified: true });
  assert.equal(bare.allowed, false);
  assert.equal(bare.action, "FAIL_CLOSED_NO_PROMOTE");
});

test("promotion allowed only with full layered proof", () => {
  const ok = evaluatePromotion({ leaseExpiredOrRevoked: true, guardProof: true, ingressRevoked: true, epochIncremented: true, snapshotVerified: true });
  assert.equal(ok.allowed, true);
  const host = evaluatePromotion({ leaseExpiredOrRevoked: true, hostProof: true, ingressRevoked: true, epochIncremented: true, snapshotVerified: true });
  assert.equal(host.allowed, true);
  const noSnap = evaluatePromotion({ leaseExpiredOrRevoked: true, guardProof: true, ingressRevoked: true, epochIncremented: true });
  assert.equal(noSnap.allowed, false);
});

test("promotion freshness: stale/future/missing proof timestamps fail closed when freshness requested (§7 B3)", () => {
  const NOW = 1_700_001_000_000;
  const fresh = {
    leaseExpiredOrRevoked: true, leaseExpiredOrRevokedAt: NOW - 1_500,
    guardProof: true, guardProofAt: NOW - 1_000,
    ingressRevoked: true, ingressRevokedAt: NOW - 500,
    epochIncremented: true, epochIncrementedAt: NOW,
    snapshotVerified: true, snapshotVerifiedAt: NOW - 2_000,
  };
  const opts = { now: NOW, maxProofAgeMs: 60_000 };
  assert.equal(evaluatePromotion(fresh, opts).allowed, true);
  // Stale lease-expiry evidence must also block promotion.
  assert.equal(evaluatePromotion({ ...fresh, leaseExpiredOrRevokedAt: NOW - 120_000 }, opts).allowed, false);
  // Stale guard attestation replayed into a later decision: denied.
  assert.equal(evaluatePromotion({ ...fresh, guardProofAt: NOW - 120_000 }, opts).allowed, false);
  // Any single stale relied-upon proof blocks promotion.
  assert.equal(evaluatePromotion({ ...fresh, snapshotVerifiedAt: NOW - 61_000 }, opts).allowed, false);
  // Future-dated proofs are not fresh.
  assert.equal(evaluatePromotion({ ...fresh, epochIncrementedAt: NOW + 1 }, opts).allowed, false);
  // Freshness requested but timestamps absent: denied.
  const noTs = { leaseExpiredOrRevoked: true, guardProof: true, ingressRevoked: true, epochIncremented: true, snapshotVerified: true };
  assert.equal(evaluatePromotion(noTs, opts).allowed, false);
  // Timestamps present but window/options malformed: denied.
  assert.equal(evaluatePromotion(fresh, { now: NOW }).allowed, false);
  assert.equal(evaluatePromotion(fresh, { maxProofAgeMs: 60_000 }).allowed, false);
  assert.equal(evaluatePromotion({ ...fresh, guardProofAt: "now" }, opts).allowed, false);
  // hostProof path: fresh host proof satisfies inability even if guard stale.
  assert.equal(evaluatePromotion({ ...fresh, hostProof: true, hostProofAt: NOW - 10, guardProofAt: NOW - 999_999 }, opts).allowed, true);
});

test("promotion: truthy non-boolean proofs and malformed input fail closed (fencing hardening)", () => {
  // Truthy strings/numbers/objects are assertions, not proofs — must not promote.
  const fuzzy = evaluatePromotion({ leaseExpiredOrRevoked: 1, guardProof: "yes", ingressRevoked: 1, epochIncremented: "done", snapshotVerified: {} });
  assert.equal(fuzzy.allowed, false);
  assert.equal(fuzzy.action, "FAIL_CLOSED_NO_PROMOTE");
  assert.equal(fuzzy.missing.length, 5);
  // Each missing layer blocks independently.
  const noLease = evaluatePromotion({ guardProof: true, ingressRevoked: true, epochIncremented: true, snapshotVerified: true });
  assert.equal(noLease.allowed, false);
  assert.ok(noLease.missing.some((m) => m.includes("lease")));
  const noEpoch = evaluatePromotion({ leaseExpiredOrRevoked: true, guardProof: true, ingressRevoked: true, snapshotVerified: true });
  assert.equal(noEpoch.allowed, false);
  assert.ok(noEpoch.missing.some((m) => m.includes("epoch")));
  const noIngress = evaluatePromotion({ leaseExpiredOrRevoked: true, guardProof: true, epochIncremented: true, snapshotVerified: true });
  assert.equal(noIngress.allowed, false);
  assert.ok(noIngress.missing.some((m) => m.includes("ingress")));
  // Malformed/absent input fails closed instead of throwing.
  for (const bad of [null, undefined, "promote", 42]) {
    const r = evaluatePromotion(bad);
    assert.equal(r.allowed, false);
    assert.equal(r.action, "FAIL_CLOSED_NO_PROMOTE");
  }
});

// ---------- ledger (WS-06) ----------
function freshLedger() {
  const l = new Ledger(":memory:");
  l.enrollWorker({ workerId: "w-primary", providerId: "node-a", kind: "primary", arch: "arm64", now: T });
  l.enrollWorker({ workerId: "w-standby", providerId: "node-b", kind: "standby", arch: "x64", now: T });
  l.enrollWorker({ workerId: "w-bad", providerId: "node-c", kind: "worker", arch: "x64", now: T });
  return l;
}
function mkTask(l, over = {}) {
  return l.createTask({
    taskId: "t1", idempotencyKey: "k1", repoOwner: "o", repoName: "r",
    branch: "main", baseCommit: "abc123", operation: "edit_file", ...over,
  }, T);
}

test("task creation is idempotent by key", () => {
  const l = freshLedger();
  const a = mkTask(l);
  const b = mkTask(l, { taskId: "t-other" });
  assert.equal(a.taskId, "t1");
  assert.equal(b.taskId, "t1"); // same key -> existing row
  l.close();
});

test("non-sensitive op flows CREATED->SCHEDULED; atomic claim admits exactly one worker", () => {
  const l = freshLedger();
  mkTask(l);
  const v = l.validateAndAuthorize("t1", T);
  assert.equal(v.state, "SCHEDULED");
  assert.equal(v.sensitive, false);
  const c1 = l.acquireLease("t1", "w-primary", "lease-1", 60_000, T);
  const c2 = l.acquireLease("t1", "w-standby", "lease-2", 60_000, T);
  assert.equal(c1.ok, true);
  assert.equal(c2.ok, false);
  assert.equal(l.getTask("t1").worker_id, "w-primary");
  l.close();
});

test("sensitive op (push) requires approval before scheduling", () => {
  const l = freshLedger();
  mkTask(l, { operation: "push" });
  const v = l.validateAndAuthorize("t1", T);
  assert.equal(v.state, "PENDING_APPROVAL");
  assert.equal(v.sensitive, true);
  const claim = l.acquireLease("t1", "w-primary", "L", 60_000, T);
  assert.equal(claim.ok, false); // cannot claim while pending approval
  l.requestApproval("t1", "appr-1", "coordinator", T);
  const d = l.decideApproval("appr-1", "approved", "user", T + 1);
  assert.equal(d.ok, true);
  assert.equal(l.getTask("t1").state, "SCHEDULED");
  // one-time consumption: second decision rejected
  assert.equal(l.decideApproval("appr-1", "rejected", "user", T + 2).ok, false);
  l.close();
});

test("rejected approval cancels the task", () => {
  const l = freshLedger();
  mkTask(l, { operation: "merge" });
  l.validateAndAuthorize("t1", T);
  l.requestApproval("t1", "appr-9", "user", T);
  l.decideApproval("appr-9", "rejected", "user", T + 1);
  assert.equal(l.getTask("t1").state, "CANCELLED");
  l.close();
});

test("stale-epoch worker writes are fenced after promotion", () => {
  const l = freshLedger();
  mkTask(l);
  l.validateAndAuthorize("t1", T);
  assert.equal(l.acquireLease("t1", "w-primary", "lease-old", 60_000, T).ok, true);
  // standby promoted: epoch 0 -> 1 (ledger side; host proof assessed separately)
  const inc = l.incrementEpoch(0, "w-standby", T + 300_000, T + 1);
  assert.equal(inc.ok, true);
  // stale writer (epoch 0 tasks row) cannot renew/checkpoint/complete
  assert.equal(l.renewLease("t1", "lease-old", "w-primary", 60_000, T + 2).ok, false);
  assert.equal(l.checkpoint("t1", "lease-old", "w-primary", "cp-stale", T + 3).ok, false);
  assert.equal(l.complete("t1", "lease-old", "w-primary", "res", T + 4).ok, false);
  // CAS: wrong expected epoch cannot increment
  assert.equal(l.incrementEpoch(0, "w-primary", T + 300_000, T + 5).ok, false);
  assert.ok(l.auditEvents("fencing.reject").length >= 2);
  l.close();
});

test("expired leases are swept to SCHEDULED, then DEAD_LETTER at max attempts", () => {
  const l = freshLedger();
  mkTask(l);
  l.validateAndAuthorize("t1", T);
  assert.equal(l.acquireLease("t1", "w-primary", "L1", 1_000, T).ok, true);
  assert.equal(l.expireLeases(T + 2_000).changes, 1);
  assert.equal(l.getTask("t1").state, "SCHEDULED");
  assert.equal(l.acquireLease("t1", "w-primary", "L2", 1_000, T + 3_000).ok, true);
  assert.equal(l.expireLeases(T + 5_000).changes, 1);
  assert.equal(l.acquireLease("t1", "w-primary", "L3", 1_000, T + 6_000).ok, true);
  assert.equal(l.expireLeases(T + 8_000).changes, 1);
  assert.equal(l.getTask("t1").state, "DEAD_LETTER"); // attempt_count == max_attempts (3)
  l.close();
});

test("happy path: claim -> start -> checkpoint -> complete", () => {
  const l = freshLedger();
  mkTask(l);
  l.validateAndAuthorize("t1", T);
  l.acquireLease("t1", "w-primary", "L", 60_000, T);
  assert.equal(l.startRunning("t1", "L", "w-primary", T + 1).ok, true);
  assert.equal(l.checkpoint("t1", "L", "w-primary", "cp://1", T + 2).ok, true);
  assert.equal(l.complete("t1", "L", "w-primary", "res://1", T + 3).ok, true);
  assert.equal(l.getTask("t1").state, "SUCCEEDED");
  assert.equal(l.getTask("t1").checkpoint_ref, "cp://1");
  l.close();
});

test("revoked worker cannot claim leases", () => {
  const l = freshLedger();
  mkTask(l);
  l.validateAndAuthorize("t1", T);
  assert.equal(l.revokeWorker("w-bad", T + 1).ok, true);
  assert.equal(l.auditEvents("worker.revoke").length, 1); // revocation is audited with the CAS
  assert.equal(l.acquireLease("t1", "w-bad", "L", 60_000, T + 2).ok, false);
  l.close();
});

test("identical-timestamp replays never duplicate success audits (parity anchor)", () => {
  const l = freshLedger();
  mkTask(l);
  assert.equal(l.validateAndAuthorize("t1", T).ok, true);
  assert.equal(l.validateAndAuthorize("t1", T).ok, false); // same `now` replay transitions 0 rows
  assert.equal(l.auditEvents("task.authorized").length, 1);
  assert.equal(l.cancel("t1", T + 5).ok, true);
  assert.equal(l.cancel("t1", T + 5).ok, false);
  assert.equal(l.auditEvents("task.cancel").length, 1);
  assert.equal(l.incrementEpoch(0, "w-primary", T + 300_000, T + 6).ok, true);
  assert.equal(l.incrementEpoch(0, "w-primary", T + 300_000, T + 6).ok, false);
  assert.equal(l.auditEvents("fencing.increment").length, 1);
  l.close();
});

test("acquireLease: missing worker cannot claim (nullable-subquery fail-open regression)", () => {
  const l = freshLedger();
  mkTask(l);
  l.validateAndAuthorize("t1", T);
  // "w-ghost" was never enrolled. The old subquery
  // "(SELECT revoked_at FROM workers WHERE worker_id=?) IS NULL" evaluated
  // NULL → TRUE for a nonexistent worker, allowing ANY id to claim.
  assert.equal(l.acquireLease("t1", "w-ghost", "L-ghost", 60_000, T + 2).ok, false);
  assert.equal(l.getTask("t1").state, "SCHEDULED");
  assert.equal(l.getTask("t1").lease_id, null);
  // Status of the real worker still works.
  assert.equal(l.acquireLease("t1", "w-primary", "L-ok", 60_000, T + 3).ok, true);
  l.close();
});

test("lease-expiry: expired lease cannot checkpoint, complete, or startRunning (sweep not run)", () => {
  const l = freshLedger();
  mkTask(l);
  l.validateAndAuthorize("t1", T);
  assert.equal(l.acquireLease("t1", "w-primary", "L1", 1_000, T).ok, true);
  const expired = T + 2_000; // lease_expires_at = T+1000, now strictly past
  // Expired (1ms past) lease must not mutate even without expireLeases().
  assert.equal(l.checkpoint("t1", "L1", "w-primary", "cp://late", expired).ok, false);
  assert.equal(l.complete("t1", "L1", "w-primary", "res://late", expired).ok, false);
  if (typeof l.startRunning === "function") {
    // If startRunning exists and guards expiry, it must also refuse.
    // (If it currently lacks the guard, the assertion documents the bug and
    // the fix below enforces expiry in #fencedWrite / startRunning.)
    assert.equal(l.startRunning("t1", "L1", "w-primary", expired).ok, false);
  }
  assert.equal(l.getTask("t1").state, "LEASED");
  l.close();
});

test("adapter contract: undeclared capability fails closed, declared delegates", async () => {
  const a = createAdapter({
    id: "a-test", providerId: "p-test",
    capabilities: { health: true, quota: true, deploy: false },
    impl: { health: async () => ({ status: "ok" }), quota: async () => ({ state: "NORMAL" }), deploy: async () => "must-not-run" },
  });
  assert.deepEqual(await a.health(), { status: "ok" });
  await assert.rejects(() => a.deploy({}), UnsupportedCapability);
  await assert.rejects(() => a.provision({}), UnsupportedCapability);
  assert.equal(adapterEligibleForScheduling(a), true);
  const bare = createAdapter({ id: "a-bare", providerId: "p2", capabilities: { health: true }, impl: { health: async () => ({}) } });
  assert.equal(adapterEligibleForScheduling(bare), false);
  assert.throws(() => createAdapter({ id: "x", providerId: "p", capabilities: { teleport: true } }), TypeError);

  // Impl error text is redacted at the contract boundary while the typed
  // error identity (instanceof / kind / status) and cause chain survive.
  class TypedAdapterError extends Error {
    constructor(message) {
      super(message);
      this.name = "TypedAdapterError";
      this.kind = "AUTH";
      this.status = 401;
      this.cause = new Error("cause token=fakeCauseSecret7");
    }
  }
  const leaky = createAdapter({
    id: "leaky", providerId: "p3",
    capabilities: { health: true },
    impl: { health: async () => { throw new TypedAdapterError("Bearer fakeImplSecret7 rejected"); } },
  });
  await assert.rejects(
    () => leaky.health(),
    (e) => e instanceof TypedAdapterError
      && e.kind === "AUTH" && e.status === 401
      && !e.message.includes("fakeImplSecret7")
      && !String(e.cause?.message ?? "").includes("fakeCauseSecret7")
      && !String(e.stack ?? "").includes("fakeImplSecret7"),
  );
});

test("quota records persist; audit trail is append-only in practice", () => {
  const l = freshLedger();
  mkTask(l);
  l.recordQuota("prov-a", "cpu-hours", 42, 100, T);
  const row = l.db.prepare("SELECT used, limit_value FROM quota_records WHERE provider_id='prov-a'").get();
  assert.equal(row.used, 42);
  assert.equal(row.limit_value, 100);
  assert.ok(l.auditEvents("task.create").length >= 1);
  l.close();
});

test("lease renewal after expiry is rejected (prompt §7 B3); boundary inclusive", () => {
  const l = freshLedger();
  mkTask(l);
  l.validateAndAuthorize("t1", T);
  assert.equal(l.acquireLease("t1", "w-primary", "lease-x", 1_000, T).ok, true);
  // Boundary: lease_expires_at (T+1000) >= now (T+1000) — still renewable.
  assert.equal(l.renewLease("t1", "lease-x", "w-primary", 1_000, T + 1_000).ok, true);
  // New expiry is T+2000; renewal at T+2001 must fail closed (no resurrection).
  assert.equal(l.renewLease("t1", "lease-x", "w-primary", 1_000, T + 2_001).ok, false);
  l.close();
});

test("acquireLease: recorded CRITICAL/EXHAUSTED quota for worker provider refuses lease (§7 B5 backstop)", () => {
  const l = freshLedger();
  mkTask(l);
  l.validateAndAuthorize("t1", T);
  l.recordQuota("node-a", "cpu-hours", 50, 100, T); // NORMAL for w-primary's provider
  assert.equal(l.acquireLease("t1", "w-primary", "lease-q1", 60_000, T).ok, true);
  l.close();

  const l2 = freshLedger();
  mkTask(l2);
  l2.validateAndAuthorize("t1", T);
  l2.recordQuota("node-a", "cpu-hours", 90, 100, T); // CRITICAL (>=85%)
  assert.equal(l2.acquireLease("t1", "w-primary", "lease-q2", 60_000, T).ok, false);
  assert.equal(l2.getTask("t1").state, "SCHEDULED"); // untouched, claimable once quota recovers
  l2.recordQuota("node-a", "cpu-hours", 100, 100, T); // EXHAUSTED
  assert.equal(l2.acquireLease("t1", "w-primary", "lease-q3", 60_000, T).ok, false);
  l2.recordQuota("node-a", "cpu-hours", 10, 100, T); // recovered
  assert.equal(l2.acquireLease("t1", "w-primary", "lease-q4", 60_000, T).ok, true);
  l2.close();
});

test("scheduler: least-loaded eligible provider first (fair scheduling, §7 B5)", () => {
  const r = evaluatePlacement({ kind: "worker" }, [
    cap({ id: "busy", activeTasks: 9 }),
    cap({ id: "idle", activeTasks: 0 }),
    cap({ id: "unmeasured" }),
    cap({ id: "near-cap", activeTasks: 3 }),
    cap({ id: "exhausted", activeTasks: 0, quotaState: "EXHAUSTED" }),
  ]);
  assert.deepEqual(r.selected.slice(0, 3), ["idle", "near-cap", "busy"]);
  assert.equal(r.selected.at(-1), "unmeasured"); // unmeasured load never ahead of measured
  assert.ok(r.rejections.some((x) => x.id === "exhausted" && x.reasons.includes("quota:EXHAUSTED")));
});

test("scheduler: unknown free class, malformed provider records, and negative load fail closed", () => {
  const r = evaluatePlacement({ kind: "worker" }, [
    cap({ id: "ok", activeTasks: 5 }),
    cap({ id: "mystery-class", freeClass: "Z" }),
    cap({ id: "no-class", freeClass: undefined }),
    cap({ id: "negative-load", activeTasks: -7 }),
    null,
  ]);
  assert.ok(r.rejections.some((x) => x.id === "mystery-class" && x.reasons.includes("cost-policy: unknown free class")));
  assert.ok(r.rejections.some((x) => x.id === "no-class" && x.reasons.includes("cost-policy: unknown free class")));
  assert.ok(r.rejections.some((x) => x.id === null && x.reasons.includes("provider record missing")));
  // Negative load is unmeasured garbage, never "least loaded": measured "ok" first.
  assert.deepEqual(r.selected, ["ok", "negative-load"]);
});

test("scheduler: declared workloadClasses gate placement when present (absent field keeps measured-flag behavior)", () => {
  const r = evaluatePlacement({ kind: "worker" }, [
    cap({ id: "worker-ok", workloadClasses: ["worker", "ci"] }),
    cap({ id: "backup-only", workloadClasses: ["backup"] }),
    cap({ id: "malformed", workloadClasses: "worker" }),
    cap({ id: "empty", workloadClasses: [] }),
    cap({ id: "measured-only" }),
  ]);
  assert.ok(r.selected.includes("worker-ok"));
  assert.ok(r.selected.includes("measured-only"));
  assert.ok(r.rejections.some((x) => x.id === "backup-only" && x.reasons.includes("capability: workload class worker not supported")));
  assert.ok(r.rejections.some((x) => x.id === "malformed" && x.reasons.includes("capability: malformed workloadClasses")));
  assert.ok(r.rejections.some((x) => x.id === "empty" && x.reasons.includes("capability: malformed workloadClasses")));
});

test("circuit breaker: consecutive failures open, success resets, cooldown half-opens, failed trial re-opens (§6)", () => {
  const f = (at) => ({ at, ok: false });
  const s = (at) => ({ at, ok: true });
  const COOL = 15 * 60 * 1000;
  assert.deepEqual(
    (({ state, consecutiveFailures, retryAfterAt }) => ({ state, consecutiveFailures, retryAfterAt }))(evaluateCircuitBreaker([], { now: T })),
    { state: "CLOSED", consecutiveFailures: 0, retryAfterAt: null },
  );
  assert.equal(evaluateCircuitBreaker([f(T), f(T + 1)], { now: T + 2 }).state, "CLOSED"); // below threshold
  const opened = evaluateCircuitBreaker([f(T), f(T + 1), f(T + 2)], { now: T + 2 });
  assert.equal(opened.state, "OPEN");
  assert.equal(opened.consecutiveFailures, 3);
  assert.equal(opened.retryAfterAt, T + 2 + COOL);
  // Cooldown elapsed -> HALF_OPEN (trial-eligible, still not silently admitted).
  assert.equal(evaluateCircuitBreaker([f(T), f(T + 1), f(T + 2)], { now: T + 2 + COOL }).state, "HALF_OPEN");
  assert.equal(evaluateCircuitBreaker([f(T), f(T + 1), f(T + 2)], { now: T + 2 + COOL - 1 }).state, "OPEN");
  // Success resets the consecutive count at any point.
  assert.equal(evaluateCircuitBreaker([f(T), f(T + 1), s(T + 2), f(T + 3), f(T + 4)], { now: T + 5 }).state, "CLOSED");
  assert.equal(evaluateCircuitBreaker([f(T), f(T + 1), f(T + 2), s(T + 3)], { now: T + 4 }).state, "CLOSED");
  // Unsorted event input evaluates chronologically.
  assert.equal(evaluateCircuitBreaker([f(T + 2), f(T), f(T + 1)], { now: T + 3 }).state, "OPEN");
  // Failed trial after cooldown: new failure re-opens with a fresh cooldown.
  const trial = evaluateCircuitBreaker([f(T), f(T + 1), f(T + 2), f(T + 2 + COOL + 5)], { now: T + 2 + COOL + 5, cooldownMs: COOL });
  assert.equal(trial.state, "OPEN");
  assert.equal(trial.retryAfterAt, T + 2 + COOL + 5 + COOL);
  // Custom threshold/cooldown boundaries (inclusive half-open instant).
  assert.equal(evaluateCircuitBreaker([f(T), f(T + 10)], { now: T + 1009, failureThreshold: 2, cooldownMs: 1000 }).state, "OPEN");
  assert.equal(evaluateCircuitBreaker([f(T), f(T + 10)], { now: T + 1010, failureThreshold: 2, cooldownMs: 1000 }).state, "HALF_OPEN");
  // Fail closed on malformed evidence/config/clock.
  assert.equal(evaluateCircuitBreaker([{ at: Number.NaN, ok: false }], { now: T }).state, "OPEN");
  assert.equal(evaluateCircuitBreaker("nope", { now: T }).state, "OPEN");
  assert.equal(evaluateCircuitBreaker([f(T)], { now: Number.NaN }).state, "OPEN");
  assert.equal(evaluateCircuitBreaker([f(T)], { now: T, failureThreshold: 0 }).state, "OPEN");
  // Non-boolean outcome is a failure (unknown outcome never counts as success).
  assert.equal(evaluateCircuitBreaker([{ at: T }, { at: T + 1 }, { at: T + 2 }], { now: T + 3 }).state, "OPEN");
});

test("scheduler: circuit state gates placement — open/half-open/malformed rejected, closed admitted (§6)", () => {
  const r = evaluatePlacement({ kind: "worker" }, [
    cap({ id: "closed", circuitState: "CLOSED", activeTasks: 0 }),
    cap({ id: "open", circuitState: "OPEN" }),
    cap({ id: "half", circuitState: "HALF_OPEN" }),
    cap({ id: "bogus", circuitState: "WRECKED" }),
    cap({ id: "unevaluated", activeTasks: 1 }),
  ]);
  assert.ok(r.selected.includes("closed"));
  assert.ok(r.selected.includes("unevaluated")); // absent field: no rejection (live wiring must supply it)
  assert.ok(r.rejections.some((x) => x.id === "open" && x.reasons.includes("circuit-open")));
  assert.ok(r.rejections.some((x) => x.id === "half" && x.reasons.includes("circuit-half-open")));
  assert.ok(r.rejections.some((x) => x.id === "bogus" && x.reasons.includes("circuit-unknown")));
});
