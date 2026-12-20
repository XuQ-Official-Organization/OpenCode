# Session 2 Baseline v1.0 — Implementation Phases (I0)

## Scope
Independent OpenCode App AI System (IOAIS) baseline v1.0, implemented on branch
`feat/ioais-baseline-v1` (base commit `bc5c4ea`). Target contracts: 90 requirements
(`FR-*`, `NFR-*`) × 3 variants (POS/NEG/BND) = 270 test cases.

## Added files (untracked baseline work)
- `packages/independent-ai-system/src/contracts.mjs` — canonical contracts, errors, redaction.
- `packages/independent-ai-system/src/v1-store.mjs`, `v1-auth.mjs`, `v1-approvals.mjs`,
  `v1-egress.mjs`, `v1-compat.mjs`, `v1-gateway.mjs`, `v1-mcp.mjs`, `v1-memory.mjs`,
  `v1-tools.mjs`, `v1-sessions.mjs`, `v1-runtime.mjs`, `v1-intelligence.mjs`, `v1-ops.mjs`
- `packages/independent-ai-system/migrations/0010_v1_target_contracts.sql`
  (forward-only namespaced `ioais_v1_*` tables; migrations 0001–0009 untouched).
- `packages/independent-ai-system/scripts/run-target-tests.mjs`, `target-fixtures.mjs`,
  `validate-evidence.mjs`
- Evidence artifacts under `docs/independent-opencode-ai-system/evidence/v1/` (270 JSON).

## Baseline verification (pre-change)
- `npm run check` → `CHECK_OK`.
- `npm test` → 100/100 baseline tests pass.

## Local test harness
- `scripts/run-target-tests.mjs` executes the 270 target cases against an in-memory
  store (with migration 0010 applied). Statuses: `passed`, `failed`, or `blocked`
  (blocked = missing implementation, owner/device/live external dependency, or policy).
- `scripts/generate-evidence.mjs` generates 270 schema-valid evidence JSON from
  `results.json` + `target-cases.json`.
- `scripts/validate-evidence.mjs` validates every evidence artifact with
  `validateEvidenceArtifact` (from `src/v1-ops.mjs`) plus digest recomputation and
  secret-canary scans.

## v1.1 strengthening (continuous-improvement round 1)

New forward migration `0011_v1_strengthening.sql` (0001–0010 immutable) adds
namespaced `ioais_v1_*` tables for three new capability modules:

- `src/v1-cost-ledger.mjs` — auditable usage ledger with a HARD $0 guarantee:
  schema `CHECK(cost_usd = 0)` (defense in depth) + module-level rejection of any
  nonzero cost (`BILLING_PROHIBITED`); per-task/per-provider aggregation; tamper-auditing
  `auditCostLedger`. Detail payloads are stored as hashes only (secret-safe).
- `src/v1-abuse-guard.mjs` — sliding-window `rateLimit` per scope with cool-down,
  `replayGuard` nonce-once semantics, `classifyAbuseInput` (injection/oversize/
  probe signals), end-to-end `guardBridgeRequest`, audited abuse-event log.
  Denial audit trail survives the deny throw (recorded post-tx).
- `src/v1-self-improvement.mjs` — the continuous-strengthening loop: evidence-gated
  gap registry → experiments (explicit boolean verdicts) → threshold gates →
  adoption requiring passing + security-cleared experiment AND distinct owner
  approval (self-approval refused) → apply/revert with audit; `verifyImprovementChain`
  detects tampering. This is the machinery for honest, owner-gated continuous improvement.

Tests: `test/v1-strengthening.test.mjs` — 14 tests, all passing (npm test 114/114).
Target harness unchanged: 268/270 passed, 0 failed, 2 owner-gated blocked.

## v1.1 strengthening (rounds 2-3: observability + guarded bridge)

- `src/v1-observability.mjs` — scoped in-memory counters/gauges/histograms for the
  v1 runtime (series cap 5000, secret-safe redacted labels, fixed histogram edges).
  Domain hooks: `recordEgressMetric`, `recordAbuseMetric`, `recordCostMetric`,
  `recordTaskMetric`, `recordApprovalMetric`. `summarizeRuntime` produces an
  auditable operational summary (appendAuditV1 when db supplied) — the measurable
  evidence base for self-improvement cycles.
- `src/v1-compat.mjs` — `createMockBridgeBoundary` now accepts optional `guard`
  and `metrics`: fail-closed abuse guard on the bridge attack surface (rate limit
  per route scope → 429, replay-nonce enforcement → 409, injection classification
  → 400 ABUSE_BLOCKED), all denials recorded in the abuse-event audit log and
  counted in bridge metrics. Unguarded boundaries keep exact prior behavior.
- Tests: `test/v1-observability.test.mjs` (8) + bridge-guard integration (4) in
  `test/v1-strengthening.test.mjs` — npm test 126/126; target harness unchanged
  268/270 (0 failed, 2 owner-gated blocked).

## v1.1 strengthening (round 4: owner action queue)

- migration `0012_v1_owner_queue.sql` (0001–0011 immutable): `ioais_v1_owner_actions`
  table — the single auditable place for every item needing an owner decision.
- `src/v1-owner-queue.mjs`: `enqueueOwnerAction` (kinds: device_capture,
  budget_approval, deploy_approval, credential_rotation, approval_decision,
  emergency_review, improvement_adoption, policy_decision, custom; urgency-ordered),
  `resolveOwnerAction` (owner-principal-gated, CONFLICT on double-resolve),
  `supersedeOwnerAction`, `ownerWakeSummary` (pending totals by kind/urgency +
  pending approvals + active emergency stops, audit-chained), and
  `verifyOwnerQueueIntegrity` (tamper detection).
- This is the "when I wake up, only owner actions remain" mechanism: the wake
  summary is the complete picture of everything awaiting an owner decision.
- Tests: `test/v1-owner-queue.test.mjs` (6) — npm test 132/132; target harness
  unchanged 268/270 (0 failed, 2 owner-gated blocked).

## v1.1 strengthening (round 4b: owner queue seed + wake snapshot)

- `scripts/owner-queue-seed.mjs` — idempotent seeder: opens the persistent store
  at `data/owner-queue.sqlite`, resolves prior `[seed]` items, re-enqueues all
  currently known owner-gated actions, prints the wake-up summary, optional
  `--json` snapshot. Run it any time to refresh the owner picture.
- Seeded owner actions (7): PIN-001..012 device capture [high], credential
  rotation decision [high], staging/production deploy authorization, external
  MCP approval, Session-2 workspace recovery, no-card topology + Q6 capacity
  measurement, Tier-B benchmark budget.
- `docs/independent-opencode-ai-system/OWNER_QUEUE.json` — committed snapshot of
  the pending owner queue at seed time (2026-12-19).
- `.gitignore` excludes the regenerable runtime sqlite DB.

## v1.1 strengthening (round 5: improvement cycle runner)

- `src/v1-improvement-cycle.mjs` — `runImprovementCycle`: the operational
  "continuously strengthens" loop. Each cycle: (1) scans recent benchmark claims
  for blocked/failed entries, (2) idempotently registers an improvement gap per
  untracked source (evidence = claim id + fixture digest), (3) surfaces
  passing + security-cleared experiments awaiting owner approval into the owner
  action queue (idempotent), (4) verifies the improvement chain fail-closed
  (INTEGRITY_FAILED aborts the cycle), (5) emits an audit-chained cycle report.
- This closes the loop: benchmarks → gaps → experiments → owner-approved
  adoption → applied/reverted, with every step audited and tamper-evident.
- Tests: `test/v1-improvement-cycle.test.mjs` (6) — npm test 138/138; target
  harness unchanged 268/270 (0 failed, 2 owner-gated blocked).

## v1.1 strengthening (round 6: automatic escalation)

- `src/v1-runtime.mjs` — `activateEmergencyStop` now auto-enqueues a CRITICAL
  `emergency_review` owner-queue item post-tx (best-effort: the security-critical
  stop is committed first; queue-write failure never rolls it back and is itself
  audited via `escalation.enqueue_failed`).
- `src/v1-ops.mjs` — `recordRiskVeto` likewise auto-enqueues a HIGH-urgency
  `emergency_review` item with the same post-tx guarantee.
- Owner visibility is now automatic: runtime escalations land in the wake-up
  queue without manual seeding.
- Tests: +3 escalation tests in `test/v1-owner-queue.test.mjs` — npm test
  141/141; target harness unchanged 268/270 (0 failed, 2 owner-gated blocked).

## v1.1 strengthening (round 7: dispatch usage tracking)

- `src/v1-usage-tracking.mjs` — `dispatchWithUsageTracking`: wraps gateway
  dispatch with auditable cost-ledger recording (tokens_in/tokens_out/
  model_calls/wall_ms per dispatch) and observability metrics. Best-effort
  guarantee: a tracking failure NEVER corrupts an already-successful dispatch;
  gaps are audited (`usage.tracking_failed`) so they are never silent. Denied
  dispatches (egress default-deny) record no usage. The $0 guarantee is enforced
  downstream by the ledger schema CHECK(cost_usd = 0).
- Tests: `test/v1-usage-tracking.test.mjs` (5) — npm test 146/146; target
  harness unchanged 268/270 (0 failed, 2 owner-gated blocked).

## v1.1 strengthening (round 8: golden-path integration proof)

- `test/v1-golden-path.test.mjs` — the full integrated journey proving the v1
  system works as one: session → idempotent message admission (auto-task) →
  worker claim (lease/fencing) → checkpoint/restore → free/no-card qualified
  tracked dispatch (cost ledger $0) → evidence submission → independent
  verification (producer != verifier) → completion → snapshot/reconcile →
  bridge abuse guard → improvement cycle (blocked benchmark → tracked gap) →
  emergency-stop auto-escalation → owner wake summary → end-to-end integrity
  (audit chain + cost ledger + improvement chain + owner queue all verify).
- This is the single strongest local proof that the strengthening rounds are
  wired together, not isolated modules.
- Tests: +1 golden path — npm test 147/147; target harness unchanged 268/270.

## v1.1 strengthening (round 9: session portability)

- `src/v1-portability.mjs` — encrypted session export/import bundles:
  `exportSessionBundle` (AES-256-GCM, secret-scanned payload — export REFUSES
  secret-shaped content, digest manifest, per-table counts, live state never
  mutated), `verifySessionBundle` (wrong-key/tamper/truncation/schema rejection),
  `importSessionBundle` (idempotent INSERT OR REPLACE — re-import converges
  without duplicates; blocked imports leave target untouched).
- Complements the DR module: DR covers full-store backup/restore; portability
  covers session-scoped movement between stores.
- Tests: `test/v1-portability.test.mjs` (5) — npm test 152/152; target harness
  unchanged 268/270 (0 failed, 2 owner-gated blocked).

## v1.1 strengthening (round 10: measured benchmark strengthening)

- `scripts/benchmark-strengthen.mjs` — multi-seed Tier-A (3 seeds x 5 trials) +
  ablation arms on the deterministic local harness ($0, no provider calls).
  Records validator-gated `verified_internal` benchmark claims and registers the
  honest blocked claim (production-target latency requires owner-approved
  topology), then runs the improvement cycle on real data.
- Measured results (2026-12-19): Tier-A 15 runs, pass-rate mean 1.0,
  generalization mean 1.0, 0 persistent failures. Ablation: full arms A/C = 1.0
  vs bare B = 0.778 vs minus-egress D = 0.722 — the egress/security architecture
  measurably outperforms bare baselines on security fixtures.
- Improvement cycle on real data: 3 claims scanned, 1 gap registered (from the
  blocked production-latency claim), chain verified.
- Evidence snapshot: `docs/independent-opencode-ai-system/BENCHMARK_EVIDENCE.json`.
- npm test 152/152 unchanged; target harness 268/270 unchanged.

## v1.2 strengthening (owner wishlist §21–§34: ALL buildable rounds complete)

Feature roadmap: `FEATURE_ROADMAP.md` (honest per-bullet classification).
Built and tested this cycle (npm test 198/198; target harness 268/270 stable ×3):

- `v1-consensus.mjs` — best-of-N seeded sampling, self-consistency voting,
  claim/evidence cross-check gate, bounded critique-revise, audited pipeline (§21)
- `v1-canary-trap.mjs` + migration 0013 — honey-token tripwires (hash-only),
  confirmed hit → emergency stop + CRITICAL escalation; anti-DoS anomaly path (§32)
- `v1-patch-pipeline.mjs` — the owner-diagrammed SIX-GATE pipeline: AST Pack →
  Patch Scope → Type/Lint → Test/Prop (anti-pattern memory on fail) →
  Guard/Sec (secrets/D0–D4/egress/cost_usd=0) → independent Verifier →
  COMPLETED+evidence or DEAD_LETTER/OWNER_QUEUE on cap hit; injectable runners
  fail-closed when absent (§22 integration)
- `v1-tiered-routing.mjs` — deterministic triage, budget-capped escalation (§23)
- `v1-rolling-suite.mjs` + migration 0014 — unseen-task registry with provenance,
  retirement, overfitting delta (§25/§34)
- `v1-skill-store.mjs` — playbook crystallization (completed/partial only),
  anti-pattern registry with hash-only signatures, proposal gating (§27)
- `v1-criteria-compiler.mjs` — criteria → assertion specs, pre-generation gate,
  verifyTask-compatible output (§29)
- `v1-injection-arena.mjs` — 12-attack red-team corpus, honest catch rate,
  misses auto-register gaps, zero-false-positive controls (§32)
- `v1-provider-drift.mjs` — quality samples → drift detection → suspend +
  high-urgency escalation; insufficient-data honesty (§32)
- `v1-trace-replay.mjs` — deterministic replay at any cursor, continuity/gap
  verification, redacted debug timeline (§33)
- `v1-efficiency.mjs` — per-completed-task efficiency from the $0 ledger;
  versioned crypto-suite descriptors with additive registration (§34)
- FIX: TC-FR-ADM-001-BND flaky false-positive (raw Date.now() contains "500"
  ~1% of runs); generated_at excluded from substring check, intent preserved.

## v1.2 batches 1–3 + research archive (ALL locally buildable wishlist items complete)

- Batch 1 (6b6eba8): `v1-pacing.mjs` (token-bucket pacing, anytime-answer
  policy, read-only speculative pre-fetch contracts), `v1-openai-facade.mjs`
  (chat-completions contract validation, cost_usd=0 enforced), `v1-otel-export.mjs`
  (OTel-shaped local trace export + digest manifests)
- Batch 2 (6b6eba8) + migration 0015: `v1-a2a-contracts.mjs` (delegation/
  critique/bid/conflict + dry-run preview contracts), `v1-response-cache.mjs`
  (deterministic normalized + prefix reuse), `v1-workflow-builder.mjs`
  (declarative DAG → existing task-graph API), `v1-rag-tuning.mjs` (citation
  hit-rates + deterministic suggestions)
- Batch 3 (51fd95f) + migration 0016: `v1-causal-trace.mjs` (causal chains +
  counterfactual replay, heuristic-labeled), `v1-constraint-checker.mjs`
  (bounded deterministic finite-domain solver), `v1-hybrid-retrieval.mjs`
  (feature-hashing local embeddings + lexical hybrid, privacy filters intact),
  `v1-heldout-generator.mjs` (arena-miss → fresh held-out cases, saturation
  retirement); rolling suite gained `abuse-catch` kind
- Research archive: `RESEARCH_ATCM0_EDGE_NATIVE_MESH.md` — owner-provided
  ATCM-0 blueprint archived verbatim with provenance header + honest Session 2
  mapping (local equivalents vs owner-gated external stack)
- FEATURE_ROADMAP.md: ALL 🔨 PLAN items now ✅; remaining statuses are only
  blocked (owner/external/$0/app) or research-scale future batches
- Final verification: CHECK_OK; npm test 223/223; target harness 268/270
  stable ×3; evidence 270/270 valid, 0 secret hits; migrations 0001–0015
  immutable, 0016 forward-only

## Master Prompt §21 reconciliation (2026-12-20)

- State revalidated: repo/branch/HEAD/tree/migrations confirmed; merge-base
  with recorded checkpoint `bc5c4ea` verified (no divergence).
- All 20 audit findings (SEC-001..005, AI-001..005, WRK-001..005, DATA-001..005)
  reconciled read-only with cited file:line evidence → `AUDIT_RECONCILIATION_AND_READINESS.md`.
  Tally: 12 reproduced (incl. partial), 6 v1-mitigated (tested), 1 gated-by-design,
  1 valid-by-design. Baseline-change cluster → owner action #10.
- Counts reconciled exactly: 90 requirements (69 FR + 21 NFR), 270 test cases,
  268 executed passes, 2 honest-blocked, 270/270 evidence artifacts.
- Baseline v1.0 approval (planning closure `29e532e`) + I0 coding authorization
  (continuous owner direction this session) confirmed in the report.
- OpenCode Android compat research (§5) completed read-only:
  `OPENCODE_ANDROID_COMPAT_RESEARCH.md` — official listing verified
  (`ai.opencode.mobilecode`, Anomaly Innovations Inc., companion app for
  OpenCode V2 servers, pairing-code connection, updated Dec 11 2026);
  websearch provider was payment-gated (402) and NOT used per $0 policy.
- STRICT STATUS: **B. OWNER ACTIONS REMAIN — NOT PRODUCTION RELEASED**
  (10 owner actions queued; none performed without approval).

## Honest status
268 of 270 target cases executed successfully against the local v1 store with real
assertions (synthetic fixtures, fresh isolated store per case, $0 spend). 0 failed.
2 remain `blocked` with explicit owner-gated reasons recorded in their evidence
artifacts: TC-FR-PRV-008-POS (FR-CON-005 device checks + live provider parts,
PIN-001..012 owner device capture) and TC-NFR-UX-001-POS (device journey walking
on the exact pinned app build). No fabricated pass is recorded.

Tier-B paid reference benchmarks (vs Astra 6.3 / Fable 5.2) remain BLOCKED under
the $0 mandatory-spend policy; production deployment, staging writes, external MCP
servers and credential rotation remain owner-gated and untouched.

Evidence: 270 schema-valid artifacts regenerated from results.json
(`scripts/generate-evidence.mjs`); module-level validator reports 270/270 valid,
digest recomputation clean, zero secret-canary hits. Baseline: `npm run check`
CHECK_OK; `npm test` 100/100.
