// v1 efficiency & crypto agility (§34): per-verified-task footprint metrics
// from the existing cost ledger + task tables, and versioned crypto-suite
// descriptors for long-term migration (post-quantum-ready path: new suites are
// additive descriptors; manifests record which suite produced them).
import { v1Error } from "./contracts.mjs";
import { auditCostLedger } from "./v1-cost-ledger.mjs";

export const CRYPTO_SUITES = {
  "ioais-v1": {
    suite: "ioais-v1", suite_version: 1,
    encryption: "aes-256-gcm", hash: "sha-256", signature: "ed25519", kdf: "scrypt",
    key_length_bits: 256, nonce_bytes: 12, tag_bytes: 16,
    forward_compatible_with: [], notes: "baseline v1 suite; post-quantum KEM/signature suites register additively as ioais-v2+",
  },
};

// Versioned descriptor for manifests/exports: records exactly which crypto
// suite produced an artifact so future migrations can verify/translate.
export function cryptoSuiteDescriptor({ suiteId = "ioais-v1" } = {}) {
  const suite = CRYPTO_SUITES[suiteId];
  if (!suite) throw v1Error("VALIDATION_ERROR", `unknown crypto suite ${String(suiteId).slice(0, 40)}`);
  return { ...suite, described_at: Date.now() };
}

export function registerCryptoSuite(descriptor) {
  if (!descriptor || typeof descriptor.suite !== "string" || !Number.isInteger(descriptor.suite_version)) throw v1Error("VALIDATION_ERROR", "descriptor needs suite + suite_version");
  if (CRYPTO_SUITES[descriptor.suite]) throw v1Error("CONFLICT", `suite ${descriptor.suite} already registered`);
  CRYPTO_SUITES[descriptor.suite] = { ...descriptor };
  return { registered: true, suite: descriptor.suite };
}

// Per-verified-task efficiency: tokens/calls/bytes per COMPLETED task, from
// the $0-enforced cost ledger. Efficiency = more verified tasks per unit of
// resource, which is the honest metric that keeps rising under $0 ceilings.
export function computeTaskEfficiency(db, { now = Date.now(), actor = "efficiency" } = {}) {
  const completed = Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_tasks WHERE status='completed'").get().c);
  const entries = Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_cost_entries").get().c);
  const sum = (kind) => Number(db.prepare("SELECT COALESCE(SUM(amount),0) AS s FROM ioais_v1_cost_entries WHERE kind=?").get(kind).s);
  const tokensIn = sum("tokens_in");
  const tokensOut = sum("tokens_out");
  const calls = sum("model_calls");
  const toolCalls = sum("tool_calls");
  const ledger = auditCostLedger(db, { now, actor });
  const perTask = completed > 0 ? {
    tokens_in_per_task: tokensIn / completed,
    tokens_out_per_task: tokensOut / completed,
    model_calls_per_task: calls / completed,
    tool_calls_per_task: toolCalls / completed,
  } : null;
  return {
    computed_at: now,
    completed_tasks: completed,
    ledger_entries: entries,
    totals: { tokens_in: tokensIn, tokens_out: tokensOut, model_calls: calls, tool_calls: toolCalls },
    per_completed_task: perTask,
    zero_cost_verified: ledger.ok,
    ledger_violations: ledger.violations.length,
    note: "efficiency ratios are only meaningful over completed verified work; $0 enforced at ledger level",
  };
}