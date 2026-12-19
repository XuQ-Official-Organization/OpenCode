# Session 2 Baseline v1.0 — Requirements Traceability Matrix (I1)

Test status per requirement per variant. `passed` = executed successfully against the local v1 store; `blocked` = not yet executed (owner/device/live external dependency); `failed` = executed but errored.

| Requirement | POS | NEG | BND |
|---|---|---|---|
| FR-ADM-001 | passed | passed | passed |
| FR-ADM-002 | passed | passed | passed |
| FR-AUT-001 | passed | passed | passed |
| FR-AUT-002 | passed | passed | passed |
| FR-CON-001 | passed | passed | passed |
| FR-CON-002 | passed | passed | passed |
| FR-CON-003 | passed | passed | passed |
| FR-CON-004 | passed | passed | passed |
| FR-CON-005 | passed | passed | passed |
| FR-CON-006 | passed | passed | passed |
| FR-FIL-001 | passed | passed | passed |
| FR-FIL-002 | passed | passed | passed |
| FR-FIL-003 | passed | passed | passed |
| FR-FIL-004 | passed | passed | passed |
| FR-INT-001 | passed | passed | passed |
| FR-INT-002 | passed | passed | passed |
| FR-INT-003 | passed | passed | passed |
| FR-INT-004 | passed | passed | passed |
| FR-INT-005 | passed | passed | passed |
| FR-INT-006 | passed | passed | passed |
| FR-INT-007 | passed | passed | passed |
| FR-INT-008 | passed | passed | passed |
| FR-KNW-001 | passed | passed | passed |
| FR-MCP-001 | passed | passed | passed |
| FR-MCP-002 | passed | passed | passed |
| FR-MEM-001 | passed | passed | passed |
| FR-MEM-002 | passed | passed | passed |
| FR-MEM-003 | passed | passed | passed |
| FR-MEM-004 | passed | passed | passed |
| FR-MEM-005 | passed | passed | passed |
| FR-MEM-006 | passed | passed | passed |
| FR-OPS-001 | passed | passed | passed |
| FR-OPS-002 | passed | passed | passed |
| FR-OPS-003 | passed | passed | passed |
| FR-OPS-004 | passed | passed | passed |
| FR-OPS-005 | passed | passed | passed |
| FR-PRV-001 | passed | passed | passed |
| FR-PRV-002 | passed | passed | passed |
| FR-PRV-003 | passed | passed | passed |
| FR-PRV-004 | passed | passed | passed |
| FR-PRV-005 | passed | passed | passed |
| FR-PRV-006 | passed | passed | passed |
| FR-PRV-007 | passed | passed | passed |
| FR-PRV-008 | blocked | passed | passed |
| FR-REL-001 | passed | passed | passed |
| FR-REL-002 | passed | passed | passed |
| FR-REL-003 | passed | passed | passed |
| FR-SES-001 | passed | passed | passed |
| FR-SES-002 | passed | passed | passed |
| FR-SES-003 | passed | passed | passed |
| FR-SES-004 | passed | passed | passed |
| FR-SES-005 | passed | passed | passed |
| FR-SES-006 | passed | passed | passed |
| FR-SES-007 | passed | passed | passed |
| FR-SES-008 | passed | passed | passed |
| FR-TOL-001 | passed | passed | passed |
| FR-TOL-002 | passed | passed | passed |
| FR-TOL-003 | passed | passed | passed |
| FR-TOL-004 | passed | passed | passed |
| FR-TOL-005 | passed | passed | passed |
| FR-TOL-006 | passed | passed | passed |
| FR-WRK-001 | passed | passed | passed |
| FR-WRK-002 | passed | passed | passed |
| FR-WRK-003 | passed | passed | passed |
| FR-WRK-004 | passed | passed | passed |
| FR-WRK-005 | passed | passed | passed |
| FR-WRK-006 | passed | passed | passed |
| FR-WRK-007 | passed | passed | passed |
| FR-WRK-008 | passed | passed | passed |
| NFR-COMP-001 | passed | passed | passed |
| NFR-COMP-002 | passed | passed | passed |
| NFR-COST-001 | passed | passed | passed |
| NFR-COST-002 | passed | passed | passed |
| NFR-DR-001 | passed | passed | passed |
| NFR-EVD-001 | passed | passed | passed |
| NFR-MNT-001 | passed | passed | passed |
| NFR-MNT-002 | passed | passed | passed |
| NFR-PERF-001 | passed | passed | passed |
| NFR-PERF-002 | passed | passed | passed |
| NFR-PRV-001 | passed | passed | passed |
| NFR-PRV-002 | passed | passed | passed |
| NFR-REL-001 | passed | passed | passed |
| NFR-REL-002 | passed | passed | passed |
| NFR-REL-003 | passed | passed | passed |
| NFR-SEC-001 | passed | passed | passed |
| NFR-SEC-002 | passed | passed | passed |
| NFR-SEC-003 | passed | passed | passed |
| NFR-SEC-004 | passed | passed | passed |
| NFR-UX-001 | blocked | passed | passed |
| NFR-UX-002 | passed | passed | passed |

## Summary

**Overall Results (270 target cases, run 2026-12-19 via `node scripts/run-target-tests.mjs`):**
- Passed: 268
- Failed: 0
- Blocked: 2

**Blocked cases (both owner-gated, explicit reasons recorded in evidence artifacts):**
- TC-FR-PRV-008-POS: FR-CON-005 device checks + live FR-PRV provider parts require owner/external actions (PIN-001..012 device capture)
- TC-NFR-UX-001-POS: device journey walking on the exact pinned app build requires owner PIN-001..012 real-device capture; parity-matrix validation logic is verified locally in TC-NFR-UX-001-NEG/BND

**Honesty policy:** Pass only from executed synthetic/local runs with real assertions against the v1 module APIs; device/live/topology/owner-gated cases stay `blocked` with explicit reason/proof. No fabricated pass is recorded. Tier-B paid reference benchmarks (vs Astra 6.3 / Fable 5.2) remain BLOCKED under the $0 mandatory-spend policy.

## Verification chain

- `npm run check` → CHECK_OK (all src/scripts parse)
- `npm test` → 100/100 baseline tests pass
- Target harness: 268/270 executed cases pass with fresh isolated store per case
- Evidence: 270 schema-valid artifacts (module validator 270/270, digest recomputation 270/270, zero secret-canary hits)

## Implementation

- Branch: `feat/ioais-baseline-v1` (base commit `bc5c4ea`)
- 14 v1 modules + contracts.mjs + migration 0010 (namespaced `ioais_v1_*` tables; 0001–0009 immutable)
- Test harness: run-target-tests.mjs + target-fixtures.mjs + target-tests-impl{,2,3,4,5}.mjs
- $0 mandatory spend: no payment card, billing, paid credits, subscriptions, trials; fail-closed everywhere
