// Runtime bridge between live monitor circuit transitions and federation state.
// This module is deliberately small and dependency-injected: it does not create
// providers, choose a writer, or perform promotion itself. Federation remains
// responsible for durable epoch fencing and promotion proof.

const CIRCUIT_EVENT = Object.freeze({
  OPEN: "unavailable",
  HALF_OPEN: "degraded",
  CLOSED: "healthy",
});

export function createMonitorFederationBridge({ federation, onError } = {}) {
  if (!federation || typeof federation.providerEvent !== "function") {
    throw new TypeError("federation with providerEvent(providerId, event) is required");
  }
  if (onError !== undefined && typeof onError !== "function") {
    throw new TypeError("onError must be a function");
  }
  if (typeof federation.setQuotaSample !== "function") {
    throw new TypeError("federation with setQuotaSample(providerId, used, limit) is required");
  }

  const pending = new Set();
  const errors = [];
  const lastObservationAt = new Map();

  function schedule(providerId, operation, action) {
    let task;
    task = Promise.resolve()
      .then(action)
      .then((result) => {
        if (result && result.ok === false) throw new Error("federation-operation-rejected");
        return result;
      })
      .catch(() => {
        const safeError = { providerId, operation, reason: "federation-event-failed" };
        errors.push(safeError);
        try { onError?.(safeError); } catch { /* diagnostics must not break monitoring */ }
        return { ok: false, ...safeError };
      })
      .finally(() => pending.delete(task));
    pending.add(task);
    return task;
  }

  function handleAlert(alert) {
    if (!alert || alert.type !== "provider-circuit-transition") {
      return { forwarded: false, reason: "unsupported-alert" };
    }
    if (typeof alert.providerId !== "string" || alert.providerId.trim() === "") {
      return { forwarded: false, reason: "invalid-provider-id" };
    }
    const event = CIRCUIT_EVENT[alert.to];
    if (!event) return { forwarded: false, reason: "unknown-circuit-state" };

    schedule(alert.providerId, event, () => federation.providerEvent(alert.providerId, event));
    return { forwarded: true, providerId: alert.providerId, event };
  }

  function handleObservation(observation) {
    if (!observation || typeof observation.providerId !== "string" || observation.providerId.trim() === "") {
      return { forwarded: false, reason: "invalid-provider-id" };
    }
    if (!Number.isSafeInteger(observation.at) || observation.at < 0) {
      return { forwarded: false, reason: "invalid-observation-time" };
    }
    const previousAt = lastObservationAt.get(observation.providerId);
    if (previousAt !== undefined && observation.at < previousAt) {
      return { forwarded: false, reason: "stale-observation" };
    }
    lastObservationAt.set(observation.providerId, observation.at);

    // Missing/unmeasurable quota is deliberately sent as invalid numeric
    // evidence so federation.setQuotaSample() moves the provider to
    // UNAVAILABLE instead of retaining a stale previously assignable quota.
    const used = observation.quota && Number.isFinite(observation.quota.used) ? observation.quota.used : Number.NaN;
    const limit = observation.quota && Number.isFinite(observation.quota.limit) ? observation.quota.limit : Number.NaN;
    schedule(observation.providerId, "quota-sample", () =>
      federation.setQuotaSample(observation.providerId, used, limit));
    return { forwarded: true, providerId: observation.providerId, operation: "quota-sample" };
  }

  async function drain() {
    while (pending.size) await Promise.all([...pending]);
    return { pending: pending.size, errors: [...errors] };
  }

  return { handleAlert, handleObservation, drain, errors: () => [...errors] };
}
