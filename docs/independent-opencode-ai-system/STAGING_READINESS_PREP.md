# Phase 10 — Staging Readiness Preparation (Master Prompt §12, Phase 10)

**Status: PREPARED ONLY.** Per §3.2 and Phase 10 rules, **no staging writes
have been performed** — staging authorization is owner action #4. This document
is the preparation package: artifacts, templates, plans, and runbooks that make
an authorized staging verification executable the moment approval exists.

## 1. Deployment Artifacts Inventory

| Artifact | Location | Status |
|---|---|---|
| Implementation package | `packages/independent-ai-system/` (43 v1 modules + baseline) | committed, CHECK_OK |
| Migrations (forward-only) | `migrations/0001–0016` (baseline immutable; v1 additive) | committed; checksum-verified by runner |
| Test harness | `scripts/run-target-tests.mjs` + fixtures + impl1–5 | 268/270 executed |
| Evidence pack | `docs/evidence/v1/` (270 artifacts) + `scripts/validate-evidence.mjs` | 270/270 valid |
| Benchmark evidence | `docs/independent-opencode-ai-system/BENCHMARK_EVIDENCE.json` + `scripts/benchmark-strengthen.mjs` | Tier-A 1.0/1.0, ablation proof |
| Owner queue snapshot | `docs/independent-opencode-ai-system/OWNER_QUEUE.json` | 10 actions queued |
| Release dossier builder | `v1-ops` buildReleaseDossier/validateReleaseDossier | tested (PERF-002-BND, MNT-002) |

## 2. Environment Template (names only — NO secret values anywhere)

```
IOAIS_STORE_PATH          # sqlite file path (staging-isolated, never prod)
IOAIS_UI_TOKEN            # UI operator token (staging-only, rotated)
IOAIS_BACKUP_DIR          # encrypted backup target (isolated volume)
IOAIS_MIGRATIONS_DIR      # migrations/ (read-only at runtime)
# Provider credentials: NEVER in env templates committed to the repo.
# Provider onboarding is owner action #3/#5; credentials live in the
# owner-managed secret store, referenced by qualification records only.
```

## 3. Secret Requirements (requirements, not values)

- Staging UI token: single-purpose, rotated per deploy, loopback/VPN-only exposure
- Backup encryption key: owner-held, never committed; backups are AES-256-GCM
  with manifest digests (`v1-ops`)
- No provider API keys in staging until owner onboards providers (action #3/#5)
- Canary traps (`v1-canary-trap`): deploy hash-only tokens post-authorization
- Secret policy: `scanSecretsV1` gates memory/evidence/checkpoints/bundles;
  zero-secret policy is schema- and module-enforced

## 4. Database Migration Plan (staging)

1. Fresh isolated staging store: `openStore({primaryPath})` runs migrations
   0001→0016 in order; checksum verification halts on any mismatch
2. Pre-flight: `migrationPlan()` + `detectInterruptedMigration()` (v1-ops)
3. Apply; verify `integrityReport()` + `verifyAuditChainV1()` + `verifyDeletionLedger()`
4. Rollback strategy: forward-only — rollback = restore prior encrypted backup
   (DR-001 tested: isolated restore, live-untouched, ledger replay, restricted
   mode when ledger unavailable)
5. NO protected production database is touched by any preparation step above

## 5. Health Checks & Monitoring (staging)

- `evaluateHealth` + `healthResponse` (whitelisted fields only) — readiness
  gates on dependency checks (`readinessAfterRecovery`)
- OTel-shaped trace export (`v1-otel-export`) for observation replay
- Runtime metrics (`v1-observability`): egress denials, abuse events, task
  transitions, cost entries — `summarizeRuntime` audit-chained
- Provider drift detection (`v1-provider-drift`) active from first sample
- Abuse guard on bridge boundary (429/409/400) active when guard configured

## 6. Rollback Plan

1. Deploy failure → restore last verified encrypted backup into isolated path;
   `authenticateRestoredDb` gates serving on integrity + ledger verification
2. Migration failure → checksum halt is automatic (no partial schema);
   restore-backup path above
3. Security incident → `activateEmergencyStop` (auto-escalates CRITICAL owner
   review) → `resumeEmergencyStop` only by owner
4. Every step audited (`appendAuditV1` chain verified end-to-end)

## 7. Operational Runbook (authorized-staging verification sequence)

When owner action #4 is granted, the verification sequence is:
1. Deploy package to isolated staging store (env template §2)
2. Run migration pre-flight (§4 steps 1–2), apply, verify integrity (§4 step 3)
3. Execute target harness + unit tests against staging store (expect 268/270;
   2 device cases remain owner-gated regardless of staging)
4. Health/readiness check; backup+restore drill (DR sequence §6.1)
5. Abuse-guard smoke (rate limit/replay/injection denials recorded)
6. Evidence: capture run outputs + validateEvidenceArtifact on staging runs
7. Report results to owner; staging remains isolated until production
   authorization (action #4 covers staging; production is separate per §3.2)

## 8. Phase 11 Note (Independent Release Review)

§12 Phase 11 requires a review "independent of the implementation authoring
process." Session 2's author is this implementation; a genuinely independent
review requires an external reviewer or owner commission. The preparation
package above (checklists, evidence, runbooks) is what such a reviewer would
consume. **Not claimed as done.**