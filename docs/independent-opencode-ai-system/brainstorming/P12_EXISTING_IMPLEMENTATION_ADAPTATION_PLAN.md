# P12 — Existing Implementation Adaptation Plan (Read-Only Audit)

**Status:** Planning deliverable; read-only audit of existing implementation at the baseline commit. **Not code modification, migration execution, PR update or authorization to implement.**  
**Date:** 2026-12-19  
**Scope:** Session 2 — Independent OpenCode AI System only.  
**Target authority:** Baseline v1.0 planning package (`P12_OWNER_POLICY_CLARIFICATIONS_AND_FROZEN_BASELINE.md`, P12 contracts/diagrams/schema/tests, ADR/OD register).  
**Preservation rule:** Preserve all existing source, tests, migrations, docs and evidence. No deletion, no wholesale rewrite, no retirement without explicit owner approval and verified replacement/rollback path.

## 1. Audited baseline snapshot

| Property | Value |
|---|---|
| Branch | `feat/independent-ai-system-v11` |
| Commit | `bc5c4ea444c5dcb4d847fd24d648134a754cb853` |
| Relationship to `main` (`cd26849907670521ec74a25874d1d40e0fd9cfe9`) | 16 commits ahead, 0 behind (previously verified) |
| PR #7 | Open, unmerged (state observation only; not merge approval) |
| Package | `packages/independent-ai-system` (`@ioais/core` v0.1.0, private, ESM, Node >=22.5) |
| Source | 28 files in `src/`, 3,035 lines |
| Tests | 17 files in `test/`, 1,904 lines, 100 `test(...)` declarations counted statically |
| Migrations | `0001_core.sql` … `0009_independence_detection_columns.sql` |
| Scripts | 6 files in `scripts/`, 328 lines |
| Admin UI | `ui/index.html` (253 lines) — loopback local console, not native Android |
| CI | `.github/workflows/ioais-core-tests.yml` (test/check/Tier-A only; no deploy) |
| Existing docs | 43 files under `docs/independent-opencode-ai-system/` plus evidence JSON/MD |
| Historical evidence | 2026-12-16 signed pack: 100/100 tests reported, migrations 1–9, integrity OK, audit chain OK, Tier-A 5 runs mean 1.0 |
| Unpushed WIP | Interrupted session-manager work and a `0010` migration that collided with `ioais_sessions` from 0001 — **not in baseline; HOLD** |

Audit method: read-only source/migration/test/document inspection of a local clone. **Tests were not run during this audit.** Static counts and the historical evidence artifact are recorded as observations, not fresh verification. Target baseline IDs/tests/evidence are separate from existing implementation tests.

Known documentation drift observed (to fix only in an authorized implementation phase):
- `IMPLEMENTATION_MATRIX.md` references `6c4c1e5` and 82 tests while later evidence reports 100/100.
- `BLOCKERS_AND_APPROVALS.md` says push is blocked while the branch/PR are publicly present and CI is present.
- `MASTER_CHECKLIST.md` refers to 63/63 at earlier generation and mixes status epochs.
- `audit/MODULE_MATRIX.md` module statuses differ from `MODULE_CATALOG.md` in places (e.g., Module 22; Module 21 wording).
- Existing tests are valuable but are **not** mapped to P1 requirement IDs or P12 evidence IDs; target verification cannot count them until mapped and extended.

## 2. Disposition vocabulary and rules

| Disposition | Meaning |
|---|---|
| **REUSE** | Keep behavior/interface as-is; regression-protect. |
| **CONFIGURE** | Keep code; change only configuration/deployment scope/compatibility pinning. |
| **EXTEND** | Keep existing behavior; add functions/contracts/tests without breaking current verified behavior. |
| **REFACTOR** | Behavior may be preserved via a new internal structure/contract; requires compatibility and regression proof. |
| **REPLACE** | New implementation supersedes component; old asset retained until parity evidence + explicit approval. |
| **NEW** | No existing asset; build under approved phase. |
| **DEFER-BLOCKED** | Preserve fail-closed asset; activation blocked by owner/external gate. |
| **HOLD** | Not part of verified baseline; do not apply/merge without separate reconciliation. |
| **RETIRE-CANDIDATE** | Only a proposal for later owner approval after replacement proof; nothing is retired by this plan. |

Rules:
1. No source/test/migration/doc is deleted or rewritten by this plan.
2. Target contracts (`P12_CANONICAL_CONTRACT_SPECIFICATIONS.md`) and schema (`P12_PHYSICAL_DATA_MODEL_MIGRATION_AND_RETENTION_SPEC.md`) are authoritative for later adaptation; existing implementation is evidence/prototype material and a reusable core.
3. Existing migrations 0001–0009 are immutable historical assets; target schema is reached only by new forward migrations after read-only schema reconciliation and owner-approved implementation.
4. Any REFACTOR/REPLACE/RETIRE requires change-impact analysis, backup/rollback and parity tests.
5. All existing module tests remain in the regression suite even when modules are extended/refactored.

## 3. Module-level adaptation matrix (23 modules)

| # | Module | Existing artifacts (source/tests) | Observed baseline state | Gap vs Baseline v1.0 | Disposition | Target contracts / req groups |
|---|---|---|---|---|---|---|
| 01 | Intent & Context Engine | `intent.mjs`; `phase5.test.mjs` | Deterministic parsing, constraints, file refs, vague-request flag | Needs full classification dimensions (intent, complexity, risk, data class, capability, evidence need), ambiguity/abstention policy, untrusted-context separation | **EXTEND** | C-007/C-008; FR-INT-001, FR-CON-005 |
| 02 | Advanced Reasoning Engine | `reasoning.mjs`, `reasoning-live.mjs`; `phase5`, `phase-reasoning-live` | Deterministic pipeline + free-provider routing probe; no live model execution during planning | Needs target strategy selection, capability-based routing, uncertainty/contradiction handling, grounded rationale, no hidden CoT | **EXTEND** | C-015/C-033; FR-INT-002..006 |
| 03 | Strategic Planning Engine | `reasoning.mjs`, `planner.mjs`; `phase5` | Criteria compilation, approach comparison, topo batches | Needs budget/quota-aware planning, acceptance criteria contracts, verification class mapping, plan-version immutability | **EXTEND** | C-008; FR-INT-008, FR-WRK-005 |
| 04 | Task Decomposition Engine | `planner.mjs`; `phase5` | DAG deps/cycles/criteria; legacy uppercase task states | Needs target state taxonomy (`queued/planning/awaiting_approval/.../partial/expired/unknown_outcome`), node/attempt schema, DAG versioning | **REFACTOR + EXTEND** | C-008; FR-WRK-005 |
| 05 | AI Workforce Registry | `workforce.mjs`; `phase5` | Single authoritative 21-role map; chief verifies:false; verification role separate | Target 1,000+ versioned profiles with capabilities/policies/prompt/tool refs/qualification; keep separation of duties | **EXTEND** | C-014; FR-WRK-001..004, FR-CON-005 |
| 06 | Dynamic Orchestrator | `orchestrator.mjs`; `phase5` | In-process capability/reliability assignment, dep batches, reassignment | Needs distributed/bounded worker instances, queue classes, quota-aware admission, backpressure, shared-workspace locks, cancellation/emergency stop integration | **REFACTOR + EXTEND** | C-008/C-034; FR-WRK-002..008 |
| 07 | Model & Provider Router | `registry.mjs`; `phase4` | $0 fail-closed routing, legacy PUBLIC/INTERNAL/CONFIDENTIAL classes, quota snapshots, seeded domains | Needs full provider gateway semantics: capability/capability-matrix, streaming/structured/tool/usage normalization, quota reservation/commit/release, fallback, circuit breakers, requalification, pinned adapters | **REFACTOR + EXTEND** | C-015/C-016/C-023/C-034; FR-PRV-001..008 |
| 08 | Independence Registry | `independence-detection.mjs`, schema/tests phase4/phase-independence | Shared-provider/vendor/backend detection; UNKNOWN sticky; evidence-gated lifecycle | Needs dated qualification evidence/freshness, provider/account/region/model coupling, requalification/retirement | **EXTEND** | C-014/C-016; FR-PRV-005/008 |
| 09 | Execution Adapter | `adapter.mjs`, `termux-adapter.mjs`, `external-adapter.mjs`; `phase3`, `phase10-11` | Async adapter v1.0.0: idempotency, leases/fencing, recover, health; Termux fail-closed; External BLOCKED | Needs target execution boundary, scoped worker identities, sandboxed tool execution, gateway separation; preserve fail-closed external profile | **EXTEND** (external **DEFER-BLOCKED**) | C-011/C-017/C-019; FR-WRK-003/006, FR-TOL-005, FR-OPS-001 |
| 10 | Queue & Lease Manager | `adapter.mjs`, `state-machine.mjs`, migrations; `phase3` | Leases, fencing epochs, retry/recover, idempotency; no priority ordering in claim, basic dead-letter | Needs queue classes, fairness/priority evidence, backpressure, explicit paused/partial/expired/unknown_outcome, dead-letter contract, cancellation vs confirmation | **REFACTOR + EXTEND** | C-008/C-034; FR-SES-006/008, FR-WRK-002/006/007, NFR-REL-002/003 |
| 11 | Evidence Collection | `adapter.mjs`; `phase3`, `phase7` | Attempt-bound evidence, quarantine, criterion↔evidence binding | Needs canonical evidence envelope, artifact provenance/digests, redaction/secret exclusion, evidence IDs linked to requirement/test/gate | **EXTEND** | C-026; FR-REL-001/003, NFR-EVD-001 |
| 12 | Independent Verifier | `adapter.mjs`, `workforce.mjs`; `phase7` | Independent role gate, self-verification blocked, registry-backed independence, quarantine respected | Needs multi-layer verification (contracts/tests/tool evidence/source checks), criteria result contract, bounded repair | **EXTEND** | C-008/C-026; FR-SES-007, FR-WRK-004/008 |
| 13 | Policy & Approval Engine | `rbac.mjs`, `adapter.mjs`, `server.mjs`; `phase2`, `phase7`, `phase-s3` | Server-derived principals over HTTP, loopback token/cookie, approvals expiring/single-use, no self-approval | Needs exact-action approval contract (nonce, target, args hash, data class, egress destination, policy version, immediate TOCTOU revalidation), D2/D3 per-task approval, device-bound pairing/roles, worker/tool/service least privilege | **EXTEND + REFACTOR** | C-002/C-003/C-012/C-031; FR-CON-002/004, FR-TOL-002..004, FR-AUT-001, NFR-SEC-001/004 |
| 14 | Persistent Memory | `memory.mjs`; `phase6` | Rich lifecycle: provenance, revisions, FTS, tombstone/purge/retention/approval, ledger-first deletion, restore interplay | Needs target D0–D4 classes, memory domain taxonomy beyond current kind/sensitivity, finite retention-policy registry per domain, broader deletion propagation across all derived/object stores, owner export contract | **EXTEND + REFACTOR** | C-021/C-035; FR-MEM-001..006, NFR-PRV-002 |
| 15 | Knowledge & Retrieval | `memory.mjs`, `knowledge-staleness.mjs`; `phase6`, `phase-knowledge` | Chunking, FTS retrieval, trust grades, staleness/conflict/permission checks, promotion requires evidence | Needs target knowledge ingestion/lifecycle (licensing, source verification, freshness), policy-filtered retrieval/citations, retrieval evaluation | **EXTEND** | C-021/C-022; FR-KNW-001, FR-INT-003/007 |
| 16 | Continuous Intelligence Engine | `cie.mjs`; `phase8` | Evidence-gated gap→experiment→security review→owner approval, regression detection; security policy never self-modified | Needs integration with target benchmark corpus and release change control; preserve no-autonomous-policy-change | **EXTEND** | C-030; ADR-036/037; P10/P11 |
| 17 | Benchmark & Evaluation Engine | `benchmarks.mjs`, `scripts/tier-a-report.mjs`; `phase8` | Deterministic Tier-A harness (18 fixtures, 5 trials, CIs, ablations, held-out), $0; Tier-B blocked | Needs full P10 corpus/taxonomy, system-vs-model attribution, benchmark evidence schema/claim policy; live/Tier-B remain blocked | **EXTEND** | C-030; P10; FR-REL-003, NFR-EVD-001 |
| 18 | Security & Egress | `egress.mjs`, `rbac.mjs`; `phase4`, `phase7` | Secret pattern scan, legacy class floor, dispatch choke point, security veto | Needs D0–D4 tiered egress with default deny, D2/D3 exact per-task approval, secret-reference/no-secret-in-memory/log guarantee, SSRF/network/sandbox boundary, threat/model redaction tests | **REFACTOR + EXTEND** | C-023/C-028; FR-FIL-003, FR-MEM-003, NFR-SEC-002..004, NFR-PRV-001 |
| 19 | Audit & Observability | `audit.mjs`, `observability.mjs`, `evidence-pack.mjs`; `phase2`, `phase-observability`, `phase10-11` | Tamper-evident audit chain, ring-buffer logger/tracer/metrics, signed evidence pack | Needs canonical audit/evidence envelope, privacy redaction, diagnostics/health/minimal degraded status, real-time metrics/alerts plan, test-ID/evidence linkage, secret-canary scans | **EXTEND** | C-026/C-029/C-030; FR-AUT-002, FR-ADM-001/002, FR-OPS-001 |
| 20 | Recovery & Checkpoints | `checkpoints.mjs`, `backup.mjs`, `ledger.mjs`; `phase2`, `phase6` | Ed25519 checkpoints, backup/restore with ledger replay, migration integrity; ledger memory-specific | Needs generalized entity deletion ledger, retention policies, isolated restore procedure, missing-key/ledger-unavailable fail-closed, RPO/RTO drills | **EXTEND + REFACTOR** | C-027/C-035; FR-OPS-002/003/005, NFR-DR-001 |
| 21 | Android/Desktop Experience | `server.mjs`, `ui/index.html`, `scripts/ui.mjs`; `phase9`, `phase-s3` | Loopback HTTP console with server-derived principal tokens, CSRF/origin checks, rate limits, UI wired to real backend; **not** Android client | Keep as local admin/diagnostics surface; build OpenCode client integration boundary (bridge/plugin/gateway) per P2 pin. Never expose loopback API publicly | **EXTEND/CONFIGURE local admin + NEW OpenCode boundary** | C-001..C-020; FR-CON-001..006, FR-ADM-001/002, NFR-UX-001/002 |
| 22 | Database & Deletion Ledger | `db.mjs`, `ledger.mjs`, migrations 0001–0009; `phase2`, `phase6` | SQLite adapter, checksummed migrations, FK/integrity, separate memory deletion ledger; docs had status drift | Needs target physical schema v1/forward migrations, generalized deletion ledger, retention registry, D0–D4, client/device/mapping/tool/quota-reservation tables, schema version handshake | **REFACTOR + EXTEND** | C-024/C-025/C-035; NFR-DR-001, NFR-REL-001 |
| 23 | Open-Source & Free Ecosystem Intelligence | `ecosystem.mjs`, `scripts/ecosystem-discover.mjs`, `knowledge-staleness.mjs`; `phase-ecosystem`, `phase8` | Technology registry lifecycle gates, license/copyleft review gate, read-only discovery ingestion, CIE adoption gate | Needs continuous discovery schedule/owner diagnostics, supply-chain/sandbox approval gates, MCP registry integration (execution disabled), measured value review | **EXTEND** | C-020; FR-TOL-006, FR-MCP-001/002 |

## 4. Source-file adaptation matrix (28 files)

| File | Lines | Disposition | Notes / target work (no edits now) |
|---|---:|---|---|
| `adapter.mjs` | 553 | **REFACTOR + EXTEND** | Core lease/fencing/idempotency/approval/evidence engine is high-value reuse. Align state/data-class enums and target contracts (C-008/C-012/C-026), add queue classes/cancellation/unknown_outcome, generalized criteria results. Preserve regression tests. |
| `audit.mjs` | 33 | **REUSE + EXTEND** | Hash chain is sound; add target audit event redaction/metadata and evidence linkage. |
| `backup.mjs` | 61 | **EXTEND** | Backup/ledger replay baseline; add manifests/encryption refs/isolated restore/schema checks per C-027/C-035. |
| `benchmarks.mjs` | 156 | **EXTEND** | Keep Tier-A deterministic harness and ablations; add corpus taxonomy/evidence schema; no paid Tier-B. |
| `checkpoints.mjs` | 55 | **REUSE + EXTEND** | Ed25519 local key custody is a candidate; integrate key-reference policy/owner recovery gate (OD-016), avoid claiming production key custody. |
| `cie.mjs` | 170 | **EXTEND** | Preserve evidence/security-gated lifecycle; link to P10/P11 change control and full benchmark corpus. |
| `db.mjs` | 81 | **REFACTOR** | SQLite adapter/migration loader/checksum/integrity valuable; add schema-version handshake, portable dialect boundary, forward-migration coordination, storage-adapter boundary. |
| `ecosystem.mjs` | 43 | **EXTEND** | Lifecycle/license/security gates reusable; connect to continuous discovery diagnostics and sandbox/approval gates. |
| `egress.mjs` | 54 | **REFACTOR** | Legacy class names/rules → D0–D4 tiered egress, C-023/C-031 exact per-task approvals, unknown=deny, SSRF/egress destinations, secret canary coverage. |
| `evidence-pack.mjs` | 75 | **EXTEND** | Bind pin manifest, schema digests, migration checksums, requirement→test→evidence IDs, blocked items, reviewer; generated only from actual runs. |
| `external-adapter.mjs` | 43 | **DEFER-BLOCKED** | Keep fail-closed gate logic unchanged; Session 1 integration remains blocked (G2/G3/U4/owner approval). No wire implementation without approval. |
| `index.mjs` | 23 | **EXTEND** | Export new target modules after implementation; preserve existing exports for compatibility. |
| `intent.mjs` | 49 | **EXTEND** | Add full dimensions/abstention rules; preserve deterministic behavior and tests. |
| `knowledge-staleness.mjs` | 65 | **EXTEND** | Reuse staleness/conflict/permission checks; align target classes and knowledge lifecycle. |
| `ledger.mjs` | 72 | **REFACTOR + EXTEND** | Memory-specific ledger → generalized entity deletion ledger (lineage, tombstone, purge status, backup generation, restore replay) per C-035. Preserve existing memory behavior via migration. |
| `memory.mjs` | 390 | **EXTEND + REFACTOR** | High-value lifecycle/provenance/FTS/delete core; align D0–D4, memory domains, retention registry, object/derivative deletion, encryption/key references. |
| `observability.mjs` | 100 | **EXTEND** | Keep bounded logger/tracer/metrics; add redaction guarantees, health/degraded projection fields, diagnostics surfaces. |
| `orchestrator.mjs` | 73 | **REFACTOR + EXTEND** | In-process assignment is prototype; add bounded runtime/worker identities, quota-aware scheduling, locks, backpressure, cancellation/emergency stop. |
| `planner.mjs` | 58 | **EXTEND** | DAG/criteria useful; align to target graph/node contract and budget/verification-class fields. |
| `rbac.mjs` | 36 | **REFACTOR + EXTEND** | Central RBAC and server-derived principals are preserved; add target capabilities/scopes/device-bound principals and least-privilege service/worker/tool identities. |
| `reasoning-live.mjs` | 71 | **REFACTOR + EXTEND** | Free-provider reasoning probe prototype → use gateway/capability contracts; no direct provider calls/secrets; fail-closed behavior preserved. |
| `reasoning.mjs` | 51 | **EXTEND** | Deterministic reasoning shell reused; integrate target strategy/policy/uncertainty/verification hooks. |
| `registry.mjs` | 152 | **REFACTOR + EXTEND** | Free-only registry/router/quota baseline → full gateway semantics, reservations, conformance adapters, capability registry, requalification. Preserve fail-closed invariants. |
| `server.mjs` | 387 | **REUSE/CONFIGURE** | Keep strictly loopback local admin/diagnostics API and its tests; **do not expose**; new OpenCode boundary is separate (if hybrid confirmed). Possible minor additive endpoints only via approved phase. |
| `state-machine.mjs` | 25 | **REFACTOR** | Target expanded state taxonomy and transition guards; preserve explicit transition audit; handle compatibility for legacy rows via mapping migration. |
| `termux-adapter.mjs` | 35 | **REUSE + EXTEND** | Keep fail-closed local dispatch; align to pinned OpenCode server contract/health and target sandbox/worker identity. |
| `workforce.mjs` | 59 | **EXTEND** | Preserve single role source and chief verifies:false; add 1,000+ versioned profile catalog, qualification/lifecycle, policy/tool bindings. |
| `independence-detection.mjs` | 65 | **EXTEND** | Strong baseline; add dated evidence freshness and qualification coupling. |

## 5. Migration adaptation matrix (9 baseline migrations)

All baseline migrations are immutable. No migration is edited or executed by this plan.

| Migration | Contents (observed) | Disposition | Target adaptation |
|---|---|---|---|
| `0001_core.sql` | identities, memberships, projects, tasks, steps, attempts, events, sessions, evidence, verifications, approvals, memory/revisions, knowledge_sources, independence domains/evidence, providers/models/probes/quota snapshots, benchmark runs, gap registry, experiments, audit_log, checkpoints, technology_registry | **REUSE historical; forward-migrate** | Target schema extends/renames semantics (D0–D4, new states, devices/policy/config/secret refs/idempotency scopes, client mappings, task graphs/nodes, etc.). Note `ioais_sessions` exists and collided with WIP 0010. |
| `0002_idempotency.sql` | `ioais_idempotency` | **REUSE + EXTEND** | Align to scoped idempotency contract (key, principal, endpoint, payload hash, TTL). |
| `0003_cost_intelligence.sql` | Provider cost/limit/terms columns | **REUSE + EXTEND** | Map to target qualification/quota tables and $0/billing prohibition constraints. |
| `0004_workforce.sql` | `ioais_agents` | **REUSE + EXTEND** | Target logical profile/version catalog and dynamic worker instances. |
| `0005_memory_knowledge.sql` | memory columns, knowledge chunks/index | **REUSE + EXTEND** | Target memory domains, retention registry, classification, provenance; FTS rebuildable. |
| `0006_security_veto.sql` | security vetoes | **REUSE + EXTEND** | Connect to target security-veto/emergency-stop contract. |
| `0007_checkpoint_seqhead_text.sql` | checkpoint rebuild | **REUSE** | Preserved evidence of bug fix; no edit. |
| `0008_independence_evidence.sql` | independence evidence | **REUSE + EXTEND** | Align to qualification evidence/expiry. |
| `0009_independence_detection_columns.sql` | detection columns | **REUSE** | Preserved. |
| WIP `0010` (unpushed) | Interrupted session-manager migration; collides with `ioais_sessions` | **HOLD** | Do not apply/merge. Requires separate reconciliation only if owner approves that work. |

Forward-migration rules for adaptation: reserve new sequential versions after a fresh schema audit; never rewrite applied files; use expand→migrate→contract; test empty→latest and every supported prior version→latest; preserve existing rows and checksum history; destructive changes need backup/isolation/owner approval (C-025).

## 6. Test-file adaptation matrix (17 files, 100 tests statically counted)

Existing tests remain regression assets. Target requirement/evidence verification requires mapping to P1 IDs and execution under the authorized phase; none is counted as P12 evidence now.

| Test file | Tests | Disposition | Target adaptation |
|---|---:|---|---|
| `phase0-contract.test.mjs` | 6 | **REUSE + EXTEND** | Keep EVENT_GAP/ADAPTER_UNSUPPORTED/degraded/approval/corrupt/CSRF; map to target contract tests and new error taxonomy. |
| `phase2.test.mjs` | 8 | **EXTEND** | Keep migration/RBAC/audit/checkpoint/ledger/backup/index tests; extend for target schema/device/roles/retention. |
| `phase3.test.mjs` | 7 | **EXTEND** | Keep state-flow/idempotency/fencing/recovery/completion guards; add target states/unknown_outcome/dag versions. |
| `phase4.test.mjs` | 6 | **REFACTOR + EXTEND** | Legacy class names change; preserve fail-closed routing/quota/independence; add D0–D4/per-task approval/gateway conformance. |
| `phase5.test.mjs` | 7 | **REUSE + EXTEND** | Keep workforce/intent/reasoning/planner/orchestrator; extend profile catalog/separation/budgets. |
| `phase6.test.mjs` | 9 | **EXTEND** | Keep memory/knowledge lifecycle; add domains/retention registry/derivative deletion/classification. |
| `phase7.test.mjs` | 9 | **REUSE + EXTEND** | Keep independent verifier/veto/approval evidence tests; align approval exact-binding/TOCTOU. |
| `phase8.test.mjs` | 8 | **EXTEND** | Keep Tier-A/CIE/ecosystem; add corpus/evidence IDs/claim policy. |
| `phase9.test.mjs` | 6 | **REUSE/CONFIGURE** | Keep local admin server tests; separate from OpenCode contract suite; confirm loopback-only invariant. |
| `phase10-11.test.mjs` | 3 | **REUSE + EXTEND** | Keep external BLOCKED/evidence-pack honesty; adapt evidence pack to pin/test-ID schema. |
| `phase-ecosystem.test.mjs` | 3 | **REUSE + EXTEND** | Keep read-only discovery/license gates; add MCP-disabled/sandbox lifecycle tests. |
| `phase-independence.test.mjs` | 5 | **EXTEND** | Keep detection/evidence; add freshness/qualification expiry. |
| `phase-knowledge.test.mjs` | 4 | **EXTEND** | Keep staleness/conflict/permission; align D0–D4 and retrieval policy. |
| `phase-observability.test.mjs` | 3 | **EXTEND** | Keep logger/tracer/metrics; add redaction/canary/health projection tests. |
| `phase-ops.test.mjs` | 5 | **EXTEND** | Keep provider-probe no-secret/degrade and supervisor backoff; add quota/degraded diagnostics. |
| `phase-reasoning-live.test.mjs` | 3 | **REFACTOR + EXTEND** | Provider route mock → gateway conformance mock; preserve no-paid/deterministic fallback. |
| `phase-s3.test.mjs` | 8 | **REUSE + EXTEND** | Keep HTTP principal/CSRF/forged-field/role tests; add pairing/device/token hash/revocation/BOLA tests. |

New target test suites are **NEW** per P12 detailed test specifications (270 IDs) and P2 conformance plan; they must include the full POS/NEG/BND cases, fixtures, evidence schema and real-device (owner-gated) tests.

## 7. Scripts, UI, CI, package and evidence adaptation

| Asset | Disposition | Notes |
|---|---|---|
| `scripts/ecosystem-discover.mjs` | **REUSE/CONFIGURE** | Read-only GitHub search + ingestion; keep no-execution/no-secret guarantees. |
| `scripts/evidence-pack.mjs` | **EXTEND** | Add pin manifest, schema/migration digests, P12 test/evidence IDs, independent reviewer, blocked items; never invent green. |
| `scripts/probe-providers.mjs` | **REUSE/CONFIGURE** | No-credential honesty preserved; live probes remain owner-gated. |
| `scripts/supervise.mjs` | **REUSE + EXTEND** | Backoff/supervision baseline; add health/degraded semantics after topology selection. |
| `scripts/tier-a-report.mjs` | **EXTEND** | Align report to target benchmark/evidence schema. |
| `scripts/ui.mjs` | **REUSE/CONFIGURE** | Local admin launcher only. |
| `ui/index.html` | **REUSE/CONFIGURE** | Local admin/diagnostics UI; not target Android app; keep until replacement approved. |
| `.github/workflows/ioais-core-tests.yml` | **EXTEND** | Add `npm run check` stays; add target schema/migration tests, contract-fixture suite, secret scan, dependency/license check, evidence validation; no deployment step. |
| `package.json` | **EXTEND** | Keep zero-cost/private ESM; add scripts for new suites; pin dev dependencies and license review; no paid/cloud SDK mandatory dependency. |
| `.gitignore` | **REUSE** | Preserve. |
| Root `README.md` | **UPDATE later** | Minimal placeholder; update in authorized docs phase. |
| `docs/.../evidence/RELEASE_EVIDENCE.json`, `.md`, `TIER_A_EVIDENCE.md` | **PRESERVE historical** | Keep as historical evidence tied to `bc5c4ea`/2026-12-16; future evidence goes to a new versioned pack; do not overwrite to imply target verification. |

## 8. Existing documentation adaptation (43 files)

No doc is deleted. Historical audit/evidence docs are preserved with superseded-context notes in an authorized docs phase; architecture/registers are updated only after owner approval of Baseline v1.0.

| Group | Files | Disposition |
|---|---|---|
| Architecture/design | `AI_WORKFORCE_AND_ORCHESTRATION.md`, `ARCHITECTURE_DECISIONS.md`, `CONTINUOUS_INTELLIGENCE_ENGINE.md`, `DATABASE_ARCHITECTURE.md`, `EXECUTION_ADAPTER_SPEC.md`, `FINAL_ARCHITECTURE.md`, `IDENTITY_AND_RBAC.md`, `MASTER_ARCHITECTURE.md`, `MEMORY_AND_KNOWLEDGE.md`, `OPEN_SOURCE_ECOSYSTEM.md`, `OPEN_SOURCE_ECOSYSTEM_INTELLIGENCE.md`, `PROVIDER_AND_FREE_SERVICES.md`, `PROVIDER_AND_ROUTING_ARCHITECTURE.md`, `RECOVERY_AND_BACKUP.md`, `SECURITY_AND_GOVERNANCE.md`, `SECURITY_ARCHITECTURE.md`, `SYSTEM_CONTRACTS.md`, `TASK_STATE_MACHINE.md`, `BENCHMARK_AND_EVALUATION.md`, `BENCHMARK_METHODOLOGY.md`, `TESTING_AND_ACCEPTANCE.md`, `TEST_STRATEGY.md`, `FRONTIER_SUPERIORITY_MISSION.md` | **REUSE/SUPERSEDE-NOTE then UPDATE** — reconcile old terminology/enums/states with Baseline v1.0; preserve original as history where materially changed. |
| Operations/release | `DEPLOYMENT_AND_OPERATIONS.md`, `DEPLOYMENT_GUIDE.md`, `DISASTER_RECOVERY.md`, `OPERATIONS_RUNBOOK.md`, `RELEASE_READINESS.md`, `IMPLEMENTATION_ROADMAP.md`, `IMPLEMENTATION_MATRIX.md`, `MASTER_CHECKLIST.md`, `MODULE_CATALOG.md`, `BLOCKERS_AND_APPROVALS.md`, `RISK_AND_DEPENDENCY_REGISTER.md`, `OWNER_DECISION_REGISTER.md`, `CHANGELOG.md` | **UPDATE after approval** — fix observed drift (SHAs/test counts/status epoch/push-blocker wording), map to P11 gates and P12 IDs; preserve historical log entries. |
| Audit/evidence | `audit/MODULE_MATRIX.md`, `audit/PHASE0_BASELINE.md`, `audit/SECURITY_AND_DEPS.md`, `audit/SESSION1_GATES.md`, `evidence/*` | **PRESERVE historical** — add superseded-by/date metadata only in authorized phase; never rewrite evidence artifacts. |

## 9. New products/artifacts required (not present in baseline)

| ID | New capability/artifact | Target contracts/requirements | Phase/gate |
|---|---|---|---|
| N-01 | Exact OpenCode pin manifest, schema/event fixtures, compatibility gate | C-001; FR-CON-003, NFR-COMP-001/002 | P2/I1–I2 |
| N-02 | OpenCode client-facing bridge/plugin + auth/pairing/device flow | C-001..C-014; FR-CON-001..006, FR-SES-001..005 | I2 (hybrid decision gate) |
| N-03 | Session/message ↔ task/run mapping + idempotent admission/outbox | C-006/C-007 | I2 |
| N-04 | Event projection + authoritative snapshot reconciliation | C-009/C-010 | I2 |
| N-05 | Permission/form bridge to IOAIS approval ledger | C-012/C-013/C-031 | I2–I3 |
| N-06 | Attachment/blob/media pipeline with classification/hash/retention/deletion | C-017/C-018/C-035; FR-FIL-001..004 | I3 |
| N-07 | Provider gateway adapters + capability registry + quota reservations + conformance mocks | C-015/C-016/C-034; FR-PRV-001..008 | I3 (live onboarding I6 blocked) |
| N-08 | Tool registry, permission broker, sandbox, MCP registry (execution disabled) | C-011/C-020; FR-TOL-001..006, FR-MCP-001/002 | I3 |
| N-09 | Logical profile catalog 1,000+ versioning/search + bounded worker runtime | C-014; FR-WRK-001..008 | I3–I4 |
| N-10 | D0–D4 data classification, tiered egress, exact per-task approval, secret-reference facility | C-023/C-028/C-031; NFR-SEC/PRV | I3 |
| N-11 | Target physical schema v1 forward migrations + schema handshake | C-024/C-025 | I1–I3 |
| N-12 | Generalized deletion ledger, retention registry, isolated restore/drills | C-027/C-035; FR-OPS-002/003 | I3–I4 (drills on topology) |
| N-13 | Target test/evidence harness, 270 cases/fixtures, evidence schema, traceability tooling | P10/P12; FR-REL-001/003, NFR-EVD-001 | I1–I4 |
| N-14 | Pin/gateway/health/degraded/owner diagnostics updates; no paid dependency | C-029; FR-ADM-001/002, FR-OPS-001 | I3–I4 |
| N-15 | Benchmark corpus/Tier-A target adaptation/claim reporting; Tier-B blocked | C-030; NFR-EVD-001 | I4 (Tier-B blocked U5) |
| N-16 | Release dossier/artifact provenance/rollback/post-deployment verification | C-030; P11 G1–G7 | I7–I9 all owner-gated |

## 10. Adaptation sequencing (after owner approval of blueprint + this plan)

| Phase | Work | Exit evidence | Gate |
|---|---|---|---|
| A0 | Freeze baseline, create new implementation branch from approved point, copy/verify existing regression suite unchanged, establish issue/requirement mapping. | Branch/digests; 100 baseline tests pass (run authorized); drift report corrected or documented. | Owner I0 kickoff |
| A1 | Additive schema v1 reconciliation migrations + schema tests + contract fixture schemas; no destructive changes. | Migration test matrix; integrity checks; compatibility mapping. | I1 |
| A2 | OpenCode pin capture/conformance fixtures + client/bridge/gateway contract skeleton (no live provider/device). | Pin manifest, fixture suite, bridge contract tests against mocks; security review. | I1–I2 |
| A3 | Core contract refactor/extensions: states, D0–D4, approvals, exact binding, tool/permission broker, quota/gateway mocks, generalized ledger/retention. | Target POS/NEG/BND core tests + existing regression suite pass. | I3 |
| A4 | Competency features: 1k profile catalog/worker runtime, session mapping/resync, attachments, memory/knowledge extensions, benchmark corpus/evidence harness, diagnostics. | Full internal test/evidence set; security/privacy review; no critical findings. | I3–I4 |
| A5 | Internal verification: full target test suite, migration/backup/restore/deletion/recovery drills in isolated environment, capacity measurement if host eligible. | Evidence pack with IDs/digests/reviewer; blocked list explicit. | I4 |
| A6 | Owner-only onboarding: exact device pin, provider accounts/terms/no-card, host/storage selection, secrets via secure interface, staging. | Dated qualification dossier; staging plan/approval; pin/device acceptance. | I5–I6 all owner-gated |
| A7 | Release candidate, rollback rehearsal, staging verification, owner release approval. | G1–G7 dossier; immutable artifact; rollback proof. | I7–I8 |
| A8 | Production deployment + post-deployment verification. | Smoke/monitoring/security/integrity evidence; truthful final report. | I8–I9 explicit owner approval |

No phase A0+ work is authorized until the owner approves Blueprint v1.0 and this adaptation plan and then authorizes implementation scope in a separate instruction.

## 11. Risks, blockers and open points

1. **Schema divergence risk:** existing migrations/state/data-class names differ from target v1. Mitigation: expand→migrate→contract, compatibility mapping, migration test matrix, no in-place destructive migration.
2. **Doc/evidence drift:** existing docs disagree on SHAs/test counts/status. Mitigation: preserve evidence; reconcile docs with superseded-by notes after approval.
3. **OpenCode compatibility unknown:** pin/device/schema blocked; hybrid option unproven. Mitigation: P2 pin/proof gates, mock-first conformance, fail closed.
4. **Existing loopback server exposure risk:** must never be exposed publicly; any integration boundary is separate and authenticated.
5. **Provider/live/Tier-B blocked:** no live inference, paid reference benchmarks or provider onboarding; mock conformance only until approved.
6. **Session 1 / original session isolation:** ExternalAdapter remains fail-closed; original Session 2 session/DB untouched; no recovery/unarchive without separate approval.
7. **WIP 0010 collision:** hold; do not merge.
8. **Prior credential-output exposure:** do not repeat values; owner-led exposure/rotation decision remains pending.
9. **Capacity/topology unmeasured:** P-LOCAL baseline; remote/federated only after eligibility and CAP evidence.

## 12. Explicit non-actions

This document is a read-only audit and planning disposition. No source code, tests, migrations, database, original session, Android app, server config, credentials, provider accounts, MCP, staging or production resource was changed. No test was executed, no PR merged, no deployment performed.
