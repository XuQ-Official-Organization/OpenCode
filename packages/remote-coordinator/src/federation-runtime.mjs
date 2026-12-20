// Explicit lifecycle boundary for an already-composed federation + live monitor.
// This module does not create providers, enroll workers, mutate authority, or
// perform promotion. It verifies durable writer identity before monitoring starts.

export function createFederationRuntime({ ledger, federation, monitor, bridge, now = Date.now, onEvent } = {}) {
  if (!ledger || typeof ledger.getEpoch !== "function" || typeof ledger.getWorkerForProvider !== "function") {
    throw new TypeError("runtime requires a durable ledger with getEpoch/getWorkerForProvider");
  }
  if (!federation || typeof federation.getWriter !== "function" || typeof federation.providerIds !== "function"
    || typeof federation.snapshot !== "function") throw new TypeError("runtime requires a composed federation");
  if (!monitor || typeof monitor.start !== "function" || typeof monitor.stop !== "function"
    || typeof monitor.providerIds !== "function" || typeof monitor.snapshot !== "function") {
    throw new TypeError("runtime requires a live monitor");
  }
  if (!bridge || typeof bridge.drain !== "function") throw new TypeError("runtime requires a monitor-federation bridge");
  if (typeof now !== "function") throw new TypeError("now must be a function");
  if (onEvent !== undefined && typeof onEvent !== "function") throw new TypeError("onEvent must be a function");

  let state = "STOPPED";
  let lastAuthority = null;
  const emit = (event) => { try { onEvent?.(event); } catch { /* diagnostics cannot change safety */ } };

  async function readAuthority() {
    // Prefer the ledger's stronger authority query when available: it must
    // verify enrollment and revocation in the same durable read as epoch/lease.
    if (typeof ledger.getWriterAuthority === "function") {
      const authority = await ledger.getWriterAuthority(now());
      if (!authority) return null;
      return {
        epoch: authority.fencingEpoch,
        writer_worker_id: authority.writerWorkerId,
        lease_expires_at: authority.leaseExpiresAt,
      };
    }
    return ledger.getEpoch();
  }

  async function verifyAuthority() {
    let row;
    try { row = await readAuthority(); } catch { return { ok: false, reason: "authority-ledger-unavailable" }; }
    if (!row || !Number.isSafeInteger(row.epoch) || row.epoch < 0
      || typeof row.writer_worker_id !== "string" || row.writer_worker_id.length === 0
      || !Number.isSafeInteger(row.lease_expires_at) || row.lease_expires_at <= now()) {
      return { ok: false, reason: "writer-authority-missing-or-expired" };
    }
    const ids = federation.providerIds();
    if (!Array.isArray(ids) || ids.length === 0 || ids.some((id) => typeof id !== "string" || !id)
      || new Set(ids).size !== ids.length) return { ok: false, reason: "federation-provider-set-invalid" };
    const monitored = monitor.providerIds();
    if (!Array.isArray(monitored) || monitored.some((id) => !ids.includes(id))) {
      return { ok: false, reason: "monitor-provider-not-enrolled-in-federation" };
    }
    if (typeof monitor.stopAndWait !== "function") {
      return { ok: false, reason: "monitor-quiescence-unsupported" };
    }
    const matches = [];
    for (const id of ids) {
      let worker;
      try { worker = await ledger.getWorkerForProvider(id); }
      catch { return { ok: false, reason: "writer-identity-resolution-failed" }; }
      if (worker?.worker_id === row.writer_worker_id) matches.push(id);
    }
    if (matches.length !== 1) return { ok: false, reason: "writer-identity-ambiguous-or-unmapped" };
    // The authoritative writer itself must be monitored. Monitoring only a
    // standby while leaving the active writer unobserved cannot support safe
    // runtime readiness, even when the writer identity is otherwise valid.
    if (!monitored.includes(matches[0])) {
      return { ok: false, reason: "writer-provider-not-monitored" };
    }
    if (federation.getWriter() !== matches[0]) return { ok: false, reason: "federation-writer-does-not-match-ledger" };

    // Re-read after provider resolution: epoch or lease may have changed while
    // the asynchronous worker lookups were in flight. Never start from a
    // mixed-time view of authority.
    let confirmed;
    try { confirmed = await readAuthority(); }
    catch { return { ok: false, reason: "authority-ledger-recheck-failed" }; }
    if (!confirmed || confirmed.epoch !== row.epoch
      || confirmed.writer_worker_id !== row.writer_worker_id
      || confirmed.lease_expires_at !== row.lease_expires_at
      || !Number.isSafeInteger(confirmed.lease_expires_at) || confirmed.lease_expires_at <= now()) {
      return { ok: false, reason: "writer-authority-changed-during-verification" };
    }
    return { ok: true, epoch: row.epoch, writerProviderId: matches[0],
      writerWorkerId: row.writer_worker_id, leaseExpiresAt: row.lease_expires_at };
  }

  async function start() {
    if (state === "RUNNING") return { started: false, reason: "already-running" };
    if (state === "STARTING" || state === "STOPPING") return { started: false, reason: "lifecycle-transition-in-progress" };
    state = "STARTING";
    let authority;
    try {
      authority = await verifyAuthority();
    } catch {
      // A malformed injected dependency or unexpected synchronous accessor
      // failure must not strand the lifecycle in STARTING.
      authority = { ok: false, reason: "runtime-authority-verification-failed" };
    }
    if (!authority.ok) {
      state = "STOPPED"; lastAuthority = null;
      emit({ type: "runtime-start-refused", reason: authority.reason, at: now() });
      return { started: false, reason: authority.reason };
    }
    try {
      const result = monitor.start();
      if (result?.started !== true) {
        // A monitor that was already running is not safe to adopt implicitly:
        // establish quiescence and drain its observations before refusing.
        try {
          await monitor.stopAndWait();
          await bridge.drain();
          state = "STOPPED";
        } catch {
          state = "STOPPING";
          emit({ type: "runtime-stop-unconfirmed", reason: "startup-rejection-cleanup-failed", at: now() });
          return { started: false, reason: "startup-rejection-cleanup-failed" };
        }
        emit({ type: "runtime-start-refused", reason: "monitor-start-rejected", at: now() });
        return { started: false, reason: "monitor-start-rejected" };
      }
      lastAuthority = authority; state = "RUNNING";
      emit({ type: "runtime-started", epoch: authority.epoch, writerProviderId: authority.writerProviderId, at: now() });
      return { started: true, authority };
    } catch {
      // start() may have scheduled a tick before a later startup operation
      // failed. Quiesce that work and drain any observations before refusing
      // readiness; do not leave background bridge work behind.
      try {
        await monitor.stopAndWait();
        await bridge.drain();
        state = "STOPPED";
      } catch {
        state = "STOPPING";
        lastAuthority = null;
        emit({ type: "runtime-stop-unconfirmed", reason: "startup-cleanup-failed", at: now() });
        return { started: false, reason: "startup-cleanup-failed" };
      }
      lastAuthority = null;
      emit({ type: "runtime-start-refused", reason: "monitor-start-failed", at: now() });
      return { started: false, reason: "monitor-start-failed" };
    }
  }

  async function snapshot() {
    const authority = await verifyAuthority();
    const [federationState, monitorState] = await Promise.all([federation.snapshot(), Promise.resolve(monitor.snapshot())]);
    return { state, authority: authority.ok ? authority : { ok: false, reason: authority.reason },
      federation: federationState, monitor: monitorState,
      lastVerifiedAuthority: lastAuthority ? { ...lastAuthority } : null };
  }

  let stopInFlight = null;
  async function stop() {
    if (state === "STOPPED") return { stopped: false, reason: "already-stopped" };
    if (state === "STARTING") return { stopped: false, reason: "lifecycle-transition-in-progress" };
    if (stopInFlight) return stopInFlight;
    stopInFlight = (async () => {
      state = "STOPPING";
      try {
        await monitor.stopAndWait();
      } catch {
        // Do not drain or report STOPPED while observations may still arrive.
        state = "STOPPING";
        emit({ type: "runtime-stop-unconfirmed", reason: "monitor-quiescence-failed", at: now() });
        return { stopped: false, reason: "monitor-quiescence-failed" };
      }
      let drained;
      try { drained = await bridge.drain(); }
      catch {
        state = "STOPPING";
        emit({ type: "runtime-stop-unconfirmed", reason: "bridge-drain-failed", at: now() });
        return { stopped: false, reason: "bridge-drain-failed" };
      }
      if (!drained || drained.pending !== 0) {
        state = "STOPPING";
        emit({ type: "runtime-stop-unconfirmed", reason: "bridge-drain-incomplete", at: now() });
        return { stopped: false, reason: "bridge-drain-incomplete" };
      }
      state = "STOPPED"; lastAuthority = null;
      emit({ type: "runtime-stopped", at: now(), bridgeErrors: Array.isArray(drained.errors) ? drained.errors.length : null });
      return { stopped: true, bridge: drained };
    })();
    try { return await stopInFlight; } finally { stopInFlight = null; }
  }

  return { start, stop, snapshot, verifyAuthority, get state() { return state; } };
}
