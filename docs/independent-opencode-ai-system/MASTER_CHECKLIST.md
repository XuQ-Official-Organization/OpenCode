# Master Checklist — 23 Modules × 19 Dimensions

Statuses: NOT_STARTED · IN_PROGRESS · BLOCKED · IMPLEMENTED · TESTED ·
VERIFIED · RELEASED · REGRESSION_DETECTED · DEPRECATED.
A capability is VERIFIED only with executed tests + evidence; RELEASED only
after approved deployment. Percentages are never inflated.

Dimensions per module: Architecture · Frontend · Backend · Database · APIs ·
Integrations · Authentication · Authorization · Security · Logging ·
Monitoring · Unit · Integration · E2E · Performance · Recovery ·
Documentation · Deployment · Post-deployment verification.
(Every module starts NOT_STARTED on all 19 dimensions unless noted.)

| Module | Implementation | Tests | Evidence/notes |
|---|---|---|---|
| 22 Database & Deletion Ledger | TESTED (Phase 2) | TESTED | SQLite adapter, migrations, ledger, backup/replay — 8 tests |
| 13 Policy/RBAC core | TESTED (Phase 2) | TESTED | Identities/memberships/roles |
| 07 Provider Router | TESTED (Phase 4 core) | TESTED | $0 fail-closed routing, quota ledger, probes |
| 08 Independence Registry | TESTED (Phase 4 core) | TESTED | Lifecycle+evidence gated; UNKNOWN sticky; seed domains verified w/ evidence |
| 18 Security/Egress (classifier) | TESTED (Phase 4 core) | TESTED | Secret scan, CONFIDENTIAL floor, dispatch choke-point |
| 23 Ecosystem Intelligence | TESTED (Phase 8 core) | TESTED | Lifecycle + license/security gates; read-only discovery ingestion (dedupes, DISCOVERED-only); CIE adoption gate (sandbox+security) |
| 19 Audit core | IN_PROGRESS (Phase 2) | IN_PROGRESS | Hash-chain append/verify |
| 20 Checkpoint core | IN_PROGRESS (Phase 2) | IN_PROGRESS | Ed25519 sign/verify |
| 09 Execution Adapter | TESTED (Phase 3 core) | TESTED | Async v1.0.0 + mock/Termux fail-closed; conformance/fencing/recovery suites |
| 10 Queue & Lease Manager | TESTED (Phase 3 core) | TESTED | Leases/fencing epochs/retry/cancel/recover |
| 04 Task Decomposition (engine core) | TESTED (Phase 5 core) | TESTED | DAG deps at claim + planner topo batches, cycle rejected |
| 01 Intent & Context | TESTED (Phase 5 core) | TESTED | Deterministic parse, vague stalls flagged, never silently invented |
| 02 Reasoning Engine | TESTED (Phase 5 core) | TESTED | Trivial single-agent; complex alternatives compared; ambiguity escalates |
| 03 Strategic Planning | TESTED (Phase 5 core) | TESTED | Criteria compiled from constraints; estimates |
| 05 AI Workforce (registry) | TESTED (Phase 5 core) | TESTED | Single role→capability source (21 roles); chief verifies:false; only verification agent verifies |
| 06 Dynamic Orchestrator | TESTED (Phase 5 core) | TESTED | Capability/reliability assignment, dep-gated scheduling, reassignment, synthesis≠verification |
| 14 Memory Lifecycle | TESTED (Phase 6) | TESTED | create/inspect/search/correct/supersede/archive/tombstone/expire/purge/verify; provenance+revision chain; ledger-first deletion; honest backups_expired=false |
| 15 Knowledge Engine | TESTED (Phase 6 core) | TESTED | Chunked ingestion, attributed FTS retrieval, trust grades; model output untrusted-only, promotion needs evidence |
| 11 Evidence Collection | TESTED (Phase 7) | TESTED | Attempt-bound evidence; quarantine (owner/security/verifier); criterion↔evidence binding enforced at completion |
| 12 Independent Verifier | TESTED (Phase 7) | TESTED | Registry-backed independence (UNKNOWN sticky); self-verification blocked at claim+verdict; only independent-verification-agent verdicts |
| 13 Approvals (engine) | TESTED (Phase 7) | TESTED | request/decide, no self-approval, expiring single-use completion approvals |
| 18 Security Veto | TESTED (Phase 7) | TESTED | security-engineer raises, owner lifts; active veto blocks completion |
| 16 Continuous Intelligence Engine | TESTED (Phase 8 core) | TESTED | classify→gap(evidence required)→baseline→experiment(threshold-gated, failures preserved)→security review→owner-approved adoption; security_policy adoption absolutely vetoed; regression detection batch-vs-batch |
| 17 Benchmark Engine (Tier A) | TESTED (Phase 8) | TESTED | ≥5 seeded trials, frozen+held-out fixtures (hash-pinned), CIs, A/B/C/D ablations, failures published; evidence: docs/.../evidence/TIER_A_EVIDENCE.md (core 1.0, generalization 1.0 on 18 fixtures — deterministic local engines, NOT model scores) |
| 17 Tier-B (paid refs) | BLOCKED | BLOCKED | U5 — no authorized budget; no substitutes/invented scores |
| 21 Android/Desktop Experience (local web console) | TESTED (Phase 9) | TESTED | Loopback Node server + single-page UI (ui/index.html), all buttons wired to real API, token-gated mutations, honest labels (not a native Android app); HTTP journey test incl. veto-over-API |
| 09/10 External profile (Ph.10) | BLOCKED | BLOCKED | ExternalAdapter fail-closed: refuses dispatch without Session1 G2/G3 + U4 + owner approval; even attested, live wire intentionally absent. No Session 1 code touched |
| 11 Release readiness (Ph.11) | TESTED | TESTED | Signed evidence pack (scripts/evidence-pack.mjs): integrity+audit/ledger verify, executed test summary (63/63 at generation), Tier-A summary, BLOCKED items explicit; tamper-evident signature; evidence/RELEASE_EVIDENCE.{md,json} |
| 12 Production + CI loop | IN_PROGRESS (CI only) | TESTED (CI workflow) / BLOCKED (deploy) | .github/workflows/ioais-core-tests.yml runs tests+Tier-A on PR/push; production deployment BLOCKED pending separate Owner approval — nothing deployed |
| 17 Tier-B (paid refs) | BLOCKED | BLOCKED | U5 — no authorized budget |

| 00 Phase 0 audit (latest prompt) | TESTED (core) | TESTED | Baseline reconfirmed vs remote main cd26849; 63/63 reproduced → 69/69 after fixes; EVENT_GAP/ADAPTER_UNSUPPORTED/APPROVAL_DENIED/CHECKPOINT_CORRUPT implemented+tested; degraded mode real; CSRF Origin + rate limit; migration 0007 checkpoint seq_head fix; evidence pack regenerated + independently verified (hash/keyId/signature); deliverables in audit/; §12 canonical doc names added. Remote CI/PR/branch-push UNVERIFIED (not pushed — needs Owner approval) |

| 18 S3 authenticated HTTP principals | TESTED | TESTED | Server-side token→principal registry (resolvePrincipal in src/server.mjs); body actor fields are hints only; verifier-role server gate; principal-derived approval requester + purge approver; GET /api/me; forged-role/actor, role-separation, self-approval, tampered-cookie tests (phase-s3). Residual: legacy single-token = all-roles operator; non-loopback still BLOCKED (TLS/IdP + approval) |
| 19/20 Ops: supervision + provider probes | TESTED (core) | TESTED | scripts/supervise.mjs (health poll + capped exponential restart; smoke-verified live) + scripts/probe-providers.mjs (no-credential UNVERIFIED, stubbed-fetch tests, keys never printed). Live provider state remains UNVERIFIED until Owner supplies free-tier keys (O4) |
| 10 Phase 10 gates review (G2/G3/U4) | BLOCKED | BLOCKED | Read-only review of Session 1 evidence (audit/SESSION1_GATES.md): G2 no qualified node, G3 no staging accounts/credentials, U4 identity candidate only. ExternalAdapter stays fail-closed |

## Phase gates
- P2: migration + integrity + restore-replay suites green.
- P3: kill-recovery, fencing-race, conformance green on device.
- P4: $0/egress/independence suites green. P7: false-completion suite green.
- P8: Tier-A report with CIs. P11/P12: separate production approval.
