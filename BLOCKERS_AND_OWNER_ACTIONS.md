# BLOCKERS_AND_OWNER_ACTIONS.md — Session 1

Only genuine external/owner-only blockers and required owner actions. Safe preparation already completed is noted. Do not perform any action here without the exact operation-specific approval stated.

## A. GitHub owner actions
1. **Commit + push the ISSUE A fix + Phase 4.1/4.2/4.3 real-daemon tests (uncommitted locally).**
   - Files: `packages/remote-coordinator/src/adapters/peer-node-server.mjs` (stream error containment + settle-before-remove + no-publish-on-failure), `packages/remote-coordinator/test/peer-node-server.test.mjs` (2 regression tests), `packages/remote-coordinator/test/phase4-real-daemon.test.mjs` (13 Phase 4.1 tests including checksum-mismatch rejection), `packages/remote-coordinator/test/phase42-real-api.test.mjs` (16 Phase 4.2 tests), `packages/remote-coordinator/test/phase43-real-daemon-recovery.test.mjs` (23 Phase 4.3 tests), `.github/workflows/coordinator-tests.yml` (CI binary download step for Phase 4 tests).
   - Why: resolves the flaky file-level ENOENT uncaughtException and hardens temp cleanup/abort handling (v6 §9 Issue A); Phase 4.1 validates real OpenCode v2.6.4 daemon through supervisor.mjs; Phase 4.2 validates real session persistence + OpenCode API coverage; Phase 4.3 validates supervisor process recovery + end-to-end ingress + operational completeness.
   - Verification done locally: peer-node-server 19/19, 10/10 clean; full suite 537/537 pass, 0 fail, 0 cancelled; Phase 4.1 13/13 pass; Phase 4.2 16/16 pass; Phase 4.3 23/23 pass.
   - Exact approval required: "Commit and push the peer-node-server stream-lifecycle fix + Phase 4.1/4.2/4.3 real-daemon integration tests to `feat/remote-coordinator`."
   - After approval: commit, push, run CI on new HEAD, revalidate, update records.
2. **Commit + push persistent records** (CONTINUITY.md, EXECUTION_LOG.md, IMPLEMENTATION_CHECKLIST.md, BLOCKERS_AND_OWNER_ACTIONS.md, VERIFICATION_MATRIX.md, RECOVERY_AND_HANDOFF.md). Exact approval: "Commit and push the Session 1 persistent records." (May be combined with #1 or separate.)
3. **Merge PR #6** — NOT requested; requires separate explicit approval. PR stays OPEN/DRAFT/UNMERGED.

## B. Cloudflare owner actions (all PREPARED-ONLY; zero Session-1 resources)
- Account identity/ownership verification for `70b7e76c34c4b61ce0a861be747ddb43` (connector `elianssotero11@gmail.com` ≠ necessarily owner).
- Create/configure any Worker/D1/rate-limit/namespace resources, secrets, routes — requires explicit, operation-specific approval and confirmed ownership. Protected resources (do NOT touch without separate authorization): `auxqent-ai-office`, `auxqent-ai-studio`, `auxqent-ai-office-preview-db`, `xuq-nexus-db`.
- R2: excluded (not required). No paid activation.
- Preparation done: wrangler.toml placeholder, D1 adapter L2 contract tests, buildRateLimitPlan (no hardcoded namespace), readiness doc. Exact approval required before any write.

## C. External provider / account actions
- Real compute provider qualification + runtime failover proof, real storage backup/restore drill, real D1/Workers integration — require real accounts/nodes and explicit owner authorization. Preparation: adapters, qualification logic (compute.mjs), fail-closed design. No external writes performed.

## D. Staging authorization
- Staging writes/deploys require explicit, operation-specific approval. Preparation: staging rehearsal script (`bin/staging-rehearsal.mjs`) verified PASS locally (read-only/local), `--skip-suite` flag consistent. No staging writes performed.

## E. Production authorization
- Production deployment/config/DB/secret changes require separate explicit approval after all internal work complete, CI green on release candidate, security review complete, backup/restore + recovery verified, no critical/high defects. NOT requested; nothing deployed.

## F. Final release authorization
- Final production release is a separate owner stage. Production proposal + explicit approval required, then deploy + post-deploy verification. Not performed.

## Safe preparation completed (no external effect)
- Baseline revalidated (HEAD 849421a, clean, PR open/draft/unmerged, 6/6 CI).
- ISSUE A fix + regression tests implemented and passing locally (uncommitted).
- ISSUE B (checkpoint) and ISSUE C (federation) fixes verified present and passing.
- Read-only audits of supervisor/backup/ledger/D1-parity/federation/checkpoint/ingress/scheduler/compute clean.
- Staging rehearsal PASS (local only).

## Minimum owner actions to unblock the critical path
1. Approve commit+push of the ISSUE A fix + regression tests (and records).
2. Any merge/staging/production/Cloudflare/paid action needs its own explicit approval when that stage is reached.