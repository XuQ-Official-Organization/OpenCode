# P11 — Production Readiness and Release Architecture

**Status:** Planning specification; not an authorization to build, stage, or deploy.  
**Scope:** Independent OpenCode AI System (Session 2) only.  
**Canonical planning branch:** `docs/session2-ultimate-vision-brainstorm`

## 1. Purpose and governing rule

P11 defines how the complete system moves from an owner-approved implementation to a verified release and safely operated production service. It covers the full product, not an MVP or frontend-only subset. Production readiness is an evidence-backed state, not a document-completion claim.

No production action is authorized by this document. The owner's explicit approval remains mandatory for staging writes, provider connections/live inference, secrets, production database/configuration changes, paid capability activation, external MCP execution, PR merge, and production deployment.

P11 consumes P0–P10 and feeds P12 synthesis and future gates I0–I9. A failed or unverified criterion remains OPEN or BLOCKED. No gate may be bypassed by relabeling.

## 2. Release principles

1. **Build once, promote the same immutable artifact.** The artifact tested for release must be the artifact promoted; do not rebuild a different binary/package for production and inherit stale test claims.
2. **Provenance before trust.** Record source commit, dependency lock state, build workflow identity, artifact digest, SBOM, test results and signing/verification evidence.
3. **Fail closed.** Missing, invalid, expired or unverifiable provenance, authorization, backup evidence, migration preconditions or health signals block promotion.
4. **Least privilege and separation of duties.** CI, staging and production identities are distinct and narrowly scoped. No workflow receives broad account-owner credentials by default.
5. **Reversible by design.** Every release identifies rollback, roll-forward and compensating actions, including non-reversible data changes.
6. **Progressive exposure where supported.** Prefer feature flags, canary, blue/green or phased rollout only where the actual hosting topology supports them; do not pretend a free-tier single-instance host offers traffic-splitting features it does not.
7. **No hidden cost escalation.** Release and runtime automation must preserve the $0 mandatory-spend rule. No paid fallback, trial conversion, card requirement or billing activation.
8. **Owner sovereignty.** Approval is action-specific, time-bounded and scoped to an exact change set. Silence, generic approval, prior approval or a test run is not deployment authorization.
9. **Evidence is durable.** Store non-secret release records in the repository/evidence store; never store credentials, raw secret-bearing logs or private prompt payloads in release artifacts.
10. **Complete-system acceptance.** All planned modules and cross-module journeys must be accounted for. Unsupported or blocked capabilities are explicit, never silently omitted.

## 3. Environment and promotion model

Define separate logical environments even if free infrastructure cannot host all of them concurrently:

- **Development:** isolated developer/test data; mock providers by default; no production credentials.
- **CI/ephemeral verification:** short-lived, reproducible environments created from a pinned commit; synthetic fixtures; no privileged external writes.
- **Staging:** production-like topology and configuration shape, but isolated database, storage, identities, network policy and secrets. Sanitized synthetic data only. Every staging write or external activation requires explicit owner approval.
- **Production:** owner-controlled endpoint and data. No direct mutation by a coding agent without explicit approval for the exact operation and reviewed diff.

Environment invariants:
- Distinct credentials, database namespaces and encryption contexts; no shared production secrets in CI/staging.
- Configuration is versioned as templates; secret values are injected through an approved secret mechanism and never committed.
- Explicit environment identity is checked at startup and before every privileged operation.
- Production data is never copied into lower environments. Any diagnostic export must be minimized, redacted and owner-approved.
- Network egress is allowlisted by purpose; provider endpoints are separately classified by data sensitivity.
- If the $0 provider cannot supply isolation, persistent storage, or required network controls, that environment is marked BLOCKED rather than weakened.

## 4. Build, artifact and supply-chain readiness

Every candidate release must produce:
- immutable source revision and clean/understood working-tree state;
- dependency lockfiles and pinned build toolchain/runtime versions;
- reproducible build instructions and build-environment metadata;
- automated unit, integration, contract, migration, security and package checks;
- dependency inventory/SBOM, license report and vulnerability scan;
- provenance tying artifact digest to source revision and trusted build workflow;
- artifact signature or equivalent verifiable integrity mechanism;
- release notes, change summary, known limitations and upgrade notes;
- test/evaluation evidence with exact command/workflow, timestamp, environment and result;
- rollback package or documented source/artifact recovery route.

Block release if critical build inputs are unpinned, dependency provenance is unknown, license obligations are unresolved, artifact digest does not match the tested artifact, signature/provenance verification fails, or unresolved critical/high security findings lack a separately approved exception. An exception is not a pass and must state scope, rationale, expiry, compensating controls and approving owner.

## 5. Release candidate and readiness dossier

Create a release candidate (RC) from an immutable commit. The RC dossier must include:

| Evidence group | Required evidence |
|---|---|
| Scope | Release ID, source SHA, included modules, requirement IDs, exclusions and known gaps |
| Build | Build workflow, toolchain, lockfiles, artifact digests, provenance and signature verification |
| Quality | Full test matrix, coverage interpretation, flaky-test disposition, regression and compatibility results |
| AI quality | Benchmark protocol/results, model/provider attribution, uncertainty and limits of claims |
| Security | Threat-model delta, SAST/dependency/secrets scans, abuse tests, permission review, unresolved findings and exceptions |
| Privacy | Data-flow review, retention/deletion tests, provider data-egress approval and redaction checks |
| Data | Migration plan, schema compatibility, backup evidence, restore rehearsal and integrity checks |
| Operations | Health checks, metrics, alerts, runbooks, resource/quota budgets and failure-mode drills |
| Recovery | Rollback/roll-forward/compensation steps, tested recovery evidence, RPO/RTO measurement or explicit unavailability |
| Integrations | OpenCode client/server compatibility, provider/tool adapter conformance, MCP state (disabled unless approved) |
| Cost/terms | $0/no-card eligibility evidence, terms/region review, quota constraints and no-paid-fallback proof |
| Approval | Security review, readiness review, owner decision and exact authorized action |

A release candidate is not production-ready solely because CI is green or tests pass. It must also satisfy integration, security, privacy, recovery, operational and owner-approval requirements.

## 6. Mandatory release gates

### G1 — Scope and traceability
- Every approved requirement maps to implementation, test and evidence.
- All P0–P12 design decisions are reconciled; unresolved critical contradictions are zero.
- Every intended capability is classified implemented, blocked, deferred with owner decision, or technically infeasible with evidence.
- No capability disappears from scope because it is difficult.

### G2 — Functional and compatibility
- All mandatory product journeys pass end-to-end on the pinned OpenCode Android app/server combination.
- Session/message identity, streaming, reconnect/resync, cancellation, permissions/forms, tool lifecycle, attachments and error states are verified.
- Experimental OpenCode endpoints are version-pinned and explicitly tested; unsupported routes are surfaced honestly.
- No regression in existing IOAIS security invariants or control-plane behavior.

### G3 — Security and privacy
- Threat model and abuse cases are current.
- No unresolved critical vulnerability; high findings require documented risk treatment and explicit owner acceptance before release.
- Authentication, authorization, session isolation, CSRF/anti-forgery, rate limiting, input validation, sandboxing and egress controls pass.
- Secret scanning is clean; secrets are absent from logs, traces, memory, docs, fixtures and artifacts.
- Data classification, retention, export, correction and deletion behavior are verified.
- Provider terms and data-use policies are reviewed for the specific account, region and model.
- External MCP execution remains disabled unless separately authorized and independently tested.

### G4 — AI/workforce quality
- Role separation, no self-approval/self-verification, bounded concurrency, budget enforcement, leases/fencing and cancellation are verified.
- Planner/executor/verifier flows have measurable acceptance thresholds.
- Hallucination, citation, uncertainty, contradiction, prompt-injection and memory-poisoning tests pass their defined thresholds.
- 1,000+ logical profiles are not interpreted as 1,000 concurrent workers; resource and provider limits are enforced.
- Claims comparing against Astra/Claude are limited to reproducible benchmark evidence and named versions.

### G5 — Data and recovery
- Migration is forward-tested from the supported prior schema and on representative data volume.
- Backup is complete, encrypted, integrity-checked and restorable.
- Restore is rehearsed in isolation; recovered data is checked for consistency and secret exposure.
- Migration compatibility and rollback are explicit. If a migration is irreversible, a tested roll-forward or compensating recovery plan is mandatory.
- Queue, lease, event, memory and audit invariants survive restart, duplicate delivery and partial failure.
- RPO/RTO are measured against the actual free-tier topology; if they cannot be met, state the limitation and block claims of that availability level.

### G6 — Operations and cost
- Health/readiness/liveness checks and alert paths are tested.
- Logs are structured, privacy-minimized and redacted; metrics/traces avoid sensitive prompt content.
- Quota exhaustion, provider outage, host sleep, restart, storage limit and network loss degrade safely.
- Resource budgets, concurrency, storage growth and quota reserves are bounded.
- No mandatory billing, paid trial, card-dependent feature or paid fallback exists.
- A provider or host changing terms/eligibility triggers requalification and may force safe disablement.

### G7 — Owner readiness and authorization
- Owner receives concise release dossier, risks, blocked items, exact changes, data impact, cost status and rollback route.
- Owner can approve or reject each gated action independently.
- Approval is recorded against release ID, artifact digest, environment, exact operation and expiry.
- No production action occurs until the owner explicitly authorizes that exact action.

## 7. Staging strategy and restrictions

Staging is a separate future phase, not implied by planning or implementation approval.

Before any staging write:
1. Present the exact target environment and resource identifiers.
2. Show the proposed code/config/schema/secret changes without exposing secret values.
3. Confirm backup/snapshot and recovery path.
4. Confirm synthetic data and environment isolation.
5. State external network calls, provider egress and any account terms.
6. State expected cost and prove no billing/paid activation.
7. Obtain explicit owner approval for the specific staging write.

Staging sequence after approval:
- deploy the immutable RC artifact;
- verify artifact digest and environment identity;
- apply migrations only after backup and compatibility checks;
- run smoke, protocol, functional, security, privacy, performance and recovery tests;
- rehearse rollback and restore;
- observe quota/resource behavior over a representative period;
- record evidence and unresolved limitations;
- destroy/reset staging only with owner approval if deletion affects persistent resources.

No production data, production secret or live external MCP execution is permitted in staging by default.

## 8. Deployment strategy

Deployment mechanics must be selected only after P9 hosting topology and provider qualification are final.

Preferred order, when supported:
1. **Feature-flagged release:** deploy code with risky capabilities disabled.
2. **Canary or blue/green:** route limited traffic or switch between isolated versions.
3. **Phased rollout:** expand exposure only after measured health checks.
4. **Single-instance controlled replacement:** if free-tier infrastructure supports no progressive delivery, use a maintenance window, verified backup, immutable artifact and immediate rollback path.

Before deployment:
- freeze and identify the approved RC;
- verify source SHA, artifact digest, signature and provenance;
- verify no unreviewed changes or drift;
- confirm backup, migration and rollback readiness;
- verify production identity and least-privilege deploy scope;
- confirm provider availability/terms and $0 status;
- verify alerts and emergency stop;
- present final change plan and exact production operations to owner;
- obtain explicit production deployment approval.

During deployment:
- record each operation and result;
- stop on unexpected diff, identity mismatch, failed health check, unapproved resource change, cost/billing prompt or security alert;
- do not improvise destructive repairs;
- preserve prior stable artifact and recovery material.

## 9. Database and migration release controls

- Migrations are immutable, ordered, checksummed and tested from every supported prior version.
- Prefer expand/contract migrations: add compatible schema, deploy compatible code, backfill with bounded resumable jobs, validate, then remove obsolete structures only in a separately approved later release.
- Never assume a code rollback reverses a data migration.
- Require pre-migration backup, row/count/integrity checks, duration estimate and storage headroom.
- Backfills must be idempotent, checkpointed, rate-limited and safely resumable.
- Destructive schema/data operations require a separate explicit approval and verified restore path.
- No production database writes are authorized by this plan.

## 10. Rollback, roll-forward and emergency stop

Every release documents:
- trigger thresholds and who/what can declare rollback;
- exact previous artifact/config revision;
- traffic or service switchback procedure;
- migration-specific rollback or compensating action;
- queue/task handling and in-flight work semantics;
- backup restore decision and data-loss implications;
- verification after recovery;
- owner notification and incident record.

Emergency stop controls must be independent of the model/agent being stopped. They should support:
- block new task admission;
- cancel or quarantine active worker execution where safe;
- disable provider egress and external tools;
- revoke compromised credentials through owner-controlled process;
- freeze privileged operations;
- preserve forensic evidence without retaining secret payloads;
- restore a known-safe configuration.

Emergency stop must not depend solely on an AI agent, the primary model provider, or a potentially compromised orchestration process. Test it in isolated environments before release. No destructive “panic cleanup” or database reset is allowed.

## 11. Monitoring, SLOs and operations

Define service-level indicators before assigning objectives:
- request success/error rates and latency percentiles;
- OpenCode connection, SSE reconnect and snapshot reconciliation health;
- task queue age, lease expiry, retry/dead-letter rates and cancellation latency;
- worker concurrency and resource consumption;
- provider availability, latency, quota remaining, cooldown and fallback rate;
- database/storage capacity, migration health, backup age and restore verification;
- security denials, approval latency, unusual egress and audit-integrity failures;
- memory retrieval quality and deletion propagation.

SLOs must reflect the actual topology. Do not promise 24/7 uptime if free-tier sleep, quota or host availability prevents it. Publish degraded states clearly: local-only, no-provider, read-only, queue-paused, provider-limited, recovery mode or emergency stop.

Runbooks required:
- service unavailable / host sleeping;
- OpenCode client cannot pair or reconnect;
- SSE gap and snapshot resync;
- provider rate limit/outage/terms change;
- quota exhausted / no eligible provider;
- database full/corrupt/migration failure;
- backup/restore and disaster recovery;
- credential suspected exposed;
- malicious tool/skill/repository or prompt injection;
- unexpected spend/billing prompt (stop and disable);
- emergency stop and safe restart;
- release rollback and post-incident review.

## 12. Incident response and maintenance

Classify incidents by impact and urgency. Maintain a response record containing detection, scope, timeline, affected data/systems, containment, recovery, evidence, owner decisions and follow-up actions.

Security incident priorities:
- suspected secret exposure: stop further disclosure, identify affected credential classes without echoing values, owner-controlled rotation/revocation, audit access and purge exposed copies where possible;
- suspected data exfiltration: disable affected egress/tool/provider path, preserve evidence and identify data classes;
- authorization bypass: disable privileged actions and isolate affected component;
- supply-chain compromise: quarantine artifact/dependency, block promotion and rebuild from verified sources;
- data corruption: halt writes, preserve snapshots and execute approved recovery plan.

Maintenance:
- scheduled dependency and vulnerability review;
- provider/model/terms and free-tier requalification;
- OpenCode app/server compatibility review before version upgrades;
- backup restore drills;
- security control and emergency-stop exercises;
- quota/resource and storage trend review;
- benchmark regression and model drift checks;
- documentation/runbook freshness checks.

A post-incident review records root cause, contributing conditions, detection gaps, corrective actions, owner and due date. Near misses are recorded too.

## 13. Post-deployment verification

After an explicitly approved production deployment, verify in this order:
1. deployed source/artifact digest matches the approved RC;
2. service identity, health and readiness are correct;
3. authentication and pairing work without weakening access controls;
4. OpenCode chat, streaming, reconnect, cancellation and session continuity work;
5. all critical product journeys and cross-module workflows pass;
6. provider routing respects free-only eligibility, privacy and quotas;
7. tool permissions, approval/veto and emergency stop work;
8. database, queue, memory, audit and evidence integrity checks pass;
9. backup job and restore verification status are current;
10. monitoring and alerts detect injected safe test failures;
11. no unexpected billing, paid feature, provider or external MCP activation occurred;
12. owner reviews the evidence and explicitly accepts the production state.

Any failed critical check triggers the documented stop/rollback path. Do not call production release complete until post-deployment verification passes and the owner accepts the final report.

## 14. Owner-only actions register

These actions may require the owner and are not delegated by this plan:

- create or verify an external account and accept provider terms;
- confirm no-card/no-billing eligibility in the owner's region/account;
- capture exact Android app package/version/build and approve compatibility testing;
- approve provider data egress and specific privacy tier;
- enter or rotate secrets through a secure interface;
- authorize each staging write;
- authorize any external MCP activation;
- approve risk exceptions;
- approve PR merge or release candidate promotion if required by repository governance;
- authorize production database/configuration/secret changes;
- authorize production deployment;
- accept post-deployment evidence and declare release complete.

Each action must state why it is necessary, what exact scope it grants, what information/data leaves the system, cost implications, revocation method and evidence of completion. If an action is not necessary, do not ask the owner to perform it.

## 15. Adaptive discovery and question policy

The original 50 owner questions are a recorded baseline, not a closed requirements universe or an exhaustive specification.

During P0–P12, adaptation planning and implementation discovery:
- continuously compare user journeys, requirements, threat models, API contracts, operational scenarios and acceptance tests for missing cases;
- add a requirement or decision question whenever a material gap is found;
- ask the owner only when the answer changes scope, risk acceptance, data policy, cost, user experience, irreversible behavior or an owner-controlled action;
- do not ask for information already recorded or verifiable from approved sources;
- use safe, reversible defaults for low-risk implementation details and document the rationale;
- batch related owner decisions when this reduces interruption, but allow partial answers;
- mark unknowns as assumptions with owner, evidence needed and decision deadline; do not silently convert assumptions into facts;
- re-open a prior decision only when new evidence materially changes its consequences;
- maintain a question/decision ledger with ID, discovery trigger, options, recommendation, risk, owner answer, date and affected requirements/ADRs;
- do not impose a fixed question count or stop discovery merely because the original questionnaire is complete.

A new question is justified only if it prevents a material omission or improves safety, capability, reliability, privacy, cost compliance or release quality.

## 16. Release acceptance and P11 exit criteria

P11 planning is complete only when:
- release gates and evidence dossier are mapped to every P0–P10 requirement;
- all environment, artifact, migration, deployment and recovery flows have explicit contracts/runbooks;
- every owner-only and approval-gated action is enumerated;
- monitoring, incident response, maintenance and post-deploy checks are defined;
- $0/no-card and provider-terms constraints are enforced throughout release;
- adaptive discovery/question policy is adopted across the planning package;
- P12 synthesis reconciles all release dependencies and unresolved blockers.

P11 **does not** mean the system is implemented, staged, secure in operation, or production-ready. Those states require execution and verified evidence at the later I0–I9 gates.

## 17. References

- NIST NCCoE DevSecOps reference model — release, deploy, artifact provenance, test evidence and operations: https://pages.nist.gov/nccoe-devsecops/notational-reference-model.html
- OWASP DevSecOps Guideline — secure release: https://owasp.github.io/DevSecOpsGuideline/2-Process/2-5-Release/2-5-1-Release/
- OWASP DevSecOps Guideline — deployment, least privilege, progressive delivery and rollback: https://owasp.github.io/DevSecOpsGuideline/2-Process/2-6-Deploy/2-6-1-Deploy/
- CISA/FBI/ACSC — Safe Software Deployment: https://www.cisa.gov/resources-tools/resources/safe-software-deployment-how-software-manufacturers-can-ensure-reliability-customers
- NIST SP 800-61 Rev. 3 — Incident Response Recommendations and Considerations for Cybersecurity Risk Management: https://csrc.nist.gov/pubs/sp/800/61/r3/final

External references guide the design; they do not certify this system or replace owner-specific legal, provider or security review.
