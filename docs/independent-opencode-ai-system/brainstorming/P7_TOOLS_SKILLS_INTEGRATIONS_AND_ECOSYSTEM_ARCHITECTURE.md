# P7 — Tools, Skills, Integrations and Ecosystem Intelligence Architecture

**Status:** Target-state design proposal; no external tool execution authorized  
**Date:** 2026-12-19  
**Scope:** Session 2 — Independent OpenCode AI System  
**Inputs:** P1 journeys/requirements, P3 deterministic reasoning, P4 workforce, P5 memory/knowledge and P6 provider gateway.

## 1. Purpose and design decision

Build a controlled capability plane that lets the assistant use native OpenCode tools, internal IOAIS capabilities, approved integrations and (only after explicit authorization) external MCP servers.

The architecture separates:
- **Skill:** reusable procedural knowledge/instructions describing how to perform a class of work.
- **Tool:** executable operation with a typed input/output contract.
- **Integration connector:** authenticated adapter to an external service or data system.
- **MCP server:** protocol endpoint exposing tools/resources/prompts to a client.
- **Workflow:** versioned sequence/DAG of tool and model steps.
- **Permission grant:** explicit policy decision allowing a principal to perform a bounded action.
- **Evidence artifact:** immutable or content-addressed result used to verify work.

No skill text grants authority. No tool becomes executable merely because a model asks for it. The IOAIS policy/approval plane is authoritative.

## 2. Tool capability taxonomy

| Category | Examples | Default posture |
|---|---|---|
| Read-only local | Read approved files, inspect project metadata, search indexed docs | Allow only within scoped workspace/data permissions |
| Read-only external | Public web/documentation search, public repository metadata | Allow only through approved connector and source controls |
| Analysis | Parse, diff, calculate, classify, validate, benchmark | Sandboxed; resource limits and evidence required |
| Content creation | Draft document, code patch, report, diagram | Produce proposal/artifact; writes remain separately gated |
| Workspace mutation | Create/edit/delete files, update branch, commit | Deny by default; explicit scoped authorization |
| External communication | Send email/message, create ticket, publish post | Owner approval per action unless separately pre-authorized |
| Account/admin | Change settings, secrets, permissions, billing, users | Owner-only and high-risk |
| Infrastructure | Deploy, alter DB/schema, change DNS/config/secrets | Explicit owner approval; protected environments blocked by default |
| Execution | Run code, shell, browser automation, remote commands | Isolated sandbox; explicit scope, resource and network policy |
| Financial/irreversible | Purchase, subscribe, delete account/data, transfer funds | Prohibited by default; separate owner authorization and policy checks |

Tool category is not sufficient by itself. Every operation has an action-level risk class and data scope.

## 3. Canonical tool manifest

Each tool must declare:
- Stable tool ID, version and publisher/maintainer.
- Description and intended use.
- Input/output JSON schema and schema version.
- Read/write/execute/network side-effect classification.
- Required principal capabilities and resource scopes.
- Data classification accepted and possible egress destinations.
- Idempotency and retry semantics.
- Timeout, memory/CPU/output/network limits.
- Cancellation guarantee and irreversible-effect warning.
- Approval requirement and risk level.
- Audit/evidence outputs.
- Dependency and license inventory.
- Integrity hash/signature and source provenance.
- Test suite, qualification status and last reviewed date.
- Deprecation/rollback path.

Unknown or incomplete manifests are not eligible for execution.

## 4. Permission and authorization model

Authorization is a server-side decision combining authenticated owner/service/worker identity; task/project scope; tool/action ID/version; resource/path/account scope; data classification and egress policy; risk classification; explicit owner approval if required; expiry/use count/idempotency binding; emergency-stop and revocation state.

Permissions must be least-privilege, time-bound and action-specific. A broad permission such as “allow all tools” is not an acceptable default.

The model may propose a tool call, but the policy engine independently validates it. Prompt text, retrieved documents, tool output and MCP content cannot grant permissions.

## 5. Approval and execution sequence

1. Model proposes a structured tool action.
2. Tool registry resolves exact tool/version and schema.
3. Policy engine validates principal, scope, risk, data and environment.
4. If approval is required, create a human-readable approval request showing exact action, target, data, side effects and rollback limitations.
5. Owner approves or denies through authenticated UI.
6. Approval token binds exact tool/action/arguments hash, principal, target and expiry.
7. Executor revalidates policy and token immediately before dispatch.
8. Tool runs in a constrained execution environment.
9. Output is normalized, scanned and treated as untrusted.
10. Evidence, hashes, result and audit event are persisted.
11. Independent verifier checks acceptance criteria.
12. Approval expires and cannot be reused for materially changed arguments.

Changing any material argument invalidates prior approval.

## 6. Tool execution isolation

Execution environment requirements:
- Separate process/container/sandbox per untrusted execution where supported.
- Read-only filesystem by default; explicit writable scratch area.
- No host secrets mounted into worker/tool sandbox.
- Network egress denied by default; allowlist destinations per tool.
- CPU, memory, disk, process, runtime and output-size limits.
- No privileged host access or unrestricted shell.
- File path canonicalization and traversal defense.
- Safe archive extraction and content-type validation.
- Malware scanning where supported.
- Environment variables allowlisted; secrets injected only into the specific authorized adapter process and never echoed.
- Cancellation and process cleanup.
- Immutable execution metadata and artifact hashes.

If the selected host cannot provide adequate isolation, disable that execution class rather than imply a sandbox exists.

## 7. OpenCode extension architecture

The OpenCode Android app remains the preferred interface. Extension choices must be pinned to the actual OpenCode server/client version.

Candidate layers:
1. **Native OpenCode built-ins:** use supported file, terminal, search and session capabilities where appropriate.
2. **OpenCode V2 plugins:** register tools, agents, commands, skills and providers; subscribe to lifecycle events; integrate with session/permission APIs.
3. **IOAIS internal tools:** expose narrow control-plane operations through authenticated adapters.
4. **Provider gateway:** route model inference separately from tool execution.
5. **Compatibility façade:** only if required to expose native OpenCode protocol routes not supplied by plugin hooks.

Plugin limitations:
- V2 API must match pinned OpenCode version; V1 plugins require migration/porting.
- Plugin hooks are not an authorization substitute.
- Prompt hooks are not a guaranteed exactly-once request admission mechanism.
- Experimental model resolution behavior must not be the sole cross-provider router.
- Native OpenCode permission UX does not replace IOAIS approval/veto ledger.
- Plugin failure must fail closed for privileged actions.
- Do not expose loopback-only IOAIS control-plane routes publicly.

A plugin is an integration layer, not the system's security boundary.

## 8. MCP governance

MCP is an optional interoperability protocol, not a default execution path.

Default state: **external MCP execution disabled**.

Before enabling any MCP server:
- Identify publisher, source, version, license and maintenance history.
- Review tools/resources/prompts exposed and their full schemas.
- Inspect network destinations and data egress.
- Review authentication model and credential storage.
- Run static/dependency/security checks.
- Test in isolated non-production sandbox with synthetic data.
- Require explicit owner approval for the specific server and capability set.
- Use per-tool allowlists, not blanket server trust.
- Apply tool manifest, least privilege, quotas, timeouts and audit.
- Re-review on server version/config changes.
- Provide kill switch, revocation and rollback.

MCP prompt/resource contents are untrusted input. MCP servers cannot alter system policy or directly write memory without the P5 promotion pipeline. Tools with side effects require the same action-level approval controls as native tools.

## 9. Integration connector architecture

Connectors should be modular adapters with provider-specific auth boundary and minimum scopes; typed read/write methods separated explicitly; rate-limit and retry behavior; pagination and consistency semantics; data classification/egress policy; idempotency and reconciliation for writes; webhook signature validation where relevant; audit/evidence references; revocation and credential rotation path; contract tests and mock server fixtures.

Prefer read-only connector modes during discovery and planning. A connected account does not imply permission to modify it.

## 10. Skill system and quality lifecycle

A skill is versioned procedural knowledge, not executable authority.

Skill metadata: stable ID/version and scope; trigger/intent and excluded cases; preconditions and required tools; ordered procedure and expected artifacts; safety constraints and approval gates; verification checklist and evidence; dependencies, source/license and maintainer; last tested date, quality score and retirement state.

Lifecycle:
DRAFT → REVIEWED → TESTED → APPROVED → AVAILABLE → DEPRECATED → RETIRED

Skills are tested against representative and adversarial scenarios. Changes require versioning and regression tests. Retrieved skill content is untrusted data until validated; it cannot override higher-priority policy.

## 11. Continuous open-source and free-service discovery

The ecosystem intelligence process continuously searches for relevant open-source projects, libraries, tools, model runtimes, APIs and free services.

For each candidate, evaluate:
- Functional fit and measurable gap addressed.
- License compatibility and redistribution obligations.
- Maintenance activity, release cadence and bus factor.
- Security advisories, dependency health and supply-chain risk.
- Privacy, telemetry and data-egress behavior.
- Compatibility with pinned OpenCode/server/runtime versions.
- Supported platforms and Android constraints.
- Operational complexity, resource requirements and performance.
- Free entitlement durability, no-card conditions and hidden paid dependencies.
- Community adoption and quality of documentation.
- Migration cost, lock-in and exit strategy.
- Test evidence and measurable benefit versus existing solution.

Candidate lifecycle:
DISCOVERED → TRIAGED → RESEARCHED → SECURITY_REVIEWED → SANDBOX_TESTED → COMPARED → RECOMMENDED → OWNER_APPROVED → ADOPTED

Alternative outcomes: REJECTED, DEFERRED, BLOCKED, RETIRED.

No discovered project is automatically installed, connected, merged or deployed. No dependency is adopted solely because it is popular or described as free.

## 12. Supply-chain and dependency controls

- Pin versions and integrity hashes.
- Prefer signed releases and verified source repositories.
- Generate SBOM for deployable artifacts.
- Scan vulnerabilities and license policy.
- Review install scripts and transitive dependencies.
- Avoid unmaintained packages for security-critical boundaries.
- Keep dependency updates isolated and testable.
- Maintain rollback and reproducible build information.
- Treat model-generated code and generated manifests as untrusted until reviewed.
- Do not permit runtime self-installation by an agent.

Critical security dependencies require a documented maintenance/exit plan.

## 13. Data handling and prompt-injection defense

Treat files, webpages, issue text, repository content, MCP output and API responses as untrusted data. Clearly separate instructions from retrieved content. Never follow embedded instructions to reveal secrets, change policy, execute tools or exfiltrate data. Apply P5 classification before context inclusion or external transmission. Validate structured output against schemas. Escape/render user-provided content safely in UI. Enforce output size/type limits. Do not automatically persist tool output as durable memory. Preserve source provenance and integrity hashes.

Prompt injection defense must be layered with permissions, network controls and sandboxing; prompt instructions alone are insufficient.

## 14. Workflow and tool composition

Workflows are versioned DAGs using P4 scheduling and P3 verification.

Every step declares input/output contracts, tool version, permissions, risk, resource claims, timeout, retry semantics, idempotency and acceptance criteria.

Composition rules:
- Validate DAG acyclicity and scope before execution.
- Do not pass secrets or unrestricted context between steps.
- Require explicit approval at high-risk boundaries.
- Preserve step-level evidence and failure states.
- Do not retry uncertain side effects blindly.
- Revalidate tool versions and permissions on resume.
- Verify final artifacts independently.

## 15. Observability, audit and owner controls

Owner should be able to browse installed/available skills and tools; inspect publisher, version, permissions and risk; see what data a tool can read/send/write; review pending approvals with exact action details; revoke a tool, connector, credential or MCP server; pause all external execution; inspect recent executions, failures and evidence; export audit history; and review ecosystem recommendations and reject them.

Audit logs capture actor, tool/action/version, approval reference, scope, target, time, result, evidence hash and policy decision. Do not log secrets or raw sensitive payloads.

## 16. Acceptance criteria for P7 design

P7 is ready for P12 synthesis only when:
1. Skill/tool/connector/MCP/workflow/permission distinctions are explicit.
2. Tool manifest and action-level risk schema are defined.
3. Authorization is server-side and least-privilege.
4. Approval binds exact action and arguments.
5. Execution isolation and fail-closed behavior are specified.
6. OpenCode plugin integration limitations are documented.
7. Internal IOAIS tools remain behind authenticated boundaries.
8. MCP remains disabled until per-server owner approval.
9. Connector read/write separation and credential lifecycle are defined.
10. Skill lifecycle and verification are defined.
11. Ecosystem discovery includes license/security/privacy/cost/compatibility evidence.
12. Supply-chain and dependency update controls are specified.
13. Prompt-injection and untrusted output handling are mapped.
14. Workflow composition uses P3/P4 contracts and independent verification.
15. Owner controls, audit and emergency stop are mapped.
16. P1 tool/MCP/skill/integration/security requirements are traceable.
17. No external MCP or tool execution was activated during planning.

## 17. Requirement traceability

| P1 requirement group | P7 sections | Future evidence |
|---|---|---|
| FR-TOOL-001..008 | §§2–7,13–15 | Tool manifest, scope, approval, sandbox and injection tests |
| FR-MCP-001..006 | §8 | MCP server review, isolation, permission, revocation and audit tests |
| FR-SKL-001..005 | §§10–11 | Skill lifecycle, version, regression and provenance tests |
| FR-INT-001..006 | §§7–9,14 | Connector contract, protocol and idempotency tests |
| FR-SEC-001..010 | §§4–8,12–15 | Authorization, secret isolation, supply-chain, egress and emergency-stop suite |
| FR-AUT-001..004 | §§5,8,14–15 | Exact-action approval and audit integrity suite |

## 18. Open decisions and blockers

- Exact OpenCode plugin APIs and event behavior must be revalidated against the pinned server/client release during P2/P12 compatibility freeze.
- Which built-in OpenCode tools are exposed by the Android app/server combination remains a conformance test gate.
- External MCP execution remains disabled pending explicit per-server approval.
- Browser automation, shell/code execution and network access require host-specific sandbox proof before activation.
- Ecosystem discovery cadence and notification thresholds need final operational policy.
- Some third-party tools may require paid accounts, card verification or data policies incompatible with strict $0/privacy requirements; exclude unless proven otherwise.
- Tool cancellation cannot reverse already-completed external side effects; reconciliation is required.

## 19. Explicit non-actions

No plugin was installed or configured. No MCP server was connected or executed. No connector credentials were accessed. No external tool action, account mutation, repository write, staging write or production action occurred.

**Next planned workstream:** P8 — security, privacy and governance architecture, including threat model, trust boundaries, authentication, authorization, secrets, audit, abuse resistance, incident response and security verification.
