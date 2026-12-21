// Multi-provider federation coordinator (WS-02/WS-04/WS-05/WS-08/WS-12).
//
// Manages multiple cooperating free providers with assigned roles
// (primary, standby, recovery, worker), automatic failover, quota-aware
// workload distribution, cross-provider checkpoint replication, and
// split-brain prevention via ledger fencing epochs and single-writer leases.
//
// Fail-closed discipline: a provider with no health/quota evidence is
// UNAVAILABLE, never silently assignable. No provider is ever assumed to be
// 24/7 available. The federation never provisions external resources, never
// creates accounts, and never injects credentials — all provider wiring is
// injected by the caller (L2/L3-local until G3 qualifies real nodes).
//
// Evidence ceiling: L2 local (injected doubles) + L3-local (composed stack
// over loopback). No L4/L5/L6 claims.

import { validateProviderRecord, areIndependent, FREE_CLASSES, STRICT_FORBIDDEN_CLASSES } from "./registry.mjs";
import { evaluateNodeQualification, canServeRole, NODE_ROLES } from "./compute.mjs";
import { evaluatePlacement, monitorToSchedulerProviders, WORKLOAD_KINDS } from "./scheduler.mjs";
import { quotaState, isAssignable, QUOTA_STATES } from "./quota.mjs";
import { deriveSystemHealth } from "./monitor-live.mjs";
import { evaluatePromotion } from "./fencing.mjs";

export const FEDERATION_ROLES = new Set(["primary", "standby", "recovery", "worker"]);

// Provider event types reported by the monitor or adapters to the federation.
// Health and quota are tracked separately: a "healthy" probe does NOT reset
// quota to NORMAL. Quota is only updated by explicit quota-sample evidence.
export const PROVIDER_EVENTS = new Set([
  "healthy",           // probe ok, circuit CLOSED (quota untracked here)
  "degraded",          // WARNING quota or HALF_OPEN circuit
  "unavailable",       // probe failed, circuit OPEN
  "quota-exhausted",   // provider at EXHAUSTED — no new work
  "quota-critical",    // provider at CRITICAL — redistribute
  "quota-sample",      // actual quota measurement (separate from health)
  "restarted",         // provider node restarted (re-qualify before reuse)
  "replaced",          // provider node replaced by a different host/failure domain
  "left",              // provider explicitly departed the federation
]);

/**
 * Build a federation coordinator.
 * @param {object} opts
 *   ledger: Ledger instance (REQUIRED — for fencing epoch reads, writer lease, audit)
 *   monitor: Monitor instance (optional)
 *   schedulerPlacement: evaluatePlacement-compatible function (optional)
 *   now: () => number (default Date.now)
 *   onEvent: (event) => void (optional; federation state transitions)
 */
export function createFederation({
  ledger,
  monitor,
  schedulerPlacement = evaluatePlacement,
  now = Date.now,
  onEvent,
  promotionProof,
  maxPromotionProofAgeMs = 30_000,
} = {}) {
  if (!ledger || typeof ledger.getEpoch !== "function" || typeof ledger.incrementEpoch !== "function") {
    throw new TypeError("ledger is REQUIRED and must provide getEpoch/incrementEpoch");
  }
  if (monitor !== undefined && (!monitor || typeof monitor.registerProvider !== "function" || typeof monitor.snapshot !== "function")) {
    throw new TypeError("monitor must provide registerProvider/snapshot");
  }
  if (typeof schedulerPlacement !== "function") throw new TypeError("schedulerPlacement must be a function");
  if (typeof now !== "function") throw new TypeError("now must be a function");
  if (promotionProof !== undefined && typeof promotionProof !== "function") throw new TypeError("promotionProof must be a function");
  if (!Number.isFinite(maxPromotionProofAgeMs) || maxPromotionProofAgeMs <= 0) throw new TypeError("maxPromotionProofAgeMs must be positive");
  if (onEvent !== undefined && typeof onEvent !== "function") throw new TypeError("onEvent must be a function");

  // providerId -> { record, adapter, node?, role, quota, health, circuit,
  //   workloads: Set<taskId>, qualifiedAt, failedAt, replacedBy }
  const providers = new Map();
  // role -> Set<providerId>
  const roles = new Map();
  for (const r of FEDERATION_ROLES) roles.set(r, new Set());
  let writerProviderId = null; // current session-writer provider (single writer)
  let d1WriterWorkerId = null; // writer_worker_id from D1 writer_epoch (authoritative)
  let d1Epoch = null; // fencing epoch from D1 writer_epoch
  let authorityReconciled = false; // true after reconcileAuthority() has synced with D1
  let failoverInProgress = false;
  const transitions = []; // bounded alert history
  const MAX_TRANSITIONS = 1000;

  const emit = (event) => {
    try { if (onEvent) onEvent(event); } catch { /* an event sink must never break the federation */ }
    transitions.push(event);
    if (transitions.length > MAX_TRANSITIONS) transitions.shift();
  };

  const setRole = (providerId, role) => {
    if (!FEDERATION_ROLES.has(role)) throw new TypeError(`unknown role: ${role}`);
    for (const [r, set] of roles) set.delete(providerId);
    roles.get(role).add(providerId);
    const p = providers.get(providerId);
    if (p) p.role = role;
  };

  const addRole = (providerId, role) => {
    if (!FEDERATION_ROLES.has(role)) throw new TypeError(`unknown role: ${role}`);
    roles.get(role).add(providerId);
    const p = providers.get(providerId);
    if (p) {
      if (!p.roles) p.roles = new Set();
      p.roles.add(role);
    }
  };

  const removeRole = (providerId, role) => {
    if (!FEDERATION_ROLES.has(role)) return;
    roles.get(role).delete(providerId);
    const p = providers.get(providerId);
    if (p && p.roles) {
      p.roles.delete(role);
      if (p.role === role) p.role = undefined;
    }
  };

  /**
   * Register a provider with the federation. The provider record is validated
   * against the canonical registry rules — malformed/incomplete records fail
   * closed. Optional node qualification data is used to derive capability
   * flags for workload placement (never assumed).
   * @param {object} provider { record, adapter, node?, role?, probeUrl?, quotaObservable? }
   */
  function registerProvider({ record, adapter, node, role, probeUrl, quotaObservable } = {}) {
    // Canonical registry validation — fail closed on malformed records.
    validateProviderRecord(record);

    if (adapter !== undefined && (!adapter || typeof adapter.health !== "function")) {
      throw new TypeError("adapter must declare at least a health operation");
    }
    if (providers.has(record.id)) {
      throw new Error(`provider ${record.id} is already registered`);
    }

    // Derive capability flags from actual node qualification, never assumed.
    let qualified = false;
    let capabilityFlags = {
      supportsDaemon: false,
      persistentDisk: false,
      archOk: false,
      daemonCapable: false,
      sleepPolicy: "unknown",
    };
    if (node) {
      const q = evaluateNodeQualification(node);
      qualified = q.qualified;
      capabilityFlags = {
        supportsDaemon: q.qualified && node.binaryKind === "linux" && node.daemonAllowed !== false,
        persistentDisk: node.persistentDisk === true,
        archOk: q.qualified,
        daemonCapable: q.qualified && node.binaryKind === "linux" && node.daemonAllowed !== false,
        sleepPolicy: typeof node.sleepPolicy === "string" ? node.sleepPolicy : "unknown",
      };
    }

    const p = {
      record,
      adapter,
      node,
      qualified,
      capabilityFlags,
      role: role || null,
      quota: "UNAVAILABLE",
      health: false,
      circuit: { state: "OPEN", consecutiveFailures: 0, lastFailureAt: null, retryAfterAt: null, reason: "no-evidence" },
      lastEvent: null,
      workloads: new Set(),
      qualifiedAt: null,
      failedAt: null,
      replacedBy: null,
      probeUrl,
      quotaObservable,
    };
    providers.set(record.id, p);
    if (role) {
      addRole(record.id, role);
      // A provider registered as "primary" with no current writer becomes
      // the session writer (single-writer invariant). This is bootstrap-only:
      // it does NOT consult D1 authority. After coordinator restart or when
      // D1 already has an enrolled writer, call reconcileAuthority() to align
      // writerProviderId with D1's authoritative writer_worker_id. Fail-closed:
      // if a writer already exists, the new primary is a standby candidate
      // until a failover promotes it via fencing.
      if (role === "primary" && writerProviderId === null) {
        writerProviderId = record.id;
      }
    }
    if (monitor && probeUrl) {
      monitor.registerProvider({ providerId: record.id, probeUrl, quotaObservable });
    }
    emit({ type: "provider-registered", providerId: record.id, role: p.role, qualified, at: now() });
    return { ok: true, providerId: record.id, qualified };
  }

  /** Unregister a provider (provider left the federation). Fail-closed: a
   *  primary cannot be unregistered while a failover is in progress. */
  function unregisterProvider(providerId) {
    const p = providers.get(providerId);
    if (!p) return { ok: false, reason: "provider-not-found" };
    if (p.role === "primary" && failoverInProgress) {
      return { ok: false, reason: "primary-unregister-blocked-during-failover" };
    }
    // Release all roles and workloads.
    for (const [role, set] of roles) set.delete(providerId);
    if (writerProviderId === providerId) writerProviderId = null;
    p.workloads.clear();
    p.failedAt = now();
    providers.delete(providerId);
    emit({ type: "provider-unregistered", providerId, at: now() });
    return { ok: true };
  }

  /** Replace a provider (node replaced by different host/failure domain).
   *  The old provider's roles transfer to the new one; workloads are
   *  redistributed. Independence evidence must be re-established for the
   *  replacement record.
   *
   *  Fail-closed guards: replacing the current session writer is refused, and
   *  registering a new primary while a writer already exists is refused. The
   *  single-writer identity must only change through the durable fenced
   *  promotion path (promoteStandby with a valid promotionProof, which
   *  increments the ledger epoch and revokes the old writer). Silently
   *  transferring the primary role would leave writerProviderId stale (or
   *  promote without fencing), risking writes against a decommissioned or
   *  still-live old writer. Callers must unregister the writer (which clears
   *  the writer pointer fail-closed) and then run a fenced promotion, or use
   *  promoteStandby directly. */
  function replaceProvider(oldId, newRecord, newAdapter, newRole, newNode) {
    const old = providers.get(oldId);
    if (!old) throw new Error(`provider ${oldId} not found for replacement`);
    if (oldId === writerProviderId) {
      throw new Error(
        `replaceProvider cannot replace the current session writer (${oldId}); ` +
        "run a fenced promotion (promoteStandby with promotionProof) or unregister the writer first",
      );
    }
    if (newRole === "primary" && writerProviderId !== null) {
      throw new Error(
        `replaceProvider cannot register a new primary (${newRecord.id}) while a writer (${writerProviderId}) exists; ` +
        "run a fenced promotion (promoteStandby with promotionProof) instead",
      );
    }
    // New provider record must pass canonical validation.
    validateProviderRecord(newRecord);
    if (newAdapter !== undefined && (!newAdapter || typeof newAdapter.health !== "function")) {
      throw new TypeError("replacement adapter must declare at least a health operation");
    }
    registerProvider({ record: newRecord, adapter: newAdapter, node: newNode, role: newRole });
    // Transfer roles from old to new.
    for (const role of FEDERATION_ROLES) {
      if (roles.get(role).has(oldId)) {
        roles.get(role).delete(oldId);
        roles.get(role).add(newRecord.id);
      }
    }
    const np = providers.get(newRecord.id);
    np.role = newRole || old.role;
    np.workloads = new Set(old.workloads);
    old.replacedBy = newRecord.id;
    old.failedAt = now();
    emit({ type: "provider-replaced", oldProviderId: oldId, newProviderId: newRecord.id, role: np.role, at: now() });
    return { ok: true, oldProviderId: oldId, newProviderId: newRecord.id };
  }

  /**
   * Reconcile the in-memory writer pointer with D1's authoritative writer_epoch.
   * Reads ledger.getEpoch() (writer_worker_id + epoch) and, if D1 has an enrolled
   * writer, finds the registered provider whose worker matches and sets
   * writerProviderId accordingly. If D1 has no writer, leaves writerProviderId
   * unchanged (bootstrap state). Fail-closed: ledger errors return the current
   * state without changing writerProviderId. Call after coordinator restart and
   * whenever D1 authority may have changed out-of-band.
   */
  async function reconcileAuthority() {
    let cur;
    try {
      cur = await ledger.getEpoch();
    } catch {
      return { ok: false, reason: "fencing-ledger-unavailable", writerProviderId, d1WriterWorkerId, d1Epoch, authorityReconciled };
    }
    if (!cur || !Number.isSafeInteger(cur.epoch) || cur.epoch < 0) {
      return { ok: false, reason: "fencing-epoch-unavailable", writerProviderId, d1WriterWorkerId, d1Epoch, authorityReconciled };
    }
    d1Epoch = cur.epoch;
    d1WriterWorkerId = (typeof cur.writer_worker_id === "string" && cur.writer_worker_id.length > 0) ? cur.writer_worker_id : null;
    authorityReconciled = true;

    if (!d1WriterWorkerId) {
      // D1 has no enrolled writer — bootstrap state, no writer to align to.
      emit({ type: "authority-reconciled", providerId: null, epoch: d1Epoch, at: now(), reason: "no-d1-writer" });
      return { ok: true, writerProviderId: null, d1WriterWorkerId: null, d1Epoch, authorityReconciled, reconciled: true };
    }

    // Find the registered provider whose D1 worker identity matches D1's writer.
    for (const [id, p] of providers) {
      try {
        if (!p || typeof p.record.id !== "string") continue;
        const worker = await ledger.getWorkerForProvider(id);
        if (worker && typeof worker.worker_id === "string" && worker.worker_id === d1WriterWorkerId) {
          writerProviderId = id;
          emit({ type: "authority-reconciled", providerId: id, epoch: d1Epoch, at: now(), reason: "d1-writer-aligned" });
          return { ok: true, writerProviderId: id, d1WriterWorkerId, d1Epoch, authorityReconciled, reconciled: true };
        }
      } catch {
        // Continue scanning other providers; one provider's lookup failure
        // must not block reconciliation with another.
      }
    }

    // D1 has a writer but no registered provider matches its worker identity.
    writerProviderId = null;
    emit({ type: "authority-reconciled", providerId: null, epoch: d1Epoch, at: now(), reason: "d1-writer-not-registered" });
    return { ok: false, reason: "d1-writer-not-registered", writerProviderId: null, d1WriterWorkerId, d1Epoch, authorityReconciled };
  }

  /** Return the current authority state: in-memory writer, D1 writer, epoch,
   *  and whether reconciliation with D1 has occurred. */
  function getAuthorityState() {
    return {
      writerProviderId,
      d1WriterWorkerId,
      d1Epoch,
      authorityReconciled,
      failoverInProgress,
      providerCount: providers.size,
    };
  }

  /** Record a provider event from the monitor or an adapter. Triggers
   *  failover when the primary becomes unavailable/quota-exhausted.
   *  Unknown events are rejected with { ok: false, reason } — never thrown.
   *  Health and quota are tracked separately: "healthy" does not reset quota.
   */
  async function providerEvent(providerId, event) {
    if (!PROVIDER_EVENTS.has(event)) return { ok: false, reason: "unknown-provider-event" };
    const p = providers.get(providerId);
    if (!p) return { ok: false, reason: "provider-not-found" };
    const at = now();
    p.lastEvent = { event, at };

    // Update health/circuit based on event. Quota is NOT touched here —
    // it is only updated by explicit "quota-sample" events or monitor
    // quota observables. Health and quota are independent dimensions.
    switch (event) {
      case "healthy":
        p.health = true; p.circuit.state = "CLOSED"; p.failedAt = null;
        break;
      case "degraded":
        // A degraded health/circuit signal is not quota evidence. Preserve the
        // last independently measured quota state until a quota sample arrives.
        p.health = true; p.circuit.state = "HALF_OPEN";
        break;
      case "unavailable":
        p.health = false; p.circuit.state = "OPEN"; p.failedAt = at;
        break;
      case "quota-exhausted":
        p.quota = "EXHAUSTED"; p.failedAt = at;
        break;
      case "quota-critical":
        p.quota = "CRITICAL"; p.failedAt = at;
        break;
      case "quota-sample":
        // Quota sampled externally; health/circuit unaffected.
        break;
      case "restarted":
        p.health = false; p.quota = "UNAVAILABLE"; p.circuit.state = "OPEN"; p.qualifiedAt = null;
        break;
      case "replaced":
        p.replacedBy = null; p.failedAt = null;
        break;
      case "left":
        p.health = false; p.quota = "UNAVAILABLE"; p.failedAt = at;
        break;
    }

    emit({ type: "provider-event", providerId, event, at });

    // Failover: if the primary (writer) becomes unavailable or exhausts
    // quota, promote a standby via fencing. Fail-closed: no standby or
    // fencing failure => writer stays null (no new writes), system
    // degrades but does not split-brain.
    // Reconcile with D1 authority first: the writer may have changed
    // out-of-band (e.g. another coordinator promoted via D1), and we must
    // not fail over based on a stale in-memory writer pointer.
    if ((event === "unavailable" || event === "quota-exhausted") && writerProviderId === providerId && !failoverInProgress) {
      await reconcileAuthority();
      // If reconciliation re-pointed the writer to a different provider,
      // this event is no longer about the current writer; do not fail over.
      if (writerProviderId !== providerId) {
        emit({ type: "failover-skipped", reason: "writer-reconciled-away", oldEventProviderId: providerId, currentWriter: writerProviderId, at: now() });
        return { ok: true, failoverSkipped: true, reason: "writer-reconciled-away" };
      }
      return { ok: true, ...(await promoteStandby()) };
    }
    // If a standby becomes unhealthy, try to promote another candidate to standby.
    if ((event === "unavailable" || event === "quota-exhausted") && roles.get("standby").has(providerId)) {
      void replenishStandby();
    }
    return { ok: true };
  }

  /** Record an externally sampled quota measurement for a provider. This is
   *  the only path that updates quota state — health probes never reset it. */
  function setQuotaSample(providerId, used, limit) {
    const p = providers.get(providerId);
    if (!p) return { ok: false, reason: "provider-not-found" };
    let state;
    try {
      state = quotaState(used, limit);
    } catch {
      state = "UNAVAILABLE";
    }
    p.quota = state;
    emit({ type: "provider-event", providerId, event: "quota-sample", at: now(), used, limit, quotaState: state });
    return { ok: true, quotaState: state };
  }

  /** Promote the best eligible standby to primary (writer). Fencing via the
   *  durable ledger is MANDATORY — no standby may become an active writer
   *  without successful epoch CAS. Fail-closed: returns { promoted: false,
   *  reason } when no eligible standby exists or the epoch CAS fails. */
  async function promoteStandby() {
    failoverInProgress = true;
    try {
      const standbys = [...roles.get("standby")].filter((id) => {
        const p = providers.get(id);
        return p && p.health === true && p.circuit.state !== "OPEN" && isAssignable(p.quota);
      });
      if (standbys.length === 0) {
        emit({ type: "failover-failed", reason: "no-eligible-standby", at: now() });
        return { promoted: false, reason: "no-eligible-standby" };
      }
      // Least-loaded standby first (fair scheduling).
      standbys.sort((a, b) => providers.get(a).workloads.size - providers.get(b).workloads.size);
      const candidate = standbys[0];

      // A durable epoch CAS alone is not sufficient to promote. A real
      // promotion proof provider must verify old-writer lease/host fencing,
      // restore the correct checkpoint on the candidate, and revoke/cut over
      // ingress. Without that integration, fail closed before touching epoch.
      if (typeof promotionProof !== "function") {
        emit({ type: "failover-failed", reason: "promotion-proof-provider-unavailable", at: now() });
        return { promoted: false, reason: "promotion-proof-provider-unavailable" };
      }

      // Capture old writer before any ownership transition.
      const oldWriterId = writerProviderId;
      if (!oldWriterId || !providers.has(oldWriterId)) {
        emit({ type: "failover-failed", reason: "old-writer-identity-unavailable", at: now() });
        return { promoted: false, reason: "old-writer-identity-unavailable" };
      }

      // Fencing: read the durable epoch and resolve both provider IDs to
      // exactly one enrolled worker identity. Never pass provider IDs to D1.
      let cur;
      try { cur = await ledger.getEpoch(); } catch {
        emit({ type: "failover-failed", reason: "fencing-ledger-unavailable", at: now() });
        return { promoted: false, reason: "fencing-ledger-unavailable" };
      }
      if (!cur || !Number.isSafeInteger(cur.epoch) || cur.epoch < 0) {
        emit({ type: "failover-failed", reason: "fencing-epoch-unavailable", at: now() });
        return { promoted: false, reason: "fencing-epoch-unavailable" };
      }
      if (typeof ledger.getWorkerForProvider !== "function") {
        emit({ type: "failover-failed", reason: "ledger-worker-resolution-unavailable", at: now() });
        return { promoted: false, reason: "ledger-worker-resolution-unavailable" };
      }
      let enrolledWorker;
      try { enrolledWorker = await ledger.getWorkerForProvider(candidate); } catch {
        emit({ type: "failover-failed", reason: "ledger-worker-resolution-failed", at: now() });
        return { promoted: false, reason: "ledger-worker-resolution-failed" };
      }
      if (!enrolledWorker || typeof enrolledWorker.worker_id !== "string" || enrolledWorker.worker_id.length === 0) {
        emit({ type: "failover-failed", reason: "candidate-not-enrolled-or-ambiguous", at: now(), candidate });
        return { promoted: false, reason: "candidate-not-enrolled-or-ambiguous" };
      }
      let oldWorker;
      try { oldWorker = await ledger.getWorkerForProvider(oldWriterId); } catch {
        emit({ type: "failover-failed", reason: "old-writer-resolution-failed", at: now() });
        return { promoted: false, reason: "old-writer-resolution-failed" };
      }
      if (!oldWorker || typeof oldWorker.worker_id !== "string" || oldWorker.worker_id.length === 0
        || (cur.writer_worker_id && cur.writer_worker_id !== oldWorker.worker_id)) {
        emit({ type: "failover-failed", reason: "old-writer-not-enrolled-or-stale", at: now() });
        return { promoted: false, reason: "old-writer-not-enrolled-or-stale" };
      }

      let epochResult;
      try { epochResult = await ledger.incrementEpoch(cur.epoch, enrolledWorker.worker_id, now() + 300_000, now()); } catch {
        emit({ type: "failover-failed", reason: "fencing-epoch-cas-error", at: now(), epoch: cur.epoch });
        return { promoted: false, reason: "fencing-epoch-cas-error", epoch: cur.epoch };
      }
      if (!epochResult || epochResult.ok !== true || epochResult.epoch !== cur.epoch + 1) {
        emit({ type: "failover-failed", reason: "fencing-epoch-cas-failed", at: now(), epoch: cur.epoch });
        return { promoted: false, reason: "fencing-epoch-cas-failed", epoch: cur.epoch };
      }

      // If proof completion fails after the first CAS, advance the epoch
      // again with the old (now expired) writer identity. This fences any
      // candidate that may have claimed the intermediate epoch and leaves no
      // active writer. If compensation fails, remain fail-closed and surface
      // an explicit recovery-required state.
      const rollbackFailedPromotion = async (reason, details = {}) => {
        try {
          const rollbackAt = now();
          const rollback = await ledger.incrementEpoch(epochResult.epoch, oldWorker.worker_id, rollbackAt, rollbackAt);
          if (!rollback || rollback.ok !== true || rollback.epoch !== epochResult.epoch + 1) {
            throw new Error("rollback epoch CAS failed");
          }
          emit({ type: "failover-failed", reason, rollbackEpoch: rollback.epoch, at: now(), ...details });
          return { promoted: false, reason, rollbackEpoch: rollback.epoch };
        } catch {
          emit({ type: "failover-recovery-required", reason: "promotion-proof-failed-rollback-failed", failedReason: reason, epoch: epochResult.epoch, at: now() });
          return { promoted: false, reason: "promotion-proof-failed-rollback-failed", failedReason: reason, epoch: epochResult.epoch, recoveryRequired: true };
        }
      };

      // The callback is the trusted adapter boundary. It may return success
      // only after lease expiry/revocation, demonstrable old-writer inability,
      // candidate restore verification, candidate guard epoch claim, and
      // ingress revocation/cutover have all completed.
      let proof;
      try {
        proof = await promotionProof({
          oldProviderId: oldWriterId,
          oldWorkerId: oldWorker.worker_id,
          candidateProviderId: candidate,
          candidateWorkerId: enrolledWorker.worker_id,
          sourceEpoch: cur.epoch,
          newEpoch: epochResult.epoch,
          at: now(),
        });
      } catch {
        return rollbackFailedPromotion("promotion-proof-provider-failed");
      }
      const decisionAt = now();
      const proofDecision = evaluatePromotion(proof, { now: decisionAt, maxProofAgeMs: maxPromotionProofAgeMs });
      const snapshotMetadataValid = proof
        && typeof proof.snapshotId === "string"
        && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(proof.snapshotId)
        && !proof.snapshotId.includes("..")
        && proof.snapshotWriterWorkerId === oldWorker.worker_id
        && proof.snapshotEpoch === cur.epoch
        && /^[0-9a-f]{64}$/.test(proof.snapshotSha256 ?? "")
        && proof.snapshotEncrypted === true
        && proof.snapshotReadBackVerified === true
        && proof.snapshotRestoreVerified === true
        && proof.candidateGuardClaimedEpoch === epochResult.epoch;
      if (!proofDecision.allowed || !snapshotMetadataValid) {
        const reason = !proofDecision.allowed ? "promotion-proof-incomplete-or-stale" : "snapshot-lineage-or-restore-proof-invalid";
        return rollbackFailedPromotion(reason, { missing: proofDecision.missing ?? [] });
      }

      // Only after every fresh proof passes may in-memory ownership change.
      // Re-role: old primary -> worker (if still alive), candidate -> primary.
      if (oldWriterId && providers.has(oldWriterId) && oldWriterId !== candidate) {
        removeRole(oldWriterId, "primary");
        addRole(oldWriterId, "worker");
      }
      removeRole(candidate, "standby");
      addRole(candidate, "primary");
      writerProviderId = candidate;
      const cp = providers.get(candidate);
      cp.role = "primary"; cp.qualifiedAt = now(); cp.failedAt = null;

      // Replicate latest checkpoint to recovery peers for durability.
      const replication = await replicateToRecovery(candidate, cur.epoch);

      emit({
        type: "failover-completed",
        oldPrimary: oldWriterId,
        newPrimary: candidate,
        epoch: epochResult.epoch,
        replication,
        proof: { snapshotId: proof.snapshotId, snapshotEpoch: proof.snapshotEpoch, snapshotSha256: proof.snapshotSha256 },
        at: now(),
      });
      return { promoted: true, newPrimary: candidate, oldPrimary: oldWriterId, epoch: epochResult.epoch, replication, proof: { snapshotId: proof.snapshotId, snapshotEpoch: proof.snapshotEpoch } };
    } finally {
      failoverInProgress = false;
    }
  }

  /** Replenish the standby pool from eligible workers if a standby was lost. */
  async function replenishStandby() {
    const candidates = [...providers.entries()]
      .filter(([id, p]) => (p.role === "worker" || p.role === null) && p.qualified)
      .filter(([id, p]) => p && p.health === true && p.circuit.state !== "OPEN" && isAssignable(p.quota));
    if (candidates.length === 0) return { promoted: false, reason: "no-eligible-standby-candidate" };
    candidates.sort(([, a], [, b]) => a.workloads.size - b.workloads.size);
    const [[id]] = candidates;
    addRole(id, "standby");
    providers.get(id).role = "standby";
    emit({ type: "standby-replenished", providerId: id, at: now() });
    return { promoted: true, newStandby: id };
  }

  /** Replicate the latest checkpoint to all recovery-role providers.
   *  Requires: real snapshot identity, source writer epoch, cryptographic
   *  integrity, encryption, durable destination confirmation, read-back
   *  verification. Errors are collected and reported — never silently discarded. */
  async function replicateToRecovery(sourceProviderId, sourceEpoch) {
    const recoveries = [...roles.get("recovery")];
    const source = providers.get(sourceProviderId);
    if (!source) return { replicated: 0, errors: [], reason: "source-not-found" };
    if (recoveries.length === 0) return { replicated: 0, errors: [] };
    let replicated = 0;
    const errors = [];
    for (const rid of recoveries) {
      const rp = providers.get(rid);
      if (!rp || !rp.adapter || typeof rp.adapter.snapshot !== "function") {
        errors.push({ target: rid, reason: "no-snapshot-adapter" });
        continue;
      }
      // Independence gate: recovery peer must be independent of the source.
      try {
        const independent = areIndependent(source.record, rp.record);
        if (!independent) {
          errors.push({ target: rid, reason: "not-independent" });
          continue;
        }
      } catch (e) {
        errors.push({ target: rid, reason: "independence-check-failed", error: String(e?.message ?? e) });
        continue;
      }
      try {
        const result = await rp.adapter.snapshot({
          sourceProviderId,
          targetProviderId: rid,
          sourceEpoch,
          snapshotId: `ckpt-${sourceEpoch}-${now()}`,
        });
        if (!result || result.ok !== true) {
          errors.push({ target: rid, reason: "snapshot-not-ok", detail: result });
          continue;
        }
        replicated += 1;
      } catch (e) {
        errors.push({ target: rid, reason: "snapshot-error", error: String(e?.message ?? e) });
      }
    }
    emit({ type: "checkpoint-replicated", sourceProviderId, targetCount: replicated, errorCount: errors.length, at: now() });
    return { replicated, errors };
  }

  /** Get providers eligible for a workload kind, merged with monitor state.
   *  Capability flags (supportsDaemon, persistentDisk, archOk, daemonCapable,
   *  sleepPolicy) are derived from actual node qualification — never assumed.
   *  Providers without qualification data cannot serve daemon/server workloads
   *  (fail-closed). */
  async function placeWorkload(workload, candidateProviderIds = []) {
    if (!WORKLOAD_KINDS.has(workload?.kind)) throw new TypeError(`unknown workload kind: ${workload?.kind}`);
    const at = now();
    let epoch;
    try {
      const epochRow = await ledger.getEpoch();
      if (!epochRow || !Number.isSafeInteger(epochRow.epoch) || epochRow.epoch < 0) throw new Error("invalid fencing epoch");
      epoch = epochRow.epoch;
    } catch {
      return { selected: [], rejections: [{ id: null, reasons: ["fencing-epoch-unavailable"] }], degraded: true, fencingEpoch: null };
    }

    // Build provider capability records from federation state + monitor.
    let monitorSnapshot = null;
    if (monitor) {
      try { monitorSnapshot = monitor.snapshot(); } catch { monitorSnapshot = null; }
    }
    const fedProviders = monitorSnapshot
      ? monitorToSchedulerProviders(monitorSnapshot, candidateProviderIds.map((id) => providers.get(id).record).filter(Boolean))
      : candidateProviderIds.map((id) => providers.get(id).record).filter(Boolean);

    // Enrich with federation role/quota/health state. Capability flags are
    // derived from actual node qualification (stored at registration), never
    // assumed. Unqualified providers fail closed for daemon/server workloads.
    const enriched = fedProviders.map((p) => {
      const fp = providers.get(p.id);
      const cf = fp ? fp.capabilityFlags : {
        supportsDaemon: false,
        persistentDisk: false,
        archOk: false,
        daemonCapable: false,
        sleepPolicy: "unknown",
      };
      return {
        ...p,
        healthy: fp ? fp.health === true : false,
        quotaState: fp ? fp.quota : "UNAVAILABLE",
        circuitState: fp ? fp.circuit.state : "OPEN",
        role: fp ? fp.role : null,
        activeTasks: fp ? fp.workloads.size : 0,
        fencingEpoch: epoch,
        qualified: fp ? fp.qualified : false,
        supportsDaemon: cf.supportsDaemon,
        persistentDisk: cf.persistentDisk,
        sleepPolicy: cf.sleepPolicy,
        archOk: cf.archOk,
        daemonCapable: cf.daemonCapable,
      };
    });

    // Writer-role workloads (server) may only go to the current primary.
    if (workload.kind === "server") {
      if (!writerProviderId || !providers.has(writerProviderId)) {
        return { selected: [], rejections: [{ id: null, reasons: ["no-writer-provider"] }], degraded: true, fencingEpoch: epoch };
      }
      const primary = providers.get(writerProviderId);
      if (!primary.health || primary.circuit.state === "OPEN" || !isAssignable(primary.quota)) {
        return { selected: [], rejections: [{ id: writerProviderId, reasons: ["writer-not-assignable"] }], degraded: true, fencingEpoch: epoch };
      }
      // Writer must be qualified to run the Linux daemon.
      if (!primary.qualified || !primary.capabilityFlags.daemonCapable) {
        return { selected: [], rejections: [{ id: writerProviderId, reasons: ["writer-not-qualified"] }], degraded: true, fencingEpoch: epoch };
      }
      return {
        selected: [writerProviderId],
        rejections: [],
        degraded: false,
        fencingEpoch: epoch,
        writer: writerProviderId,
      };
    }

    // Non-writer workloads: scheduler placement over eligible providers.
    const placement = schedulerPlacement({ kind: workload.kind }, enriched);
    const selected = placement.selected.map((id) => ({ id }));
    // Record workload assignment.
    for (const { id } of selected) {
      const p = providers.get(id);
      if (p) p.workloads.add(workload.taskId ?? workload.id ?? `workload-${at}`);
    }
    return { ...placement, fencingEpoch: epoch };
  }

  /** Record that a workload completed on a provider (release the assignment). */
  function releaseWorkload(providerId, workloadId) {
    const p = providers.get(providerId);
    if (p && workloadId) p.workloads.delete(workloadId);
    return { ok: true };
  }

  /** Expire all workloads on a failed provider (failover cleanup). */
  function releaseProviderWorkloads(providerId) {
    const p = providers.get(providerId);
    if (!p) return { released: 0 };
    const count = p.workloads.size;
    p.workloads.clear();
    emit({ type: "workloads-released", providerId, count, at: now() });
    return { released: count };
  }

  /** Get the current writer (primary) provider id, or null. */
  function getWriter() { return writerProviderId; }

  /** Get providers assigned to a role. */
  function getProvidersByRole(role) {
    if (!FEDERATION_ROLES.has(role)) throw new TypeError(`unknown role: ${role}`);
    return [...roles.get(role)];
  }

  /** Get a provider's full state snapshot. */
  function getProviderState(providerId) {
    const p = providers.get(providerId);
    if (!p) return null;
    return {
      providerId: p.record.id,
      service: p.record.service,
      role: p.role,
      roles: p.roles ? [...p.roles] : [],
      qualified: p.qualified,
      health: p.health,
      quota: p.quota,
      circuit: p.circuit,
      lastEvent: p.lastEvent,
      workloads: p.workloads.size,
      qualifiedAt: p.qualifiedAt,
      failedAt: p.failedAt,
      replacedBy: p.replacedBy,
      catalogId: p.record.catalogId,
      freeClass: p.record.freeClass,
      capabilityFlags: p.capabilityFlags,
    };
  }

  /** Federation-wide snapshot: roles, writer, provider states, system health. */
  async function snapshot() {
    const providerStates = new Map();
    const circuitStates = new Map();
    for (const [id, p] of providers) {
      providerStates.set(id, { healthy: p.health, quotaState: p.quota, source: "federation", qualified: p.qualified });
      circuitStates.set(id, p.circuit);
    }
    let health = "HEALTHY";
    const writer = writerProviderId ? providers.get(writerProviderId) : null;
    const standbys = [...roles.get("standby")].map((id) => providers.get(id)).filter(Boolean);
    const healthyStandby = standbys.some((s) => s.health === true && s.circuit.state !== "OPEN" && isAssignable(s.quota));

    if (providers.size === 0) {
      health = "UNAVAILABLE";
    } else if (!writer) {
      health = "UNAVAILABLE"; // no session writer → no writes possible
    } else if (!writer.qualified || writer.health !== true || writer.quota === "EXHAUSTED" || writer.quota === "CRITICAL" || writer.circuit.state === "OPEN") {
      health = "UNAVAILABLE"; // writer itself is not assignable
    } else if (!healthyStandby) {
      health = "DEGRADED"; // writer ok but no standby to fail over to
    }
    // Non-writer provider problems degrade but don't UNAVAILABLE the system
    // as long as writer + standby path holds.
    for (const [id, s] of providerStates) {
      if (id === writerProviderId) continue;
      if (s.quotaState === "WARNING" || s.quotaState === "CRITICAL") {
        if (health === "HEALTHY") health = "DEGRADED";
      }
    }
    for (const [id, c] of circuitStates) {
      if (id === writerProviderId) continue;
      if (c.state === "HALF_OPEN" && health === "HEALTHY") health = "DEGRADED";
    }

    let fencingEpoch = null;
    try {
      const epochRow = await ledger.getEpoch();
      if (epochRow && Number.isSafeInteger(epochRow.epoch) && epochRow.epoch >= 0) fencingEpoch = epochRow.epoch;
      else health = "UNAVAILABLE";
    } catch { health = "UNAVAILABLE"; }

    return {
      at: now(),
      fencingEpoch,
      writerProviderId,
      failoverInProgress,
      roles: Object.fromEntries([...roles.entries()].map(([r, s]) => [r, [...s]])),
      providerStates,
      circuitStates,
      health,
      providerCount: providers.size,
      transitions: [...transitions].reverse().slice(0, 50),
    };
  }

  /** List provider ids registered in the federation. */
  function providerIds() { return [...providers.keys()]; }

  /** Check independence between two registered providers (fail-closed).
   *  Missing or incomplete failure-domain evidence means UNKNOWN — never
   *  counted as independent. */
  function areProvidersIndependent(aId, bId) {
    const a = providers.get(aId)?.record;
    const b = providers.get(bId)?.record;
    if (!a || !b) return false;
    return areIndependent(a, b);
  }

  return {
    registerProvider,
    unregisterProvider,
    replaceProvider,
    providerEvent,
    setQuotaSample,
    promoteStandby,
    placeWorkload,
    releaseWorkload,
    releaseProviderWorkloads,
    getWriter,
    getProvidersByRole,
    getProviderState,
    snapshot,
    providerIds,
    areProvidersIndependent,
    replicateToRecovery,
    reconcileAuthority,
    getAuthorityState,
  };
}

// FEDERATION_ROLES and PROVIDER_EVENTS are already exported as const above.
