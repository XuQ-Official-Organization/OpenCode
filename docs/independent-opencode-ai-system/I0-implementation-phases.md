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

## Honest status
2 of 270 target cases executed successfully (synthetic auth + handshake/health).
268 are recorded as `blocked` pending owner device capture (PIN-001..012), live
provider onboarding, staging/production authorization, topology selection and
real-device compatibility acceptance. No fabricated pass is recorded.
