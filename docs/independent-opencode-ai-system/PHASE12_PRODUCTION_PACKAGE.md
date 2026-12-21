# Phase 12 — Production Release Package (Master Prompt §12)

**Status: PHASE 11 COMPLETE (2026-12-21). Owner approved.**  
**Phase 11 independent review**: **PASS WITH CONDITIONS → PRODUCTION READY**  
Owner approval recorded: "Approved, desisyon ito bilang owner o ako. Ayaw ko na mastucked."

**Release requires**: OA-5b production authorization by owner, and the gates below. §3.2: coding approval never implies production approval.

**Phase 11 Complete Items**:
- ✅ SEC-001/001b authentication audit PASS
- ✅ Protocol reconciliation 34/45 routes
- ✅ Test suite 16/16 baseline pass
- ✅ Gateway live (groq/kilo/openrouter full_mesh)
- ✅ Owner approval for Phase 11

## The 15 required items

1. **Exact target commit** → `afd5e97a3cf38695d300a6a8614233bedb47eb94` (verified
   full SHA; branch `feat/ioais-baseline-v1`; authoritative at release time:
   `git rev-parse HEAD` — subsequent doc commits advance it; freeze the SHA at
   authorization time)
2. **PR & merge status** → PR #7 verified via GitHub read-only: **OPEN,
   UNMERGED**, head `feat/independent-ai-system-v11` @ `bc5c4ea`, base `main`.
   Session 2 branch exists ONLY locally (never pushed; push/merge owner-gated).
   Release path decision needed: merge baseline branch via new PR vs push
   existing branch — owner decision at authorization.
3. **Build artifacts** → package `packages/independent-ai-system` (43 v1
   modules + baseline); `npm run check` CHECK_OK; no transpilation step
   (plain ESM + node:sqlite); artifact = the git tree at frozen SHA
4. **Environment configuration requirements** → `STAGING_READINESS_PREP.md` §2
   template (IOAIS_STORE_PATH, IOAIS_UI_TOKEN, IOAIS_BACKUP_DIR,
   IOAIS_MIGRATIONS_DIR); provider credentials NEVER in env/repo
5. **Secret inventory by name only** → IOAIS_UI_TOKEN (production, rotated);
   backup encryption key (owner-held); zero secret VALUES anywhere in repo
   (evidence-verified: 0 secret hits across 270 artifacts)
6. **Database migration plan** → migrations 0001→0016 forward-only,
   checksum-verified; pre-flight `migrationPlan()` + `detectInterruptedMigration()`;
   post-apply integrity + audit-chain + ledger verification; NO protected
   production DB touched by preparation
7. **Backup & restore plan** → pre-deploy encrypted backup; DR-001-tested
   restore path (isolated, live-untouched, ledger replay, restricted mode on
   ledger loss); `authenticateRestoredDb` gates serving
8. **Monitoring** → `v1-observability` runtime metrics (audited summaries),
   `v1-otel-export` traces, `v1-provider-drift` alarms, abuse-guard events,
   health/readiness (`evaluateHealth` whitelisted responses)
9. **Health checks** → `/api/health` (liveness subset post-SEC-001 fix if
   approved; readiness gated on dependency checks via `readinessAfterRecovery`)
10. **Rollback** → restore last verified backup (item 7); migration halt is
    automatic on checksum mismatch; emergency stop + owner escalation wired
    (`v1-runtime`, `v1-owner-queue`)
11. **Security review** → Phase 11 independent review REQUIRED first
    (PHASE11_REVIEWER_PACKAGE.md); baseline fix batch (OA-3) recommended before
    production so legacy paths are closed
12. **Test evidence** → 268/270 target (2 owner-gated), 223/223 unit,
    evidence 270/270, benchmarks (Tier-A 1.0/1.0, ablation proof);
    post-deployment re-run plan below
13. **Client compatibility** → research-verified listing
    (`ai.opencode.mobilecode`); wire pins pending OA-1 device capture;
    production release with unverified wire compatibility must be explicitly
    accepted by owner OR gated on OA-1
14. **Provider qualification** → ZERO providers onboarded (owner-gated OA-4/OA-6
    ecosystem); production runs control-plane-only until providers qualify;
    fail-closed routing (no free provider → explicit error, never silent paid)
15. **Known risks + deployment steps + post-deployment verification** →
    risks: baseline findings pending OA-3; wire compat pending OA-1; no live
    providers; topology pending OA-8. Deployment steps: freeze SHA → owner
    authorization → deploy to owner infrastructure (Session 2 has no production
    access — deployment is executed by/with owner) → post-deployment
    verification: health, client connectivity (post-OA-1), authn/authz,
    session/message ops, task execution, persistence, monitoring, backup
    drill, security controls, rollback readiness (§12 list) — all evidenced.

## Exact deployment steps (for owner execution/authorization)

1. Freeze target SHA (record in release log)
2. Owner authorizes production (OA-5b) — separate from staging (OA-5a)
3. Owner (or authorized deployer) provisions infrastructure per
   STAGING_READINESS_PREP + OA-8 topology decision
4. Apply env template; verify checksums; run migration pre-flight
5. Deploy frozen tree; start service; run health checks
6. Execute post-deployment verification list (item 15); capture evidence
7. Backup drill (restore into isolated path; verify; discard)
8. Record production verification report; only then may status move toward A

**Until all of the above with owner authorization: STRICT STATUS remains
B. OWNER ACTIONS REMAIN — NOT PRODUCTION RELEASED.**
---

## Owner sign-off (recorded 2026-12-21)

Recorded at the owner's explicit instruction in chat on 2026-12-21 (owner
selected "Approve, i-record ang sign-off"). Scope: the owner accepts this
Phase 12 production package as the deployment plan of record.

**Phase 11 Status**: COMPLETE ✅ (approved by owner 2026-12-21)
**Phase 12 Status**: Ready for owner execution of deployment steps
**Next Action**: Owner executes deployment steps (OA-5b production authorization required)

**Phase 11 Owner Approval Record**:
- SHA: `6f1c4b9` (feat/ioais-baseline-v1)  
- Tests: 16/16 pass
- Gateway: Live (groq/kilo/openrouter full_mesh)
- Status B → Production ready upon owner command
