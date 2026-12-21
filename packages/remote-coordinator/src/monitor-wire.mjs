// Live monitor wiring — connects health probes to federation failover.
//
// Probes Render (Main) and Railway (Backup) /livez endpoints on an interval.
// Feeds results to the federation via providerEvent():
//   - "healthy"   → probe ok, circuit CLOSED
//   - "degraded"  → circuit HALF_OPEN
//   - "unavailable" → probe failed, circuit OPEN → triggers failover if writer
//   - "quota-exhausted" / "quota-critical" → quota signals
//
// Fail-closed: probe failures mark provider UNAVAILABLE, never silently NORMAL.
// No external credentials, no network calls by default (fetch injected).
// Owner-only: wiring is configured here; actual activation is G3/G6-gated.

import { createHealthProber, createProbeStore, createMonitor } from "./monitor-live.mjs";
import { deriveProviderStates } from "./monitor.mjs";
import { quotaState, isAssignable } from "./quota.mjs";
import { createFixedProviderRecords } from "./provider-registry.mjs";

// Probe targets: Main → Backup priority order
export const MONITOR_PROVIDERS = [
  { providerId: "render.com", probeUrl: "https://opencode-o3m5.onrender.com/livez", tier: "main" },
  { providerId: "railway.app", probeUrl: "https://opencode-production-8f6cd725.up.railway.app/livez", tier: "backup" },
];

/**
 * Wire a live Monitor to a Federation coordinator.
 * Returns { monitor, prober, probeStore, stop }.
 *
 * @param {object} federation — createFederation() instance
 * @param {object} opts — { intervalMs, ttlMs, fetchImpl }
 */
export function wireMonitorToFederation(federation, {
  intervalMs = 60_000,
  ttlMs = 5 * 60 * 1000,
  fetchImpl = fetch,
} = {}) {
  const prober = createHealthProber({ fetchImpl, timeoutMs: 5000 });
  const probeStore = createProbeStore();

  const monitor = createMonitor({
    prober,
    probeStore,
    intervalMs,
    ttlMs,
    onAlert: (alert) => {
      // Route monitor alerts to federation provider events for failover.
      switch (alert.type) {
        case "provider-circuit-transition": {
          const { providerId, from, to, reason } = alert;
          const p = MONITOR_PROVIDERS.find((x) => x.providerId === providerId);
          if (!p) break;
          if (to === "OPEN") {
            federation.providerEvent(providerId, "unavailable");
          } else if (to === "HALF_OPEN") {
            federation.providerEvent(providerId, "degraded");
          } else if (to === "CLOSED") {
            federation.providerEvent(providerId, "healthy");
          }
          break;
        }
        case "provider-quota-transition": {
          const { providerId, to } = alert;
          const p = MONITOR_PROVIDERS.find((x) => x.providerId === providerId);
          if (!p) break;
          if (to === "EXHAUSTED") {
            federation.providerEvent(providerId, "quota-exhausted");
          } else if (to === "CRITICAL") {
            federation.providerEvent(providerId, "quota-critical");
          }
          break;
        }
        case "system-health-transition": {
          // System-level alert — logged but does not directly trigger failover.
          // Failover is driven by individual provider events.
          break;
        }
      }
    },
  });

  // Register each provider with the monitor
  for (const p of MONITOR_PROVIDERS) {
    monitor.registerProvider({ providerId: p.providerId, probeUrl: p.probeUrl });
  }

  // Also register providers with the federation (initial state: unknown/UNAVAILABLE)
  for (const p of MONITOR_PROVIDERS) {
    federation.providerEvent(p.providerId, "unavailable");
  }

  const start = () => monitor.start();
  const stop = () => monitor.stop();

  return { monitor, prober, probeStore, start, stop, intervalMs, ttlMs };
}

/**
 * Create provider records for monitored providers (for federation.registerProvider).
 * Uses provider-registry tier assignments.
 */
export function createMonitoredProviderRecords() {
  return createFixedProviderRecords();
}
