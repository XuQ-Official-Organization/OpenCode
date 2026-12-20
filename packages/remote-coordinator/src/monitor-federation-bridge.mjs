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

  const pending = new Set();
  const errors = [];

  function handleAlert(alert) {
    if (!alert || alert.type !== "provider-circuit-transition") {
      return { forwarded: false, reason: "unsupported-alert" };
    }
    if (typeof alert.providerId !== "string" || alert.providerId.trim() === "") {
      return { forwarded: false, reason: "invalid-provider-id" };
    }
    const event = CIRCUIT_EVENT[alert.to];
    if (!event) return { forwarded: false, reason: "unknown-circuit-state" };

    let task;
    task = Promise.resolve()
      .then(() => federation.providerEvent(alert.providerId, event))
      .catch((error) => {
        const safeError = { providerId: alert.providerId, event, reason: "federation-event-failed" };
        errors.push(safeError);
        try { onError?.(safeError); } catch { /* diagnostics must not break monitoring */ }
        return { ok: false, ...safeError };
      })
      .finally(() => pending.delete(task));
    pending.add(task);
    return { forwarded: true, providerId: alert.providerId, event };
  }

  async function drain() {
    while (pending.size) await Promise.all([...pending]);
    return { pending: pending.size, errors: [...errors] };
  }

  return { handleAlert, drain, errors: () => [...errors] };
}
