# Baseline Security-Fix Batch — Exact Proposed Changes (Master Prompt §8)

**Status: EXECUTED 2026-12-20 (OA-3 approved by owner).** All 9 findings
implemented in baseline files exactly as specified below; 15 regression tests
added (`test/oa3-baseline-fixes.test.mjs`); full regression passed (238/238
unit, 269/270 target, 270/270 evidence, CHECK_OK). Execution details +
documented interpretation notes: `AUDIT_RECONCILIATION_AND_READINESS.md`
§OA-3 Execution Addendum. Approval covered THIS batch only — not staging,
production, or any other operation.

## Batch Scope (9 findings, 5 baseline files)

Affected files (all baseline-tracked, all currently UNMODIFIED per git):
1. `src/server.mjs` — SEC-001, SEC-003
2. `ui/index.html` — SEC-004
3. `src/registry.mjs` — AI-003
4. `src/adapter.mjs` — AI-003 (call site), AI-004, WRK-002
5. `src/orchestrator.mjs` — WRK-003
6. `src/memory.mjs` / knowledge retrieval route — DATA-005, SEC-005 (route-side)

---

### SEC-001 — GET route authorization
- **Deficient behavior:** `server.mjs:150-166` — GET `/api/health`, `/api/metrics`,
  `/api/roles`, `/api/agents` and memory/knowledge GET routes (`:280-305`)
  served without authentication; `/api/metrics` exposes quota snapshots +
  audit head; memory GETs expose sensitive content.
- **Reproduction evidence:** route dispatch code inspected (cited lines);
  open-GET behavior covered conceptually by SEC-001 target case family.
- **Proposed implementation:** gate all data-bearing GET routes behind
  `resolvePrincipal(req)` with role check (viewer minimum; owner/administrator
  for metrics/audit-adjacent data); keep `/api/health` liveness subset
  (status/readiness only, no quota/audit internals) open.
- **Expected after fix:** anonymous GET → 401/403 on data routes; health
  returns whitelisted fields only.
- **Regression tests:** new HTTP auth-matrix tests (anonymous vs viewer vs
  owner per route); existing tests 24–31 must stay green.
- **Migration impact:** none. **Backward compat:** loopback single-operator
  deployments with IOAIS_UI_TOKEN unaffected (token resolves principal);
  anonymous dashboard reads would require the token (documented behavior change).
- **Rollback:** revert server.mjs commit (single file, additive gating).
- **Review required:** security review of route matrix before merge.

### SEC-002 — Adapter-boundary RBAC
- **Deficient behavior:** `external-adapter.mjs` / `termux-adapter.mjs` contain
  no authorization calls; RBAC depends entirely on the server layer.
- **Proposed implementation:** adapters accept a principal context and call
  `authorize()`-equivalent checks before dispatch/mutation operations;
  deny-by-default when no principal is supplied.
- **Regression tests:** adapter tests with viewer principal → denied mutations;
  scheduler veto/complete separations stay green.
- **Migration/compat:** none; **Rollback:** revert adapter files.
- **Note:** partially overlaps SEC-001 (defense in depth); both in batch.

### SEC-003 — Knowledge routes caller-supplied actorId
- **Deficient behavior:** `server.mjs:302-307` — knowledge ingest/verify/source
  use `body.actorId ?? "ui-operator"` instead of the resolved principal.
- **Proposed implementation:** replace with `principal.actorId` (same pattern
  as the S3 fix already applied to memory routes at `:290`); reject anonymous
  principal on these mutations.
- **Regression tests:** POST /api/knowledge/ingest with forged body.actorId
  while authenticated as operator → audit shows token principal, not body value.
- **Migration/compat:** none; **Rollback:** revert route lines.

### SEC-004 — UI innerHTML XSS
- **Deficient behavior:** `ui/index.html:200` interpolates task
  id/status/role/data_class and `:202` interpolates evidence id/kind/**uri**
  into innerHTML (stored-XSS vector via submission-influenced fields).
- **Proposed implementation:** render those fields via `textContent` /
  `createElement` (pattern already used for `title` at :200); keep innerHTML
  only for static markup.
- **Regression tests:** UI test asserting evidence uri containing
  `<img onerror=...>` renders as text (existing UI file-served test stays green).
- **Migration/compat:** none (presentation layer); **Rollback:** revert file.

### AI-003 — Quota atomicity + swallowed failure
- **Deficient behavior:** `registry.mjs` `consumeQuota` reads→computes→inserts
  with no transaction/race guard; `adapter.mjs` dispatch call site wraps it in
  `try { ... } catch {}` (failure swallowed).
- **Proposed implementation:** wrap consume in `tx()` with a conditional
  remaining-check inside the transaction (race → throw QUOTA_EXHAUSTED);
  remove the empty catch — propagate the error (dispatch fails closed) or
  record an explicit audit event on consumption failure.
- **Regression tests:** concurrent consume race test (two consumers, one limit)
  → exactly one succeeds; consumption-failure audit event exists.
- **Migration/compat:** quota_snapshots append-only pattern unchanged;
  **Rollback:** revert registry+adapter hunks.

### AI-004 — Egress inspects task only, not assembled context
- **Deficient behavior:** `adapter.mjs:152-161` — `assertRoutable` pre-checks
  the task row; the assembled outbound context (prompt+attachments+retrieved
  chunks) is not classified; code comment documents replay-vs-quota ordering gap.
- **Proposed implementation:** before dispatch, classify the assembled context
  (reuse `scanSecrets` + classification hints on the actual outgoing payload);
  deny on SECRET/above-ceiling; move the policy pre-check AFTER idempotent
  replay lookup so replays are not rejected post-exhaustion (fixes the
  documented limitation).
- **Regression tests:** dispatch with secret-bearing context → denied before
  provider call; replay-after-exhaustion → replayed, not rejected.
- **Migration/compat:** none; **Rollback:** revert adapter hunk.

### WRK-002 — maxParallelTasks at admission
- **Deficient behavior:** `adapter.mjs:44` enforces the cap at health/degraded
  level only; lease admission does not check it.
- **Proposed implementation:** in the claim/dispatch admission path, count
  RUNNING leases and refuse admission (return not-eligible/degraded) at
  `maxParallelTasks`.
- **Regression tests:** N+1-th concurrent claim → exactly N running;
  degraded-mode tests stay green.
- **Migration/compat:** none; **Rollback:** revert adapter hunk.

### WRK-003 — enqueuePlan partial failure
- **Deficient behavior:** `orchestrator.mjs:19-31` — loop 1 creates all tasks
  (dependsOn: []), loop 2 wires deps; mid-failure leaves dependency-less tasks.
- **Proposed implementation:** materialize inside ONE transaction (create all
  + wire all + validate graph before commit); on any failure roll back all.
- **Regression tests:** injected failure mid-wiring → zero tasks persisted.
- **Migration/compat:** none; **Rollback:** revert orchestrator hunk.

### DATA-005 — Retrieval filtering uniformity
- **Deficient behavior:** baseline `searchMemory`/`listMemories`/`retrieveKnowledge`
  routes lack uniform sensitivity/permission filtering at the retrieval
  boundary (mutations are role-checked; reads are not).
- **Proposed implementation:** enforce sensitivity ceiling + owner scope at
  retrieval in the route handlers (mirror the v1 `searchKnowledge` pattern:
  classificationMax + ownerScope + state/quarantine filters).
- **Regression tests:** viewer retrieval cannot see SENSITIVE/SECRET items;
  quarantined/stale excluded by default.
- **Migration/compat:** none; **Rollback:** revert route hunks.

---

## Batch-level statements

- **Migration impact:** NONE (no schema changes in any proposed fix).
- **Backward compatibility:** SEC-001 changes anonymous-read behavior on
  loopback dashboards (token required) — the only user-visible change; all
  other fixes are behavior-preserving for authorized flows.
- **Test plan after approval:** full regression = npm test (223 + new tests),
  target harness (268/270 must hold; no target case may regress), evidence
  revalidation, plus the new regression tests listed per finding.
- **Finding register update:** dispositions move from "REPRODUCED (baseline
  path)" to "RESOLVED (baseline fixed + regression test)" only AFTER the
  regression suite passes; nothing is closed by code change alone (§7 rule).
- **Explicitly NOT in this batch:** DATA-002 cross-store watermark atomicity
  (needs topology decision OA-8), AI-001/AI-002 (owner gates), SEC-005 v1-layer
  items (already mitigated+tested; route-side covered under DATA-005 above).