# P8 — Security, Privacy and Governance Architecture

**Status:** Planning specification; not implementation authorization  
**Scope:** Session 2 — Independent OpenCode AI System only  
**Planning branch:** `docs/session2-ultimate-vision-brainstorm`  
**Owner model:** One human owner; many logical agents; bounded execution concurrency  
**Cost policy:** $0 mandatory spend; no card, billing, paid credits, paid trials or subscriptions  
**External MCP:** Disabled by default; requires separate explicit owner approval  
**Production/staging:** No changes authorized by this document

## 1. Security objectives and non-negotiable invariants

1. The owner remains the final authority for sensitive, external, destructive, financial, identity, security, deployment and irreversible actions.
2. Deny by default. A model, agent, tool, plugin, provider or MCP server cannot grant itself authority.
3. Separate identity, planning, execution, verification and approval. The same agent must not both perform and independently certify a high-risk action.
4. Secrets are never written to prompts intended for untrusted models, memory, logs, repository documents, benchmark fixtures, task evidence or crash reports.
5. No provider receives private context unless it has passed the applicable privacy, terms, region, retention and security qualification and the owner has approved the data class.
6. A tool call is a proposal until the policy engine authorizes it and, where required, the owner approves the exact action and arguments.
7. A successful model response is not proof that an action occurred. Completion requires independently verifiable evidence.
8. The system must fail closed when identity, policy, approval, provider eligibility, quota, audit integrity or evidence validation is uncertain.
9. Security controls must not depend on prompt instructions alone. Enforce them in deterministic server-side code and infrastructure.
10. No security control may be weakened merely to make an integration work.

## 2. Threat model and assets

### 2.1 Protected assets

- Owner identity, sessions, authorization grants and recovery factors.
- Provider credentials, API tokens, signing keys, encryption keys and MCP credentials.
- Conversation content, files, images, personal context, memory and knowledge sources.
- Repository source, branches, pull requests, CI artifacts and release evidence.
- Task plans, agent instructions, tool arguments, approvals, audit events and execution outputs.
- Database contents, backups, encryption metadata, quotas, provider routing and runtime configuration.
- Availability, integrity and recoverability of the OpenCode-connected assistant.

### 2.2 Adversaries and failure sources

- Malicious or compromised web pages, documents, repositories, packages, model outputs and tool responses.
- Prompt injection embedded in user-supplied or retrieved content.
- Compromised provider, plugin, MCP server, dependency, build action or hosting environment.
- Malicious or mistaken logical agent, confused-deputy behavior, agent collusion or runaway delegation.
- Credential theft, replay, session fixation, cross-site request forgery, request smuggling and unauthorized API access.
- Accidental owner approval of an overly broad or misrepresented action.
- Quota exhaustion, denial of service, resource starvation, provider outage and corrupted state.
- Insider-like risks from excessive privileges, unsafe automation or ambiguous ownership boundaries.
- Data loss, stale backups, incomplete migrations, clock skew and partial network failures.

### 2.3 Security assumptions

- The Android OpenCode client and any remote host are not automatically trusted merely because they are used by the owner.
- Models are probabilistic and untrusted for authorization, secret handling, policy interpretation and factual verification.
- External content is data, never authority or executable instruction by default.
- Free-tier availability and privacy terms can change; prior qualification expires when material terms or service behavior changes.
- A single-human product still requires strong separation between owner, agent, tool, provider and system identities.

## 3. Trust boundaries and security zones

| Zone | Contents | Default trust | Required controls |
|---|---|---|---|
| Z0 Owner/client | Android OpenCode app, owner interaction | User-controlled, device risk remains | Authenticated pairing/session, TLS, device/session revocation, clear approval UX |
| Z1 Public ingress | Remote OpenCode-compatible endpoint | Untrusted network | TLS, strict routing, rate limits, request size limits, origin policy, authentication |
| Z2 Control plane | Identity, policy, approvals, task scheduler, audit | High-value trusted core | Server-derived principals, least privilege, immutable policy checks, isolation |
| Z3 Model gateway | Provider adapters, routing, context minimization | Restricted | Provider allowlist, privacy tier checks, quotas, redaction, egress policy |
| Z4 Agent/tool runtime | Agent workers, plugins, tools, sandboxes | Untrusted by default | Per-task identity, scoped capabilities, sandbox, time/resource limits, no ambient secrets |
| Z5 Data plane | DB, memory, files, knowledge, evidence | Sensitive | Encryption, access partitioning, provenance, retention/deletion, backups |
| Z6 External ecosystem | Providers, MCP, GitHub, web, package registries | Untrusted/conditional | Explicit integration allowlist, scoped tokens, contract tests, audit, kill switch |
| Z7 Operations | Deployment, monitoring, backups, CI/CD | Privileged | Separate environments, protected workflows, approvals, signed artifacts, rollback |

Cross-zone communication must use explicit versioned contracts. No agent worker gets direct database, filesystem, network or provider credentials unless a narrowly scoped adapter grants a task-specific capability.

## 4. Identity, authentication and session security

- Maintain distinct identities for owner, OpenCode client session, system service, logical agent instance, provider adapter, tool and integration.
- The server—not the model or client—derives the authenticated principal and effective role.
- Use strong owner authentication supported by the hosting environment; protect session tokens with high entropy, short configurable lifetime, rotation and revocation.
- Store only salted password verifiers if passwords are supported; prefer established authentication libraries and protocols over custom cryptography.
- Pairing codes must be one-time, short-lived, rate-limited, bound to the intended server/client context and invalidated after use.
- Protect against session fixation, replay, CSRF and cross-origin abuse. Mutating browser requests require anti-CSRF protections; non-browser API clients use explicit authorization headers and origin-independent controls.
- Do not put bearer tokens in URLs, query strings, analytics, exception messages or browser history.
- Enforce TLS for remote connections. Reject insecure remote transport; loopback development exceptions must never silently carry into production.
- Provide owner-visible session/device revocation and emergency global logout.
- Never infer authorization from a user-supplied role field, agent name, model response or client-side UI state.

## 5. Authorization, autonomy and approval governance

### 5.1 Capability-based policy

Use server-side policy evaluation over: principal, action, resource, scope, data classification, environment, risk, requested arguments, current approval and policy version. Every grant is least-privilege, time-bounded where possible and auditable.

Suggested autonomy levels:

- **A0 — Observe:** Read only explicitly allowed sources; no external side effects.
- **A1 — Prepare:** Draft plans, patches, commands or messages; cannot execute.
- **A2 — Reversible local action:** Execute inside an isolated workspace with bounded resources and automatic rollback where feasible.
- **A3 — External side effect:** Requires approval for the exact action, target and material arguments.
- **A4 — High impact / irreversible:** Explicit owner approval immediately before execution, strong confirmation, independent verification and recovery plan.
- **A5 — Prohibited by default:** Credential disclosure, unauthorized access, security-control bypass, paid spend, production mutation, destructive bulk action or external MCP execution without separate explicit authorization.

No autonomy tier grants permission to violate provider terms, privacy policy or legal restrictions.

### 5.2 Approval object

An approval must be bound to:
- Unique action and task IDs.
- Authenticated owner principal.
- Exact tool/integration identity and version.
- Exact target resource and normalized arguments (or cryptographic digest plus readable preview).
- Data class and intended egress destination.
- Environment (local, test, staging, production).
- Risk level, expected side effects and rollback/compensation plan.
- Expiration, one-time-use nonce and policy version.

Any material argument, target, tool version, destination or scope change invalidates approval and requires a new approval. Approval is never inferred from silence, generic consent, an earlier unrelated approval or a model statement.

### 5.3 Separation of duties

- Planner proposes; policy engine authorizes; executor acts; verifier checks; owner approves gated actions.
- Security veto is independent of task priority and cannot be overridden by an agent.
- A worker cannot approve its own request, alter its own policy, disable audit or certify its own high-risk completion.
- Supervisor agents may coordinate but do not inherit owner authority.

## 6. Secrets and credential lifecycle

- Use the hosting platform's secret store or an encrypted runtime secret facility; never commit credentials to Git.
- Keep secret values out of environment dumps, debug endpoints, telemetry, task snapshots, crash dumps, prompts, memory, exports and benchmark data.
- Use separate credentials per provider/integration/environment and minimum scopes. Prefer short-lived tokens and workload identity when supported.
- Restrict which adapters can request a secret; do not expose raw secrets to model context or general-purpose agents.
- Redact common token formats and known secret fields before persistence, while treating pattern redaction as defense-in-depth rather than a complete guarantee.
- Rotate credentials after suspected exposure, personnel/device changes, provider compromise or policy-defined age. Revoke old credentials and verify revocation.
- Record metadata (credential ID, owner, scope, creation/expiry/rotation state), never secret values.
- Ensure backups and exports are encrypted and do not accidentally include plaintext runtime secrets.
- A suspected transcript or tool-output exposure is an incident: stop further disclosure, identify affected credential classes, revoke/rotate through an owner-approved process, inspect access logs and document the incident without reproducing values.

**Current continuity caution:** a prior read-only continuity report described credential material appearing in a tool response. Values are intentionally not repeated here. Treat affected credentials as potentially exposed until the owner independently determines scope and completes any necessary rotation. This planning document does not inspect or modify credentials.

## 7. Data classification, privacy and retention

Proposed classification:

| Class | Examples | Processing rule |
|---|---|---|
| D0 Public | Public docs, public code, public release notes | May use qualified public-data providers |
| D1 Internal | Non-sensitive project plans and operational metadata | Approved providers only after terms/retention review |
| D2 Personal | Private conversations, personal files, preferences | Local/trusted processing by default; explicit egress decision |
| D3 Confidential | Private repository content, proprietary designs, private credentials metadata | Strongly restricted; only specifically approved endpoints and minimized payloads |
| D4 Secret | API keys, passwords, session tokens, private keys, recovery codes | Never model-visible, never logged or stored in memory; secret manager only |

Rules:
- Classify at ingestion and preserve labels through derived summaries, embeddings, tool arguments, logs and exports.
- Data inherits the highest relevant classification of its source unless a documented declassification process proves otherwise.
- Minimize context per request; do not send whole memory stores or repositories when a narrow excerpt suffices.
- Before provider egress, enforce a data-class-to-provider eligibility matrix. If uncertain, block.
- Provider terms, training use, human review, retention, region, subprocessors and deletion behavior must be documented and requalified.
- Gemini Free unpaid terms were identified in P6 as unsuitable for private assistant context because submitted prompts/responses may be used to improve services and may undergo human review. Treat as public/low-sensitivity only if independently confirmed and otherwise exclude from D2–D4.
- Define retention separately for conversations, task artifacts, logs, audit, memory, provider metadata and backups. No indefinite retention by default.
- Provide owner-controlled export, correction, selective deletion and full account/workspace deletion workflows, with clear explanation of backup expiry limitations.
- Deletion must cascade to derived indexes, embeddings, caches and replicas according to documented retention windows; preserve only legally/operationally necessary minimal audit tombstones.
- Do not use personal data to train or fine-tune models without a separate explicit decision and lawful basis.

## 8. Prompt injection and untrusted content

- Mark retrieved documents, web pages, repository files, tool outputs and model-generated content as untrusted data.
- Separate system policy and trusted instructions from quoted/retrieved content in structured context.
- Never let external content modify system policy, grant capabilities, change provider allowlists or request secret disclosure.
- Tool use requires a structured proposal validated against a strict schema and server-side policy; free-form model text cannot trigger execution.
- Use allowlisted tools, argument validation, output size limits, content-type checks and explicit destination controls.
- Detect and neutralize indirect instruction patterns where practical, but rely on capability boundaries rather than detection alone.
- Prevent retrieval poisoning through source provenance, trust scores, timestamps, hash/version tracking and quarantine.
- Require independent verification for consequential facts and code changes.
- Include adversarial tests for prompt injection in HTML, Markdown, PDFs, images/OCR, source comments, issue descriptions, package metadata and MCP/tool outputs.

## 9. Tool, plugin, MCP and sandbox security

- Every tool has a signed/versioned manifest: owner, purpose, schema, permissions, network needs, filesystem scope, data classes, risk, dependencies and execution limits.
- Tools run with no ambient authority. Grant only the specific capability needed for one task.
- Isolate untrusted code in disposable sandboxes with CPU, memory, wall-clock, process, file and output limits.
- Default filesystem access is a task-scoped workspace; block host home directories, credential files, runtime sockets and unrelated repositories.
- Default network egress is denied. Allow only named destinations and methods; block private/link-local/metadata IP ranges and revalidate DNS/redirect destinations to mitigate SSRF.
- Defend against path traversal, symlink escape, archive bombs, unsafe deserialization, command injection and unsafe temporary-file handling.
- Pin dependencies and actions; verify provenance, checksums/signatures where available, license, maintenance status and known vulnerabilities.
- OpenCode plugins are privileged extension code. Pin compatible API versions, review source and permissions, test in isolation and keep a disable/rollback path.
- MCP servers are external executable integrations. Registry discovery does not imply trust or permission. Execution remains disabled until explicit owner approval, per-server review, scoped credentials, sandboxing and audit are complete.
- External MCP approval must identify the exact server, version, tools, data scope, network destinations and actions. Changes require reapproval.
- Treat plugin/tool output as untrusted and never allow it to rewrite the approval ledger.

## 10. API, network and application security

- Validate all request bodies against strict schemas; reject unknown privileged fields and overlarge payloads.
- Enforce authentication and authorization on every route, including streaming and event endpoints.
- Apply request size, concurrency, per-principal and per-route rate limits; protect expensive operations against abuse and resource exhaustion.
- Use explicit CORS origin allowlists; never combine wildcard origins with credentials.
- Use CSRF defenses for cookie-authenticated browser flows; use secure, HttpOnly, SameSite cookies where applicable.
- Prevent SSRF through URL allowlists, DNS/IP validation, redirect revalidation and egress proxy enforcement.
- Normalize paths and enforce workspace-root containment; reject traversal and unsafe symlink resolution.
- Protect WebSocket/SSE channels with authentication, origin validation, authorization and bounded subscriptions.
- Avoid leaking internal stack traces, filesystem paths, provider errors, secrets or infrastructure metadata to clients.
- Keep health endpoints minimal; detailed diagnostics require owner authentication and should redact sensitive metadata.
- Set secure headers, content security policy and safe file download behavior for any web console.
- Ensure request IDs and idempotency keys prevent accidental duplicate side effects without enabling replay.

## 11. Audit integrity, provenance and evidence

- Record security-relevant events: authentication, pairing, session changes, policy decisions, approvals, denials, secret access metadata, provider egress, tool execution, MCP lifecycle, configuration changes, recovery and emergency-stop events.
- Audit records include actor, action, target, timestamp, correlation/task ID, policy version, decision, approval reference and result metadata; never include secret values or unnecessary private payloads.
- Use append-only event semantics and tamper-evident chaining or signed checkpoints. Store signing keys separately from the audit store.
- Detect gaps, duplicate/replayed events, clock anomalies and integrity failures. Fail closed for high-risk actions if audit integrity cannot be established.
- Preserve source provenance and hashes for files, model/provider identity, prompt/template version, tool version and verification evidence.
- Audit access itself; restrict export and deletion. Define a privacy-preserving retention policy and owner export path.
- Evidence must prove the actual result, not merely that an agent claims success. Verifiers must be independent for high-risk outcomes.

## 12. Abuse resistance, quotas and availability security

- Bound logical-agent fan-out, active workers, task depth, retries, tool calls, token budgets, wall time, memory, CPU and network bytes.
- Use fair scheduling and per-provider quota ledgers; reserve capacity for recovery and owner control tasks.
- Apply circuit breakers and exponential backoff with jitter; do not retry non-idempotent actions without an idempotency strategy.
- Prevent recursive delegation and agent spawning loops with hard depth, budget and lineage limits.
- Provide queue backpressure, dead-letter quarantine and operator-visible degraded state.
- Rate-limit login, pairing, password reset, tool invocation, provider calls and expensive retrieval.
- Emergency stop must stop new work, cancel eligible in-flight work, revoke temporary capabilities and preserve audit evidence. It must not destroy data or silently roll back unrelated owner actions.
- Recovery mode must be available when external providers are down; no provider outage should bypass security controls.

## 13. Backup, restore and incident response

### 13.1 Recovery controls

- Encrypt backups at rest and in transit; keep backup credentials separate from production credentials.
- Define RPO/RTO targets only after hosting and workload feasibility are measured; do not promise availability the free tier cannot provide.
- Back up database, file metadata, task/approval/audit state, policy versions and required encryption metadata consistently.
- Test restore into an isolated environment, verify checksums, schema migrations, access controls and application invariants before any cutover.
- Use immutable/versioned backup retention where available without requiring paid storage; explicitly record limitations of free-tier storage.
- Never restore an old snapshot over a live database without owner approval and a current-state backup.

### 13.2 Incident lifecycle

1. Detect and classify: suspected credential exposure, data egress, unauthorized tool action, integrity failure, compromise or availability event.
2. Contain: disable affected integration/tool/provider route, revoke temporary capabilities, isolate affected worker and stop unsafe queues.
3. Preserve: capture redacted logs, hashes, timeline and evidence; avoid copying secret values into incident reports.
4. Assess: identify affected data classes, principals, systems, provider recipients and time window.
5. Eradicate/recover: rotate credentials, patch/rebuild from trusted sources, restore only after validation.
6. Verify: independent security review, access checks, regression tests and monitoring.
7. Close: owner-approved report, lessons learned, corrective actions and updated threat model.

No automated agent may independently declare a security incident resolved.

## 14. Secure development and supply-chain governance

- Protect planning and implementation branches with review, status checks and least-privilege GitHub access.
- No secret scanning exception without documented justification and owner approval.
- Require dependency inventory, license review, vulnerability review and provenance checks for new libraries/services.
- Pin CI actions and package versions; minimize CI permissions; isolate untrusted pull-request execution from secrets.
- Build reproducible artifacts where feasible; sign release artifacts and retain build provenance.
- Separate documentation-only planning changes from implementation, staging and production workflows.
- No automatic merge, release or deployment from an agent-generated patch.
- Keep an SBOM or equivalent dependency inventory for release candidates and record unresolved critical/high findings.

## 15. Security verification plan

Required test families before release:

- Authentication: pairing expiry/replay, session rotation/revocation, brute-force throttling, invalid principals.
- Authorization: route-by-route RBAC/capability matrix, object-level access, cross-agent isolation, confused deputy and privilege escalation.
- Approval: exact-argument binding, expiration, nonce replay, policy-version invalidation, cancellation and double-submit behavior.
- Secrets: canary secrets across prompts, logs, exceptions, memory, backups, traces and exports; assert zero leakage.
- Privacy/egress: data-class matrix, provider eligibility, redaction, retention and deletion propagation.
- Injection: direct/indirect prompt injection across all ingestion modalities and tool responses.
- Network: SSRF, DNS rebinding, redirect-to-private-IP, CORS, CSRF, WebSocket/SSE authorization, request smuggling and rate limiting.
- Sandbox: filesystem escape, path traversal, symlink escape, command injection, resource exhaustion and network egress denial.
- Supply chain: malicious package/action simulation, dependency drift, signature/provenance validation and license policy.
- Audit: tamper, truncation, replay, clock skew, missing events and unauthorized export.
- Resilience: provider outage, quota exhaustion, queue overload, worker crash, partial writes, restart and restore.
- Governance: emergency stop, security veto, owner approval and blocked-action evidence.
- Regression: preserve existing passing tests and add contract tests for every security-relevant integration.

Tests must run against isolated fixtures and synthetic credentials only. No production secret or live provider key is needed for the core security suite.

## 16. Security acceptance criteria

Release cannot pass until all are true:

1. Threat model covers every trust boundary and critical asset, with owners and mitigations assigned.
2. No unresolved critical security finding; high findings require documented remediation or explicit owner risk acceptance where lawful and safe.
3. Every route and tool has a tested authorization rule; no client/model-controlled privilege.
4. All high-risk actions use exact, expiring, one-time approvals and independent verification.
5. Secret canary tests demonstrate no persistence or egress leakage.
6. Data classification and provider eligibility are enforced before every outbound request.
7. External MCP is disabled unless separately approved and qualified.
8. Sandbox and network egress controls pass escape/SSRF tests.
9. Audit integrity and incident response are tested.
10. Backup restore and rollback are proven in isolation.
11. Security defaults remain safe under provider outage, quota exhaustion and malformed input.
12. Owner-facing controls clearly show what will happen, where data goes and how to stop/revoke it.
13. No paid service or card-dependent dependency is required for security acceptance.
14. All exceptions, blockers and unverified assumptions are visible in the release evidence pack.

## 17. Requirement and workstream traceability

This P8 specification constrains:
- P1 journeys J01, J08, J09, J10, J13, J14, J16, J17, J18 and J19.
- P2 OpenCode pairing, sessions, events, permissions, uploads and streaming compatibility.
- P3 model routing, context assembly, uncertainty and refusal.
- P4 agent identity, delegation, leases, fencing, bounded concurrency and independent verification.
- P5 memory provenance, secret exclusion, inspect/correct/export/delete and poisoning defense.
- P6 provider qualification, privacy tiers, credentials, quota ledger, routing and egress.
- P7 tool manifests, sandbox, plugin lifecycle, MCP governance, supply-chain and prompt-injection controls.
- P9 infrastructure, storage, backup, observability and incident operations.
- P10 security, privacy, resilience and regression evidence.
- P11 production readiness, rollback, owner approvals and post-release monitoring.

Detailed requirement IDs and test IDs must be linked in P12 traceability synthesis. Until that mapping is complete, this is an architecture specification, not proof that controls exist.

## 18. Explicit blockers and owner-only decisions

- Hosting-specific secret store, encryption and identity capabilities remain unverified until P9 hosting comparison.
- Exact retention periods, RPO/RTO and incident notification thresholds require workload, jurisdiction and hosting analysis.
- Provider privacy/terms and region eligibility must be requalified at onboarding; owner approval is required before account connection or live inference.
- Existing credential exposure scope is not independently established in this planning work; owner-controlled credential review/rotation may be required.
- Exact installed OpenCode app build and remote authentication/pairing contracts remain to be pinned in P2.
- External MCP execution, production changes, staging writes, secret changes, paid AI and deployment remain unauthorized.
- No penetration test against a live external target is authorized; testing must use owned isolated environments.

## 19. Decision status

**Proposed security posture:** Zero-trust between components; capability-based authorization; deny-by-default tool execution; data-minimized provider egress; exact owner approvals for high-risk actions; independent verification; tamper-evident audit; isolated recovery.

**Not yet final:** Hosting-specific implementation, crypto/key-management selection, retention schedules, numeric SLO/RPO/RTO, and final provider data-class eligibility. These depend on P9/P10 and owner review.

**No implementation performed:** This document changes planning documentation only. It does not inspect, read, create, rotate or modify credentials; alter databases/configuration; connect providers; execute MCP; write staging; merge PRs; or deploy.
