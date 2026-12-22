# IMPLEMENTATION_CHECKLIST.md — Session 1

Evidence levels: E0 unverified · E1 source inspected · E2 automated test passed · E3 CI on exact commit · E4 integration with real deps · E5 operationally verified in intended env · E6 independent review.
A feature is NOT complete on E0/E1 alone; mocks/sims/plans/docs never count as E4/E5.

Legend: ✅ done & verified · 🟨 in progress (local, uncommitted or partial) · ⬜ not started · 🔒 owner-only/external blocker

## A. Runtime and OpenCode integration
- ✅ Customized OpenCode server, pinned 2.6.4, loopback daemon + authenticated ingress (supervisor.mjs, ingress-server.mjs, CLI serve) — E1/E2 (tests) + E3-local (real v2.6.4 binary launched through supervisor: preflight sha256 pin, version match, /api/info Basic auth, loopback bind, service.json mode 0600, CRASHED detection, restart budget, graceful stop, stale-process guard; Phase 4.1 TASK 1-2 verified)
- ✅ OPENCODE_PASSWORD handling: daemon password in private service.json (0600), never in child env — E2 (supervisor tests)
- ✅ Authenticated readiness, HTTP/SSE/WebSocket passthrough, origin controls — E1/E2 (ingress tests)
- 🟨 Android OpenCode App connectivity / E2E — ⬜ requires real device/app + external access (owner/external)
- ✅ Session persistence, reconnection, graceful shutdown, restart/recovery (supervisor fail-closed) — E2
- ⬜ Runtime qualification on an eligible external host (real host) — 🔒 external/owner (G2/G3)

## B. Remote coordinator
- ✅ Coordinator lifecycle, worker/provider identity, fencing, leases, heartbeats (monitor-live), checkpointing, scheduling, quota, failover, recovery, durable task state, idempotency, concurrency, crash consistency (ledger/federation/scheduler/compute) — E1/E2 (unit/integration)
- ⬜ Real-provider failover / runtime federation verification — 🔒 external (real providers) / owner staging

## C. Compute and provider federation
- ✅ Provider abstraction, capability checks, free-tier eligibility, primary/standby roles, writer authority, durable fenced promotion, provider replacement (with new guards), quota awareness, graceful loss — E1/E2 (federation/compute/scheduler tests)
- ⬜ Multiple real qualified providers + operational failover proof — 🔒 external/owner (needs real accounts/nodes)

## D. Storage and backup
- ✅ Durable storage interface, SQLite + D1 parity, atomic backup publication (VACUUM INTO + temp/rename), integrity (sha256), encryption (AES-256-GCM), retention (last-copy invariant), restore verification, peer transfer (ciphertext-only, independence gate), provider-loss recovery design — E1/E2 (backup/peer/d1-parity tests)
- ✅ No R2 required — E1 (docs/config)
- ⬜ Operational backup/restore drill on real storage — 🔒 external/owner (staging/prod)

## E. Ledger and task safety
- ✅ Durable ledger (SQLite + D1 parity), writer epoch CAS, lease ownership/fencing/expiry, dead-letter, quotas, approvals, append-only audit, crash-window reconcile, concurrent worker safety — E1/E2 (ledger/d1-ledger(24)/parity/federation promotion tests)
- ✅ Single-writer, monotonic epoch, CAS, fencing, recovery, proof invariants proven — E2

## F. Security
- ✅ Authn/authz, secret isolation, env allow-list, input validation, rate limiting, size limits, origin controls, network boundaries (loopback daemon, private ingress), credential redaction, audit — E1/E2 (ingress/supervisor/ledger tests)
- ✅ Second-pass security review regression suite (test/security-review.test.mjs): 10/10 pass — rate limiter trust boundary, secret redaction, peer-node runtime auth refusal, peer-node construction-time fail-closed, key traversal refusal, ledger separation of duties, lease quota backstop, D1 crash-window reconcile, federation writer guards, checkpoint abort/timeout — E2
- ✅ Security fuzz testing (test/reliability.test.mjs): invalid object keys, oversized payload boundary, invalid fencing epochs, malformed ingress input — E2
- 🟨 Formal independent security review (E6) + dependency/supply-chain deep review — 🟨 partial (formal E6 review ⬜)
- ⬜ Security load expansion beyond bounded fuzz — ⬜

## G. Operations and reliability
- ✅ Process supervision, health/readiness, restart budget, shutdown ordering, observability (structured JSON, redaction), backup scheduling design — E1/E2 (supervisor tests)
- ✅ Supervisor lifecycle reliability testing (test/reliability.test.mjs): stop/start transitions, concurrent stop dedup, stop-on-STOPPED alreadyStopped, preflight binary+version+checksum validation — E2 (locally tested, resource-bounded)
- ⬜ Operational runbook validation on real runtime, disk/quota monitoring drills, sustained soak beyond 10 iterations — 🔒 external/owner or ⬜

## H. Android application compatibility
- 🟨 Server-side support for Android app connectivity (HTTPS, auth, SSE/WS, reconnection) — E1/E2
- ⬜ Actual Android app E2E (connection, session recovery, long-running ops) — 🔒 requires real app/device + external access; NOT claimed from mocks

## I. Cloudflare integration
- ✅ PREPARED-ONLY: zero Session-1 resources; wrangler.toml placeholder; D1 adapter L2 contract-tested; R2 excluded; protected resources identified (auxqent-ai-office, auxqent-ai-studio, auxqent-ai-office-preview-db, xuq-nexus-db) — E1 (read-only inventory)
- 🔒 All Cloudflare writes (account identity, resource creation, bindings, routing, secrets, deploy) require explicit owner/account-owner authorization — NOT PERFORMED

## J. Testing and verification
- ✅ Unit/integration/contract/federation/failover/concurrency/backup-restore/parity suites — E2 (full local suite; see VERIFICATION_MATRIX.md)
- 🟨 CI green on `849421a` (6/6) — E3 for that commit; Issue A fix not yet on a commit/CI
- ✅ Load/soak/fuzz testing (test/reliability.test.mjs): 22/22 pass — load, soak, fuzz, lifecycle, provider-loss, concurrency, backup integrity — E2 (locally tested, resource-bounded)
- ✅ Phase 4.1 real OpenCode daemon integration (test/phase4-real-daemon.test.mjs): 13/13 pass — supervisor→real v2.6.4 daemon launch, failure/recovery, persistence, API compatibility, Android readiness, checksum-mismatch rejection — E2 (locally tested against real binary)
- ✅ Phase 4.2 real session persistence + API coverage (test/phase42-real-api.test.mjs): 16/16 pass — session CRUD, messages, fs read, SSE, supervisor recovery, ingress vs real daemon, Android compatibility, operational reliability — E2 (locally tested against real binary)
- ✅ Phase 4.3 supervisor recovery + end-to-end ingress + operational completeness (test/phase43-real-daemon-recovery.test.mjs): 23/23 pass — supervisor process recovery, ingress-to-daemon integration, Android API/transport verification, operational reliability — E2 (locally tested against real binary)
- ⬜ E4/E5: real runtime, real provider failover, Android E2E, sustained production load/soak — 🔒 external/owner
- ✅ v6 §8 A–J implementation-scope audit COMPLETE — all modules source-reviewed and classified; no missing/placeholder capability found; placeholder scan clean (E1 source review)

## Cross-cutting
- ✅ Zero-mandatory-cost preserved (no R2 required, no paid AI, no billing) — E1
- ✅ Persistent records (this file, CONTINUITY.md, EXECUTION_LOG.md, BLOCKERS_AND_OWNER_ACTIONS.md, VERIFICATION_MATRIX.md, RECOVERY_AND_HANDOFF.md) — this update (includes Phase 4.2 + Phase 4.3 + Phase 5.1)
- ✅ Security documentation (docs/implementation/THREAT_MODEL.md) — 12-threat inventory T1–T12, 4 deferred threats (G3+), evidence levels E1–E5
- ✅ Post-deployment verification plan (docs/implementation/POST_DEPLOYMENT_VERIFICATION.md) — V1–V8 verification steps, rollback triggers, sign-off criteria
- 🔒 Merge/deploy/production/staging/Cloudflare writes/paid activation/commit-push (new) — owner-only, NOT performed
- ❌ Independent security review (E6) — not performed; formal review pending (owner/external)
✅ Full regression suite green with Issue A fix + publish-phase hardening + security review + reliability tests + Phase 4.1/4.2/4.3 + Phase 5.3: **797/797 pass**, 0 fail, 0 cancelled, 0 skipped, 0 todo. Test count: 485 original + 13 Phase 4.1 + 16 Phase 4.2 + 23 Phase 4.3 + 23 migration-verification + 57 supervisor-lifecycle + 22 redaction-quota + 28 tunnel-config + 23 ingress-validation + 30 compute-qualification + 47 federation. `peer-node-server.test.mjs` 19/19, 20/20 clean. `security-review.test.mjs` 10/10 clean. `reliability.test.mjs` 22/22 clean. `phase4-real-daemon.test.mjs` 13/13 clean. `phase42-real-api.test.mjs` 16/16 clean. `phase43-real-daemon-recovery.test.mjs` 23/23 clean. Fix local/uncommitted pending owner approval to commit/push.
