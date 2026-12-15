# Final Remote Server Execution Plan

**Document:** `docs/architecture/FINAL_REMOTE_SERVER_EXECUTION_PLAN.md`
**Date:** 2026-12-15
**Branch:** `docs/final-multi-provider-architecture` (documentation only, unmerged PR)
**Status:** Research completed · Design completed · **Code not implemented · Tests not run · Staging not verified · Production not approved · Production not deployed**
**Boundary:** This plan authorizes nothing by itself. Every phase transition requires the named gate and, where marked, explicit user approval. No implementation starts until the user approves the finalized architecture.

---

## 1. Phases and work packages

### Phase 0 — Review & approval of this architecture (current)
- WP0.1 User reviews the six documents; records approval or requested changes.
- WP0.2 Acceptance checklist (§10) assessed line-by-line.
- **Gate G0 (user approval):** finalized architecture approved. *Until G0: no code, no accounts, no applications.*

### Phase 1 — Staging design freeze & test preparation (no external resources)
- WP1.1 Pin exact OpenCode server version (build + checksum) **and record the exact installed Android app version/build from the user's device** (Compatibility Matrix — currently UNVERIFIED); record node CPU class vs the AVX/arm64 requirement.
- WP1.2 Write staging test scripts/runbooks for the Acceptance Test Matrix (`ARCHITECTURE_ACCEPTANCE_TEST_MATRIX.md`, suites RT/IN/DT/BK/LT/FZ/SE/NT/SC/Z/AN; T1–T30 retained as traceability aliases in §4) as documents/checklists (code only inside this repo's staging branch if/when approved).
- WP1.3 Draft provider-registry records for selected providers (Document 2 §10) with re-verification dates.
- WP1.4 Draft sponsorship/node application pack (workload description, egress profile, exit requirements) — **not submitted** without G2.
- **Gate G1 (design freeze):** versions pinned; test matrix accepted; application pack reviewed.

### Phase 2 — Obtain qualified node(s) (approval-gated, external)
- WP2.1 Submit sponsorship application(s) OR record explicit user decisions: (a) relax no-card rule (which provider, what billing guardrails), or (b) provide owned/donated hardware.
- WP2.2 Verify written terms: workload permitted, no payment method (strict rule), renewal cadence, exit/snapshot rights, acceptable-use limits.
- WP2.3 Re-verify R2/D1 (and B2 iff pursued) free allowances **at account creation**; create accounts only under G2 approval.
- **Gate G2 (external commitments):** explicit user approval for each account/application/payment-method decision. *Defaults: no payment method attached; no application submitted without this gate.*

### Phase 3 — Staging build (isolated, disposable)
- WP3.1 Node hardening: pinned OpenCode image/binary + checksum, stable `OPENCODE_PASSWORD` from secret store, loopback/private binding of :4096, volumes for `/root/.local/share/opencode` + `/root/.config/opencode`.
- WP3.2 Ingress per `STABLE_ENDPOINT_AND_FAILOVER_DESIGN.md`: stable DNS name (G2-approved) fronting either OpenTunnel (hosted relay = vendor dependency verified at G2, **or** self-hosted relay on a qualified failure-independent host + MySQL-compatible DB) or Cloudflare Tunnel variant; pairing via `opencode pair --url <stable-name>` / `--remote`. Relay hosting dependency is recorded in the registry — a relay is never "independent infra" by assertion.
- WP3.3 Control plane: D1 ledger **per `DURABLE_TASK_LEDGER_SPECIFICATION.md`** (schema, CAS ops, `batch()` atomicity + `meta.changes` discipline, primary-only sessions); minimal coordinator (registry, adapters §5.3 interface, scheduler §5.3 criteria); **node-local fencing guard per Fencing Specification L2** (epoch-validating traffic gate in front of the loopback daemon); credential broker (GitHub App key central; per-task short-lived installation tokens; metadata-only logging; Doc 13).
- WP3.4 Mesh: chosen provider (Tailscale Personal *or* NetBird Free) for node↔coordinator; ACLs least-privilege; revocable per-node enrolment.
- WP3.5 Backups: snapshot agent (consistent SQLite snapshot + workspace + config), checksum manifest, client-side encryption, R2 upload (+B2 iff G2-passed), lifecycle/retention rules, quota alerts at 80%.
- WP3.6 Monitoring: UptimeRobot Free monitors (ingress, `/api/info`), ledger quota/backup-freshness probes, Actions restore-test workflow.
- WP3.7 Workers (staging-only initially): one worker node profile with isolated worktrees, lease client, fencing enforcement; chaos drills per Document 4.
- **Gate G3 (staging ready):** T1–T30 executed in staging with recorded evidence; failure drills passed; no production data/secrets involved.

### Phase 4 — Production approval & cutover (approval-gated)
- WP4.1 Present staging evidence pack (test results, restore drill timings, quota burn rates, security review).
- WP4.2 User decides residual risks (sponsored-node renewal risk, best-effort availability) in writing.
- **Gate G4 (production approval):** explicit user approval to deploy to the qualified production node(s), set production secrets/DNS, and pair the real Android app.
- WP4.3 Cutover: deploy primary; restore/seed data; pair app; run smoke suite; enable monitors/alerts; schedule first restore drill within 7 days.

### Phase 5 — Operate & improve (best-effort)
- WP5.1 Daily backups + weekly restore-test review; monthly quota/terms re-verification; renewal calendar for sponsored node.
- WP5.2 Standby node build-out (Model B) once primary proves stable ≥30 days in staging-equivalent operation.
- WP5.3 Worker pool expansion (Model C) only as qualified nodes arrive; each new node passes WP3.x acceptance before tasks.
- **Gate G5 (each expansion):** per-node acceptance evidence reviewed; no silent pool growth.

### Phase 6 — Decommission/exit readiness
- WP6.1 Documented exit: full encrypted export, restore onto replacement node, ingress repoint, old-node credential revocation, key rotation.
- Triggered by: provider suspension, terms change, renewal refusal, or user decision. Exit path is tested in staging before it is needed (T28).

## 2. Dependencies

| Dependency | Blocks | Notes |
|---|---|---|
| G0 architecture approval | Everything | Current state: awaiting review |
| Qualified compute node (G2) | Phases 3–5 | The critical external dependency; none verified at strict $0 today |
| On-device Android test access (user's phone + app build) | T1/T2, G3 | User performs pairing steps; assistant supplies runbook |
| Secret store for `OPENCODE_PASSWORD`, backup keys, GitHub App key | WP3.1/3.3/3.5 | Values never in repo/logs; rotation procedure required |
| Cloudflare account (D1/R2/Workers) | WP3.3/3.5 | Free-plan terms re-verified at G2 |
| GitHub App (org) for per-task tokens | WP3.3 | Existing org permissions; private key stays central |
| Domain/DNS (optional, Cloudflare Tunnel variant) | T2 variant only | Approval-gated if pursued |

## 3. Security gates (must all pass before production)

- SG1: :4096 not reachable unauthenticated from public internet (external scan evidence from staging).
- SG2: Stable server password set via secret injection; generated-per-start behaviour disabled by configuration; pairing revocation tested (password rotation invalidates pairings).
- SG3: Broker holds GitHub App private key centrally; workers demonstrate *inability* to mint tokens or access other repos (negative tests).
- SG4: Token logs contain metadata only — audited sample shows zero token values/private-key material.
- SG5: Backup encryption keys absent from backup destinations and repo; restore-test proves decryption with user-held key only.
- SG6: Mesh ACLs least-privilege; node revocation drill passes (revoked node loses coordinator access within one check cycle).
- SG7: Sensitive-op approvals enforced (push/PR/merge/release/deploy attempts without approval record are rejected and audited).
- SG8: No payment method attached anywhere; billing dashboards/exports show $0; quota alerts wired (SG9).
- SG9: Fail-closed proof: quota exhaustion simulation pauses tasks with `FREE_QUOTA_EXHAUSTED` and creates no charges.

## 4. Testing requirements (T1–T30 matrix)

Inherited and finalized from prior Pass 24 matrix. **None have been run.** Each test records: date, environment, exact versions, steps, expected/actual, evidence link, pass/fail. **Finalization note:** the binding test specification is now `ARCHITECTURE_ACCEPTANCE_TEST_MATRIX.md` (per-test preconditions/procedure/expected/evidence/status, suites RT…AN, plus LT/FZ/SE/SC/Z); this T1–T30 table is retained as the traceability index (T2→AN-01/02, T7→LT-*, T14→FZ-*, T19→IN-04/Z3, T24→Z1–Z5, etc.). Where table and matrix differ in detail, the matrix governs.

| ID | Test | Pass criterion |
|---|---|---|
| T1 | Version matrix: pinned server vs exact installed Android app build | Documented compatible pair; mismatch = stop |
| T2 | On-device pairing + basic session via OpenTunnel (and CF Tunnel variant if used) | App pairs, creates session, survives app restart |
| T3 | Phone independence | Server continues with phone off / app force-stopped / Termux killed ≥1 h |
| T4 | Persistence | Sessions/workspaces survive server restart |
| T5 | Auth | Wrong/no password rejected; rotation breaks old pairings |
| T6 | Ingress security | Unauthenticated :4096 unreachable publicly |
| T7 | Ledger CRUD + fencing | Stale-token write rejected; idempotent replay safe |
| T8 | Lease expiry/reclaim | Expired lease → task rescheduled once, no duplicate execution |
| T9 | Worker isolation | Worker cannot read other task data / mint tokens / cross repo scope |
| T10 | Broker scoping | Token works only for authorized repo/branch/commit; metadata-only logs |
| T11 | Approval enforcement | Sensitive op without approval rejected + audited |
| T12 | Backup creation | Snapshot consistent, checksummed, encrypted, uploaded |
| T13 | Restore drill | Decrypt + restore + boot + session readable on clean node |
| T14 | Promotion drill | Standby promoted via lease+fencing; old writer fenced out |
| T15 | Provider outage (simulated) | Detection + Document-4 procedure executed; user-visible behaviour matches |
| T16 | Tunnel outage | Detection; app shows expected failure; recovery on relay restore |
| T17 | Server crash mid-task | Task resumes/restarts idempotently from checkpoint |
| T18 | DB corruption (simulated) | Snapshot restore recovers; corrupt file quarantined |
| T19 | Quota exhaustion (simulated) | Fail-closed pause; zero charges; alert fired |
| T20 | Credential expiry/revocation | Expired node credential rejected; re-enrolment flow works |
| T21 | Simultaneous failures | Primary down + tunnel down: no split-brain, no corruption, clean recovery |
| T22 | Upgrade + rollback | Pin bump with snapshot; rollback restores prior version/data |
| T23 | Monitoring truthfulness | Each Document-4 scenario produces its specified alert |
| T24 | Zero-cost audit | All provider bills/quotas $0; no payment methods; caps enforced |
| T25 | Long-run soak (staging, ≥7 days) | No leaks, no silent quota drain, backups daily |
| T26 | Concurrent tasks | Two workers, disjoint worktrees, no cross-talk |
| T27 | Cancellation | Cancel honoured at checkpoint boundary; partial work quarantined |
| T28 | Exit drill | Full export → fresh node → identical service (pre-production rehearsal) |
| T29 | Audit completeness | Every approval/token/lease/promotion event present, values absent |
| T30 | Runbook walkthrough | Fresh-eyes execution of Document 4 for top-3 scenarios by user or delegate |

## 5. Staging requirements

- Isolated namespace/accounts clearly labelled STAGING; synthetic repos/workspaces only; no production secrets, no real GitHub App key (use a staging GitHub App or read-only token scope); backups to a staging bucket/prefix with its own key.
- Staging must be *destroyable without data-loss consequences* — anything that matters exists only in production after G4.
- Evidence discipline: test outputs stored in repo staging-evidence folder (PR-visible), secrets redacted by construction (metadata only).

## 6. Recovery validation

- Restore drills T13/T14/T28 are gate-blocking: production approval (G4) requires at least one full restore + one promotion drill on staging hardware of the same class as production.
- Backup UNVERIFIED until T13 passes for that snapshot generation; promotion must refuse unverified snapshots automatically.

## 7. Production approval

G4 requires: G3 evidence pack + SG1–SG9 sign-off + residuals accepted in writing (best-effort availability; sponsored-node renewal/no-SLA risk; quota ceilings). Approval is per-node and per-change-class; it does not blanket-authorize future merges, deploys, or secret changes (each sensitive op keeps its own approval per §6.5 of Document 1).

## 8. Deployment requirements

- Infrastructure-as-documentation: every production change is a reviewed commit (config templates, versions, registry records) applied by runbook; no imperative console archaeology.
- Deploy order: node hardening → ingress → control plane → backups → monitoring → workers → pairing. Rollback points between each step (§9).
- Change freeze during cutover window; monitors watched by a human for the first 24 h.

## 9. Rollback procedures

- **App/server version rollback:** restore pre-upgrade snapshot + prior pinned binary; re-pair if password changed (avoid password change during rollback).
- **Config rollback:** versioned config in git (secrets excluded); revert commit + restart node.
- **Provider/node rollback:** promote standby (Document 4); revoked primary re-enters only as fresh standby after snapshot restore.
- **Ingress rollback:** repoint route/DNS to previous endpoint; old route revoked.
- Rollback itself is tested (T22) before G4.

## 10. Acceptance checklist (Master Prompt §15) — current assessment

- [x] Scope exclusively OpenCode App Server infrastructure — Doc 1 §1.
- [x] "Multi-provider" = infrastructure providers only — all docs.
- [x] Multiple compute providers researched — Doc 2 §1 (14 entries).
- [x] Storage architecture validated — Doc 2 §2 + Doc 1 §5.4 (design-level; account-level re-verification at G2).
- [x] Networking architecture validated — Doc 2 §3 (on-device test T2 still pending → conditional).
- [x] Provider cooperation explicitly designed — Doc 1 §§5–7, 13.
- [x] Single-writer & split-brain protections documented — Doc 1 §7, Doc 4.
- [x] Persistent data ownership established — Doc 1 §5.4.
- [x] Worker execution designed — Doc 1 §6.
- [x] Provider failure & recovery documented — Doc 4.
- [x] Security & credential isolation documented — Doc 1 §9, Doc 5.
- [x] Strict zero-cost safeguards designed — Doc 5.
- [x] Official Android compatibility requirements established — Doc 1 §5.1, Doc 2 §6 (verification test pending).
- [x] All diagrams complete — Mermaid in Docs 1 & 4.
- [x] All six documents present — this set.
- [x] Sources cited — each doc §Sources / inline URLs with check dates.
- [x] Unverified assumptions disclosed — Doc 2 §9 (U1–U8).
- [x] No implementation started — confirmed §Boundary; verified by repo state (docs-only branch).
- [x] User received complete architecture for review — upon PR publication; **awaiting user review/approval (G0)**.

**Finalization addendum (2026-12-15):** the finalized-set acceptance gates (Master Prompt §§20) are assessed in `FINAL_ARCHITECTURE_GAP_ANALYSIS.md` §5. Two earlier `[x]` ratings are narrowed by evidence: "Networking architecture validated" → *design-validated; AN-02 on-device verdict pending*; "Official Android compatibility requirements established" → *requirements established; compatibility itself UNVERIFIED pending AN-01*. Neither narrowing blocks architecture finalization; both block any compatibility *claim* until tested. Fencing implementability and ledger schema/transaction level are now specified in Supporting Documents 9–10 (previously gaps G1/G5).

## 11. Post-deployment verification

Within 24 h of cutover: T2/T3/T4/T5 smoke on production path; first backup + restore-test; monitor firing test (controlled); billing $0 audit (T24). Within 7 days: T13 restore drill on production snapshots; quota burn-rate report. Within 30 days: soak review (T25-equivalent), standby decision (WP5.2), renewal-risk review.

**Explicit confirmation: implementation and deployment have NOT started. This plan is presented for review; execution waits for explicit user approval (G0 → G2 → G4).**
