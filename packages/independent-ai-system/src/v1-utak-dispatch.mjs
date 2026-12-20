// v1-utak-dispatch.mjs — UTAK wiring layer: composes the three standalone utak
// modules (identity, resilience, gateway) into ONE dispatch path.
//
//   runUtakDispatch(db, {...}):
//     1. IDENTITY  — renderSystemPrompt(identityKey) prepended as a system
//                    message (fail-closed: a render error refuses the dispatch;
//                    no half-templated prompt ever reaches a provider)
//     2. ROUTING   — healthAwareRouting(providerHints): tripped (open) circuits
//                    are skipped, healthy preferred (circuit-breaker layer)
//     3. DISPATCH  — dispatchGateway per candidate; ALL existing guards stay
//                    (egress/qualification/quota/$0 cost enforcement unchanged)
//     4. OUTCOMES  — health signals (PROVIDER_UNAVAILABLE, TIMEOUT) feed the
//                    circuit breaker; hard guard rejections (SECRET/COST/
//                    PROTOCOL/policy) rethrow WITHOUT polluting provider health;
//                    QUOTA_EXHAUSTED tries the next candidate
//     5. AUDIT     — every dispatch audited; result carries the identity version
//                    + final circuit states.
//
// No providerHints ⇒ delegates to dispatchWithFailover (registry order) and
// still records circuit outcomes. $0/local: no model calls happen here — this
// layer only routes and guards; the adapter (mock or live) does the calling.
import { v1Error } from "./contracts.mjs";
import { appendAuditV1 } from "./v1-store.mjs";
import { renderSystemPrompt } from "./v1-identity.mjs";
import { healthAwareRouting, recordProviderOutcome, getCircuitState } from "./v1-resilience.mjs";
import { dispatchGateway, dispatchWithFailover } from "./v1-gateway.mjs";

const HEALTH_ERROR_CODES = new Set(["PROVIDER_UNAVAILABLE", "TIMEOUT"]);
const HARD_STOP_CODES = new Set([
  "COST_VIOLATION", "SECRET_REJECTED", "PROVIDER_PROTOCOL_ERROR",
  "PAID_PROVIDER_REJECTED", "BILLING_PROHIBITED", "DATA_CLASS_BLOCKED", "RBAC_DENIED",
]);
// Skip-and-try-next codes (provider/qualification state, not a hard policy stop
// and not a health signal — no circuit pollution):
const SKIP_CODES = new Set(["QUOTA_EXHAUSTED", "NO_FREE_PROVIDER_AVAILABLE", "QUALIFICATION_REQUIRED"]);

function attachIdentity(request, rendered) {
  const orig = Array.isArray(request.messages) && request.messages.length
    ? request.messages
    : [{ role: "user", content: String(request.prompt ?? request.input ?? "") }];
  return { ...request, messages: [{ role: "system", content: rendered.prompt }, ...orig] };
}

function circuitSnapshot(db, providerIds, now, config) {
  const snap = {};
  for (const pid of providerIds) {
    const s = getCircuitState(db, { providerId: pid, now, config });
    if (s) snap[pid] = s.state;
  }
  return snap;
}

export async function runUtakDispatch(db, {
  request = {}, identityKey = null, identityContext = {},
  providerHints = [], adapters = {},
  taskId = null, dataClass = "D0_PUBLIC", region = "global", capability = "text",
  sourceClasses = [], payload = null, qualificationRef = null, approvalRef = null,
  circuitConfig = {}, now = Date.now(), actor = "utak-dispatch",
} = {}) {
  // 1. Identity (fail-closed)
  let identity = null;
  let finalRequest = request;
  if (identityKey) {
    const rendered = renderSystemPrompt(db, { identityKey, context: identityContext, now });
    identity = { identityKey, version: rendered.version, dataClass: rendered.dataClass };
    finalRequest = attachIdentity(request, rendered);
  }

  const audit = (decision, detail) => appendAuditV1(db, { actor, role: "gateway", action: "utak.dispatch", targetRef: taskId ?? "utak", decision, detail: { identityKey: identity?.identityKey ?? null, identityVersion: identity?.version ?? null, ...detail }, ts: now });

  // 2+3. Health-ordered candidates, or failover delegation when no hints
  if (providerHints.length) {
    const routing = healthAwareRouting(db, { providerIds: providerHints, now, config: circuitConfig });
    const attempts = [];
    for (const skipped of routing.evaluated.filter((e) => !e.available)) attempts.push({ provider_id: skipped.providerId, skipped: "circuit_open" });
    for (const pid of routing.available) {
      const adapter = adapters[pid];
      if (!adapter) { attempts.push({ provider_id: pid, skipped: "no_adapter" }); continue; }
      if (adapter.providerId !== pid) throw v1Error("VALIDATION_ERROR", `adapter/providerId mismatch for ${pid}`);
      // Per-provider qualification (egress gate requires a qualification bound
      // to the destination); explicit qualificationRef wins when given.
      const provRow = db.prepare("SELECT qualification_id FROM ioais_v1_providers WHERE provider_id=?").get(pid);
      const qRef = qualificationRef ?? provRow?.qualification_id ?? null;
      try {
        const response = await dispatchGateway(db, { adapter, request: finalRequest, taskId, dataClass, region, capability, sourceClasses, payload, qualificationRef: qRef, approvalRef, now });
        recordProviderOutcome(db, { providerId: pid, success: true, config: circuitConfig, now, actor, role: "gateway" });
        attempts.push({ provider_id: pid, attempted: true, status: response.status });
        audit(response.status, { providerId: pid, candidates: providerHints.length, attempts: attempts.length });
        return { status: response.status, provider_id: pid, response, identity, attempts, circuit: circuitSnapshot(db, providerHints, now, circuitConfig) };
      } catch (e) {
        const code = e.code ?? "UNKNOWN";
        if (HARD_STOP_CODES.has(code)) { // guard/policy: fail closed, no health pollution, no further attempts
          audit("hard_stop", { providerId: pid, code });
          throw e;
        }
        if (HEALTH_ERROR_CODES.has(code)) recordProviderOutcome(db, { providerId: pid, success: false, config: circuitConfig, now, actor, role: "gateway" });
        attempts.push({ provider_id: pid, attempted: true, failed: code });
        if (!HEALTH_ERROR_CODES.has(code) && !SKIP_CODES.has(code)) throw e; // unexpected: fail closed
        // health error, quota, or qualification state → try the next candidate
      }
    }
    audit("queued_degraded", { attempts: attempts.length, no_paid_fallback: true });
    return { status: "queued_degraded", provider_id: null, reason: "NO_FREE_PROVIDER_AVAILABLE", identity, attempts, no_paid_fallback: true, circuit: circuitSnapshot(db, providerHints, now, circuitConfig) };
  }

  // No hints: delegate to registry failover (each provider's own qualification)
  const out = await dispatchWithFailover(db, { request: finalRequest, taskId, dataClass, region, capability, payload, qualificationRef, approvalRef, adapters, now });
  const attempts = [];
  if (out.provider_id) {
    recordProviderOutcome(db, { providerId: out.provider_id, success: out.status === "completed", config: circuitConfig, now, actor, role: "gateway" });
    attempts.push({ provider_id: out.provider_id, attempted: true, status: out.status });
  }
  for (const a of out.attempts ?? []) {
    if (a.attempt === "failed") {
      recordProviderOutcome(db, { providerId: a.provider_id, success: false, config: circuitConfig, now, actor, role: "gateway" });
      attempts.push({ provider_id: a.provider_id, attempted: true, failed: a.code ?? "FAILED" });
    }
  }
  audit(out.status, { providerId: out.provider_id ?? null, delegated: "failover", attempts: attempts.length });
  return { ...out, identity, circuit: out.provider_id ? getCircuitState(db, { providerId: out.provider_id, now, config: circuitConfig }) : null };
}
