# Phase 10 Gate Review — Session 1 G2 / G3 / U4 (read-only, 2026-12-16)

Method: read-only inspection of Session 1's own evidence docs in
`work/OpenCode-impl` (HEAD `61049e2` at review). This session made zero
writes there. Session 1 remains protected; its branch/PRs are its own.

## G2 — Qualified Linux compute node(s): BLOCKED (not satisfied)
- What it requires: a $0, no-card Linux arm64/x86_64 node (SSE4.2/popcnt/
  AVX2 flags measured, ≥20 GB persistent disk, daemons allowed, no idle
  sleep) able to run the pinned Linux OpenCode daemon 2.5.1.
  (`EXTERNAL_ONBOARDING.md` §2; `IMPLEMENTATION_GAP_MATRIX.md` WS-01/WS-04.)
- Evidence: "No qualified $0 daemon-capable node exists today (ADR-016/018)";
  the on-device Android ARM64 binary is unsuitable as a Linux server;
  WS-04: "No real nodes exist (G2)". Render Free is only a signup-only
  candidate with spin-down + ephemeral FS limits; Northflank disqualified
  (payment method required). Paths A (sponsored node) / B (donated hardware)
  both need Owner action; path C (relax strict-$0) is not recommended by
  Session 1 itself.
- Satisfied? NO. Evidence of satisfaction would be: measured
  `evaluateNodeQualification()` pass on a real adapter report + pinned
  daemon launch + AN-01 pairing record.

## G3 — User-owned staging accounts + scoped credentials: BLOCKED (not satisfied)
- What it requires: the user personally creates/owns the Cloudflare account
  and supplies scoped tokens (Workers/D1/R2/Tunnel) injected via env/secret
  store; staging resources (`oc-ledger-staging`, bucket, Worker, tunnel)
  created and L3 suites run against them. (`EXTERNAL_ONBOARDING.md` §1.)
- Evidence: "Nothing below exists yet. The user personally creates/owns
  every account and supplies scoped credentials." Session 1 code is
  L1–L3(local) only; real-provider claims explicitly deferred to G3.
- Satisfied? NO. Evidence would be: staging resource IDs (non-secret) +
  L3 adapter/parity suite results against real D1/Worker.

## U4 — Cloudflare identity revisit: PARTIAL (identity noted, decision open)
- What it requires (Session 2 gate name `u4_identity_revisit` in
  `src/external-adapter.mjs`): revisit/confirm the Cloudflare account
  identity decision before any staging writes.
- Evidence: Session 1 records the intended account identity
  (`auxqent@gmail.com`, "user confirms") in `EXTERNAL_ONBOARDING.md`.
  That is a candidate identity recorded by Session 1, not a Session 2
  verification that the account exists, what it holds, or that staging
  under it is approved.
- Satisfied? NO — recorded candidate only; account verification + approval
  to create staging resources under it remains Owner work.

## Owner approval for Phase 10 live integration: NOT GIVEN
No approval exists to activate the external profile. `ExternalAdapter`
therefore remains fail-closed by design: it refuses dispatch while any of
`session1_g2_linux_node`, `session1_g3_account_staging`,
`u4_identity_revisit`, `owner_approval` is missing — and refuses even when
all are attested, because the live Session 1 wire is intentionally absent
(no Session 1 code imported). When gates clear, integration proceeds only
via versioned ExecutionAdapter v1.0.0 with separate approval.

## What unblocks, concretely
1. Owner chooses G2 path A or B and supplies/qualifies a real node.
2. Owner creates/confirms the Cloudflare account, supplies scoped tokens
   via secret store (never chat/commit), approves staging creation.
3. Owner explicitly approves Phase 10 live integration.
Until then: BLOCKED, correctly.
