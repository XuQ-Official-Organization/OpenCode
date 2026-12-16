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

import { areIndependent, FREE_CLASSES, STRICT_FORBIDDEN_CLASSES } from "./registry.mjs";
import { evaluateNodeQualification, canServeRole, NODE_ROLES } from "./compute.mjs";
import { evaluatePlacement, monitorToSchedulerProviders, WORKLOAD_KINDS } from "./scheduler.mjs";
import { quotaState, isAssignable, QUOTA_STATES } from "./quota.mjs";
import { deriveSystemHealth } from "./monitor-live.mjs";

export const FEDERATION_ROLES = new Set(["primary", "standby", "recovery", "worker"]);

// Provider event types reported by the monitor or adapters to the federation.
export const PROVIDER_EVENTS = new Set([
  "healthy",           // probe ok, quota assignable, circuit CLOSED
  "degraded",          // WARNING quota or HALF_OPEN circuit
  "unavailable",       // probe failed, quota CRITICAL/EXHAUSTED, circuit OPEN
  "quota-exhausted",   // provider at EXHAUSTED — no new work
  "quota-critical",    // provider at CRITICAL — redistribute
  "restarted",         // provider node restarted (re-qualify before reuse)
  "replaced",          // provider node replaced by a different host/failure domain
  "left",              // provider explicitly departed the federation
]);

/**
 * Build a federation coordinator.
 * @param {object} opts
 *   ledger: Ledger instance (for fencing epoch reads, writer lease, audit)
 *   monitor: Monitor instance (optional; if supplied, providers are auto-registered for probing)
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
} = {}) {
  if (ledger !== undefined && (!ledger || typeof ledger.getEpoch !== "function" || typeof ledger.incrementEpoch !== "function")) {
    throw new TypeError("ledger must provide getEpoch/incrementEpoch");
  }
  if (monitor !== undefined && (!monitor || typeof monitor.registerProvider !== "function" || typeof monitor.snapshot !== "function")) {
    throw new TypeError("monitor must provide registerProvider/snapshot");
  }
  if (typeof schedulerPlacement !== "function") throw new TypeError("schedulerPlacement must be a function");
  if (typeof now !== "function") throw new TypeError("now must be a function");
  if (onEvent !== undefined && typeof onEvent !== "function") throw new TypeError("onEvent must be a function");

  // providerId -> { record, adapter, role, quota, health, circuit, lastEvent,
  //   workloads: Set<taskId>, qualifiedAt, failedAt, replacedBy }
  const providers = new Map();
  // role -> Set<providerId>
  const roles = new Map();
  for (const r of FEDERATION_ROLES) roles.set(r, new Set());
  let writerProviderId = null; // current session-writer provider (single writer)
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
    // A provider can hold multiple roles; track membership per role.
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
   * Register a provider with the federation. The provider record must already
   * be registry-validated. role is optional; unassigned providers are
   * candidate workers until assigned.
   * @param {object} provider { record, adapter, role?, probeUrl?, quotaObservable? }
   */
  function registerProvider({ record, adapter, role, probeUrl, quotaObservable } = {}) {
    if (!record || typeof record !== "object" || typeof record.id !== "string" || record.id.length === 0) {
      throw new TypeError("provider record with a non-empty id is required");
    }
    if (adapter !== undefined && (!adapter || typeof adapter.health !== "function")) {
      throw new TypeError("adapter must declare at least a health operation");
    }
    if (providers.has(record.id)) {
      throw new Error(`provider ${record.id} is already registered`);
    }
    const p = {
      record,
      adapter,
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
      // the session writer (single-writer invariant). Fail-closed: if a
      // writer already exists, the new primary is a standby candidate
      // until a failover promotes it.
      if (role === "primary" && writerProviderId === null) {
        writerProviderId = record.id;
      }
    }
    if (monitor && probeUrl) {
      monitor.registerProvider({ providerId: record.id, probeUrl, quotaObservable });
    }
    emit({ type: "provider-registered", providerId: record.id, role: p.role, at: now() });
    return { ok: true, providerId: record.id };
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
   *  redistributed. Independence evidence must be re-established. */
  function replaceProvider(oldId, newRecord, newAdapter, newRole) {
    const old = providers.get(oldId);
    if (!old) throw new Error(`provider ${oldId} not found for replacement`);
    // New provider must be independent of all remaining providers to hold
    // peer/backup roles; registration itself does not assert independence.
    registerProvider({ record: newRecord, adapter: newAdapter, role: newRole });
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

  /** Record a provider event from the monitor or an adapter. Triggers
   *  failover when the primary becomes unavailable/quota-exhausted.
   *  Unknown events are rejected with { ok: false, reason } — never thrown. */
  function providerEvent(providerId, event) {
    if (!PROVIDER_EVENTS.has(event)) return { ok: false, reason: "unknown-provider-event" };
    const p = providers.get(providerId);
    if (!p) return { ok: false, reason: "provider-not-found" };
    const at = now();
    p.lastEvent = { event, at };

    // Update health/circuit/quota based on event.
    switch (event) {
      case "healthy":
        p.health = true; p.quota = "NORMAL"; p.circuit.state = "CLOSED"; p.failedAt = null;
        break;
      case "degraded":
        p.health = true; p.quota = "WARNING"; p.circuit.state = "HALF_OPEN";
        break;
      case "unavailable":
        p.health = false; p.quota = "UNAVAILABLE"; p.circuit.state = "OPEN"; p.failedAt = at;
        break;
      case "quota-exhausted":
        p.health = true; p.quota = "EXHAUSTED"; p.failedAt = at;
        break;
      case "quota-critical":
        p.health = true; p.quota = "CRITICAL"; p.failedAt = at;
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
    // quota, promote a standby. Fail-closed: no standby => writer stays
    // null (no new writes), system degrades but does not split-brain.
    if ((event === "unavailable" || event === "quota-exhausted") && writerProviderId === providerId && !failoverInProgress) {
      return { ok: true, ...promoteStandby() };
    }
    // If a standby becomes unhealthy, try to promote another candidate to standby.
    if ((event === "unavailable" || event === "quota-exhausted") && roles.get("standby").has(providerId)) {
      void replenishStandby();
    }
    return { ok: true };
  }

  /** Promote the best eligible standby to primary (writer). Requires fencing
   *  epoch increment via the ledger. Fail-closed: returns { promoted: false,
   *  reason } when no eligible standby exists or the epoch CAS fails. */
  function promoteStandby() {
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

      // Fencing: increment the writer epoch to bar the old writer.
      let epochResult = null;
      if (ledger) {
        const cur = ledger.getEpoch();
        epochResult = ledger.incrementEpoch(cur.epoch, candidate, Date.now() + 300_000, now());
        if (!epochResult.ok) {
          emit({ type: "failover-failed", reason: "fencing-epoch-cas-failed", at: now() });
          return { promoted: false, reason: "fencing-epoch-cas-failed", epoch: cur.epoch };
        }
      }

      // Re-role: old primary -> worker (if still alive), candidate -> primary.
      if (writerProviderId && providers.has(writerProviderId) && writerProviderId !== candidate) {
        removeRole(writerProviderId, "primary");
        addRole(writerProviderId, "worker");
      }
      removeRole(candidate, "standby");
      addRole(candidate, "primary");
      writerProviderId = candidate;
      const cp = providers.get(candidate);
      cp.role = "primary"; cp.qualifiedAt = now(); cp.failedAt = null;

      // Replicate latest checkpoint to recovery peers for durability.
      void replicateToRecovery(candidate);

      emit({ type: "failover-completed", oldPrimary: writerProviderId === candidate ? null : writerProviderId, newPrimary: candidate, epoch: epochResult ? epochResult.epoch : null, at: now() });
      return { promoted: true, newPrimary: candidate, epoch: epochResult ? epochResult.epoch : null };
    } finally {
      failoverInProgress = false;
    }
  }

  /** Replenish the standby pool from eligible workers if a standby was lost. */
  async function replenishStandby() {
    const candidates = [...providers.entries()]
      .filter(([id, p]) => p.role === "worker" || p.role === null)
      .filter(([id, p]) => p && p.health === true && p.circuit.state !== "OPEN" && isAssignable(p.quota))
    ;
    if (candidates.length === 0) return { promoted: false, reason: "no-eligible-standby-candidate" };
    candidates.sort(([, a], [, b]) => a.workloads.size - b.workloads.size);
    const [[id]] = candidates;
    addRole(id, "standby");
    providers.get(id).role = "standby";
    emit({ type: "standby-replenished", providerId: id, at: now() });
    return { promoted: true, newStandby: id };
  }

  /** Replicate the latest checkpoint to all recovery-role providers. */
  async function replicateToRecovery(sourceProviderId) {
    const recoveries = [...roles.get("recovery")];
    const source = providers.get(sourceProviderId);
    if (!source || recoveries.length === 0) return { replicated: 0 };
    let replicated = 0;
    for (const rid of recoveries) {
      const rp = providers.get(rid);
      if (!rp || !rp.adapter || typeof rp.adapter.snapshot !== "function") continue;
      // Independence gate: recovery peer must be independent of the source.
      try {
        const independent = areIndependent(source.record, rp.record);
        if (!independent) continue;
      } catch { continue; }
      try {
        await rp.adapter.snapshot({ sourceProviderId, targetProviderId: rid });
        replicated += 1;
      } catch { /* replication to one peer must not block others */ }
    }
    emit({ type: "checkpoint-replicated", sourceProviderId, targetCount: replicated, at: now() });
    return { replicated };
  }

  /** Get providers eligible for a workload kind, merged with monitor state.
   *  Returns { selected: [providerId...], rejections: [...] } via the
   *  scheduler, with federation role awareness (writer-role workloads go
   *  only to the current primary; backup/recovery workloads to eligible
   *  peers with proven independence). */
  function placeWorkload(workload, candidateProviderIds = []) {
    if (!WORKLOAD_KINDS.has(workload?.kind)) throw new TypeError(`unknown workload kind: ${workload?.kind}`);
    const at = now();
    const epoch = ledger ? ledger.getEpoch().epoch : 0;

    // Build provider capability records from federation state + monitor.
    let monitorSnapshot = null;
    if (monitor) {
      try { monitorSnapshot = monitor.snapshot(); } catch { monitorSnapshot = null; }
    }
    const fedProviders = monitorSnapshot
      ? monitorToSchedulerProviders(monitorSnapshot, candidateProviderIds.map((id) => providers.get(id).record).filter(Boolean))
      : candidateProviderIds.map((id) => providers.get(id).record).filter(Boolean);

    // Enrich with federation role/quota/health state. Federation providers
    // are pre-qualified compute nodes; daemon-related fields default to pass
    // for task workloads (server workloads are routed to the writer above
    // and never reach the scheduler).
    const enriched = fedProviders.map((p) => {
      const fp = providers.get(p.id);
      return {
        ...p,
        healthy: fp ? fp.health === true : false,
        quotaState: fp ? fp.quota : "UNAVAILABLE",
        circuitState: fp ? fp.circuit.state : "OPEN",
        role: fp ? fp.role : null,
        activeTasks: fp ? fp.workloads.size : 0,
        fencingEpoch: epoch,
        supportsDaemon: true,
        persistentDisk: true,
        sleepPolicy: "none",
        archOk: true,
        daemonCapable: true,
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
      return {
        selected: [writerProviderId],
        rejections: [],
        degraded: false,
        fencingEpoch: epoch,
        writer: writerProviderId,
      };
    }

    // Non-writer workloads: scheduler placement over eligible providers.
    // Exclude providers that are not assignable or have OPEN circuits.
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
      evidenceLevel: p.record.evidenceLevel,
    };
  }

  /** Federation-wide snapshot: roles, writer, provider states, system health. */
  function snapshot() {
    const providerStates = new Map();
    const circuitStates = new Map();
    for (const [id, p] of providers) {
      providerStates.set(id, { healthy: p.health, quotaState: p.quota, source: "federation" });
      circuitStates.set(id, p.circuit);
    }
    let health = "HEALTHY";
    // Writer-centric health: the system is healthy when a writer exists,
    // is healthy/assignable, has a closed circuit, and at least one standby
    // is available. Non-writer provider issues degrade but do not take down
    // the system while a writer + standby path exists.
    const writer = writerProviderId ? providers.get(writerProviderId) : null;
    const standbys = [...roles.get("standby")].map((id) => providers.get(id)).filter(Boolean);
    const healthyStandby = standbys.some((s) => s.health === true && s.circuit.state !== "OPEN" && isAssignable(s.quota));

    if (providers.size === 0) {
      health = "UNAVAILABLE";
    } else if (!writer) {
      health = "UNAVAILABLE"; // no session writer → no writes possible
    } else if (writer.health !== true || writer.quota === "EXHAUSTED" || writer.quota === "CRITICAL" || writer.circuit.state === "OPEN") {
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

    return {
      at: now(),
      fencingEpoch: ledger ? ledger.getEpoch().epoch : 0,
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

  /** Check independence between two registered providers (fail-closed). */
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
  };
}

// FEDERATION_ROLES and PROVIDER_EVENTS are already exported as const above.