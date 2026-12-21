# Phase 11 Receipts Packet — fresh verification runs (2026-12-21)

Prepared by the implementing agent at owner request ("Phase 11 receipts
run"). **This packet is evidence preparation, not the independent review.**
Independence is preserved: the reviewer re-runs these commands themselves
and records their own decision in `PHASE11_REVIEW_DECISION.md` (template
at the end of this packet). Nothing here is a decision.

## Frozen target

- Commit: `515a2151890249814adf631a669c70515f60dc08` (branch
  `feat/ioais-baseline-v1`; this packet is a docs commit on top — code
  frozen at that SHA)
- Tree: clean at sweep start (`git status --short` = 0)
- Runtime: Node v22.23.5, instabox sandbox VM (linux x64)

## Fresh command receipts (2026-12-21, this machine)

| Command | Result |
|---|---|
| `npm run check` | `CHECK_OK` |
| `npm test` | **349 tests, 349 pass, 0 fail** |
| `node scripts/run-target-tests.mjs` | **SUMMARY passed=270 failed=0 blocked=0 total=270** |
| `node scripts/validate-evidence.mjs` | **Valid: 270, Invalid: 0, Secret-hits: 0** |
| `node scripts/check-gateway-health.mjs` | exit 0 — `full_mesh`, groq closed, kilo/openrouter half_open (available) |
| `node scripts/dr-drill.mjs` | PASS 11/11 steps (trip → exclude → half-open → probe-close → re-trip; audit intact) |
| `node scripts/weekly-ops-check.mjs` | exit 0 (health ok, drill pass, rotationDue=0) |

Live-path receipts from the same day (agent-run, reviewer may repeat):
chat E2E loopback + tailnet streaming (`aetherx-smart`/`-fast`), live
tool_call through the facade (`get_weather`), no-key request → 401,
owner-confirmed phone app conversation via Tailscale.

## Spot-checks (5 findings from AUDIT_RECONCILIATION_AND_READINESS.md)

| # | Citation | Claim in reconciliation doc | Verified 2026-12-21 |
|---|---|---|---|
| 1 | SEC-001 `src/server.mjs:150-166` (+138) | Baseline GET routes served without auth; mutations gated | **Line drifted post-fix (expected).** Current enforcement: `requireAuth` defined `src/server.mjs:105`, applied at :169, :204-209, :226, :364 with SEC-001 comments; health liveness subset exception documented ~:95-115. Reviewer: confirm no data-bearing GET remains ungated. |
| 2 | WRK-002 `adapter.mjs:44` | maxParallelTasks enforced at health/degraded level, not admission | **Exact match.** `adapter.mjs:42-47`: health() computes `degraded = running >= maxParallelTasks`. |
| 3 | WRK-003 `orchestrator.mjs:19-31` | enqueuePlan two loops → dependency-less orphans on mid-failure | **Location accurate; code now fixed in place.** Current :19-31 is the OA-3 atomic version (validate-first, single transaction, comment cites WRK-003/OA-3). |
| 4 | DATA-002 `backup.mjs:8-15` | createBackup: VACUUM INTO → watermark, non-atomic cross-store | **Exact match.** `backup.mjs:8-15` shows wal_checkpoint → VACUUM INTO → recordGeneration. |
| 5 | DATA-004 `memory.mjs:18` | RETENTION_DEFAULTS.project = null (indefinite) | **Exact match.** `memory.mjs:18`: `{ project: null, episodic: 90d, audit: 180d }` (v1 layer enforces finite-only; baseline default unchanged). |

## Reviewer criteria map (Phase 11 package §11 list → verify here)

| Criterion | Primary evidence for reviewer |
|---|---|
| authn/authz | `src/v1-auth.mjs` tests; live 401 without key; SEC-001 spot-check above |
| Data-access boundaries | `src/v1-egress.mjs`, data-terms registry (`src/v1-data-terms.mjs`, seeds UNKNOWN_UNVERIFIED — honest unknowns) |
| Secrets handling | hashed keys only (`src/v1-api-keys.mjs`); evidence scan 0 hits; mode-600 key/config files |
| Egress/provider privacy | data-terms registry + residency default in UTAK addendum |
| Quota accounting | cost ledger tests; `$0` fail-closed (`COST_VIOLATION` paths) |
| Orchestration atomicity | WRK-003 spot-check; workflow-builder validation tests |
| Concurrency/workspace isolation | leases/fencing (`src/v1-runtime.mjs` tests); merge-queue branch ownership |
| Memory/knowledge access | DATA-004/005 spot-checks; retrieval authz tests |
| Backup/restore | DR drill + weekly ops (above); backup VACUUM drill verified 2026-12-21 |
| OpenCode protocol compatibility | TC-NFR-UX-001-POS + TC-FR-PRV-008-POS (270/270); route inventory partial (`OPENCODE_SERVER_ROUTE_INVENTORY.json`); spec digest NOT captured (auth-gated) |
| Supply chain | plain ESM + `node:sqlite`, minimal deps — reviewer: inspect `package.json` |
| Operational readiness | health/weekly-ops/DR-drill receipts above; degradation tiers in `/health` |
| Requirement completeness | target suite 270/270 (traceability: `I1-requirements-traceability-matrix.md`) |

## Decision template (for the independent reviewer — leave blank until review)

Copy to `PHASE11_REVIEW_DECISION.md` and complete:

```markdown
# Phase 11 Review Decision
- Reviewer identity:
- Date:
- Target SHA reviewed: 515a2151890249814adf631a669c70515f60dc08
- Scope examined:
- Commands re-run (with results):
- Spot-checked findings (file:line + verdict each):
- Findings:
- Decision: PASS / PASS WITH DOCUMENTED CONDITIONS / FAIL / BLOCKED
- Conditions / follow-ups:
- Evidence references:
```

## Honesty boundary

Agent-prepared receipts maximize re-runnability; they do not substitute
for independent execution. Known accepted limitations remain as recorded
in `FINAL_VERIFICATION_SWEEP_2026-12-21.md` (Tier-B deferred at $0,
production status B pending OA-5/OA-8/PR decisions, buffered-SSE v1
final, OpenAPI spec digest not captured).
