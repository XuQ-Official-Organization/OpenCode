# Master Implementation and Release Checklist

Use this checklist as the single completion ledger. Mark an item complete only with a link to code and verification evidence.

Legend: [ ] Not started · [~] In progress · [x] Verified complete · [!] Blocked

## A. Product and requirements
- [ ] Confirm product name and public identity.
- [ ] Finalize user stories and non-functional requirements.
- [ ] Define measurable acceptance criteria per module.
- [ ] Maintain explicit non-goals and scope-change records.

## B. Architecture and design
- [ ] Verify OpenCode installed version and supported integration APIs.
- [ ] Finalize system architecture and deployment topology.
- [ ] Finalize component boundaries and dependency graph.
- [ ] Finalize threat model and trust boundaries.
- [ ] Decide database and artifact storage.
- [ ] Define backup, restore, retention, and deletion.

## C. Frontend/client
- [ ] Task intake and clarification UX.
- [ ] Project/task dashboard and task timeline.
- [ ] Plan and dependency visualization.
- [ ] Approval center with exact action scope.
- [ ] Evidence and verification viewer.
- [ ] Logs/events and failure diagnostics.
- [ ] Responsive Android and desktop behavior.
- [ ] Accessible loading, empty, error, and offline states.

## D. Backend/control plane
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

## E. Database and data integrity
- [ ] Schema and migrations reviewed.
- [ ] Foreign keys and constraints tested.
- [ ] Idempotency and concurrency tests pass.
- [ ] Backup and restore verified.
- [ ] Secret redaction and retention verified.
- [ ] Cross-project isolation tested.

## F. Integrations
- [ ] OpenCode Server API contract tests.
- [ ] OpenCode SDK evaluation (if needed).
- [ ] Model/provider discovery is read-only by default.
- [ ] MCP allow/deny/approval policy tested.
- [ ] GitHub integration scopes and permissions tested.
- [ ] External services have timeout and retry policies.
- [ ] Provider failures and rate limits handled.

## G. Security
- [ ] Threat model reviewed.
- [ ] Least privilege and workspace isolation tested.
- [ ] Prompt-injection defenses tested.
- [ ] Approval replay/mismatch/expiry tests pass.
- [ ] No secrets in repository, logs, prompts, or checkpoints.
- [ ] Dependency and static security scans pass.
- [ ] Sensitive actions default-deny.
- [ ] Critical/high findings resolved or explicitly accepted.

## H. Testing and quality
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

## I. Documentation and operations
- [ ] Setup and configuration guide.
- [ ] API reference.
- [ ] Architecture and ADRs current.
- [ ] User guide and troubleshooting.
- [ ] Backup/restore and incident runbooks.
- [ ] Monitoring and alerting.
- [ ] Known limitations and support matrix.

## J. Staging and production release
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

- Repository identified: verified.
- Initial development branch created: verified.
- Documentation foundation: in progress until all files are committed and read back.
- Application implementation: not started / not verified.
- Tests, staging, security review, and production release: not started / not verified.
