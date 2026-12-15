# Final Architecture Gap Analysis

**Document:** `docs/architecture/FINAL_ARCHITECTURE_GAP_ANALYSIS.md` (Supporting Document 15)
**Date:** 2026-12-15 · **Branch:** `docs/final-multi-provider-architecture` · **PR:** #5 (draft, open, unmerged)
**Role of this document:** the traceable audit record for the finalization pass — what was inspected, what was wrong or missing, how each item was dispositioned, and the verification evidence. It does not introduce new architecture; it closes the loop on the audit.

---

## 1. Audit facts (verified 2026-12-15, before any edit)

| Fact | Value |
|---|---|
| Repository | `XuQ-Official-Organization/OpenCode` |
| PR #5 | open, **draft**, base `docs/free-zero-cost-24x7-research` (`c7c0663`), head `docs/final-multi-provider-architecture` (`99ee55d`), 6 files, 1,052 additions, 0 deletions, 6 commits |
| Branch HEAD == PR head | `99ee55d7…` (verified via API at audit start) |
| Local worktree | `~/work/OpenCode-research` at local commit `d6171c8`, content byte-identical to remote blobs (git blob SHAs matched for all six files) |
| Documents read in full | All six primary documents (1,052 lines total) + prior evidence base (Passes 1–24) acknowledged via PR #2 |
| Termux Bridge state | Untouched throughout: `M bridge/src/cli.mjs`, `?? bridge/src/installation-diagnostic.mjs`, `?? bridge/test/installation-diagnostic.test.mjs` — identical before/after audit |

## 2. Gap-analysis matrix

Severity: **C**ritical (unsafe/false if built as written) · **M**ajor (missing specification) · **m**inor (accuracy/consistency).

| ID | Severity | Gap (evidence) | Disposition |
|---|---|---|---|
| G-01 | **C** | **Token-only fencing fallacy.** Doc 1 §7/Doc 4 F1 implied ledger token + ingress repoint stops a stale primary writing its local SQLite. False: local writes continue under partition. | **CORRECTED.** New `SPLIT_BRAIN_AND_FENCING_SPECIFICATION.md` (L1–L5 layered fencing, demonstrable-inability precondition, `FAIL_CLOSED_NO_PROMOTE`, sequences, FZ tests); Doc 1 §7 + Doc 4 rules rewritten; ADR-017 amends ADR-005. |
| G-02 | **C** | **Wrong OpenTunnel upstream.** Cited `okwn/opentunnel` → HTTP 404. Correct: `anomalyco/opentunnel` (MIT, active). | **CORRECTED** in Docs 1, 2, 5, 6 (ADR-008 amendment) with verified URL/date. |
| G-03 | **C** | **Relay hosting dependency unstated.** "Self-hosted relay preferred" without identifying host/DB — hosted relay is vendor Fly.io+PlanetScale MySQL; self-host needs qualified host + MySQL DB; co-location = correlated failure. | **CORRECTED.** Doc 2 §3.1 rewritten; Doc 11 §4; Doc 1 diagram footnote; Doc 5 matrix row; ADR-008 amendment. |
| G-04 | **M** | **Server/pairing ambiguity.** "opencode serve + pairing (5-min links)" conflated generations; `/api/info` called unauthenticated. Primary sources: V2 shared-service model, pairing requires shared service, one-time links (lifetime unverified), `/api/info` via authenticated discovery, AVX-class CPU requirement, exact service-file/DB paths. | **RESOLVED.** New `OPENCODE_ANDROID_COMPATIBILITY_MATRIX.md` + ADR-014; Doc 1 §5.1 + Doc 2 §6 rewritten; unverified items labelled (RT-03/04, AN-01). |
| G-05 | **M** | **Ledger unspecified.** "Use D1" with no schema/transactions. D1 `batch()` = one atomic SQLite transaction; no-row UPDATE does **not** rollback (caller must check `meta.changes`); sessions/replicas semantics matter for fencing. | **SPECIFIED.** New `DURABLE_TASK_LEDGER_SPECIFICATION.md` (schema, indexes, state machine, Op-1…9 SQL, D1 semantics, LT tests). |
| G-06 | **M** | **Stable endpoint hand-waved.** "Repoint DNS" conflated endpoint/auth/session/task continuity. | **SPECIFIED.** New `STABLE_ENDPOINT_AND_FAILOVER_DESIGN.md` (four continuities, TLS strategy, `--url` stable pairing, SE tests); ADR-015. |
| G-07 | **M** | **Adapter/scheduler responsibilities thin.** No operation-level interface or rejection criteria. | **SPECIFIED.** Doc 1 §5.3 expanded (adapter interface + approval classes; scheduler criteria incl. CPU-class/quota/security/recovery; no paid path). |
| G-08 | **M** | **Data ownership incomplete.** No per-class retention/restore/loss-risk; DB/service paths imprecise. | **SPECIFIED.** New `DATA_OWNERSHIP_AND_BACKUP_SPECIFICATION.md` (9-class matrix, pipeline, DT/BK suites). |
| G-09 | **M** | **Security boundaries partial.** Broker/egress/rotation/access-recovery/supply-chain not specified. | **SPECIFIED.** New `SECURITY_AND_CREDENTIAL_ARCHITECTURE.md` (boundary diagram, broker normative rules, SC suite). |
| G-10 | **M** | **Tests lacked per-test preconditions/evidence + distributed/network/security/cost/Android suites.** T1–T30 were one-line criteria. | **SPECIFIED.** New `ARCHITECTURE_ACCEPTANCE_TEST_MATRIX.md` (RT/IN/DT/BK/LT/FZ/SE/NT/SC/Z/AN, all NOT RUN) + traceability; Doc 3 §4 bound to it. |
| G-11 | **M** | **University/nonprofit/open-source compute not surveyed** (prompt §5.1). | **SURVEYED.** Qualification Matrix §5: OSUOSL (eligibility unverified/likely fail), nonprofit programmes (entity-blocked), university research cloud (institution-bound) → none qualified; community/sponsored remains sole conditional path. |
| G-12 | **m** | **"NO QUALIFIED COMPUTE" verdict implicit.** | **FORMALIZED.** Qualification Matrix §1 headline + ADR-016; Doc 1 §11, Doc 2 §10 updated. |
| G-13 | **m** | **Zero-cost levels conflated.** Design-level $0 could be misread as operational proof. | **CORRECTED.** Doc 5 §6: level 1 design VERIFIED; levels 2–4 explicitly UNVERIFIED/NOT APPLICABLE. |
| G-14 | **m** | Typos/stale phrasing ("Restorepromote"; self-hosted-relay preference; RPO-ledger "~0" overclaim). | **FIXED** (Doc 2 §9 typo; Doc 4 F4 hosting note; Doc 12 ledger-loss framing). |
| G-15 | **M** | Failure scenarios lacked per-scenario authority/permissions/RTO-RPO labelling in one place. | **MOSTLY DISPOSITIONED** in Doc 4 (detection/containment/recovery/loss/user-visible + §1 targets labelled unmeasured); authority column = fencing/ledger roles per Fencing Spec §4 sequences; test evidence via FZ/SE suites. Residual: measured RTO/RPO remain staging outputs (by design — cannot be fabricated now). |

## 3. Contradictions found and removed

1. Fencing token ⇒ stale-writer safety (false) — removed everywhere (Docs 1, 4, 6).
2. Pairing "5-minute expiry" (unverified) vs official "one-time links" — replaced with measured-at-AN-01.
3. `/api/info` "unauthenticated probe" vs authenticated-discovery tooling — replaced with UNVERIFIED + RT-04.
4. `okwn/opentunnel` (404) vs `anomalyco/opentunnel` — replaced everywhere.
5. Relay "independent infra" implication vs Fly.io/MySQL hosting reality — replaced with explicit dependency labelling.
6. Doc 3 checklist `[x]` overclaims ("validated", "compatibility established") — narrowed by finalization addendum; compatibility itself remains UNVERIFIED pending AN-01.

## 4. Explicitly unverified items (carried, labelled, test-owned)

Android app exact build + pairing lifetime/survival (AN-01/03) · `/api/info` unauthenticated reachability (RT-04) · WebSocket-through-tunnels (RT-06/AN-02) · Hosted-relay free terms (G2) · B2 no-payment-method eligibility (G2) · R2/D1 allowances at signup (G2) · CPU/RAM/disk minimums beyond published requirements (RT-01/IN-02 measure) · All RTO/RPO figures (drills) · Sponsored-node terms/exit rights (G2 paperwork).

## 5. Finalization acceptance gates (prompt §20) — assessment

- [x] Scope exclusively OpenCode App Server infrastructure · [x] Multi-provider = infrastructure providers · [x] Complete provider research documented · [x] Qualification evidence-based (incl. **NO QUALIFIED COMPUTE PROVIDER AVAILABLE**) · [x] Runtime/Android protocol resolved (design-level; device verdict pending AN-01, labelled) · [x] Version compatibility documented (matrix) · [x] Compute limitations explicit · [x] Cooperation technically defined (registry/adapters/scheduler/ledger/guard) · [x] Storage ownership established · [x] SQLite single-writer protected (layered fencing) · [x] Fencing/split-brain implementable-or-fail-closed · [x] Ledger schema+transaction level · [x] Stable endpoint behaviour defined · [x] Relay hosting dependencies identified · [x] Credential isolation defined · [x] Security boundaries complete · [x] Backup/restore specified · [x] Failure/DR documented · [x] Zero-cost controls defined (level-1 design) · [x] Acceptance tests specified (all NOT RUN, honestly) · [x] All required documents synchronized (this pass; verification §6) · [x] No unresolved critical contradiction (G-01…G-15 dispositioned above) · [x] Unverified items labelled · [x] No implementation/deployment started.

**Residual blockers (not contradictions — external dependencies):** qualified compute node (G2), on-device Android verification (AN-01), account-level term re-verification (G2). Architecture is FINALIZED as a *design*; it is not deployed, tested, or production-approved.

## 6. Verification performed for this pass

Remote PR/branch facts re-read via API before editing (§1) · all six documents read in full locally (blob-identical to remote) · every correction sourced to an official URL checked 2026-12-15 (OpenCode docs/source fixtures, OpenTunnel upstream repo/docs, Cloudflare D1 API docs, provider pricing pages from the research set) · cross-reference sweep (§7 tests, ADR numbers, document names) · secret-pattern sweep (no credential values in any document) · local commit → API publication → remote blob-hash comparison → PR changed-file verification (recorded in the PR #5 description update and final presentation).

## 7. Provider-finalization pass addendum (2026-12-15, second Master Prompt)

**Requested supporting-document names → existing normative home (no duplicates created):**

| Requested name | Normative home in this set |
|---|---|
| OPENCODE_RUNTIME_AND_ANDROID_COMPATIBILITY.md | `OPENCODE_ANDROID_COMPATIBILITY_MATRIX.md` |
| MULTI_PROVIDER_COMPUTE_QUALIFICATION.md | `PROVIDER_QUALIFICATION_MATRIX.md` §§1–3 + `PROVIDER_SELECTION_AND_TOPOLOGY.md` §§2–3 |
| PROVIDER_REGISTRY_AND_ADAPTER_SPEC.md | Doc 1 §5.2–5.3 (registry record + adapter interface + scheduler) + Selection doc §5 |
| WORKLOAD_SCHEDULER_AND_FAILOVER_SPEC.md | Doc 1 §5.3/§6 + `SPLIT_BRAIN_AND_FENCING_SPECIFICATION.md` §4 + Doc 4 §4 |
| DURABLE_TASK_LEDGER_SPEC.md | `DURABLE_TASK_LEDGER_SPECIFICATION.md` |
| PRIMARY_STANDBY_AND_FENCING_SPEC.md | `SPLIT_BRAIN_AND_FENCING_SPECIFICATION.md` |
| STABLE_ENDPOINT_AND_NETWORK_ARCHITECTURE.md | `STABLE_ENDPOINT_AND_FAILOVER_DESIGN.md` |
| DATA_OWNERSHIP_AND_PORTABILITY.md | `DATA_OWNERSHIP_AND_BACKUP_SPECIFICATION.md` |
| BACKUP_AND_DISASTER_RECOVERY_SPEC.md | Doc 4 + Data Ownership Spec §§2–3 |
| SECURITY_AND_CREDENTIAL_ARCHITECTURE.md | Same-named supporting doc 13 |
| PROVIDER_QUOTA_AND_COST_ENFORCEMENT.md | Doc 5 §4 (thresholds NORMAL/WARNING/CRITICAL/EXHAUSTED/UNAVAILABLE) + Selection doc §§5–6 |
| END_TO_END_ACCEPTANCE_TEST_MATRIX.md | `ARCHITECTURE_ACCEPTANCE_TEST_MATRIX.md` (A–T mapped to RT/IN/DT/BK/LT/FZ/SE/NT/SC/Z/AN suites) |
| FINAL_ARCHITECTURE_GAP_AND_QUALIFICATION_REPORT.md | This document (§5 gates + §2 qualification dispositions G-01…G-15) |

**New research this pass:** Netlify Free (300-credit serverless meter), Vercel Hobby (Fluid 4 CPU-h/mo; Sandbox/Daemons-Beta 5 CPU-h/mo; Hobby cannot purchase overage), Upstash Redis Free (250 MB/500K commands; strong consistency **No**) — recorded in Doc 2 §1.13a; selections in `PROVIDER_SELECTION_AND_TOPOLOGY.md` (ADR-018). G-16 (new): *provider selection was implicit* → dispositioned by the 16-role matrix + topology + correlated-failure register; roles 1–3/11 honestly **BLOCKED**.

*STOP condition honoured: architecture finalization only. Implementation, staging, and deployment have NOT started and await explicit user approval (G0 → G2 → G4).*
