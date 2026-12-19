// Compute-node qualification (WS-04) and safe draining (WS-05).
// Qualification is evidence-based: a node record alone never qualifies it —
// flags below must be MEASURED/reported by the node adapter (L3 at G3).
// The Android-binary lesson is encoded: only linux osv builds qualify.

import { FREE_CLASSES, STRICT_FORBIDDEN_CLASSES } from "./registry.mjs";

export const NODE_ROLES = new Set(["primary", "standby", "worker", "recovery"]);

const DEFAULT_REQUIREMENTS = {
  minDiskGb: 20,
  allowedArch: ["arm64", "x64"],
  requiredBinaryKind: "linux",
  requirePersistentDisk: true,
  requireDaemonAllowed: true,
  requireNoSleep: true,
  // x86_64 official builds need SSE4.2/popcnt/AVX/AVX2 (research baseline)
  requiredCpuFlagsX64: ["sse4_2", "popcnt", "avx", "avx2"],
};

/**
 * node: { id, providerId, account, region, hostId, arch, cpuFlags[],
 *         binaryKind: "linux"|"android"|"other", diskGb, persistentDisk,
 *         daemonAllowed, sleepPolicy: "none"|..., freeClass, quotaState }
 * req: partial override of DEFAULT_REQUIREMENTS.
 * Returns { qualified, failures: [], warnings: [] } — failures are hard rejects.
 */
export function evaluateNodeQualification(node, req = {}) {
  const R = { ...DEFAULT_REQUIREMENTS, ...req };
  const failures = [];
  const warnings = [];
  if (!node || typeof node !== "object") return { qualified: false, failures: ["node record missing"], warnings };
  const identOk = (v) => typeof v === "string" && v.trim() !== "";
  if (!Array.isArray(R.allowedArch) || !R.allowedArch.includes(node.arch)) failures.push(`arch not supported for pinned build: ${node.arch}`);
  if (node.binaryKind !== R.requiredBinaryKind) {
    failures.push(`binary kind must be ${R.requiredBinaryKind} (got: ${node.binaryKind}) — Android/other builds cannot run as the Linux server`);
  }
  if (node.arch === "x64" && Array.isArray(node.cpuFlags)) {
    if (!Array.isArray(R.requiredCpuFlagsX64)) {
      failures.push("invalid x64 CPU flag requirement");
    } else {
      for (const f of R.requiredCpuFlagsX64) {
        if (!node.cpuFlags.includes(f)) failures.push(`missing required x64 CPU flag: ${f}`);
      }
    }
  } else if (node.arch === "x64") {
    failures.push("x64 CPU flags unreported — cannot qualify without measurement");
  }
  if (R.requirePersistentDisk && node.persistentDisk !== true) failures.push("no persistent disk");
  // Finite measurements only: NaN/Infinity disk sizes and a malformed
  // minDiskGb requirement must never read as satisfying the threshold
  // (NaN < min is false — the classic fail-open comparison trap).
  if (!Number.isFinite(R.minDiskGb) || R.minDiskGb <= 0) failures.push("invalid disk requirement");
  else if (typeof node.diskGb !== "number" || !Number.isFinite(node.diskGb) || node.diskGb < R.minDiskGb) failures.push(`persistent disk ${node.diskGb}GB < required ${R.minDiskGb}GB`);
  if (R.requireDaemonAllowed && node.daemonAllowed !== true) failures.push("provider does not permit long-lived daemons (serverless/sleeping runtimes rejected)");
  if (R.requireNoSleep && node.sleepPolicy !== "none") failures.push(`node sleeps/suspends idle processes: ${node.sleepPolicy}`);
  if (!identOk(node.account) || !identOk(node.region) || !identOk(node.hostId)) failures.push("account/region/hostId required (independence tracking)");
  // Strict-$0 cost policy is part of qualification, not merely scheduling:
  // a forbidden or unknown free class can never qualify a node, and a node
  // already recorded at CRITICAL+ quota cannot serve a role.
  if (!FREE_CLASSES.has(node.freeClass)) failures.push(`unknown freeClass: ${node.freeClass}`);
  else if (STRICT_FORBIDDEN_CLASSES.has(node.freeClass)) failures.push(`strict-$0 policy forbids freeClass ${node.freeClass}`);
  if (node.quotaState !== undefined && node.quotaState !== "NORMAL" && node.quotaState !== "WARNING") {
    failures.push(`quota state ${node.quotaState} is not assignable`);
  }
  return { qualified: failures.length === 0, failures, warnings };
}

/** Role eligibility on top of base qualification. */
export function canServeRole(node, role, req) {
  if (!NODE_ROLES.has(role)) throw new TypeError(`unknown node role: ${role}`);
  const q = evaluateNodeQualification(node, req);
  if (!q.qualified) return { ok: false, qualification: q };
  if ((role === "primary" || role === "standby") && node.persistenceVerified !== true) {
    return { ok: false, qualification: q, reason: "writer roles require persistenceVerified=true (restore-tested snapshot lineage)" };
  }
  return { ok: true, qualification: q };
}

/**
 * Safe drain plan (WS-05): checkpointed task work may be reassigned; the
 * session writer is NEVER drain-migrated by the scheduler (fencing protocol
 * only); un-checkpointed running work pauses.
 * tasks: [{ taskId, kind: "server"|"worker"|..., state, checkpointRef }]
 */
export function planNodeDrain(tasks) {
  const actions = [];
  for (const t of tasks) {
    if (t.kind === "server") {
      actions.push({ taskId: t.taskId, action: "PAUSE_AND_ALERT", reason: "writer relocation requires fencing protocol, not drain" });
    } else if (t.checkpointRef) {
      actions.push({ taskId: t.taskId, action: "REASSIGN_AFTER_CHECKPOINT" });
    } else {
      actions.push({ taskId: t.taskId, action: "PAUSE", reason: "no checkpoint available" });
    }
  }
  return { actions };
}
