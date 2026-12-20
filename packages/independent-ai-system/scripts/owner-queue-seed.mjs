#!/usr/bin/env node
// owner-queue-seed.mjs — seed the persistent owner action queue with every
// currently known owner-gated item, then print the wake-up summary.
// Run: node scripts/owner-queue-seed.mjs [--json out.json]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openV1Store, seedOwnerPrincipal } from "../src/v1-store.mjs";
import { enqueueOwnerAction, listOwnerQueue, resolveOwnerAction, ownerWakeSummary } from "../src/v1-owner-queue.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const DB_PATH = join(here, "..", "data", "owner-queue.sqlite");
const NOW = Date.now();
const OWNER = "principal-owner";
const isOwner = (p) => p === OWNER;

const jsonOut = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : null;

mkdirSync(dirname(DB_PATH), { recursive: true });
const { db, close } = openV1Store({ path: DB_PATH });
seedOwnerPrincipal(db, { principalId: OWNER, displayName: "Synthetic Owner", now: NOW });

// Idempotent seed: resolve any prior pending seeds with the same titles, re-enqueue fresh.
const prior = listOwnerQueue(db, { status: "pending", limit: 500 });
for (const item of prior) {
  if (item.title.startsWith("[seed]")) {
    resolveOwnerAction(db, { id: item.id, resolution: "re-seeded by owner-queue-seed run", actor: OWNER, isOwnerPrincipal: isOwner, now: NOW });
  }
}

const SEEDS = [
  {
    kind: "device_capture", urgency: "high",
    title: "[seed] PIN-001..012 real-device capture of the exact pinned OpenCode Android build",
    detail: { unblocks: ["TC-FR-PRV-008-POS", "TC-NFR-UX-001-POS"], captures: ["client_package", "client_version", "client_build", "channel", "server_version", "plugin_version", "api_schema_digest"] },
    evidenceRefs: ["EV-NFR-COMP-001-BND", "EV-NFR-UX-001-POS"],
  },
  {
    kind: "budget_approval", urgency: "normal",
    title: "[seed] Authorize budget for Tier-B reference benchmarks (vs Astra 6.3 / Fable 5.2)",
    detail: { reason: "Paid reference benchmarks blocked by $0 mandatory-spend policy; superiority claims require executed benchmark evidence" },
    evidenceRefs: ["EV-NFR-PERF-002-NEG"],
  },
  {
    kind: "credential_rotation", urgency: "high",
    title: "[seed] Decide rotation of previously exposed credentials",
    detail: { reason: "Prior credential-output exposure decision is owner-gated; rotation must never be automated without owner approval" },
    evidenceRefs: [],
  },
  {
    kind: "deploy_approval", urgency: "normal",
    title: "[seed] Authorize staging writes / production deployment (Phase 12)",
    detail: { reason: "Production deployment and staging writes require separate explicit owner authorization per action" },
    evidenceRefs: ["EV-NFR-COST-001-POS"],
  },
  {
    kind: "approval_decision", urgency: "normal",
    title: "[seed] Approve or deny external MCP server execution",
    detail: { reason: "External MCP execution disabled pending separate owner approval ($0/fail-closed policy)" },
    evidenceRefs: [],
  },
  {
    kind: "policy_decision", urgency: "normal",
    title: "[seed] Approve recovery of original Session 2 workspace (missing/archived)",
    detail: { reason: "Original Session 2 workspace recovery needs owner approval; no deletion or wholesale rewrite without it" },
    evidenceRefs: [],
  },
  {
    kind: "policy_decision", urgency: "normal",
    title: "[seed] Select no-card host/storage/backup topology and approve Q6 capacity/SLO/RPO/RTO measurement",
    detail: { reason: "Numeric capacity/SLO/RPO/RTO and topology require external/topology evidence; local drills only under $0 policy" },
    evidenceRefs: ["EV-NFR-PERF-001-POS"],
  },
  {
    kind: "approval_decision", urgency: "normal",
    title: "[seed] Approve execution sandbox for live six-gate pipeline runners (typecheck/test/code execution)",
    detail: { reason: "v1.2 patch pipeline runners are injectable and fail closed; live code-execution gates need explicit owner approval per the original constraint", unblocks: ["live typecheck/test runners", "AST parser integration", "solver/CAS integration"] },
    evidenceRefs: [],
  },
  {
    kind: "approval_decision", urgency: "normal",
    title: "[seed] Phase 10 live Session 1 wire: resolve gates G2 (qualified node) + G3 (staging accounts/credentials) + U4 (identity) and approve external-profile integration",
    detail: { reason: "Per BLOCKERS_AND_APPROVALS.md + MASTER_CHECKLIST.md (audit/SESSION1_GATES.md): ExternalAdapter stays fail-closed and refuses dispatch without G2/G3/U4 + separate owner approval. Session 1 code stays untouched until then. Compatibility at code/schema level is already proven (additive migrations, zero Session 1 file modifications, 100/100 baseline tests pass with all v1 migrations applied).", gates: ["G2", "G3", "U4"], reference: "audit/SESSION1_GATES.md" },
    evidenceRefs: ["EV-NFR-COMP-001-BND"],
  },
  {
    kind: "approval_decision", urgency: "high",
    title: "[seed] Approve baseline security-fix batch: SEC-001 (GET route authz), SEC-002 (adapter RBAC), SEC-003 (knowledge body.actorId), SEC-004 (UI innerHTML XSS), AI-003 (quota tx + error propagation), AI-004 (full-context egress), WRK-002 (admission cap), WRK-003 (single-tx plan), DATA-005 (retrieval filtering)",
    detail: { reason: "All findings REPRODUCED with cited file:line paths in docs/independent-opencode-ai-system/AUDIT_RECONCILIATION_AND_READINESS.md. Fixes require modifying baseline tracked files (server.mjs, adapter.mjs, registry.mjs, orchestrator.mjs, ui/index.html) which the session preservation rule forbids without explicit owner approval. v1-layer mitigations for AI-003/AI-004/WRK-002/WRK-003/SEC-005 are already implemented and tested; the baseline fixes close the legacy paths for deployments still using them.", findings: ["SEC-001", "SEC-002", "SEC-003", "SEC-004", "AI-003", "AI-004", "WRK-002", "WRK-003", "DATA-005"], reference: "docs/independent-opencode-ai-system/AUDIT_RECONCILIATION_AND_READINESS.md" },
    evidenceRefs: ["EV-NFR-SEC-001-POS", "EV-NFR-SEC-004-NEG"],
  },
];

let enqueued = 0;
for (const seed of SEEDS) {
  enqueueOwnerAction(db, { kind: seed.kind, title: seed.title, detail: seed.detail, evidenceRefs: seed.evidenceRefs, urgency: seed.urgency, now: NOW, actor: OWNER, role: "owner" });
  enqueued += 1;
}

const summary = ownerWakeSummary(db, { now: NOW, actor: OWNER });
console.log(`Seeded ${enqueued} owner actions into ${DB_PATH}`);
console.log(`Wake-up summary: pending_total=${summary.pending_total}`);
console.log(`  by_urgency: ${JSON.stringify(summary.pending_by_urgency)}`);
console.log(`  by_kind: ${JSON.stringify(summary.pending_by_kind)}`);
console.log(`  pending_approvals: ${summary.pending_approvals}, active_emergency_stops: ${summary.active_emergency_stops}`);
for (const item of summary.items) {
  console.log(`  [${item.urgency}] ${item.kind}: ${item.title}`);
}

if (jsonOut) {
  writeFileSync(jsonOut, JSON.stringify({ generated_at: new Date(NOW).toISOString(), db_path: DB_PATH, summary, queue: listOwnerQueue(db, { status: "pending", limit: 500 }) }, null, 2));
  console.log(`JSON snapshot written to ${jsonOut}`);
}
close();