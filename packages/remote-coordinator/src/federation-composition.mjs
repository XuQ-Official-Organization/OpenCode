// Explicit composition boundary for the Session 1 federation runtime.
// This module wires already-qualified provider definitions to the monitor,
// federation state machine, event bridge, and authority-checked lifecycle.
// It does not discover/provision providers, enroll workers, mutate D1, or
// invent promotion proof. Missing promotion proof keeps failover fail-closed.

import { createFederation } from "./federation.mjs";
import { createMonitorFederationBridge } from "./monitor-federation-bridge.mjs";
import { createFederationRuntime } from "./federation-runtime.mjs";
import { eligibleProviders, validateProviderRecord } from "./registry.mjs";
import { canServeRole } from "./compute.mjs";

function validateProbeUrl(value) {
  if (typeof value !== "string" || value.trim() === "") throw new TypeError("provider probeUrl is required");
  let url;
  try { url = new URL(value); } catch { throw new TypeError("provider probeUrl must be a valid URL"); }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    throw new TypeError("provider probeUrl must use HTTPS (HTTP is allowed only for loopback)");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new TypeError("provider probeUrl must not contain credentials, query, or fragment");
  }
  return url.href;
}

/**
 * Compose the production-shaped federation lifecycle from explicit,
 * operator-supplied dependencies. Provider records and node measurements are
 * never inferred from catalog entries. Exactly one provider must be marked
 * primary; its D1 enrollment/lease is independently checked before monitoring
 * starts. Provider adapters and monitor construction remain injected.
 *
 * @param {object} options
 * @param {object} options.ledger Durable D1Ledger-compatible authority ledger.
 * @param {Array<object>} options.providers Explicit provider definitions:
 *   { record, adapter, node, role, probeUrl, quotaObservable? }.
 * @param {Function} options.monitorFactory Receives { onAlert, onObservation }
 *   and returns an unstarted monitor with registerProvider/start/stop/
 *   stopAndWait/providerIds/snapshot methods.
 * @param {Function} [options.promotionProof] Trusted proof adapter. Omission
 *   deliberately disables promotion in createFederation (fail closed).
 */
export function createFederationComposition({
  ledger,
  providers,
  monitorFactory,
  promotionProof,
  now = Date.now,
  onEvent,
  onError,
} = {}) {
  if (!ledger || typeof ledger.getEpoch !== "function"
    || typeof ledger.getWorkerForProvider !== "function"
    || typeof ledger.incrementEpoch !== "function") {
    throw new TypeError("composition requires a durable fencing ledger");
  }
  if (!Array.isArray(providers) || providers.length === 0) {
    throw new TypeError("composition requires at least one explicit provider");
  }
  if (typeof monitorFactory !== "function") throw new TypeError("monitorFactory is required");
  if (typeof now !== "function") throw new TypeError("now must be a function");
  if (promotionProof !== undefined && typeof promotionProof !== "function") {
    throw new TypeError("promotionProof must be a function");
  }
  if (onEvent !== undefined && typeof onEvent !== "function") throw new TypeError("onEvent must be a function");
  if (onError !== undefined && typeof onError !== "function") throw new TypeError("onError must be a function");

  const ids = new Set();
  let primaryCount = 0;
  const definitions = providers.map((definition) => {
    if (!definition || typeof definition !== "object") throw new TypeError("provider definition must be an object");
    validateProviderRecord(definition.record);
    if (ids.has(definition.record.id)) throw new TypeError("duplicate provider id");
    ids.add(definition.record.id);
    if (!definition.adapter || typeof definition.adapter.health !== "function") {
      throw new TypeError("each provider requires an explicit health adapter");
    }
    if (!definition.node || typeof definition.node !== "object") {
      throw new TypeError("each provider requires measured node qualification data");
    }
    if (definition.node.providerId !== definition.record.id) {
      throw new TypeError("node providerId must match the provider record id");
    }
    if (definition.role === "primary") primaryCount += 1;
    if (!["primary", "standby", "recovery", "worker"].includes(definition.role)) {
      throw new TypeError("each provider requires one explicit federation role");
    }
    const workloadForRole = { primary: "server", standby: "server", recovery: "recovery", worker: "worker" }[definition.role];
    if (eligibleProviders([definition.record], workloadForRole).length !== 1) {
      throw new TypeError("provider record is not verified and cost-policy eligible for its assigned role");
    }
    const roleQualification = canServeRole(definition.node, definition.role);
    if (!roleQualification.ok) {
      throw new TypeError("provider node does not meet measured compute and persistence requirements for its assigned role");
    }
    return {
      ...definition,
      probeUrl: validateProbeUrl(definition.probeUrl),
    };
  });
  if (primaryCount !== 1) throw new TypeError("exactly one initial primary provider is required");

  // The monitor is created unstarted. Callbacks close over the bridge, which
  // is assigned before the returned runtime can start the monitor.
  let bridge = null;
  const monitor = monitorFactory({
    onAlert: (alert) => bridge?.handleAlert(alert),
    onObservation: (observation) => bridge?.handleObservation(observation),
  });
  if (!monitor || typeof monitor.registerProvider !== "function"
    || typeof monitor.start !== "function" || typeof monitor.stop !== "function"
    || typeof monitor.stopAndWait !== "function" || typeof monitor.providerIds !== "function"
    || typeof monitor.snapshot !== "function") {
    throw new TypeError("monitorFactory must return a complete unstarted monitor");
  }

  const federation = createFederation({ ledger, monitor, now, onEvent, promotionProof });
  for (const definition of definitions) {
    federation.registerProvider(definition);
  }
  bridge = createMonitorFederationBridge({ federation, onError });
  const runtime = createFederationRuntime({ ledger, federation, monitor, bridge, now, onEvent });

  return {
    federation,
    monitor,
    bridge,
    runtime,
    start: () => runtime.start(),
    stop: () => runtime.stop(),
    snapshot: () => runtime.snapshot(),
    get promotionEnabled() { return typeof promotionProof === "function"; },
  };
}
