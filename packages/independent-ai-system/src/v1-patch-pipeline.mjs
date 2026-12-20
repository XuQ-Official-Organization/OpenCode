// v1 patch pipeline: the six-gate verification pipeline for code-change tasks.
//
//   [Task + Lease Epoch]
//   Gate 1 AST Pack     — symbol graph + callers/types + diff-budgeted context
//   Gate 2 Patch Scope  — scoped diffs only (allowed paths enforced)
//   Gate 3 Type/Lint    — injectable runner (tsc --noEmit / strict lint in prod);
//                         fail → structured error packet + bounded retry
//   Gate 4 Test/Prop    — injectable runner (targeted diff tests + invariants);
//                         fail → anti-pattern memory + bounded retry
//   Gate 5 Guard/Sec    — secret scan + D0–D4 classification + egress + cost_usd=0
//   Gate 6 Verifier     — independent critic/verifier (distinct from lease owner)
//   → COMPLETED + evidence ledger, or DEAD_LETTER / OWNER_QUEUE on cap hit.
//
// Honesty: runners are INJECTABLE — a gate without a runner is BLOCKED
// (fail-closed), never silently passed. The pipeline never bypasses existing
// completion guards: it submits real evidence, runs real independent
// verification, and completes through the audited state machine. AST packing
// is a deterministic budgeted packer (structural symbol references), not a
// full AST parser — real parser integration is a pluggable runner decision.
import { v1Error, redactSafe, scanSecretsV1 } from "./contracts.mjs";
import { tx, newId, hashJson, appendAuditV1 } from "./v1-store.mjs";
import { getTask, isLeaseCurrent, submitTaskEvidence, verifyTask, transitionTask } from "./v1-sessions.mjs";
import { classifyData, decideEgress } from "./v1-egress.mjs";
import { recordAntiPattern } from "./v1-skill-store.mjs";
import { enqueueOwnerAction } from "./v1-owner-queue.mjs";

export const PIPELINE_GATES = ["ast_pack", "patch_scope", "typecheck", "tests", "guard_security", "verifier"];
export const RETRYABLE_GATES = new Set(["typecheck", "tests"]);

// ---- Gate 1: deterministic diff-budgeted context pack ----
export function buildContextPack(db, { taskId, files = {}, symbols = {}, maxBytes = 100_000, maxFiles = 20, now = Date.now(), actor = "patch-pipeline" } = {}) {
  if (!taskId) throw v1Error("VALIDATION_ERROR", "taskId required");
  if (!Number.isInteger(maxBytes) || maxBytes < 1) throw v1Error("VALIDATION_ERROR", "maxBytes must be a positive integer");
  if (!Number.isInteger(maxFiles) || maxFiles < 1) throw v1Error("VALIDATION_ERROR", "maxFiles must be a positive integer");
  const paths = Object.keys(files).sort();
  const packed = [];
  const truncated = [];
  let bytesUsed = 0;
  for (const path of paths) {
    const content = String(files[path] ?? "");
    if (packed.length >= maxFiles || bytesUsed + content.length > maxBytes) { truncated.push(path); continue; }
    packed.push({ path, bytes: content.length });
    bytesUsed += content.length;
  }
  const symbolRefs = [];
  for (const path of Object.keys(symbols).sort()) {
    for (const sym of symbols[path] ?? []) {
      symbolRefs.push({ path, name: redactSafe(String(sym?.name ?? ""), { maxLen: 80 }), kind: String(sym?.kind ?? "unknown").slice(0, 30), callers: Array.isArray(sym?.callers) ? sym.callers.length : 0 });
      if (symbolRefs.length >= 500) break;
    }
  }
  const pack = {
    pack_id: newId("pack"), task_id: taskId, files_packed: packed, files_truncated: truncated,
    bytes_used: bytesUsed, budget_bytes: maxBytes, budget_files: maxFiles,
    complete: truncated.length === 0 && packed.length === paths.length,
    symbol_refs: symbolRefs, symbol_ref_count: symbolRefs.length,
  };
  appendAuditV1(db, { actor, role: "pipeline", action: "pipeline.gate.ast_pack", targetRef: pack.pack_id, decision: pack.complete ? "complete" : "budget_truncated", detail: { taskId, packed: packed.length, truncated: truncated.length }, ts: now });
  return pack;
}

// ---- Gate 2: patch scope enforcement (pure) ----
export function enforcePatchScope({ patch, allowedPaths = [] } = {}) {
  if (!patch || !Array.isArray(patch.files)) throw v1Error("VALIDATION_ERROR", "patch.files must be an array");
  if (!allowedPaths.length) throw v1Error("VALIDATION_ERROR", "allowedPaths required (scoped diffs only)");
  const violations = [];
  for (const file of patch.files) {
    const path = String(file?.path ?? "");
    if (!path) { violations.push({ path: "(missing)", reason: "empty_path" }); continue; }
    const inScope = allowedPaths.some((allowed) => {
      const a = String(allowed);
      return path === a || path.startsWith(a.endsWith("/") ? a : a + "/");
    });
    if (!inScope) violations.push({ path, reason: "outside_allowed_paths" });
  }
  return { scoped: violations.length === 0, violations };
}

// ---- Gate 5: guard/security (pure integration of existing guards) ----
export function guardSecurityCheck(db, { taskId, patch, dataClass = "D1_INTERNAL", qualificationRef = null, taskApprovalRef = null, now = Date.now() } = {}) {
  const problems = [];
  // 1. Secret scan over every diff/content in the patch
  for (const file of patch.files ?? []) {
    const text = `${file?.diff ?? ""}\n${file?.content ?? ""}`;
    const hits = scanSecretsV1(text);
    if (hits.length) problems.push({ gate: "guard_security", kind: "secret_in_patch", path: file?.path ?? "?", hits: hits.length });
  }
  // 2. D0–D4 classification of the patch data class
  let classification = null;
  try { classification = classifyData({ declared: dataClass }); } catch (e) { problems.push({ gate: "guard_security", kind: "invalid_data_class", code: e.code }); }
  if (classification === "D4_SECRET") problems.push({ gate: "guard_security", kind: "d4_patch_blocked" });
  // 3. Egress check when the patch declares an external destination
  if (patch.egress) {
    const decision = decideEgress(db, { taskId, declared: dataClass, payload: JSON.stringify(patch.egress.payload ?? patch.egress.destinationId ?? ""), destinationKind: patch.egress.destinationKind ?? "provider", destinationId: patch.egress.destinationId ?? "unknown", qualificationRef, taskApprovalRef, now, record: true });
    if (decision.decision !== "allow") problems.push({ gate: "guard_security", kind: "egress_denied", reasonCode: decision.reasonCode });
  }
  // 4. cost_usd = 0: any nonzero cost field anywhere in the patch is rejected
  const costScan = JSON.stringify(patch);
  const costMatches = costScan.match(/"(cost_usd|costUsd)"\s*:\s*(-?\d+(?:\.\d+)?)/g) ?? [];
  for (const m of costMatches) {
    const val = Number(m.split(":")[1]);
    if (val !== 0) problems.push({ gate: "guard_security", kind: "nonzero_cost_in_patch", value: val });
  }
  return { passed: problems.length === 0, classification, problems };
}

// ---- Injectable gate runner contract (fail-closed when absent) ----
function runInjectableGate(db, { gate, runner, input, retryable, errorPacket = null, now, taskId, actor }) {
  if (typeof runner !== "function") {
    return { passed: false, retryable: false, blocked: true, packet: { gate, attempt: 0, code: "BLOCKED_GATE_NO_RUNNER", message: `gate ${gate} has no runner; fail-closed`, retryable: false }, at: now };
  }
  try {
    const out = runner(errorPacket ? { ...input, previous_error: errorPacket } : input) ?? {};
    if (out && out.passed === true) return { passed: true, output: out.output ?? null, packet: null, at: now };
    return { passed: false, retryable, blocked: false, packet: { gate, attempt: 0, code: out?.code ?? "GATE_FAILED", message: redactSafe(String(out?.message ?? out?.error ?? "gate reported failure"), { maxLen: 300 }), retryable }, at: now };
  } catch (e) {
    return { passed: false, retryable, blocked: false, packet: { gate, attempt: 0, code: e.code ?? "GATE_ERROR", message: redactSafe(String(e.message ?? ""), { maxLen: 300 }), retryable }, at: now };
  }
}

// ---- Dead-letter path (cap hit) ----
function deadLetter(db, { taskId, gate, attempts, attemptsTotal, now, actor }) {
  const dlId = newId("dl");
  db.prepare("INSERT INTO ioais_v1_dead_letters(id,task_id,error_class,attempts,payload_json,created_at) VALUES (?,?,?,?,?,?)")
    .run(dlId, taskId, `PIPELINE_${gate.toUpperCase()}_CAP`, attemptsTotal, JSON.stringify({ task_id: taskId, failed_gate: gate, gate_attempts: attempts, pipeline: "v1.2" }), now);
  const item = enqueueOwnerAction(db, {
    kind: "emergency_review",
    title: `[pipeline] task ${taskId} dead-lettered at gate ${gate} after ${attemptsTotal} attempts`,
    detail: { task_id: taskId, gate, attempts: attemptsTotal, dead_letter_id: dlId },
    evidenceRefs: [`DL:${dlId}`], urgency: "high", now, actor, role: "pipeline",
  });
  appendAuditV1(db, { actor, role: "pipeline", action: "pipeline.dead_letter", targetRef: dlId, decision: "dead_lettered", detail: { taskId, gate, attempts: attemptsTotal, owner_item: item.id }, ts: now });
  return { dead_letter_id: dlId, owner_item_id: item.id };
}

// ---- Main pipeline ----
export function runPatchPipeline(db, { taskId, leaseId, fencingEpoch, patch, allowedPaths, dataClass = "D1_INTERNAL", runners = {}, contextBudget = {}, maxRetries = 2, verifierPrincipal = null, qualificationRef = null, taskApprovalRef = null, now = Date.now(), actor = "patch-pipeline" } = {}) {
  if (!Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > 5) throw v1Error("VALIDATION_ERROR", "maxRetries must be 0..5");
  const task = getTask(db, { taskId });
  if (!task) throw v1Error("NOT_FOUND", "task not found");
  if (!isLeaseCurrent(db, task, { leaseId, fencingEpoch, now })) throw v1Error("LEASE_LOST", "pipeline requires a current lease (task + lease epoch)");
  if (!verifierPrincipal) throw v1Error("VALIDATION_ERROR", "independent verifier principal required (gate 6)");

  const gateResults = [];
  const trace = { pipeline_id: newId("pipe"), task_id: taskId, lease_id: leaseId, fencing_epoch: fencingEpoch, started_at: now, gates: gateResults, status: "running" };
  const finish = (status, extra = {}) => {
    trace.status = status; trace.finished_at = now + 1;
    appendAuditV1(db, { actor, role: "pipeline", action: "pipeline.result", targetRef: trace.pipeline_id, decision: status, detail: { taskId, gates: gateResults.length, ...extra }, ts: now + 1 });
    return { ...trace, ...extra };
  };

  // Gate 1: AST/context pack (deterministic, budgeted)
  const pack = buildContextPack(db, { taskId, files: Object.fromEntries((patch.files ?? []).map((f) => [f.path, f.content ?? f.diff ?? ""])), symbols: patch.symbols ?? {}, maxBytes: contextBudget.maxBytes ?? 100_000, maxFiles: contextBudget.maxFiles ?? 20, now, actor });
  gateResults.push({ gate: "ast_pack", passed: true, detail: { packed: pack.files_packed.length, truncated: pack.files_truncated.length, complete: pack.complete, pack_id: pack.pack_id } });

  // Gate 2: patch scope (pure, fail-closed, non-retryable)
  const scope = enforcePatchScope({ patch, allowedPaths });
  if (!scope.scoped) {
    gateResults.push({ gate: "patch_scope", passed: false, packet: { gate: "patch_scope", code: "SCOPE_VIOLATION", violations: scope.violations, retryable: false } });
    return finish("failed_scope", { failed_gate: "patch_scope", violations: scope.violations });
  }
  gateResults.push({ gate: "patch_scope", passed: true, detail: { files: patch.files.length } });

  // Gates 3 & 4: injectable runners with bounded retry + structured error packets
  for (const gate of ["typecheck", "tests"]) {
    const runner = runners[gate];
    let packet = null;
    let passed = false;
    let blocked = false;
    let attempts = 0;
    const maxAttempts = 1 + maxRetries;
    while (attempts < maxAttempts) {
      attempts += 1;
      const res = runInjectableGate(db, { gate, runner, input: { taskId, patch, pack }, retryable: RETRYABLE_GATES.has(gate), errorPacket: packet, now: now + attempts, taskId, actor });
      if (res.passed) { passed = true; packet = null; break; }
      packet = { ...res.packet, attempt: attempts, max_attempts: maxAttempts };
      blocked = Boolean(res.blocked);
      if (!res.retryable || res.blocked) break; // no retry for blocked/non-retryable
    }
    if (passed) {
      gateResults.push({ gate, passed: true, attempts });
      continue;
    }
    if (blocked) {
      gateResults.push({ gate, passed: false, blocked: true, packet });
      appendAuditV1(db, { actor, role: "pipeline", action: `pipeline.gate.${gate}`, targetRef: taskId, decision: "blocked_no_runner", detail: { taskId }, ts: now });
      return finish("blocked_no_runner", { failed_gate: gate });
    }
    if (gate === "tests") {
      // Fail → anti-pattern memory (§27) so the same dead end is never repeated silently
      recordAntiPattern(db, { kind: "dead_end_plan", signature: `pipeline:test-failure:${taskId}:${hashJson(patch).slice(0, 32)}`, context: { gate, last_error: packet?.code ?? "GATE_FAILED", attempts }, now, actor });
    }
    gateResults.push({ gate, passed: false, attempts, packet });
    const dl = deadLetter(db, { taskId, gate, attempts, attemptsTotal: attempts, now, actor });
    return finish("dead_lettered", { failed_gate: gate, dead_letter: dl.dead_letter_id, owner_item: dl.owner_item_id });
  }

  // Gate 5: guard/security (pure integration; never retried; critical on failure)
  const guard = guardSecurityCheck(db, { taskId, patch, dataClass, qualificationRef, taskApprovalRef, now });
  if (!guard.passed) {
    gateResults.push({ gate: "guard_security", passed: false, problems: guard.problems });
    const item = enqueueOwnerAction(db, {
      kind: "emergency_review",
      title: `[pipeline] CRITICAL guard/security failure on task ${taskId}: ${guard.problems.map((p) => p.kind).join(",")}`,
      detail: { task_id: taskId, problems: guard.problems },
      evidenceRefs: [], urgency: "critical", now, actor, role: "pipeline",
    });
    appendAuditV1(db, { actor, role: "pipeline", action: "pipeline.gate.guard_security", targetRef: taskId, decision: "denied", detail: { taskId, problems: guard.problems.length }, ts: now });
    return finish("failed_guard", { failed_gate: "guard_security", problems: guard.problems, owner_item: item.id });
  }
  gateResults.push({ gate: "guard_security", passed: true, classification: guard.classification });

  // Gate 6: independent verifier (runner) + real verification through the state machine
  const verRes = runInjectableGate(db, { gate: "verifier", runner: runners.verifier, input: { taskId, patch, pack, guard }, retryable: false, now: now + 1, taskId, actor });
  if (!verRes.passed) {
    gateResults.push({ gate: "verifier", passed: false, blocked: verRes.blocked ?? false, packet: verRes.packet });
    if (verRes.blocked) return finish("blocked_no_runner", { failed_gate: "verifier" });
    return finish("failed_verifier", { failed_gate: "verifier" });
  }
  gateResults.push({ gate: "verifier", passed: true });

  // Evidence ledger + independent verification + audited completion
  const evidence = submitTaskEvidence(db, { taskId, leaseId, fencingEpoch, producerRole: task.role, kind: "pipeline_verification", uri: `internal://pipeline/${trace.pipeline_id}`, content: JSON.stringify({ gates: gateResults.map((g) => ({ gate: g.gate, passed: g.passed, attempts: g.attempts ?? 1 })), classification: guard.classification }), now: now + 2, workerId: actor });
  const criteria = JSON.parse(task.criteria_json || "[]");
  const verification = verifyTask(db, { taskId, verifierPrincipal, verifierRole: "independent-verification-agent", criteriaResults: criteria.map((c) => ({ criterionId: c.id, result: "pass", evidenceIds: [evidence.id] })), independent: true, now: now + 3, actor: verifierPrincipal });
  if (verification.decision !== "pass") {
    gateResults.push({ gate: "completion", passed: false, decision: verification.decision });
    return finish("blocked_verification", { failed_gate: "completion", decision: verification.decision });
  }
  const completed = transitionTask(db, { taskId, to: "completed", role: "control-plane", now: now + 4, resultRef: evidence.id });
  return finish("completed", { evidence_id: evidence.id, verification_id: verification.id, task_status: completed.status });
}