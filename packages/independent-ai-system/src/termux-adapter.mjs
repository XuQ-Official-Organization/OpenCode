// Termux profile: dispatch via local OpenCode server (fail-closed).
import { ExecutionAdapter, AdapterError } from "./adapter.mjs";

export class TermuxAdapter extends ExecutionAdapter {
  constructor(store, { baseUrl = process.env.IOAIS_OPENCODE_URL ?? "http://127.0.0.1:4096", timeoutMs = 5000, ...opts } = {}) {
    super(store, { profile: "termux", ...opts });
    this.baseUrl = baseUrl; this.timeoutMs = timeoutMs;
  }
  async detectServer() {
    try {
      const res = await fetch(this.baseUrl + "/", { signal: AbortSignal.timeout(this.timeoutMs) });
      return { reachable: res.ok, status: res.status };
    } catch { return { reachable: false, status: 0 }; }
  }
  _externalDispatch(task, ctx) {
    // Real network call is async; the sync base-class hook cannot await.
    // Termux dispatch therefore verifies reachability synchronously-cached
    // via detectServer() in dispatchExternal below; base dispatch() on this
    // class is overridden to await it before delegating.
    return { externalSessionRef: null };
  }
  async dispatch(lease, ctx = {}, idem, now = Date.now()) {
    const probe = await this.detectServer();
    if (!probe.reachable && !ctx.allowUnreachableServerForTest) {
      // Fail closed: no dispatch without the local server. (Tests use MockAdapter.)
      throw new AdapterError("PROVIDER_UNAVAILABLE", `Termux OpenCode server unreachable at ${this.baseUrl}`);
    }
    // SEC-002 (OA-3): network-facing profile — deny by default when no principal
    // context is supplied (adapter-boundary RBAC, independent of the server layer).
    this._authorizeDispatchActor(ctx.actor, { strict: true });
    return super.dispatch(lease, ctx, idem, now);
  }
}

export class MockAdapter extends ExecutionAdapter {
  constructor(store, opts = {}) { super(store, { profile: "mock", ...opts }); }
  _externalDispatch(task, ctx) { return { externalSessionRef: `mock-${task.id}` }; }
}
