# Implementation Matrix (authoritative, 2026-12-16, commit 6c4c1e5 + CI 49748817524 success)

Statuses: VERIFIED-LOCAL = implemented + executed tests pass locally and in
remote CI on this branch. PARTIAL = core works, named gap remains.
BLOCKED = gated on Owner/external (see `audit/SESSION1_GATES.md`,
`OWNER_DECISION_REGISTER.md`). Workstream for all rows: Session 2 unless noted.
Evidence pack: `evidence/RELEASE_EVIDENCE.{md,json}` (82/82, independently
signature-verified). Test cmd: `npm test` in `packages/independent-ai-system`.

| # | Module | FE | BE | DB | Integ. | Security | Tests | Ops | Remaining gap / deps | Acceptance |
|---|--------|----|----|----|--------|----------|-------|-----|----------------------|------------|
| 1 | Intent & Context | — | VERIFIED-LOCAL (intent.mjs) | core | — | ambiguity never invented | phase5 | — | model-based intent needs provider (O4) | deterministic parse suite |
| 2 | Reasoning | — | VERIFIED-LOCAL core + live integration (reasoning-live.mjs) | core | routes via Module 7 provider router | no hidden-CoT exposure; deterministic fallback when no free provider | phase5/reasoning-live | — | live-model inference requires credentials (O4); integration code complete, routing tested | pipeline + live-routing suites |
| 3 | Planning | — | VERIFIED-LOCAL core (planner.mjs) | core | quota ledger exists | — | phase5 | — | planner not yet quota-aware end-to-end (O4) | DAG/criteria suite |
| 4 | Decomposition | — | VERIFIED-LOCAL | ioais_tasks/ deps | claim-time topo | cycle rejected | phases3/5 | — | priority ordering PARTIAL (claim order = insertion) | cycle + batch suites |
| 5 | Workforce Registry | UI list | VERIFIED-LOCAL (workforce.mjs, 21 roles) | ioais_workforce (0004) | orchestrator | chief verifies:false | phase5 | — | — | registry suite |
| 6 | Orchestrator | UI status | VERIFIED-LOCAL core (orchestrator.mjs) | core | mock profile | synthesis≠verification | phase5 | reassignment | live multi-agent execution (O4) | assignment suite |
| 7 | Provider Router | UI providers/quota | VERIFIED-LOCAL core (registry.mjs) | ioais_providers/models/quota (0003) | probe workflow (scripts/probe-providers.mjs) + supervisor (scripts/supervise.mjs) | $0 fail-closed, no paid fallback | phases4/ops | quota snapshots | QUOTA_EXHAUSTED / PROVIDER_ERROR / TERMS_UNVERIFIED (probe script), live probes UNVERIFIED — no keys (O4) | quota-exhaustion suite; new statuses: VERIFIED_AVAILABLE, QUOTA_EXHAUSTED, PROVIDER_ERROR, TERMS_UNVERIFIED |
| 8 | Independence Registry | UI domains | VERIFIED-LOCAL core + shared-infrastructure detection (independence-detection.mjs) | ioais_independence_* (0008 evidence, 0009 detection columns) | domains for openai/anthropic seeded; detection: shared account/vendor/region/org | UNKNOWN sticky; evidence-based verification | phases4/7/independence | — | other catalog assignments UNVERIFIED; detection: shared account=critical/NOT_INDEPENDENT, vendor=high/PARTIAL, region=medium | sticky-UNKNOWN + shared-infrastructure suites |
| 9 | Execution Adapter | — | VERIFIED-LOCAL v1.0.0 (adapter.mjs) | ioais_tasks/events/idem (0001/0002) | Mock + Termux fail-closed; external BLOCKED | fencing/lease/idem/EVENT_GAP/ADAPTER_UNSUPPORTED | phases3/0 | degraded mode real | Session 1 wire = G2/G3/U4/approval | conformance suite |
| 10 | Queue & Leases | UI tasks | VERIFIED-LOCAL | leases/epochs | verifier separate domain | fencing epochs | phase3 | recover/replay | priority PARTIAL; dead-letter = FAILED+cap | lease/fencing suite |
| 11 | Evidence | UI evidence | VERIFIED-LOCAL | ioais_evidence | attempt-bound | quarantine API | phase7 | — | — | binding suite |
| 12 | Independent Verifier | UI verdict | VERIFIED-LOCAL | ioais_verifications | separate lease domain | self-verify blocked, registry independence | phase7 | — | — | false-completion suite |
| 13 | Policy & Approvals | UI approvals | VERIFIED-LOCAL | ioais_approvals | principal-derived requester (S3) | no self-approval, expiring single-use, APPROVAL_DENIED | phases7/s3 | — | two-person = requester≠approver only | approval suite |
| 14 | Persistent Memory | UI memory | VERIFIED-LOCAL | ioais_memory* (0005) | ledger-first deletion (ledger.mjs) | provenance/revision chain, classification | phase6 | retention expiry | O1 windows unratified | lifecycle suite |
| 15 | Knowledge | UI knowledge | VERIFIED-LOCAL core + staleness/conflict (knowledge-staleness.mjs) | chunks+FTS (0005) | trust grades + permission-aware access | secrets refused at ingest; role-based sensitivity gating | phase6/knowledge | staleness detection (>30d), conflict detection (cross-source overlap), markStale | — | retrieval + staleness/conflict/permission suites |
| 16 | CIE | UI gaps | VERIFIED-LOCAL core (cie.mjs) | experiments | Module 23 gate | security_policy adoption vetoed | phase8 | regression batches | — | lifecycle suite |
| 17 | Benchmarks | UI run | Tier-A VERIFIED-LOCAL (benchmarks.mjs); Tier-B BLOCKED | runs/fixtures hash-pinned | $0 local | failures published, held-out set | phase8 | CI runs Tier-A | Tier-B needs budget (U5) | Tier-A report + CIs |
| 18 | Security & Egress | — | VERIFIED-LOCAL core (egress.mjs, server.mjs) | vetoes (0006) | token principals (S3) | U6 fail-closed, SECRET never egressed, CSRF Origin, rate limit | phases4/6/7/s3/0 | degraded mode | non-loopback BLOCKED (TLS/IdP); gateway = in-process gate | egress/veto/S3 suites |
| 19 | Audit & Observability | UI health/audit | VERIFIED-LOCAL core + structured logging/tracing/metrics (observability.mjs) | hash-chain audit | /api/health /api/metrics /api/me + structured logs/traces/metrics | tamper-evident chain verified; ring-buffer logger (1000 max), parent-child spans, counters/gauges/histograms | phases2/9/observability | supervisor health poll; structured log levels (INFO/WARN/ERROR/DEBUG) | external alerting PARTIAL (local profile) | chain-verify + observability suites |
| 20 | Recovery & Checkpoints | UI checkpoint | VERIFIED-LOCAL | checkpoints (0007 TEXT seq_head) | backup/restore + ledger replay | Ed25519, CHECKPOINT_CORRUPT | phases2/0 | kill-recovery tests | real-backup drill UNVERIFIED | checkpoint suite |
| 21 | Android/Desktop | PARTIAL (responsive web console, ui/index.html) | VERIFIED-LOCAL (server.mjs loopback) | — | token cookie/header | loopback-only enforced in listenLoopback | phase9 HTTP journey | supervisor | **not a native Android app**; offline = browser-local | HTTP journey suite |
| 22 | Database & Deletion Ledger | — | VERIFIED-LOCAL (db.mjs) | ioais_* 0001–0007 checksummed, FK | independent ledger DB file | ledger-first tombstone, replay on restore | phases2/6 | restrict-read-only w/o ledger | D1 profile documented-only (deferred) | migration/integrity suites |
| 23 | Ecosystem Intelligence | UI discover | VERIFIED-LOCAL core (ecosystem.mjs) | technology_registry (0003) | discovery fetcher (scripts/ecosystem-discover.mjs) + read-only ingestion | license/copyleft gates, never auto-execute | phase8/ecosystem | — | continuous live fetcher implemented (GitHub search API); full 15-point evaluation needs operator review | lifecycle + discovery suite |

## Gates summary
- Phase 10 live (Session 1): BLOCKED — G2/G3/U4/approval (`audit/SESSION1_GATES.md`).
- Tier-B: BLOCKED — U5 paid budget not authorized.
- Production/non-loopback: BLOCKED — needs TLS/IdP hardening + separate explicit approval.
- Branch: pushed, CI green (565d813 run 49747629634; 6c4c1e5 run 49748817524).
  No PR opened; no merge; no deployment.
