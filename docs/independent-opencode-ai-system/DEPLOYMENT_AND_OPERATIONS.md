# Deployment and Operations

Profiles: Termux local (primary, zero Cloudflare dependency), External
(Session 1 adapter, Phase 10 BLOCKED). Owner operates Android-first via
repo-connected/browser workflows; local CLI never mandatory for participation.

Gates: staging conformance (Phase 10), production approval (Phase 12) —
separate explicit Owner approvals; PR merges never inferred. Rollback:
feature-flag/dispatch disable (Ph.3), provider kill-switch (Ph.4), hold
completions (Ph.7), reject experiment (Ph.8), prior build (Ph.9), Termux
profile fallback (Ph.10), prior release (Ph.11/12). Migrations: forward-repair
only; production DB changes need explicit approval. Runbooks + backup/restore
+ rollback rehearsals are Phase 11 exit evidence.

## Phase 12 status (2026-12-16, honest)
- CI: `.github/workflows/ioais-core-tests.yml` runs `npm test` + Tier-A report
  on PR/push touching this package. CI passing is NOT deployment.
- Production deployment: **BLOCKED** — requires separate explicit Owner
  production approval (scope, environment, secrets, rollback rehearsal).
  Nothing in this branch deploys anything; no Cloudflare resources created.
- To deploy later: (1) Owner approves environment + data profile;
  (2) run evidence pack (`npm run evidence-pack`) and review BLOCKED items;
  (3) rehearsal restore drill on staging; (4) deploy; (5) post-deploy
  verification via `/api/health` + audit verify + signed checkpoint;
  (6) rollback = stop UI server, restore prior DB generation (ledger replay
  re-applies deletions), prior build.
