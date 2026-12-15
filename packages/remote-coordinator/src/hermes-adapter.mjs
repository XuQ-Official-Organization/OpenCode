// Hermes Agent adapter (WS-17) — coordinator-bound execution boundary.
//
// Design authority: docs/implementation/HERMES_AGENT_INTEGRATION.md. The
// coordinator ledger remains authoritative for task ownership, approval,
// quota, and audit; Hermes is a downstream executor invoked only through
// this adapter. Grounded in the locally verified Hermes CLI surface
// (v0.23.6 canary): `hermes chat --query-file <file> --oneshot` with
// --format text|stream-json, -t/--toolsets, --safe-mode, --run-budget,
// --max-turns, -m/--model, --provider, --in DIR.
//
// Hard rules enforced here:
//  - argv-array spawn only (shell:false); the prompt travels via
//    --query-file, never shell-interpreted text.
//  - --safe-mode always; --yolo / --api-key / --base-url / --accept-hooks
//    are refused even if a caller hand-builds an invocation.
//  - Toolsets are an explicit coordinator allow-list (non-empty, token
//    shaped); model/provider are policy values (token shaped, no URLs).
//  - No credential is ever placed on argv or copied into Hermes config
//    files (~/.hermes/.env copying is forbidden by design).
//  - Hard timeout (run-budget) + abort-signal cancellation with
//    SIGTERM->SIGKILL escalation; unconfirmed exit never counts success.
//  - All surfaced output/stderr is secret-redacted; malformed output is
//    a classified failure, never a throw into dispatch.
//
// Evidence: LEVEL 2 (unit tests with an injected spawn double). Real
// Hermes execution is L3 and requires an approved pinned-runtime env.

import { spawn } from "node:child_process";
import { redactSecrets } from "./redact.mjs";
import { isAssignable } from "./quota.mjs";
import { SENSITIVE_OPERATIONS } from "./ledger.mjs";

export const HERMES_BINARY = "hermes";
export const HERMES_MAX_OUTPUT_BYTES = 1_048_576;

const TASK_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const FORBIDDEN_ARGS = new Set(["--yolo", "--api-key", "--base-url", "--accept-hooks", "--pass-session-id"]);

function hasControlOrWhitespace(value) {
  return typeof value !== "string" || value.length === 0 || /[\0\r\n]/.test(value);
}

/** Extract the version token from `hermes --version` output. Pure. */
export function parseHermesVersion(versionOutput) {
  if (typeof versionOutput !== "string") return null;
  const match = versionOutput.match(/Hermes Agent v?(\d+\.\d+\.\d+[^\s·]*)/);
  return match ? match[1] : null;
}

/**
 * Discovery/compatibility gate (design doc §Discovery): the installed
 * runtime version must EXACTLY match the coordinator-pinned expected
 * version. Missing/unparseable/mismatched evidence fails closed.
 */
export function verifyHermesRuntime({ versionOutput, expectedVersion } = {}) {
  const errors = [];
  if (typeof expectedVersion !== "string" || !/^\d+\.\d+\.\d+[^\s]*$/.test(expectedVersion)) {
    errors.push("expectedVersion must be a pinned Hermes version token (e.g. 0.23.6+canary.20261204T064749Z)");
  }
  const version = parseHermesVersion(versionOutput);
  if (version === null) errors.push("could not parse Hermes version from `--version` output — runtime unverified");
  else if (errors.length === 0 && version !== expectedVersion) {
    errors.push(`Hermes version mismatch: installed ${version} !== pinned ${expectedVersion} — refusing (re-qualify the pinned build first)`);
  }
  return { ok: errors.length === 0, version, expectedVersion: expectedVersion ?? null, errors };
}

/**
 * Build a validated Hermes one-shot invocation. Pure; returns
 * { ok:false, errors } instead of throwing on bad policy input.
 */
export function buildHermesInvocation({
  taskId,
  queryFile,
  toolsets,
  model,
  provider,
  runBudgetSec = 600,
  maxTurns,
  workDir,
  format = "stream-json",
} = {}) {
  const errors = [];
  if (typeof taskId !== "string" || !TASK_ID_RE.test(taskId)) {
    errors.push("taskId must be a coordinator ledger task id (single token)");
  }
  if (hasControlOrWhitespace(queryFile) || queryFile === "-") {
    errors.push("queryFile must be a local file path (never stdin '-', never shell text)");
  }
  if (!Array.isArray(toolsets) || toolsets.length === 0) {
    errors.push("toolsets must be a non-empty explicit allow-list (default-deny: no implicit Hermes defaults)");
  } else if (!toolsets.every((t) => typeof t === "string" && TOKEN_RE.test(t))) {
    errors.push("each toolset must be a single token (Hermes toolset names only)");
  }
  if (model !== undefined && (typeof model !== "string" || !MODEL_RE.test(model) || model.includes("://"))) {
    errors.push("model must be a policy model token (no whitespace, no URL)");
  }
  if (provider !== undefined && (typeof provider !== "string" || !TOKEN_RE.test(provider))) {
    errors.push("provider must be a policy provider token (no whitespace, no URL)");
  }
  if (!Number.isInteger(runBudgetSec) || runBudgetSec < 1 || runBudgetSec > 3600) {
    errors.push("runBudgetSec must be an integer within 1..3600");
  }
  if (maxTurns !== undefined && (!Number.isInteger(maxTurns) || maxTurns < 1 || maxTurns > 500)) {
    errors.push("maxTurns must be an integer within 1..500 when supplied");
  }
  if (workDir !== undefined && hasControlOrWhitespace(workDir)) {
    errors.push("workDir must be a single-line path when supplied");
  }
  if (!["text", "stream-json"].includes(format)) {
    errors.push('format must be "text" or "stream-json"');
  }
  if (errors.length > 0) return { ok: false, errors };

  const args = [
    "chat",
    "--query-file", queryFile,
    "--oneshot", "-Q",
    "--format", format,
    "--safe-mode",
    "--run-budget", String(runBudgetSec),
    "-t", toolsets.join(","),
  ];
  if (model !== undefined) args.push("-m", model);
  if (provider !== undefined) args.push("--provider", provider);
  if (maxTurns !== undefined) args.push("--max-turns", String(maxTurns));
  if (workDir !== undefined) args.push("--in", workDir);

  return { ok: true, taskId, binary: HERMES_BINARY, args, format, runBudgetSec };
}

/** Parse Hermes output without throwing. Malformed lines are counted. */
export function parseHermesOutput(text, format) {
  const input = typeof text === "string" ? text : "";
  if (format !== "stream-json") {
    return { format: "text", events: [], malformedLines: 0, text: input };
  }
  const events = [];
  let malformedLines = 0;
  for (const line of input.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    try {
      events.push(JSON.parse(trimmed));
    } catch {
      malformedLines += 1;
    }
  }
  return { format: "stream-json", events, malformedLines, text: input };
}

/** Pure outcome classification. Malformed evidence never reads success. */
export function classifyHermesOutcome({ exitCode, timedOut = false, cancelled = false, spawnError = false, outputTooLarge = false, malformedLines = 0, outputPresent = false } = {}) {
  if (cancelled) return { outcome: "cancelled", retryable: false };
  if (timedOut) return { outcome: "timeout", retryable: false };
  if (outputTooLarge) return { outcome: "output_too_large", retryable: false };
  if (spawnError) return { outcome: "spawn_error", retryable: true };
  if (exitCode !== 0) return { outcome: "failed", retryable: false };
  if (malformedLines > 0 || !outputPresent) return { outcome: "malformed_output", retryable: false };
  return { outcome: "succeeded", retryable: false };
}

function assertRunnerInvocation(invocation) {
  if (!invocation || invocation.ok !== true || !Array.isArray(invocation.args)) {
    throw new TypeError("Hermes runner requires a buildHermesInvocation() result with ok:true");
  }
  for (const arg of invocation.args) {
    if (FORBIDDEN_ARGS.has(arg)) {
      throw new TypeError(`Hermes invocation contains forbidden flag ${arg} — refused (policy: safe-mode only, no argv secrets)`);
    }
  }
  if (!invocation.args.includes("--safe-mode")) {
    throw new TypeError("Hermes invocation must carry --safe-mode");
  }
}

/**
 * Create a Hermes runner with injected spawn (tests use a process double;
 * production uses child_process.spawn with shell:false).
 * run(invocation, { signal, timeoutMs }) -> redacted result record.
 * timeoutMs is a test/ops override bounded by the invocation run-budget.
 */
export const HERMES_ENV_ALLOWLIST = ["PATH", "HOME", "LANG", "LC_ALL", "TERM", "TZ", "TMPDIR", "XDG_CACHE_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME"];

/**
 * Build the child Hermes environment from an explicit allow-list. The
 * coordinator's full environment is NEVER inherited: secrets present in
 * the coordinator process env (tokens, keys) must not flow into Hermes or
 * its tool subprocesses. Hermes authentication stays in Hermes' own
 * config / external secret sources — never copied via env either.
 */
export function hermesChildEnv(sourceEnv = process.env, allowlist = HERMES_ENV_ALLOWLIST) {
  const env = {};
  for (const name of allowlist) {
    if (typeof sourceEnv?.[name] === "string") env[name] = sourceEnv[name];
  }
  return env;
}

export function createHermesRunner({
  spawnImpl = spawn,
  binary = HERMES_BINARY,
  killGraceMs = 5_000,
  maxOutputBytes = HERMES_MAX_OUTPUT_BYTES,
  envAllowlist = HERMES_ENV_ALLOWLIST,
} = {}) {
  if (!Number.isFinite(killGraceMs) || killGraceMs < 0) throw new TypeError("killGraceMs must be a finite non-negative number");
  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes <= 0) throw new TypeError("maxOutputBytes must be a positive integer");
  if (!Array.isArray(envAllowlist) || !envAllowlist.every((n) => typeof n === "string" && /^[A-Z][A-Z0-9_]*$/.test(n))) {
    throw new TypeError("envAllowlist must be an array of environment variable names");
  }

  async function run(invocation, { signal, timeoutMs } = {}) {
    assertRunnerInvocation(invocation);
    const budgetMs = invocation.runBudgetSec * 1000;
    const effectiveTimeoutMs = timeoutMs === undefined ? budgetMs : timeoutMs;
    if (!Number.isFinite(effectiveTimeoutMs) || effectiveTimeoutMs <= 0 || effectiveTimeoutMs > budgetMs) {
      throw new TypeError("timeoutMs must be positive and within the invocation run-budget");
    }
    const startedAt = Date.now();
    const child = spawnImpl(binary, invocation.args, { shell: false, stdio: ["ignore", "pipe", "pipe"], env: hermesChildEnv(process.env, envAllowlist) });

    let stdout = "";
    let stderr = "";
    let outputBytes = 0;
    let timedOut = false;
    let cancelled = false;
    let spawnError = false;
    let outputTooLarge = false;
    let settled = false;
    let killTimer = null;
    let escalationTimer = null;

    const terminate = () => {
      try { child.kill("SIGTERM"); } catch { /* already gone */ }
      escalationTimer = setTimeout(() => { try { child.kill("SIGKILL"); } catch { /* already gone */ } }, killGraceMs);
    };

    const timer = setTimeout(() => { timedOut = true; terminate(); }, effectiveTimeoutMs);
    const onAbort = () => { cancelled = true; terminate(); };
    if (signal) {
      if (signal.aborted) cancelled = true;
      else signal.addEventListener?.("abort", onAbort, { once: true });
    }

    const collect = (isStdout) => (chunk) => {
      const text = Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
      outputBytes += Buffer.byteLength(text);
      if (outputBytes > maxOutputBytes) {
        if (!outputTooLarge) { outputTooLarge = true; terminate(); }
        return;
      }
      if (isStdout) stdout += text; else stderr += text;
    };
    child.stdout?.on("data", collect(true));
    child.stderr?.on("data", collect(false));

    const completion = new Promise((resolve) => {
      const finish = (exitCode) => {
        if (settled) return;
        settled = true;
        resolve(exitCode);
      };
      child.on?.("error", () => { spawnError = true; finish(null); });
      child.on?.("exit", (code) => finish(typeof code === "number" ? code : null));
      // Test doubles may expose emitExit-style synchronous completion via exit.
      if (cancelled) terminate();
    });

    const exitCode = await completion;
    clearTimeout(timer);
    if (killTimer) clearTimeout(killTimer);
    if (escalationTimer) clearTimeout(escalationTimer);
    signal?.removeEventListener?.("abort", onAbort);

    const parsed = parseHermesOutput(stdout, invocation.format);
    const { outcome, retryable } = classifyHermesOutcome({
      exitCode,
      timedOut,
      cancelled,
      spawnError,
      outputTooLarge,
      malformedLines: parsed.malformedLines,
      outputPresent: stdout.trim() !== "",
    });

    return {
      taskId: invocation.taskId,
      outcome,
      retryable,
      exitCode,
      durationMs: Date.now() - startedAt,
      timedOut,
      cancelled,
      malformedLines: parsed.malformedLines,
      eventsCount: parsed.events.length,
      output: redactSecrets(parsed.text),
      stderr: redactSecrets(stderr).slice(-4096),
    };
  }

  return { run };
}

let hermesLeaseCounter = 0;

/**
 * Coordinator-bound Hermes dispatcher (WS-17 dispatch wiring).
 *
 * Fail-closed gate order — the Hermes process is spawned ONLY after every
 * gate passes (a denial never reaches the network/process):
 *   1. invocation policy (buildHermesInvocation: toolset allow-list etc.)
 *   2. quota: isAssignable(quotaState) — CRITICAL/EXHAUSTED/UNAVAILABLE/
 *      unknown/missing states never dispatch new work
 *   3. ledger: task must exist
 *   4. approval: sensitive operations (ledger SENSITIVE_OPERATIONS or
 *      requiresApproval) need an approved, task-bound approval record,
 *      atomically consumed BEFORE lease/run (replay denied)
 *   5. lease: enrolled-worker CAS acquire (includes the ledger's recorded
 *      quota backstop) + startRunning fencing checks
 * On Hermes success the task is completed through the fenced ledger write;
 * on any Hermes failure the lease is left for the expiry sweep — never
 * marked succeeded. Denials/executions are audit-logged on the ledger.
 */
export function createHermesDispatcher({ ledger, runner, workerId = "hermes-worker" } = {}) {
  if (!ledger || typeof ledger.getTask !== "function" || typeof ledger.acquireLease !== "function") {
    throw new TypeError("Hermes dispatcher requires a coordinator ledger");
  }
  if (!runner || typeof runner.run !== "function") {
    throw new TypeError("Hermes dispatcher requires a Hermes runner (createHermesRunner)");
  }
  if (typeof workerId !== "string" || workerId.trim() === "") {
    throw new TypeError("Hermes dispatcher workerId must be a non-empty string");
  }

  async function dispatch({
    taskId,
    invocation: invocationInput,
    quotaState,
    approvalId = null,
    requiresApproval = false,
    now,
    leaseTtlMs,
    signal,
    timeoutMs,
  } = {}) {
    const at = Number.isFinite(now) ? now : Date.now();
    const deny = (stage, reason, extra = {}) => {
      const task = typeof taskId === "string" ? ledger.getTask(taskId) : null;
      if (task) {
        try { ledger.audit(at, workerId, "hermes.dispatch_denied", { taskId, workerId, detail: { stage, reason } }); } catch { /* audit best-effort on deny path */ }
      }
      return { outcome: "policy_denied", stage, reason, spawned: false, taskId: taskId ?? null, ledgerState: task?.state ?? null, ...extra };
    };

    const invocation = buildHermesInvocation({ ...invocationInput, taskId });
    if (!invocation.ok) return deny("invocation", "invocation policy refused", { errors: invocation.errors });

    if (!isAssignable(quotaState)) return deny("quota", `quota state ${String(quotaState)} is not assignable (CRITICAL+ or unknown)`);

    const task = ledger.getTask(taskId);
    if (!task) return deny("ledger", "task not found in coordinator ledger");

    const needsApproval = requiresApproval === true || SENSITIVE_OPERATIONS.has(task.operation);
    if (needsApproval) {
      if (!approvalId || typeof approvalId !== "string") return deny("approval", "sensitive Hermes dispatch requires approvalId (server-side approval record)");
      const approval = ledger.getApproval(approvalId);
      if (!approval || approval.task_id !== taskId) return deny("approval", "approval record missing or bound to another task");
      if (approval.decision !== "approved") return deny("approval", `approval decision is ${String(approval.decision)} (must be approved)`);
      const consumed = ledger.consumeApproval(approvalId, at);
      if (!consumed.ok) return deny("approval", "approval consumption refused (already consumed or expired)");
    }

    const ttl = leaseTtlMs === undefined ? invocation.runBudgetSec * 1000 + 60_000 : leaseTtlMs;
    if (!Number.isFinite(ttl) || ttl <= 0) return deny("lease", "leaseTtlMs must be a positive finite number");
    hermesLeaseCounter += 1;
    const leaseId = `hermes-${taskId}-${at}-${hermesLeaseCounter}`;
    const lease = ledger.acquireLease(taskId, workerId, leaseId, ttl, at);
    if (!lease.ok) return deny("lease", "lease acquisition refused (task not SCHEDULED, worker unenrolled/revoked, or recorded quota backstop)");

    const started = ledger.startRunning(taskId, leaseId, workerId, at);
    if (!started.ok) return deny("start", "startRunning fencing check refused");

    const result = await runner.run(invocation, { signal, timeoutMs });
    let ledgerComplete = false;
    if (result.outcome === "succeeded") {
      const done = ledger.complete(taskId, leaseId, workerId, `hermes:${taskId}:events=${result.eventsCount}`, at);
      ledgerComplete = done.ok === true;
    } else {
      try { ledger.audit(at, workerId, "hermes.dispatch_failed", { taskId, workerId, detail: { outcome: result.outcome } }); } catch { /* best-effort */ }
    }
    return {
      ...result,
      stage: "executed",
      spawned: true,
      ledgerComplete,
      ledgerState: ledger.getTask(taskId)?.state ?? null,
    };
  }

  return { dispatch };
}
