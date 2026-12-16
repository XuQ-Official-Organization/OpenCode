# Phase 0 — 23-Module Implementation Matrix (audited state)

Statuses use Master Prompt §2.4. "TESTED" = executed tests in this repo pass.
Every module also reviewed for: auth, security, error paths, observability.

| # | Module | Impl | Tests | Audit notes / remaining |
|---|--------|------|-------|-------------------------|
| 1 | Intent & Context | TESTED | TESTED | intent.mjs deterministic parse; ambiguity flagged, never invented. Model-based intent = PARTIAL (no provider call in local profile). |
| 2 | Reasoning Engine | PARTIAL | TESTED (core) | reasoning.mjs pipeline (trivial/complex/ambiguous). No live-model reasoning in $0 local profile; hidden CoT never exposed. |
| 3 | Strategic Planning | TESTED (core) | TESTED | planner.mjs DAG/criteria; quota-aware planning PARTIAL (quota ledger exists, planner doesn't consume live quota). |
| 4 | Task Decomposition | TESTED | TESTED | Hierarchical deps at claim + topo batches; cycle rejected. |
| 5 | AI Workforce Registry | TESTED | TESTED | workforce.mjs single source (21 roles); chief verifies:false. |
| 6 | Dynamic Orchestrator | TESTED | TESTED | orchestrator.mjs capability/reliability assignment, reassignment; synthesis≠verification. Live multi-agent execution = PARTIAL (mock profile). |
| 7 | Provider Router | TESTED (core) | TESTED | registry.mjs $0 fail-closed routing, quota snapshots. Live probes UNVERIFIED (seeded dated snapshots; no keys/network in audit). |
| 8 | Independence Registry | TESTED (core) | TESTED | UNKNOWN sticky; dom-openai/dom-anthropic verified w/ catalog evidence. Other catalog assignments UNVERIFIED. |
| 9 | Execution Adapter | TESTED | TESTED | v1.0.0 async, idempotency, fencing, EVENT_GAP/ADAPTER_UNSUPPORTED now implemented (Phase 0). External profile BLOCKED. |
| 10 | Queue & Lease Manager | TESTED | TESTED | Leases/fencing/retry/recover; priority = PARTIAL (status queues, no priority ordering in claim). Dead-letter = FAILED terminal + attempts cap. |
| 11 | Evidence Collection | TESTED | TESTED | Attempt-bound, quarantinable, criterion↔evidence binding at completion. |
| 12 | Independent Verifier | TESTED | TESTED | Separate lease domain, self-verification blocked, registry independence. |
| 13 | Policy & Approvals | TESTED | TESTED | RBAC + request/decide, no self-approval, expiring single-use; APPROVAL_DENIED distinct (Phase 0). Two-person rule = requester≠approver only. |
| 14 | Persistent Memory | TESTED | TESTED | Full lifecycle + provenance + revision chain; ledger-first deletion. |
| 15 | Knowledge & Retrieval | TESTED (core) | TESTED | Chunk/FTS/trust grades. Conflict/freshness handling PARTIAL (re-ingest replaces on hash change; no conflict surfacing UI). |
| 16 | CIE | TESTED (core) | TESTED | Gap/experiment/regression lifecycle; security_policy adoption vetoed. |
| 17 | Benchmarks | TESTED Tier-A / BLOCKED Tier-B | TESTED | Deterministic Tier-A w/ held-out+CIs+ablations. Tier-B BLOCKED (U5). |
| 18 | Security & Egress | TESTED (core) | TESTED | Egress choke-point, secret scan, veto. Central gateway = in-process dispatch gate (PARTIAL vs distributed gateway). |
| 19 | Audit & Observability | TESTED (core) | TESTED | Hash-chain audit, /api/metrics, /api/health. Traces/alerts PARTIAL (no external alerting in local profile). |
| 20 | Recovery & Checkpoints | TESTED | TESTED | Ed25519 checkpoints (genesis bug fixed by 0007), backup/restore w/ ledger replay, kill-recovery tests. |
| 21 | Android/Desktop Experience | PARTIAL | TESTED (web) | Responsive loopback web console, all wired. **Not** a native Android app; settings/admin = actor panel + degraded toggle. |
| 22 | Database & Deletion Ledger | TESTED | TESTED | SQLite-first, checksummed migrations (0001–0007), FK, integrity, independent ledger. D1 profile documented-only (deferred). |
| 23 | Ecosystem Intelligence | TESTED (core) | TESTED | Lifecycle gates + read-only discovery ingestion + CIE adoption gate. Continuous live discovery (GitHub API) = PARTIAL (ingestion boundary only; fetcher external). |

## Phase completion
- Phases 0–9, 11: implemented/tested as above (Phase 0 audit completed this session).
- Phase 10: BLOCKED (Session 1 G2/G3 + U4 + Owner approval). Adapter fails closed.
- Phase 12: CI workflow TESTED-by-content; production BLOCKED (separate approval).

## Estimate (method, not invented %)
23 modules: 15 TESTED(core/full), 5 PARTIAL, 3 BLOCKED-gated (9-external part,
17-TierB, 21-native-app part). Remaining engineering is concentrated in:
live-provider integration, native app, priority/dead-letter polish, continuous
discovery fetcher, and the gated external/production steps. Calendar estimate
stays governed by quota reality (~50 free req/day shared), not by code alone.
