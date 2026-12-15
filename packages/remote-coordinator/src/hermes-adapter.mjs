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
export function createHermesRunner({
  spawnImpl = spawn,
  binary = HERMES_BINARY,
  killGraceMs = 5_000,
  maxOutputBytes = HERMES_MAX_OUTPUT_BYTES,
} = {}) {
  if (!Number.isFinite(killGraceMs) || killGraceMs < 0) throw new TypeError("killGraceMs must be a finite non-negative number");
  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes <= 0) throw new TypeError("maxOutputBytes must be a positive integer");

  async function run(invocation, { signal, timeoutMs } = {}) {
    assertRunnerInvocation(invocation);
    const budgetMs = invocation.runBudgetSec * 1000;
    const effectiveTimeoutMs = timeoutMs === undefined ? budgetMs : timeoutMs;
    if (!Number.isFinite(effectiveTimeoutMs) || effectiveTimeoutMs <= 0 || effectiveTimeoutMs > budgetMs) {
      throw new TypeError("timeoutMs must be positive and within the invocation run-budget");
    }
    const startedAt = Date.now();
    const child = spawnImpl(binary, invocation.args, { shell: false, stdio: ["ignore", "pipe", "pipe"] });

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
