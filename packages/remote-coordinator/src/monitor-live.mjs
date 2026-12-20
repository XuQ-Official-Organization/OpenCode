// Live monitoring & observability (WS-12).
// Fail-closed discipline: a probe failure, a missing prober, or an
// unmeasurable provider yields UNAVAILABLE — never silently NORMAL.
// Monitoring failure must not disable safety enforcement (quota/fencing).
//
// Pure code + injected fetch/timer/clock: no external resources, no
// credentials, no network calls by default. Testable locally (L2). Builds
// on monitor.mjs pure derivations (deriveProviderStates, evaluateCircuitBreaker,
// quotaTrend, classifyFailure, CIRCUIT_STATES).
//
// A Monitor is wired to real prober/alert functions at G3/G6 (live HTTP
// probes, UptimeRobot, pager/Slack webhook). Until then it is a local,
// offline-capable state machine with unit-tested fail-closed transitions.

import {
  deriveProviderStates,
  stateForProvider,
  evaluateCircuitBreaker,
  quotaTrend,
  classifyFailure,
  CIRCUIT_STATES,
  DEFAULT_PROBE_TTL_MS,
} from "./monitor.mjs";
import { quotaState, isAssignable, QUOTA_STATES } from "./quota.mjs";

export const MONITOR_STATES = new Set([
  "HEALTHY",    // all providers assignable, all circuits CLOSED
  "DEGRADED",   // at least one provider WARNING/CRITICAL or circuit HALF_OPEN
  "UNAVAILABLE",// at least one provider UNAVAILABLE or circuit OPEN, or no evidence
]);

export const PROBE_RESULT_STATES = new Set(["ok", "unhealthy", "network", "timeout", "error"]);

const DEFAULT_PROBE_INTERVAL_MS = 60 * 1000; // 1 min; free-tier friendly
const DEFAULT_HEALTH_TTL_MS = 5 * 60 * 1000; // 5 min; older = stale
const DEFAULT_CIRCUIT_FAILURE_THRESHOLD = 3;
const DEFAULT_CIRCUIT_COOLDOWN_MS = 15 * 60 * 1000; // 15 min

/**
 * Classify an HTTP probe outcome. Never throws: network/timeout/parse
 * failures map to stable, secret-free error strings.
 * @returns {ok:boolean, status:number|null, latencyMs:number|null, error:string|null}
 */
export function classifyProbeResult(result) {
  if (!result || typeof result !== "object") {
    return { ok: false, status: null, latencyMs: null, error: "error" };
  }
  const { ok, status, latencyMs, error } = result;
  if (ok === true && Number.isFinite(status) && status >= 200 && status < 400) {
    return { ok: true, status, latencyMs: latencyMs && Number.isFinite(latencyMs) ? latencyMs : null, error: null };
  }
  if (error) {
    const msg = String(error);
    if (/timeout|timed.?out|aborted/i.test(msg)) return { ok: false, status: null, latencyMs: null, error: "timeout" };
    if (/network|connect|econn|unreachable|dns|enotfound|socket/i.test(msg)) return { ok: false, status: null, latencyMs: null, error: "network" };
    return { ok: false, status: null, latencyMs: null, error: "error" };
  }
  // HTTP-level failure (4xx/5xx) without an error string. Preserve measured
  // latency even when the response was unhealthy.
  return {
    ok: false,
    status: status && Number.isFinite(status) ? status : null,
    latencyMs: latencyMs && Number.isFinite(latencyMs) ? latencyMs : null,
    error: "unhealthy",
  };
}

/**
 * Build a health prober over an injected fetch. probe() never throws.
 * @param {object} opts { fetchImpl, timeoutMs }
 */
export function createHealthProber({ fetchImpl = fetch, timeoutMs = 5000, headers = {} } = {}) {
  if (typeof fetchImpl !== "function") throw new TypeError("createHealthProber fetchImpl must be a function");
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError("createHealthProber timeoutMs must be a positive finite number");
  if (!headers || typeof headers !== "object" || Array.isArray(headers)) throw new TypeError("createHealthProber headers must be an object");
  const probeHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!/^[A-Za-z0-9-]+$/.test(name) || typeof value !== "string" || /[\r\n]/.test(value)) {
      throw new TypeError("createHealthProber headers must contain safe string header names and values");
    }
    probeHeaders[name] = value;
  }
  return {
    probe(url, { timeoutMs: perCallTimeoutMs } = {}) {
      const t = perCallTimeoutMs === undefined ? timeoutMs : perCallTimeoutMs;
      if (!Number.isFinite(t) || t <= 0) throw new TypeError("per-call timeoutMs must be a positive finite number");
      if (typeof url !== "string" || url.length === 0) return { ok: false, status: null, latencyMs: null, error: "invalid-url" };
      const start = Date.now();
      const ctrl = new AbortController();
      // Courtesy abort for fetch implementations that honor AbortSignal.
      const guard = setTimeout(() => ctrl.abort(), Math.floor(t));
      guard.unref?.();
      // Hard timeout timer reference so we can clear it on both success and
      // failure paths (fetch impls that ignore AbortSignal still hang without it).
      let hardTimeoutTimerRef = null;
      const hardTimeout = new Promise((_, reject) => {
        hardTimeoutTimerRef = setTimeout(() => reject(new Error("probe-timeout")), Math.floor(t));
      });
      // Always clear both timers regardless of success/failure so no timer
      // leaks and no long-running timer keeps the process alive after the probe
      // result is already determined.
      const cleanup = () => {
        clearTimeout(guard);
        if (hardTimeoutTimerRef) clearTimeout(hardTimeoutTimerRef);
      };
      return Promise.race([
        (async () => {
          const res = await fetchImpl(url, { headers: probeHeaders, signal: ctrl.signal });
          return { ok: res.ok, status: res.status, latencyMs: Date.now() - start, error: null };
        })(),
        hardTimeout.then(() => { throw new Error("probe-timeout"); }),
      ]).then((result) => {
        cleanup();
        return result;
      }).catch((e) => {
        cleanup();
        return classifyProbeResult({ ok: false, status: null, latencyMs: Date.now() - start, error: String(e?.message ?? e) });
      });
    },
  };
}

/**
 * In-memory record of the most recent probe per provider id.
 */
export function createProbeStore() {
  const byId = new Map(); // id -> { at, ok, status, latencyMs, error }
  return {
    record(id, result) { byId.set(id, { at: Date.now(), ...result }); return byId.get(id); },
    get(id) { return byId.get(id); },
    all() { return [...byId.entries()].map(([id, v]) => ({ id, ...v })); },
    clear() { byId.clear(); },
  };
}

/**
 * Derive overall system health from provider states and circuit states.
 * Fail-closed: no providers => UNAVAILABLE; any UNAVAILABLE provider or OPEN
 * circuit => UNAVAILABLE; any WARNING/CRITICAL or HALF_OPEN => DEGRADED;
 * otherwise HEALTHY.
 * @returns {healthy:boolean, state:string, reasons:string[]}
 */
export function deriveSystemHealth({ providers, circuits } = {}) {
  const reasons = [];
  let state = "HEALTHY";
  let healthy = true;

  const prov = providers && typeof providers.get === "function" ? providers : new Map();
  const circ = circuits && typeof circuits.get === "function" ? circuits : new Map();

  if (prov.size === 0) {
    state = "UNAVAILABLE"; healthy = false;
    reasons.push("no-provider-evidence");
  } else {
    for (const [id, s] of prov) {
      if (!s || typeof s !== "object") continue;
      if (s.healthy !== true) {
        // Provider not responding -> system cannot be healthy.
        state = "UNAVAILABLE"; healthy = false;
        reasons.push(`provider-${id}-unavailable`);
      } else if (s.quotaState === "EXHAUSTED") {
        // Fail-closed: no new work at quota exhaustion.
        state = "UNAVAILABLE"; healthy = false;
        reasons.push(`provider-${id}-quota-exhausted`);
      } else if (s.quotaState === "CRITICAL") {
        if (state !== "UNAVAILABLE") { state = "UNAVAILABLE"; healthy = false; }
        reasons.push(`provider-${id}-quota-critical`);
      } else if (s.quotaState === "WARNING") {
        if (state === "HEALTHY") { state = "DEGRADED"; healthy = false; }
        reasons.push(`provider-${id}-quota-warning`);
      }
      // quotaState === "UNAVAILABLE" means "no quota data measured yet" with a
      // responding provider — that is an assignability question (isAssignable),
      // not a health failure. Do not downgrade system health for it.
    }
  }

  for (const [id, c] of circ) {
    if (!c || typeof c !== "object") continue;
    if (c.state === "OPEN") {
      state = "UNAVAILABLE"; healthy = false;
      reasons.push(`circuit-${id}-open`);
    } else if (c.state === "HALF_OPEN") {
      if (state !== "UNAVAILABLE") { state = "DEGRADED"; healthy = false; }
      reasons.push(`circuit-${id}-half-open`);
    }
  }

  if (!MONITOR_STATES.has(state)) state = "UNAVAILABLE";
  return { healthy, state, reasons };
}

/**
 * Quota observable: a provider's used/limit sampled on each tick.
 * @param {object} opts { getUsed, getLimit } — each returns a number (or throws/returns non-finite => treated as unmeasurable)
 */
export function createQuotaObservable({ getUsed, getLimit } = {}) {
  const use = typeof getUsed === "function" ? getUsed : () => { throw new Error("quota-unmeasured"); };
  const lim = typeof getLimit === "function" ? getLimit : () => { throw new Error("quota-unmeasured"); };
  return {
    sample() {
      let used, limit;
      try { used = use(); } catch { used = null; }
      try { limit = lim(); } catch { limit = null; }
      return { used, limit, measurable: Number.isFinite(used) && used >= 0 && Number.isFinite(limit) && limit > 0 };
    },
  };
}

/**
 * Monitor: periodic health probes + quota sampling + circuit-breaker
 * evaluation + state-transition alerting. Fail-closed: a tick that cannot
 * produce evidence leaves existing providers stale => UNAVAILABLE.
 *
 * @param {object} opts
 *   prober: { probe(url) => Promise<{ok,status,latencyMs,error}> } (required)
 *   probeStore: createProbeStore()-compatible (required)
 *   intervalMs: number (default 60000)
 *   ttlMs: number (default DEFAULT_PROBE_TTL_MS)
 *   now: () => number (default Date.now)
 *   onAlert: (alert) => void (optional; called synchronously on transitions)
 *   onObservation: (snapshot) => void (optional; called once per provider per completed tick)
 *   circuitFailureThreshold / circuitCooldownMs: passed to evaluateCircuitBreaker
 *   quotaObservables: Map providerId -> createQuotaObservable()
 */
export function createMonitor({
  prober,
  probeStore,
  store,
  intervalMs = DEFAULT_PROBE_INTERVAL_MS,
  ttlMs = DEFAULT_PROBE_TTL_MS,
  now = Date.now,
  onAlert,
  onObservation,
  circuitFailureThreshold = DEFAULT_CIRCUIT_FAILURE_THRESHOLD,
  circuitCooldownMs = DEFAULT_CIRCUIT_COOLDOWN_MS,
  quotaObservables = new Map(),
} = {}) {
  if (!prober || typeof prober.probe !== "function") throw new TypeError("createMonitor requires prober with probe(url)");
  // Accept either `probeStore` or `store` as the option key (tests and callers vary).
  probeStore = probeStore ?? store;
  if (!probeStore || typeof probeStore.record !== "function" || typeof probeStore.get !== "function") {
    throw new TypeError("createMonitor requires probeStore with record/get");
  }
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) throw new TypeError("intervalMs must be a positive finite number");
  if (!Number.isFinite(ttlMs) || ttlMs < 0) throw new TypeError("ttlMs must be a finite non-negative number");
  if (typeof now !== "function") throw new TypeError("now must be a function");
  if (onAlert !== undefined && typeof onAlert !== "function") throw new TypeError("onAlert must be a function");
  if (onObservation !== undefined && typeof onObservation !== "function") throw new TypeError("onObservation must be a function");
  if (!Number.isFinite(circuitFailureThreshold) || circuitFailureThreshold < 1) throw new TypeError("circuitFailureThreshold must be >= 1");
  if (!Number.isFinite(circuitCooldownMs) || circuitCooldownMs < 0) throw new TypeError("circuitCooldownMs must be >= 0");
  if (!(quotaObservables instanceof Map)) throw new TypeError("quotaObservables must be a Map");

  // providerId -> { probeUrl, events: [{at, ok}], lastState, lastCircuit }
  const providers = new Map();
  let running = false;
  let timer = null;
  const transitions = []; // alert history (bounded)
  const MAX_TRANSITIONS = 1000;

  const emit = (alert) => {
    try {
      if (onAlert) onAlert(alert);
    } catch { /* an alert sink must never break the monitor loop */ }
    transitions.push(alert);
    if (transitions.length > MAX_TRANSITIONS) transitions.shift();
  };

  const registerCircuit = (id) => ({ events: [], state: "CLOSED", lastFailureAt: null });

  /**
   * Register a provider to be monitored. providerId and probeUrl are required.
   * quotaObservable is optional (createQuotaObservable()).
   */
  const registerProvider = ({ providerId, probeUrl, quotaObservable }) => {
    if (typeof providerId !== "string" || providerId.trim() === "") throw new TypeError("providerId required");
    if (typeof probeUrl !== "string" || probeUrl.trim() === "") throw new TypeError("probeUrl required");
    if (quotaObservable !== undefined && (typeof quotaObservable !== "object" || typeof quotaObservable.sample !== "function")) {
      throw new TypeError("quotaObservable must have sample()");
    }
    providers.set(providerId, {
      providerId, probeUrl,
      events: [],
      circuit: registerCircuit(providerId),
      quotaObservable: quotaObservable || null,
      lastProbe: null,
    });
    return providers.get(providerId);
  };

  /**
   * Record a probe outcome for a provider and update its circuit breaker.
   * Returns the provider's derived state snapshot.
   */
  async function observeProvider(id) {
    const p = providers.get(id);
    if (!p) return null;
    let result;
    try { result = await prober.probe(p.probeUrl); } catch (e) {
      result = classifyProbeResult({ ok: false, error: String(e?.message ?? e) });
    }
    const classified = classifyProbeResult(result);
    const at = now();
    p.lastProbe = { at, ...classified };
    probeStore.record(id, { at, ...classified });

    p.events.push({ at, ok: classified.ok === true });
    const circuit = evaluateCircuitBreaker(p.events, {
      now: at,
      failureThreshold: circuitFailureThreshold,
      cooldownMs: circuitCooldownMs,
    });
    p.circuit = circuit;

    let quotaStateValue = "UNAVAILABLE";
    let quota = null;
    if (p.quotaObservable) {
      try {
        const sample = p.quotaObservable.sample();
        if (sample.measurable) {
          quota = { used: sample.used, limit: sample.limit };
          quotaStateValue = quotaState(sample.used, sample.limit);
        }
      } catch { /* unmeasurable quota -> UNAVAILABLE (fail closed) */ }
    }

    const probeSnapshot = { providerId: id, at, healthy: classified.ok === true, latencyMs: classified.latencyMs, error: classified.error, quota };
    const state = deriveProviderStates([probeSnapshot], at, ttlMs).get(id);
    return { providerId: id, probe: probeSnapshot, state, circuit, quotaState: quotaStateValue };
  }

  /**
   * Single monitoring tick: observe every registered provider, derive states,
   * detect transitions, emit alerts. Never throws; failures surface as
   * provider/circuit UNAVAILABLE/OPEN.
   */
  // A slow probe must not allow interval-triggered ticks to overlap.
  // Concurrent callers share the same in-flight observation cycle.
  let tickInFlight = null;
  let lastHealth = null;
  function tick() {
    if (tickInFlight) return tickInFlight;
    const run = runTick();
    tickInFlight = run.finally(() => { tickInFlight = null; });
    return tickInFlight;
  }

  async function runTick() {
    const at = now();
    const snapshots = [];
    for (const id of providers.keys()) {
      try { snapshots.push(await observeProvider(id)); } catch { snapshots.push(null); }
    }
    const providerStates = new Map();
    const circuitStates = new Map();
    for (const s of snapshots) {
      if (!s) continue;
      providerStates.set(s.providerId, s.state);
      circuitStates.set(s.providerId, s.circuit);
      // Transition detection vs previous state/circuit.
      const prev = providers.get(s.providerId);
      const prevState = prev && prev.lastState ? prev.lastState.quotaState : null;
      const prevCircuit = prev && prev.lastCircuit ? prev.lastCircuit.state : null;
      if (prevState !== undefined && prevState !== s.state.quotaState) {
        emit({ type: "provider-quota-transition", providerId: s.providerId, from: prevState, to: s.state.quotaState, at, reason: s.state.source });
      }
      if (prevCircuit !== undefined && prevCircuit !== s.circuit.state) {
        emit({ type: "provider-circuit-transition", providerId: s.providerId, from: prevCircuit, to: s.circuit.state, at, reason: s.circuit.reason });
      }
      // Deliver the full, timestamped observation independently of transition
      // alerts. Quota samples must reach federation even when quota state did
      // not change; otherwise the federation can retain stale quota evidence.
      if (onObservation) {
        try {
          onObservation({
            providerId: s.providerId,
            at: s.probe.at,
            healthy: s.probe.healthy === true,
            quota: s.probe.quota ? { ...s.probe.quota } : null,
            quotaState: s.quotaState,
            circuit: { ...s.circuit },
            state: { ...s.state },
          });
        } catch { /* observation consumers must never break monitoring */ }
      }
      prev.lastState = s.state;
      prev.lastCircuit = s.circuit;
    }
    const health = deriveSystemHealth({ providers: providerStates, circuits: circuitStates });
    const prevHealth = lastHealth;
    lastHealth = health;
    if (prevHealth && prevHealth.state !== health.state) {
      emit({ type: "system-health-transition", from: prevHealth.state, to: health.state, at, reasons: health.reasons });
    }
    return { at, providerStates, circuitStates, health };
  }

  /**
   * Start the periodic tick loop. Idempotent. Returns { started: boolean }.
   * The loop uses setInterval unref'd so it does not hold the process open.
   */
  function start() {
    if (running) return { started: false, reason: "already-running" };
    running = true;
    tick().catch(() => {}); // initial immediate tick
    timer = setInterval(() => { void tick().catch(() => {}); }, Math.floor(intervalMs));
    if (typeof timer.unref === "function") timer.unref();
    return { started: true };
  }

  /** Stop the periodic loop. Idempotent. */
  function stop() {
    if (timer) { clearInterval(timer); timer = null; }
    const wasRunning = running;
    running = false;
    return { stopped: wasRunning };
  }

  /**
   * Stop scheduling ticks and wait for the current probe cycle to finish.
   * This is required before draining asynchronous observation consumers:
   * otherwise an in-flight tick could enqueue bridge work after the drain.
   */
  async function stopAndWait() {
    const result = stop();
    if (tickInFlight) {
      try { await tickInFlight; } catch { /* tick failures are fail-closed */ }
    }
    return result;
  }

  /** Current snapshot without probing: derive from last recorded probes. */
  function snapshot() {
    const at = now();
    const providerStates = new Map();
    const circuitStates = new Map();
    for (const [id, p] of providers) {
      const lp = p.lastProbe;
      if (!lp) {
        providerStates.set(id, { healthy: false, quotaState: "UNAVAILABLE", probeAgeMs: null, source: "no-probe" });
        circuitStates.set(id, { state: "OPEN", consecutiveFailures: 0, lastFailureAt: null, retryAfterAt: null, reason: "no-probe-evidence" });
        continue;
      }
      const age = at - lp.at;
      if (!Number.isFinite(age) || age < 0 || age > ttlMs) {
        providerStates.set(id, { healthy: false, quotaState: "UNAVAILABLE", probeAgeMs: age, source: "stale-probe" });
        circuitStates.set(id, p.circuit);
        continue;
      }
      const probeEntry = { providerId: id, at: lp.at, healthy: lp.ok === true, latencyMs: lp.latencyMs, error: lp.error, quota: lp.quota };
      providerStates.set(id, deriveProviderStates([probeEntry], at, ttlMs).get(id));
      circuitStates.set(id, p.circuit);
    }
    return { at, providerStates, circuitStates, health: deriveSystemHealth({ providers: providerStates, circuits: circuitStates }) };
  }

  /** Alert history (most recent first). */
  function alerts() { return [...transitions].reverse(); }

  /** Providers registered (ids only). */
  function providerIds() { return [...providers.keys()]; }

  return { registerProvider, observeProvider, tick, start, stop, stopAndWait, snapshot, alerts, providerIds, get intervalMs() { return intervalMs; }, get ttlMs() { return ttlMs; } };
}

export { DEFAULT_PROBE_INTERVAL_MS, DEFAULT_HEALTH_TTL_MS, DEFAULT_CIRCUIT_FAILURE_THRESHOLD, DEFAULT_CIRCUIT_COOLDOWN_MS };
