// v1-resilience.mjs — UTAK Option 2: provider circuit-breaker + health-aware
// routing (ATCM-0 Layer 4 "Provider Mesh & Resilience" gap). The baseline
// gateway only had MANUAL markProviderFailure; this adds AUTOMATIC resilience:
//   - Circuit states: closed (healthy) → open (tripped after failure threshold)
//     → half_open (probe after cooldown) → closed (recovered) | open (re-tripped).
//   - Lazy half-open transition on read (no background job needed; $0/local).
//   - healthAwareRouting: prefer closed, then half_open, exclude open — so a
//     tripped provider is not hammered while it recovers.
//   - Manual owner reset; audited state transitions.
// Fail-closed honesty: a provider with NO recorded circuit state is treated as
// available (never-tripped) — the first call must not be refused for lacking
// history. Tripped (open) providers are excluded from routing.
import { v1Error } from "./contracts.mjs";
import { tx, appendAuditV1 } from "./v1-store.mjs";

const STATE_RANK = { closed: 0, half_open: 1, open: 2 };
const DEFAULTS = { failureThreshold: 3, cooldownMs: 30_000, halfOpenSuccessesNeeded: 1 };

function normalizeConfig(config = {}) {
  const t = Number.isInteger(config.failureThreshold) && config.failureThreshold > 0 ? config.failureThreshold : DEFAULTS.failureThreshold;
  const c = Number.isInteger(config.cooldownMs) && config.cooldownMs >= 0 ? config.cooldownMs : DEFAULTS.cooldownMs;
  const h = Number.isInteger(config.halfOpenSuccessesNeeded) && config.halfOpenSuccessesNeeded > 0 ? config.halfOpenSuccessesNeeded : DEFAULTS.halfOpenSuccessesNeeded;
  return { failureThreshold: t, cooldownMs: c, halfOpenSuccessesNeeded: h };
}

function ensureRow(db, providerId, cfg, now) {
  let row = db.prepare("SELECT * FROM ioais_v1_circuit_state WHERE provider_id=?").get(providerId);
  if (!row) {
    db.prepare(`INSERT INTO ioais_v1_circuit_state(provider_id,state,consecutive_failures,cooldown_ms,failure_threshold,half_open_successes_needed,updated_at)
      VALUES (?,'closed',0,?,?,?,?)`).run(providerId, cfg.cooldownMs, cfg.failureThreshold, cfg.halfOpenSuccessesNeeded, now);
    row = db.prepare("SELECT * FROM ioais_v1_circuit_state WHERE provider_id=?").get(providerId);
  }
  return row;
}

/**
 * recordProviderOutcome — feed a success/failure for a provider; updates the
 * circuit. Trips open at failureThreshold consecutive failures; half-open
 * probes recover after cooldown. Returns the updated state row.
 */
export function recordProviderOutcome(db, { providerId, success, config = {}, now = Date.now(), actor = "gateway", role = "gateway" } = {}) {
  if (!providerId) throw v1Error("VALIDATION_ERROR", "providerId required");
  if (typeof success !== "boolean") throw v1Error("VALIDATION_ERROR", "success must be boolean");
  const cfg = normalizeConfig(config);
  return tx(db, () => {
    const rowRaw = ensureRow(db, providerId, cfg, now);
    // Respect persisted per-provider config; only override when explicitly given.
    const failureThreshold = Number.isInteger(config.failureThreshold) ? config.failureThreshold : rowRaw.failure_threshold;
    const cooldownMs = Number.isInteger(config.cooldownMs) ? config.cooldownMs : rowRaw.cooldown_ms;
    const halfOpenSuccessesNeeded = Number.isInteger(config.halfOpenSuccessesNeeded) ? config.halfOpenSuccessesNeeded : rowRaw.half_open_successes_needed;
    // Lazy open → half_open on outcome recording too: a worker may report an
    // outcome without a prior state read; past cooldown it probes.
    let row0 = rowRaw;
    if (row0.state === "open" && row0.opened_at != null && now - row0.opened_at >= cooldownMs) {
      db.prepare("UPDATE ioais_v1_circuit_state SET state='half_open', half_open_successes=0, updated_at=? WHERE provider_id=? AND state='open'").run(now, providerId);
      appendAuditV1(db, { actor, role, action: "circuit.half_open", targetRef: providerId, decision: "half_open", detail: { cooldownMs }, ts: now });
      row0 = db.prepare("SELECT * FROM ioais_v1_circuit_state WHERE provider_id=?").get(providerId);
    }
    let { state, consecutive_failures: cf, opened_at: opened, half_open_successes: hos, total_trips: trips, last_failure_at: lastFail } = row0;
    let transition = null;
    if (success) {
      if (state === "half_open") { hos += 1; if (hos >= halfOpenSuccessesNeeded) { state = "closed"; cf = 0; hos = 0; opened = null; transition = "closed"; } }
      else if (state === "closed") { cf = 0; }
      // success while open: no-op (open stays until cooldown elapses → half_open on read)
    } else {
      cf += 1; lastFail = now;
      if (state === "closed" && cf >= failureThreshold) { state = "open"; opened = now; trips += 1; hos = 0; transition = "open"; }
      else if (state === "half_open") { state = "open"; opened = now; trips += 1; hos = 0; transition = "open"; }
    }
    db.prepare(`UPDATE ioais_v1_circuit_state SET state=?, consecutive_failures=?, last_failure_at=?, opened_at=?, half_open_successes=?, total_trips=?, cooldown_ms=?, failure_threshold=?, half_open_successes_needed=?, updated_at=? WHERE provider_id=?`)
      .run(state, cf, lastFail, opened, hos, trips, cooldownMs, failureThreshold, halfOpenSuccessesNeeded, now, providerId);
    if (transition) appendAuditV1(db, { actor, role, action: `circuit.${transition}`, targetRef: providerId, decision: transition, detail: { consecutiveFailures: cf, totalTrips: trips }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_circuit_state WHERE provider_id=?").get(providerId);
  });
}

/** getCircuitState — lazy: an open circuit past cooldown reads as half_open (probe allowed). */
export function getCircuitState(db, { providerId, now = Date.now(), config = {} } = {}) {
  let row = db.prepare("SELECT * FROM ioais_v1_circuit_state WHERE provider_id=?").get(providerId);
  if (!row) return null;
  // Respect the persisted cooldown unless explicitly overridden.
  const cooldownMs = Number.isInteger(config.cooldownMs) ? config.cooldownMs : row.cooldown_ms;
  if (row.state === "open" && row.opened_at != null && now - row.opened_at >= cooldownMs) {
    row = tx(db, () => {
      db.prepare("UPDATE ioais_v1_circuit_state SET state='half_open', half_open_successes=0, updated_at=? WHERE provider_id=? AND state='open'").run(now, providerId);
      appendAuditV1(db, { actor: "gateway", role: "gateway", action: "circuit.half_open", targetRef: providerId, decision: "half_open", detail: { cooldownMs }, ts: now });
      return db.prepare("SELECT * FROM ioais_v1_circuit_state WHERE provider_id=?").get(providerId);
    });
  }
  return row;
}

/** isProviderAvailable — open ⇒ unavailable; closed/half_open/no-history ⇒ available. */
export function isProviderAvailable(db, { providerId, now = Date.now(), config = {} } = {}) {
  const row = getCircuitState(db, { providerId, now, config });
  if (!row) return true; // never-tripped → available (first call not refused for lack of history)
  return row.state !== "open";
}

/**
 * healthAwareRouting — order candidate providers by circuit health:
 * closed first (fewest consecutive failures), then half_open, open excluded.
 * Composable with eligibility routing (this is the resilience layer).
 */
export function healthAwareRouting(db, { providerIds = [], now = Date.now(), config = {} } = {}) {
  if (!Array.isArray(providerIds)) throw v1Error("VALIDATION_ERROR", "providerIds must be array");
  const evaluated = providerIds.map((pid) => {
    const row = getCircuitState(db, { providerId: pid, now, config });
    const state = row?.state ?? "closed";
    return { providerId: pid, state, consecutiveFailures: row?.consecutive_failures ?? 0, available: state !== "open" };
  });
  const sorted = [...evaluated].sort((a, b) => (STATE_RANK[a.state] - STATE_RANK[b.state]) || (a.consecutiveFailures - b.consecutiveFailures));
  return {
    available: sorted.filter((e) => e.available).map((e) => e.providerId),
    tripped: sorted.filter((e) => !e.available).map((e) => e.providerId),
    evaluated: sorted,
  };
}

/** resetCircuit — owner-gated manual recovery (forces closed). */
export function resetCircuit(db, { providerId, actor = "principal-owner", role = "owner", now = Date.now(), reason = "manual_reset" } = {}) {
  if (!["owner", "administrator"].includes(role)) throw v1Error("RBAC_DENIED", "only owner/administrator may reset a circuit");
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_circuit_state WHERE provider_id=?").get(providerId);
    if (!row) throw v1Error("NOT_FOUND", "no circuit state for provider");
    db.prepare("UPDATE ioais_v1_circuit_state SET state='closed', consecutive_failures=0, opened_at=NULL, half_open_successes=0, updated_at=? WHERE provider_id=?").run(now, providerId);
    appendAuditV1(db, { actor, role, action: "circuit.reset", targetRef: providerId, decision: "closed", detail: { reason }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_circuit_state WHERE provider_id=?").get(providerId);
  });
}

/** circuitHealthSummary — fleet-wide resilience snapshot. */
export function circuitHealthSummary(db) {
  const rows = db.prepare("SELECT * FROM ioais_v1_circuit_state").all();
  return {
    providers: rows.length,
    closed: rows.filter((r) => r.state === "closed").length,
    half_open: rows.filter((r) => r.state === "half_open").length,
    open: rows.filter((r) => r.state === "open").length,
    totalTrips: rows.reduce((a, r) => a + r.total_trips, 0),
  };
}
