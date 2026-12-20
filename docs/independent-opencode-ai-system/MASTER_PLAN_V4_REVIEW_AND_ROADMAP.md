# MASTER PLAN v4 — Review, Gap-Analysis & Roadmap

**Date:** 2026-12-20 (overnight autonomous window) · **Basis:** owner-provided `MASTER_ARCHITECTURE_PLAN_V4_ARCHIVE.md` mapped against the **actual** Session-2 IOAIS codebase (modules verified by inspection this session; 53 v1 modules + baseline modules; 322 unit tests; 270-case target harness; live gateway).
**Method honesty:** statuses below cite real modules/behaviors, not intentions. Per v4's own Global Completion Rules: nothing here is "complete" merely because code exists — status reflects mechanisms present + tested, with gaps named.

---

## 1. Executive Summary

**Honest overall assessment:** IOAIS (Session 2) implements a substantial majority of v4's *mechanisms* within the Session-2 scope — roughly **65–75% of planes are COVERED or strong-PARTIAL** at the mechanism level. The deepest true gaps are **katawan-level** (merge orchestration P4, full lifecycle/worktrees/cross-repo P3, full sandbox isolation P14, environment manifests P5) and **owner-gated phases** (deployment P19, autonomous scheduling). v4 itself, however, is **not complete as an architecture document**: 10 material elements are missing or implicit (Section 4) — including the self-modification firewall, evaluation-integrity/Goodhart defense, and provider data-terms compliance. The plan is strong on capability, thinner on *trust-in-the-trustees* mechanics.

**Strongest planes today:** P20 Governance/Audit, P18 Testing/QA, P6 Zero-Trust, P13 Persistent Data, P8 Adversarial Pipeline, P2 Brain/Router (now with a LIVE 3-leg mesh + proven failover).
**Weakest planes today:** P4 (Merge/Concurrency — largely katawan territory), P14 (Sandbox depth), P5 (Parity manifests), P1 (Escalation packet standard).

---

## 2. Plane-by-Plane Gap-Analysis (IOAIS reality)

| Plane | Status | Exists (verified) | Gaps (named) |
|---|---|---|---|
| **P1 Edge/UX** | PARTIAL | Dashboard UI (`ui/index.html`), owner-queue approvals + emergency escalation, OpenAI-compatible facade (= OpenCode-compat API), Android compat research + PIN capture | Escalation-packet standard (blast-radius, verifier output, critic verdict in one packet) NOT formalized; notifications; RETRY_WITH_HINT; ABORT_AND_ROLLBACK semantics |
| **P2 Brain/Router** | **COVERED (strong)** | `v1-gateway` (register/qualify/route/quota/egress), `v1-tiered-routing`, `v1-resilience` (circuit breaker + health routing — **failover proven live**), `v1-live-adapter`, `v1-provider-sync` (auto-sync), credential bridge (masked), model policy (smart/fast), **live 3-leg mesh** (kilo/groq/openrouter) | Continuous latency scoring (probes are on-demand); model-capability evaluation depth; per-task provider-auth isolation (bridge is process-masked, not per-task) |
| **P3 Execution Harness** | PARTIAL | `v1-runtime` (queue/claim/lease/fencing), `v1-sessions`, `v1-workflow-builder` (deps + topoBatches), checkpoints, `recover()` lease-expiry sweep | v4 lifecycle (SCOPING→…→QUEUED_FOR_MERGE→MERGED→FINALIZING) is katawan-level; Git-worktree isolation per task; cross-repo orchestration; external-cloud placement = owner-gated |
| **P4 Concurrency/Merge** | **GAP (mostly)** | Per-task leases + fencing epochs prevent concurrent claim/execution ✓ | Merge queue, merge serialization, branch ownership, semantic conflict detection, rebase+re-verify — katawan/OpenCode territory + owner-gated push/merge; NOT in IOAIS v1 |
| **P5 Env Parity** | PARTIAL | OA-9 live runners: fresh temp workdir per run, env allowlist, timeout, secret-scanned output | Pinned runtime manifests, lockfile enforcement, **environment fingerprint recording**, hermetic testing, drift detection |
| **P6 Zero-Trust** | **COVERED (strong)** | `v1-auth` (token principals, S3), RBAC, approvals (scoped/expiring/single-use/no-self), egress D0–D4 + approvals, `v1-abuse-guard`, `v1-injection-arena`, secret scans + canary traps, hash-chained audit, masked credential bridge, facade forbidden-fields, rate limits; 3-tier firewall ≈ ALLOW/HUMAN-APPROVAL/HARD-DENY mapped | Short-lived credential *issuance automation* (keys are long-lived+revocable); supply-chain/dependency-vuln checks |
| **P7 Context/Anti-Rot** | **COVERED (strong)** | `v1-hybrid-retrieval`, `v1-memory` + baseline `knowledge-staleness`, `v1-skill-store` (procedural), `v1-causal-trace`, `v1-rag-tuning`, response cache | Contradiction detection; version-aware retrieval depth; "git/disk as source of truth" is doctrine, not enforced |
| **P8 Adversarial Pipeline** | **COVERED (strong)** | 6-gate pipeline (scope→typecheck→tests→guard→**independent verifier**), `v1-consensus` (multi-draft), producer≠verifier enforced, bounded retries + anti-pattern memory, workflow-builder roles, baseline workforce roles (security-engineer etc.) | Dedicated adversarial **Critic** distinct from deterministic verifier (injection-arena + verifier partially cover); role-specialized agents as runtime entities |
| **P9 Rollback/Recovery** | **COVERED** | `_idem` idempotency keys, checkpoints+restore, `recover()`, BEGIN IMMEDIATE txs with rollback, failed-cleanup→escalation path | Worktree/temp-branch cleanup automation (katawan) |
| **P10 Budget/Breaker** | **COVERED (strong)** | Quota buckets (atomic, model-specific), cost ledger, `v1-pacing` token buckets, `v1-resilience` breakers (**proven**), usage tracking, $0 enforcement (COST_VIOLATION/BILLING_PROHIBITED), emergency stop | Budget-triggered auto-pause+drain (emergency stop is manual); per-role limits |
| **P11 Observability/Self-Eval** | **COVERED** | `v1-observability`, `v1-otel-export`, `v1-causal-trace`, Tier-A benchmarks, `v1-rolling-suite`, `v1-heldout-generator`, golden-path test | Golden suite on OWN repositories (Tier-A is synthetic); full metric list coverage |
| **P12 Knowledge Curation** | PARTIAL | Memory TTL/staleness, skill store, `v1-improvement-cycle`, audit | Archive-first policy, contradiction audits, duplicate-knowledge detection cadence |
| **P13 Persistent Data** | **COVERED (strong)** | `v1-store` + migrations 0001–0019 (forward-only, checksummed), hash-chained tamper-evident audit, baseline backup/restore + DR cases, integrity verifiers, fencing/atomic-CAS concurrency, `v1-portability` (storage abstraction) | Verified backup-restore *drills* (mechanism exists; cadence = supplement #8) |
| **P14 Sandboxed Execution** | PARTIAL | OA-9 runners: per-run sandbox workdir, command allowlist (argv, no shell), env allowlist, timeouts, path-escape refusal, secret-scan output, fail-closed | **CPU/RAM/disk limits not enforced; network not restricted per-run; process isolation partial; escape detection absent.** v4's own warning ("worktree ≠ sandbox") applies to current runners |
| **P15 AI Workforce** | PARTIAL | Baseline workforce (agent registry, capability roles, reliability, roleVerifies), `v1-a2a-contracts`, lease-based delegation | Dynamic agent creation; delegation depth limits; inter-agent messaging audit; health monitoring depth |
| **P16 Autonomous Research** | PARTIAL (mechanisms yes, automation gated) | `v1-self-improvement` (gaps/cycles/chain-verify), baseline `cie.mjs` + `ecosystem.mjs` (tech lifecycle + security gates), heldout-generator; THIS session executed DISCOVER→SCREEN→EVALUATE→TEST→RECOMMEND→(owner approve)→INTEGRATE→VERIFY for the mesh | Scheduled autonomous research (automation = owner-gated); full lifecycle automation |
| **P17 API/Integration** | PARTIAL | `v1-openai-facade` contract + **live** `v1-facade-server` (auth/rate-limit/validation/$0), `v1-mcp` boundary, `v1-a2a-contracts` | WebSocket/SSE (streaming explicitly 501 — documented, not faked); webhooks; GitHub integration (owner-gated actions); external storage adapters |
| **P18 Testing/QA** | **COVERED (strongest)** | 322 unit + 270 target cases + tamper-evident evidence + fault injection (tamper/flip/failover proven live) + security tests (secret/canary/injection) + contract validation | Load/stress; mobile-compat tests (research done); reproducibility suite depth |
| **P19 Deployment/Infra** | GATED + PARTIAL | Provider lifecycle: onboarding (sync/attest/qualify), removal (suspend/revoke), health (circuits), failover (**proven**), graceful degradation (queued_degraded, no paid fallback) | Staging/production = Phase 12 prepared + **owner approval (OA-5)**; DR-drill cadence; multi-cloud (future) |
| **P20 Governance/Audit** | **COVERED (strongest)** | Approvals (scope/expiry/single-use/no-inheritance — S3-tested), persistent owner-queue, hash-chained audit (verifyChain), RBAC + principals, emergency stop, policy_version in audit, fail-closed doctrine, owner-action register | — (strongest plane; the register itself is the audit trail) |

### Global contracts (Part III)
- **3.1 State machine:** PARTIAL — baseline `state-machine` + v1 runtime validate/record transitions, no invalid skips, checkpoint-preserving recovery; v4's full merge-lifecycle states are katawan-level.
- **3.2 Task contract:** PARTIAL/COVERED — id/scope/role/capability/criteria/dataClass/verificationClass/requiresApproval/budget(evidence/checkpoints) present; risk-classification + permission-scope fields partial.
- **3.3 Handoff contract:** PARTIAL — `v1-a2a-contracts` exists; "no silent scope expansion" enforced via approvals/fencing.
- **3.4 Evidence contract:** **COVERED** — 270 evidence artifacts, audit chain, and the doctrine "a model-generated statement is not sufficient evidence" IS the system's core honesty rule (independent verification, falsifiable harness).

### Rollout phases (Part V) vs reality
- **Phase 1 (Foundational: 13,14,5,6,19,20):** ~80% present (13/6/20 strong; 14/5 partial; 19 gated).
- **Phase 2 (Core execution: 3,4,9,10,18):** ~70% (9/10/18 strong; 3 partial; **4 gap**).
- **Phase 3 (Intelligence/workforce: 2,8,15,7,12):** ~80% (2/8/7 strong; 15/12 partial).
- **Phase 4 (Integrations: 17,1):** ~50% (facade live; streaming/webhooks/GitHub gated or future).
- **Phase 5 (Research/optimization: 16,11):** ~60% (11 strong; 16 mechanisms yes/automation gated).
- **Phase 6 (Production readiness):** **GATED** — owner authorization required (OA-5/OA-10); packages prepared.

---

## 3. What v4 Got Right (reinforcing, for the record)

The plan's strongest instincts match this system's hardest-won lessons: "no superiority without evaluation evidence" (= the honesty policy); "model-generated statement is not sufficient evidence" (= evidence contracts); "worktree ≠ sandbox" (= true, P14 gap); "redundancy must be tested, not documented" (= tonight's live failover proof); "approval cannot be inherited" (= S3-tested approvals). v4 and IOAIS are convergent — the gap-analysis above is mapping, not conflict.

---

## 4. Review Supplement — 10 elements v4 is MISSING (owner asked: "idagadd mo nalang")

1. **Self-Modification Firewall (governance).** v4 has policy versioning but no rule that the system's own improvement loops (P16/P11) may NOT modify governance/security planes (P6/P20), its own audit chain, or permission boundaries without owner approval + evidence. *Hook:* IOAIS baseline-immutability rule + owner-queue + additive-only migrations already enforce this; v4 should state it.
2. **Evaluation Integrity / Goodhart defense.** Golden suites get overfit; benchmarks get gamed. v4 lacks: suite versioning, **held-out rotation**, "who validates the validators" (meta-evaluation), and protection against routing rules tuned to the benchmark rather than reality. *Hook:* `v1-heldout-generator`, falsifiable harness, Phase-11 independent reviewer.
3. **Provider ToS / data-terms compliance registry.** Free tiers carry data terms (tonight's real example: NVIDIA free endpoints = "trial only, logged, no personal data"). v4's P2/P6 should require a per-provider **data-terms registry** (data usage, retention, commercial-use, logging) that gates which data classes may route where. *Hook:* baseline providers table already has `data_terms_ref`/`retention_terms`/`commercial_use_terms` columns; v1 attestations can carry them.
4. **Graceful-degradation tiers (formal).** v4 implies failover but no formal degradation ladder: full mesh → single leg → degraded-queue → maintenance, with client-visible status semantics. *Hook:* `queued_degraded` exists; formalize + surface in `/health` (tonight's quick win #2).
5. **Credential/key rotation lifecycle.** Scheduled rotation, expiry tracking, auto-revoke on suspected leak or provider change. *Hook:* 7-day attestation TTL, key revocation, OA-2; v4 should mandate cadence.
6. **Contract versioning.** State machine, evidence, and handoff schemas need versions; old evidence must stay verifiable across versions. *Hook:* audit rows carry `policy_version`; formalize a contract-version registry.
7. **Tenancy scope declaration.** v4 is silent: single-operator or multi-tenant? Declare single-operator now + the isolation hooks a future multi-tenant system would need (per-tenant sandboxes, key scoping, data partitioning). *Hook:* `owner_scope` on keys/attestations.
8. **DR-drill cadence.** v4 says redundancy must be "tested, not merely documented" — but schedules nothing. Add periodic recovery/failover drills with recorded evidence. *Hook:* DR-001 target case; tonight's failover proof is drill #0.
9. **Autonomy check-in cadence.** Long-running autonomous work needs max-duration-without-human, heartbeat/kill-switch semantics, and escalation frequency (how often does autonomy surface to the human?). *Hook:* emergency stop + owner queue; cadence to be formalized.
10. **Data residency / sovereignty note.** Where does task data live, which providers may log it, cross-border implications — especially relevant while the mesh rides free tiers. *Hook:* complements #3.

---

## 5. Prioritized Roadmap (batches; sized; gated items marked)

**Batch 1 — Katawan alignment (next sessions; biggest true gaps):**
- P1 escalation-packet builder (standardize queue/emergency packets per v4 spec) — small.
- P3 lifecycle extension (SCOPING/PLANNING/CRITIC/QUEUED_FOR_MERGE states + worktree-per-task design) — medium; design review first.
- P4 merge orchestration (queue, serialization, branch ownership, rebase+re-verify) — large; **owner-gated merge rules**; design review first.

**Batch 2 — Hardening (safe, $0, Session-2 scope):**
- P14 sandbox depth: CPU/RAM/disk limits + per-run network restriction + escape-detection hooks — medium.
- P5 environment fingerprints recorded per run — small.
- P6 supply-chain checks (dependency vuln scan hook) — small/medium.
- Supplement #3 data-terms registry on attestations — small.
- Supplement #4 degradation tiers in `/health` — **tonight (quick win #2)**.

**Batch 3 — Self-improvement loop (partially gated):**
- P11 golden suite on own repositories — medium.
- Supplement #2 held-out rotation + suite versioning — small/medium.
- P16 scheduled autonomous research — **owner-gated (automation approval)**.
- Supplement #8 DR-drill cadence — small (drills are local).

**Tonight's quick wins (executed this window):**
1. **Compute-allocator → gateway integration** (wires the orphaned `v1-compute-allocator`: request difficulty → tiered max_tokens; explicit client values still win) — small, tested, gateway restarted with rollback plan.
2. **Mesh status in `/health`** (circuit states + provider count; read-only additive) — small, tested.

**Gated (owner, unchanged):** Phase 6 / P19 deployment; autonomous scheduling; push/merge; OA-4 Tier-B budget (the ONLY honest path to "kasama ni Astra" evidence); tunnel (public exposure).

---

## 6. Honesty boundary (per v4's own rules)

No plane is marked COMPLETE in this document by code-existence alone. Statuses reflect mechanisms present **and tested**, gaps named, gated items marked. "Top 1 / kasing-lakas ni Astra" remains **unmeasured and unclaimable** without OA-4 → Tier-B benchmarks → receipts (see `UTAK_AETHERX_INTEGRATION.md` §LIVE STATUS). This review adds to the owner's plan; authorship of v4 remains the owner's.
