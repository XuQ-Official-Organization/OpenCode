// External profile (Phase 10) — Session 1 integration via ExecutionAdapter ONLY.
// STATUS: BLOCKED. Gates: Session 1 G2 (Linux node), G3 (account/staging),
// U4 Cloudflare identity revisit, and a separate owner approval.
// This class deliberately refuses to dispatch until ALL gates are explicitly
// attested in constructor options. A health probe is the only network call.
import { ExecutionAdapter, AdapterError } from "./adapter.mjs";

export const EXTERNAL_GATES = ["session1_g2_linux_node", "session1_g3_account_staging", "u4_identity_revisit", "owner_approval"];
export function missingExternalGates(gates = {}) {
  return EXTERNAL_GATES.filter((g) => gates[g] !== true);
}

export class ExternalAdapter extends ExecutionAdapter {
  constructor(store, { endpoint = null, timeoutMs = 5000, gates = {}, ...opts } = {}) {
    super(store, { profile: "external", ...opts });
    this.endpoint = endpoint;
    this.timeoutMs = timeoutMs;
    this.gates = gates;
  }
  async capabilities() {
    const caps = await super.capabilities();
    return { ...caps, profiles: ["external-blocked"],
      external: { endpointConfigured: Boolean(this.endpoint), gatesSatisfied: missingExternalGates(this.gates).length === 0,
        missingGates: missingExternalGates(this.gates), note: "Phase 10 BLOCKED until Session 1 G2/G3 + U4 + owner approval" } };
  }
  async detectServer() {
    if (!this.endpoint) return { reachable: false, status: 0, reason: "no endpoint configured" };
    try {
      const res = await fetch(this.endpoint.replace(/\/$/, "") + "/health", { signal: AbortSignal.timeout(this.timeoutMs) });
      return { reachable: res.ok, status: res.status };
    } catch { return { reachable: false, status: 0 }; }
  }
  async dispatch(lease, ctx = {}, idem, now = Date.now()) {
    const missing = missingExternalGates({ ...this.gates, ...(ctx.gates ?? {}) });
    if (!this.endpoint || missing.length)
      throw new AdapterError("BLOCKED_EXTERNAL_PROFILE",
        `external profile BLOCKED: missing [${missing.join(", ")}]${this.endpoint ? "" : " and endpoint"} — Session 1 gates + owner approval required`);
    // SEC-002 (OA-3): this profile's authorize()-equivalent at the adapter
    // boundary is UNCONDITIONAL dispatch refusal — no principal, however
    // authenticated (ctx.actor supplied or not), may dispatch until the live
    // Session-1 wire exists. This is the strictest deny-by-default form:
    // the boundary rejects every caller, principal or not.
    // Even with gates attested, live Session-1 wire protocol is NOT implemented
    // here (no Session 1 code is imported or copied). Fail closed rather than fake it.
    throw new AdapterError("BLOCKED_EXTERNAL_PROFILE",
      "gate attestation accepted but live external wire implementation is intentionally absent in this build; implement against ExecutionAdapter v1.0.0 only after Session 1 release");
  }
}
