# Master Implementation and Release Checklist

Use this checklist as the single completion ledger. Mark an item complete only with a link to code and verification evidence.

Legend: [ ] Not started · [~] In progress · [x] Verified complete · [!] Blocked

## A. Pre-coding plan and competitive definition
- [ ] Master strategy reviewed and accepted.
- [ ] Define measurable target workloads for Fable 5.2 and Astra 6.3.
- [ ] Confirm exact reference model identifiers and comparable access.
- [ ] Separate raw reasoning goals from harness-performance goals.
- [ ] OpenCode runtime feasibility verified.
- [ ] Architecture, component dependencies, and data lifecycle finalized.
- [ ] Threat model, approval matrix, and deployment profile reviewed.
- [ ] Benchmark protocol and baseline fixtures ready.
- [ ] All pre-coding decision gates passed or explicitly deferred with accepted risk.

## B. Product and requirements
- [ ] Confirm product name and public identity.
- [ ] Finalize user stories and non-functional requirements.
- [ ] Define measurable acceptance criteria per module.
- [ ] Maintain explicit non-goals and scope-change records.

## C. Architecture and design
- [ ] Verify OpenCode installed version and supported integration APIs.
- [ ] Finalize system architecture and deployment topology.
- [ ] Finalize component boundaries and dependency graph.
- [ ] Finalize threat model and trust boundaries.
- [ ] Decide database and artifact storage.
- [ ] Define backup, restore, retention, and deletion.

## D. Frontend/client
- [ ] Task intake and clarification UX.
- [ ] Project/task dashboard and task timeline.
- [ ] Plan and dependency visualization.
- [ ] Approval center with exact action scope.
- [ ] Evidence and verification viewer.
- [ ] Logs/events and failure diagnostics.
- [ ] Responsive Android and desktop behavior.
- [ ] Accessible loading, empty, error, and offline states.

## E. Backend/control plane
- [ ] Authentication and project authorization.
- [ ] Task intake and idempotency.
- [ ] Planner and dependency graph.
- [ ] Durable state machine.
- [ ] OpenCode adapter and compatibility checks.
- [ ] Session/task mapping.
- [ ] Checkpoint and recovery engine.
- [ ] Project knowledge and retrieval.
- [ ] Approval and governance engine.
- [ ] Verification/evidence engine.
- [ ] Event ingestion and audit log.
- [ ] Model capability registry and optional router.
- [ ] Adaptive collaboration policy.
- [ ] User reporting and notifications.

## F. Database and data integrity
- [ ] Schema and migrations reviewed.
- [ ] Foreign keys and constraints tested.
- [ ] Idempotency and concurrency tests pass.
- [ ] Backup and restore verified.
- [ ] Secret redaction and retention verified.
- [ ] Cross-project isolation tested.

## G. Integrations
- [ ] OpenCode Server API contract tests.
- [ ] OpenCode SDK evaluation (if needed).
- [ ] Model/provider discovery is read-only by default.
- [ ] MCP allow/deny/approval policy tested.
- [ ] GitHub integration scopes and permissions tested.
- [ ] External services have timeout and retry policies.
- [ ] Provider failures and rate limits handled.

## H. Security
- [ ] Threat model reviewed.
- [ ] Least privilege and workspace isolation tested.
- [ ] Prompt-injection defenses tested.
- [ ] Approval replay/mismatch/expiry tests pass.
- [ ] No secrets in repository, logs, prompts, or checkpoints.
- [ ] Dependency and static security scans pass.
- [ ] Sensitive actions default-deny.
- [ ] Critical/high findings resolved or explicitly accepted.

## I. Testing and quality
- [ ] Unit tests.
- [ ] Integration tests.
- [ ] End-to-end tests.
- [ ] OpenCode version compatibility tests.
- [ ] Failure-injection and recovery tests.
- [ ] Android background/reconnect tests.
- [ ] Performance/resource tests.
- [ ] Benchmark baseline captured.
- [ ] Harness comparison repeated and reproducible.
- [ ] Regression suite passes.

## J. Documentation and operations
- [ ] Setup and configuration guide.
- [ ] API reference.
- [ ] Architecture and ADRs current.
- [ ] User guide and troubleshooting.
- [ ] Backup/restore and incident runbooks.
- [ ] Monitoring and alerting.
- [ ] Known limitations and support matrix.

## K. Staging and production release
- [ ] Staging plan approved before writes.
- [ ] Staging deployment approved and verified.
- [ ] Security review complete.
- [ ] Release candidate and rollback plan reviewed.
- [ ] Production approval explicitly received.
- [ ] Production deployment explicitly approved and performed.
- [ ] Post-deployment verification complete.
- [ ] Monitoring confirms stable operation.
- [ ] Release notes and final evidence archived.

## Current verified status

Verified 2026-12-16 (Phase 0 discovery pass). Canonical detailed tracker:
`docs/implementation/IMPLEMENTATION_GAP_MATRIX.md` (OpenCode-impl worktree,
WS-01..WS-17, evidence levels L0 designed → L5 production-verified).
This section previously claimed implementation was "not started"; that was
stale and is corrected here against executed evidence.

- Repository `XuQ-Official-Organization/OpenCode` identified: verified.
- Three local worktrees: `work/OpenCode` (bridge), `work/OpenCode-impl`
  (remote-coordinator), `work/OpenCode-research` (architecture docs).
- Termux Bridge (`bridge/`, branch `feat/termux-one-time-bridge`):
  implemented — GitHub Device Flow enrollment, encrypted credential/task
  stores, replay journal, multi-repository discovery, read-only
  `auth diagnose`. Polling/queueing/execution remain DISABLED by design.
  Tests: 202 pass, 0 fail (local run, 2026-12-16).
- Remote Coordinator (`packages/remote-coordinator/`, branch
  `feat/remote-coordinator`): implemented at evidence level L1–L2
  (registry, scheduler, SQLite + D1 ledger, fencing, backup/restore,
  authenticated ingress, credential broker, quota, monitor, supervisor,
  Hermes adapter + dispatcher). Tests: 167 pass, 0 fail (local run,
  2026-12-16). CI green on PR #6.
- Architecture/research docs (17 files): design-complete (L0); PRs #2–#5
  open draft (stacked docs chain). PR #1 (bridge) and PR #6
  (coordinator) open draft; nothing merged.
- Local OpenCode Server running: `opencode-new serve` on
  `127.0.0.1:4096` (v2.5.1-termux) under runit supervision; unauthenticated
  health/root probes return HTTP 200 (loopback-only) — auth enforcement
  must be re-verified before any network exposure.
- Hermes Agent v0.23.6 (canary) installed and gateway running; adapter
  targets the documented CLI one-shot surface. Real pinned-runtime
  execution (L3) not yet run.
- Blocked on user-provided resources/approval: G2 external Linux node
  (device ARM64 binary unsuitable as server), G3 Cloudflare/GitHub App
  credentials (staging; R2 excluded — no payment card), WS-14 Android
  device verification, and all staging/production gates (G4–G6).
- Security follow-ups: server password previously written to
  `opencode-server.log` and stored plaintext in `service.json` — rotation
  requires explicit approval (secret change); external MCP servers
  (github/cloudflare/firecrawl) are enabled in opencode/hermes config.
