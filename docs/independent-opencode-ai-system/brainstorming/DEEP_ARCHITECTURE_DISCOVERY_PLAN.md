# Session 2 — Deep Architecture Discovery Plan

**Status:** PLANNED / NOT STARTED  
**Authority:** Exploratory plan only; owner approval required before implementation.  
**Parent document:** `ULTIMATE_VISION_AND_OWNER_ANSWERS.md`

## Purpose

Turn the owner's ambition—one personal ChatGPT-/Claude-like assistant experience through the existing OpenCode Android app, with a strict $0 mandatory-cost policy—into a technically honest, evidence-backed and complete architecture. The objective is not to maximize module count. It is to deliver the strongest reliable personal assistant experience that legitimate free models, tools, infrastructure and local execution can support, while remaining adaptable to future technology.

## Research workstreams

### W0 — Existing implementation and continuity inventory
- Re-verify repository branch, PR, commit, tests, evidence and documentation before making claims.
- Map all existing modules, APIs, migrations, adapters, tests, known blockers and stale docs.
- Preserve existing PR #7 and implementation branch; conduct redesign work on isolated documentation/design branches.
- Keep original Session 2 ID/history and live server state untouched until a separately approved recovery plan.
- Deliverable: current-state architecture map, implementation reuse/refactor/replace matrix, risk register.

### W1 — Product experience and OpenCode compatibility
- Inspect supported OpenCode client/server protocol, session APIs, streaming, tool calls, attachments, approvals, context limits and reconnect behavior.
- Define the target user journeys: quick chat, deep reasoning, coding, research, long-running task, memory recall, tool use, failure/quota handling and task resumption.
- Separate what the backend can provide from what the installed Android client actually renders or supports.
- Deliverable: product requirements, protocol compatibility matrix, user journey acceptance tests.

### W2 — Intelligence and reasoning architecture
- Compare single-model, model ensemble, routed specialist, debate/critic, planner-executor-verifier and hybrid designs.
- Evaluate accuracy, latency, quota consumption, context loss, correlated errors and recovery complexity.
- Design task classification, context construction, uncertainty handling, evidence retrieval, reasoning strategy selection and answer synthesis.
- Do not expose hidden chain-of-thought; provide concise explanations, evidence, decisions and user-facing summaries.
- Deliverable: reasoning architecture alternatives, capability contracts, evaluation plan.

### W3 — Dynamic workforce and distributed orchestration
- Define stable roles/capabilities separately from ephemeral agent instances.
- Explore 1,000+ logical specialists without assuming 1,000 concurrent model calls.
- Specify agent lifecycle, identity, budgets, queueing, leases, fencing, cancellation, timeouts, retries, handoff, supervision, conflict resolution and independent verification.
- Determine when agents improve outcomes and when a single worker is more efficient.
- Deliverable: workforce taxonomy, orchestration topology, concurrency/resource model, failure-state machine.

### W4 — Memory, knowledge and learning
- Separate conversation history, user preferences, episodic memory, semantic knowledge, procedural skills, task state and audit evidence.
- Define provenance, trust levels, freshness, contradiction handling, retention, user inspection/correction/export/deletion and backup expiry semantics.
- Compare SQLite/FTS, structured stores, graph approaches and optional embeddings under local resource and free-tier constraints.
- Define learning from feedback and verified outcomes without silently training on secrets or treating model-generated claims as facts.
- Deliverable: memory/knowledge data architecture, privacy lifecycle, retrieval benchmarks.

### W5 — Model/provider federation and zero-cost feasibility
- Build a living catalog of providers and open-weight/local models.
- For each candidate, verify official free-tier terms: card requirement, signup/sign-in path, quota, model access, concurrency, rate limits, data retention/training terms, geography, API compatibility, commercial/personal-use restrictions and change risk.
- Distinguish free inference API, free hosted demo, free local model weights, free compute and free developer credits; do not conflate them.
- Design capability manifests, adapter contracts, provider health, quota ledger, fair-use controls, task-aware routing, fallback and provider retirement.
- Ensure no account rotation, quota evasion, billing surprise or paid fallback.
- Deliverable: verified provider matrix, zero-cost dependency bill of materials, routing and degradation policy.

### W6 — Tools, skills, ecosystem and MCP
- Define capability discovery and tool registry with schemas, provenance, versions and trust levels.
- Evaluate projects by license, maintenance, security advisories, dependency health, data handling, compatibility, resource use and measurable value.
- Design sandboxing, least privilege, network egress restrictions, approvals, audit, timeouts, output validation and rollback.
- Keep external MCP execution disabled until explicitly approved.
- Deliverable: tool/skill lifecycle, MCP trust model, integration acceptance checklist.

### W7 — Autonomy and human governance
- Define autonomy tiers by action risk, reversibility, data sensitivity, external impact and cost.
- Establish which tasks can be planned, executed, retried or corrected automatically, and which require owner approval.
- Define human override, emergency stop, policy veto, two-person approval where justified, and auditable authorization.
- Separate recommendation from execution and execution from verified completion.
- Deliverable: autonomy matrix, approval matrix, threat scenarios and policy tests.

### W8 — Security, privacy and resilience
- Threat-model prompt injection, malicious tools, compromised providers, credential theft, data exfiltration, agent collusion, stale workers, replay, privilege escalation and destructive actions.
- Define secrets storage, classification, redaction, egress policy, session isolation, supply-chain security and audit integrity.
- Specify backups, restore drills, disaster recovery, provider outage behavior and graceful degradation.
- Deliverable: threat model, security architecture, recovery objectives, red-team test plan.

### W9 — Personal infrastructure and operations
- Compare local-first, cloud-first and hybrid/federated topologies under no-card/free-tier constraints.
- Verify persistence, sleep behavior, quotas, networking, WebSocket/SSE support, storage limits, backup export and provider portability.
- Distinguish logical availability from guaranteed 24/7 service; free tiers may sleep or suspend.
- Define monitoring that does not create mandatory paid dependencies.
- Deliverable: infrastructure alternatives, verified no-card options, operations runbook and failure budget.

### W10 — Benchmarks and evidence
- Define benchmark families: general conversation, instruction following, reasoning, math, coding, debugging, repository tasks, research, factuality, tool use, memory recall, long-horizon tasks, planning, reliability and security.
- Compare the complete system against individual eligible models and reference systems under fair, documented conditions.
- Use fixed and held-out tasks, blind evaluation where practical, repeated trials, confidence intervals, cost/latency accounting, failure analysis and regression suites.
- Distinguish deterministic control-plane tests from model intelligence scores.
- Paid reference benchmarks remain blocked unless the owner separately authorizes lawful funding; no fabricated or proxy superiority claims.
- Deliverable: benchmark specification, baseline plan, scorecards and claim policy.

### W11 — Architecture synthesis and implementation planning
- Compare at least three viable architecture options (lean, balanced, ambitious) against the owner's constraints.
- Produce a complete component map, trust boundaries, sequence/data-flow diagrams, state machines, contracts, schemas and dependency graph.
- Map each existing implementation module to retain/refactor/replace/defer/retire, with migration and compatibility risks.
- Define phases with acceptance criteria for frontend compatibility, backend, database, integrations, security, testing, operations and deployment.
- Deliverable: proposed architecture vNext, ADR set, complete roadmap and master acceptance checklist.

## Cross-cutting evaluation template

Every proposed feature or dependency must record:
1. User value and user journey.
2. Functional and non-functional requirements.
3. Alternatives considered and why selected/rejected.
4. Official source and date for external claims.
5. Free-tier/no-card feasibility and quota behavior.
6. Data sensitivity and privacy implications.
7. Security controls and threat scenarios.
8. Failure, retry, fallback and recovery behavior.
9. Resource, latency and concurrency requirements.
10. Test strategy and measurable acceptance criteria.
11. Dependencies and integration boundaries.
12. Status: proposed, researched, owner-confirmed, designed, implemented, tested, independently verified, released.
13. Owner decision required, if any.

## Required architecture artifacts

- Product Requirements Document (PRD).
- OpenCode client/server compatibility specification.
- Capability and quality taxonomy.
- Architecture decision records (ADRs).
- Context and memory data model.
- Provider catalog and free-tier verification register.
- Agent/workforce role and lifecycle catalog.
- Orchestration/task state machine and resource model.
- Tool/MCP permission and sandbox model.
- Threat model and data-flow/egress diagrams.
- Infrastructure and recovery design.
- Benchmark protocol and claim policy.
- Module/capability traceability matrix.
- Phase roadmap and release acceptance checklist.
- Owner decision register and unresolved-question log.

## Decision gates

| Gate | Required evidence | What it does not authorize |
|---|---|---|
| G0 — Vision confirmed | Owner confirms product intent and non-negotiables | No coding or runtime changes |
| G1 — Research complete | Source-backed provider, protocol, security and feasibility research | No provider sign-in or activation |
| G2 — Architecture options | At least three alternatives and trade-off analysis | No architecture selected automatically |
| G3 — Blueprint proposed | Complete diagrams, contracts, module map and roadmap | No implementation |
| G4 — Owner architecture approval | Explicit owner acceptance of blueprint and ADRs | No production changes, paid AI or external MCP |
| G5 — Implementation authorization | Explicit scope and target branch approval | No merge/deployment unless separately approved |
| G6 — Release approval | Verified tests, security, staging and release evidence | Production release still requires explicit approval |

## Current state

- Owner vision and 50 questionnaire responses captured in the parent document.
- Question 43 clarified: one human user (the owner); internal logical workforce may exceed 1,000, while concurrency is bounded.
- Brainstorming remains open; no final architecture selected.
- No coding, migrations, database/session repair, provider activation, external MCP execution, merge or deployment authorized by this plan.
