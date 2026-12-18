# Session 2 — Ultimate Vision and Architecture Discovery Baseline

**Status:** BRAINSTORMING / DISCOVERY — NOT AN APPROVED IMPLEMENTATION ARCHITECTURE  
**Owner intent captured:** 2026-12-19  
**Repository baseline:** `feat/independent-ai-system-v11` at `bc5c4ea444c5cdb4d847fd24d648134a754cb853`  
**Documentation branch:** `docs/session2-ultimate-vision-brainstorm`  
**Scope:** Session 2 only. This document must not change or direct Session 1 or Session 3.

> This document records the owner's stated vision and questionnaire answers. It deliberately does not authorize coding, migrations, session recovery, deployment, provider activation, or replacement of the existing implementation.

## 1. Executive vision

The desired product is a **personal, independent, ChatGPT-/Claude-like AI experience delivered through the existing OpenCode Android app**, with the majority of product differentiation and capability implemented in the backend. The owner likes the installed OpenCode Play Store application and does not require a separate native Android application or modification of the installed app.

The intended experience should feel like using a highly capable paid-plan AI assistant while the owner's actual mandatory spend remains **$0**. The system should use legitimate free plans/free-tier benefits available through ordinary sign-up/sign-in, accept provider-imposed quotas, rate limits, queueing, sleeps, model restrictions and availability windows, and never require a payment card, paid credits, subscription, billing commitment or trial that later charges.

This is not merely an AI-agent framework or a multi-agent organization. The AI organization/workforce is an internal means to deliver a cohesive personal assistant experience: conversational intelligence, reasoning, coding, research, memory, tools, task execution, continuity, personalization and dependable results.

### 1.1 Product-level north star

From the owner's perspective, the system should provide one coherent AI assistant experience with:

- Conversational interaction through OpenCode Android app, using its supported backend/server connection.
- Strong general-purpose reasoning, explanation, writing, coding, research, analysis and problem solving.
- Access to a broad and evolving catalog of models/providers through replaceable adapters.
- Task-aware routing, model collaboration, fallback and graceful degradation.
- Persistent, inspectable, correctable and user-governed memory and knowledge.
- Tool use, skills, research, software engineering and automation under explicit permissions.
- Internal specialist agents and dynamically assembled teams, without exposing organizational complexity unless useful.
- Long-running tasks, resumability, progress visibility, evidence and reliable completion.
- Continuous evaluation and controlled improvement.
- A backend architecture that can incorporate future models and technologies without rebuilding the product.

The ambition is to compete with leading current and future assistants on measured tasks. It is an aspiration, not a claim that architecture alone can make free models equal to or stronger than paid frontier models. Any superiority claim requires fair, reproducible, task-specific benchmarks.

### 1.2 What “paid-plan-like, free” means

The target is a rich user experience and robust system orchestration built around legitimate free access—not unauthorized access to paid entitlements.

**Allowed design direction:**
- Combine multiple providers' legitimately available free tiers.
- Use public/open-weight models where hosting and inference are genuinely free to the owner.
- Accept free-tier caps, cooldowns, daily/monthly quotas, concurrency limits, queueing, model changes and provider outages.
- Use local deterministic tools and local models when available and suitable.
- Route a task to the best eligible free capability and disclose when a capability is unavailable.
- Support user-approved account sign-in flows without collecting or exposing credentials unnecessarily.
- Keep optional future paid integrations architecturally possible but disabled unless separately authorized; they are not part of the zero-cost operating target.

**Not allowed / not assumed:**
- Bypassing quotas, rate limits, identity limits, access controls, terms or provider restrictions.
- Creating fake identities or cycling accounts to evade limits.
- Using paid endpoints, credits, trials with future charges, card-required verification or hidden billing.
- Claiming unlimited frontier-model inference when free provider quotas do not supply it.
- Sending secrets, private workspace data or confidential memory to untrusted providers.

**Zero-cost acceptance rule:** every mandatory runtime, storage, networking, inference, monitoring, backup and integration dependency must have a verified no-card/no-payment path for the intended use. If a free tier changes, expires, sleeps, caps usage or becomes card-dependent, the system must degrade safely, disable that dependency, or ask the owner—not silently incur cost.

## 2. User experience and product boundary

### 2.1 Frontend decision

- Primary client: the existing OpenCode Android app installed from the Play Store.
- No requirement to modify, patch, repackage or circumvent protections of the installed app.
- No native replacement app is required by the current vision.
- Primary product work is backend-side: server compatibility, model/provider federation, intelligence services, memory, orchestration, tools, security, reliability and operations.
- A separate optional web console may support administration/observability if it does not become a substitute for the conversational OpenCode experience.
- All client-facing capabilities must be checked against the actual OpenCode server protocol and client support; do not assume unsupported UI features can be added from the backend.

### 2.2 Personal-use deployment

Question 43 was unclear to the owner. The owner clarified that the intended user audience is **the owner alone**. Therefore:
- The product is personal-use, not a public multi-tenant SaaS or commercial service.
- Internal workload scale can still be ambitious: the owner wants an architecture capable of representing 1,000+ logical agents/specialists if useful.
- 1,000+ logical agents does not mean 1,000 simultaneous model calls or processes. Actual concurrency must be bounded by device/server capacity, free-tier provider limits, queue budgets, memory and cost policy.
- Multi-user identity, tenant isolation and public SaaS billing are not product requirements unless later requested; security boundaries for agents, tools, credentials and workspaces remain essential.

## 3. Captured questionnaire answers (owner selections)

The following is the faithful record of the owner's answers. “All” means all listed alternatives where technically meaningful; it does not mean mutually incompatible approaches must all run simultaneously. Architecture research must select appropriate combinations and document trade-offs.

| Q | Owner's answer | Interpretation / follow-up |
|---:|---|---|
| 1 | D and E | Combination of assistant, organization and intelligence platform; open to a broader vision. |
| 2 | E | Long-term objective across human-level, expert and selected superhuman domain performance, subject to evidence. |
| 3 | All listed | Support single, multi-engine, collaborative, hierarchical and dynamic reasoning patterns. |
| 4 | D | Broadly all accessible knowledge domains, with evidence and safety constraints. |
| 5 | E | Balance accuracy, reasoning, creativity and problem solving. |
| 6 | D | Adaptive workforce structure with permanent departments and dynamic specialists. |
| 7 | E; 1,000+ | No arbitrary small role ceiling; support 1,000+ logical agents where useful, with bounded execution concurrency. |
| 8 | E | Adaptive hierarchy that can reorganize. |
| 9 | D | Executive roles, dynamic appointment and independent oversight. |
| 10 | E | Sequential, parallel, collaborative, debate and verification patterns selected per task. |
| 11 | E | Multiple reasoning architectures, with implementation choices and safe user-facing explanations. |
| 12 | E | Decomposition, hierarchy, parallel work, recursive planning and verification. |
| 13 | D | Dynamic independent critics/adversarial reviewers. |
| 14 | E | Confidence, consensus and evidence-based selection; evidence must outrank popularity. |
| 15 | E | Uncertainty, limits, gaps, diagnosis and corrective planning. |
| 16 | All | Autonomy from approval-required to bounded high autonomy, selected by risk and policy. |
| 17 | E | Hybrid authority with explicit boundaries and human owner governance. |
| 18 | All | Single-step through recursive/adaptive planning as appropriate. |
| 19 | D | Distributed orchestrators with conflict resolution. |
| 20 | E | Retry, fallback, reassignment, diagnosis, repair and independent verification. |
| 21 | E | User knowledge, task outcomes, verified learning and ongoing research. |
| 22 | All | Persistent multi-layer memory including episodic, semantic, procedural and user-controlled retention. |
| 23 | E | Provenance, multi-source verification, critics, confidence and contradiction tracking. |
| 24 | E and all where possible | Self-improvement may propose, implement in isolation, test, benchmark, review and request approval before adoption. |
| 25 | E | Measure task success, benchmarks, version comparisons, independent evaluation and regressions. |
| 26 | All | Single and multiple models; collaboration and model-agnostic routing. |
| 27 | E | Route using quality, task fit, cost, latency, availability and other relevant constraints. |
| 28 | All | Retry, backup, failover and federation, within provider terms and limits. |
| 29 | D | Continuous discovery, compatibility assessment and controlled qualification of future models. |
| 30 | Strict zero cost | Free tiers acceptable only when ordinary sign-up/sign-in is sufficient; no card, paid credits, subscription, billing or chargeable trial. |
| 31 | All | Broad tool capabilities, limited by permissions, compatibility and security. |
| 32 | All | Discover, evaluate, recommend, sandbox, test and propose integrations. |
| 33 | All except A | Internal skills registry, marketplace, generation, evaluation and controlled distribution. |
| 34 | E | Full MCP lifecycle support with registry, permission, sandbox, inspection and audit. |
| 35 | E | Broad accessible external capabilities, subject to authorization and safe execution. |
| 36 | E | Authentication, RBAC, zero-trust and defense-in-depth. |
| 37 | All | Encryption, secrets manager, data classification, egress controls and layered protection. |
| 38 | All | Security specialists, department and independent security governance/veto. |
| 39 | E | Backup, isolation, rollback, fault tolerance, safety controls and disaster recovery. |
| 40 | All | Human approval, risk-based policies, bounded execution, audit and emergency shutdown. |
| 41 | All | Optimize intelligence, speed, accuracy and reliability as a balanced objective. |
| 42 | All | Configurable, replaceable, versioned and model-independent future compatibility. |
| 43 | Personal use only | Owner alone is the intended human user. 1,000+ refers to logical workforce scale, not public users. |
| 44 | All | Hybrid local/cloud and portable multi-provider deployment options. |
| 45 | All | Redundancy, standby, federation, adaptive failover and graceful degradation. |
| 46 | E | Compete across reasoning, collaboration, memory, autonomy and execution. |
| 47 | All | Public, coding, research, reasoning, math and real-world evaluations. |
| 48 | E | Complete personal AI ecosystem with extensible future capabilities. |
| 49 | All | Complete architecture planning, parallel subsystem design, research, implementation and continuous evaluation. |
| 50 | E | Complete, demonstrably capable, evolving system with no intentionally omitted planned capabilities. |

## 4. Architecture principles to investigate (not yet final decisions)

The following are candidate principles inferred from the owner's answers. They are **proposals for research**, not approved implementation contracts.

1. **One assistant experience, many internal engines:** the user interacts with one coherent assistant; internal agents, models and tools are orchestrated behind it.
2. **Model independence:** provider/model adapters are replaceable; no single model is the system's identity or sole source of intelligence.
3. **Capability-based routing:** route by task requirements, verified model capabilities, eligibility, quota, privacy classification, latency and availability.
4. **Deterministic governance around probabilistic workers:** authorization, state transitions, budgets, leases, evidence, verification and completion are controlled outside model-generated text.
5. **Dynamic workforce:** stable role definitions and governance, but task-specific teams and logical agent instances can be created and retired.
6. **Evidence-first quality:** model confidence, self-reported success and majority vote are not proof; use independent tests, sources and acceptance criteria.
7. **Memory with provenance and control:** separate user preferences, episodic history, semantic knowledge and procedures; provide inspect/correct/export/delete and retention controls.
8. **Controlled self-improvement:** experiments run in isolated branches/sandboxes; baseline comparisons and security review precede owner-approved adoption.
9. **Free-tier-aware operations:** quotas and provider terms are first-class scheduling constraints, not incidental API errors.
10. **Graceful degradation:** when free inference is unavailable, explain limits, queue tasks, use eligible alternatives or deterministic local tools; never silently bill.
11. **Security as an independent authority:** policy and security controls can block execution regardless of agent consensus.
12. **Future-proof through replaceability, not prediction:** stable contracts, adapters, capability manifests, conformance suites and migration paths rather than assumptions about future model internals.
13. **Personal deployment first:** optimize for one owner's safe, reliable experience; scale logical workload without pretending free infrastructure has unlimited compute.
14. **Open ecosystem with due diligence:** evaluate license, maintenance, security, privacy, provenance, compatibility, resource footprint, free-tier terms and measurable benefit before adoption.

## 5. Important feasibility boundaries

### 5.1 Free does not mean unlimited

The system can aggregate legitimate free benefits, but cannot guarantee continuous frontier-model inference or paid-plan-equivalent model access at all times. Providers can change free tiers, require cards, cap usage, suspend access or discontinue models. The architecture must make these constraints visible and recover gracefully.

### 5.2 Orchestration does not create model intelligence from nothing

Multi-agent debate and tool use can improve coverage, reliability and task completion, but can also increase latency, quota consumption and correlated errors. More agents are not automatically smarter. Agent count and collaboration depth must be justified by measured gains.

### 5.3 “Outperform Astra / future models” requires bounded claims

No single score proves universal superiority. Define task families, baselines, model versions, equal tool/time budgets, repeated trials, blind/held-out tests, confidence intervals, cost accounting and failure reporting. Compare the complete system and individual components separately. Paid reference-model testing remains unavailable unless separately authorized and legitimately funded; free public benchmarks and reproducible local tests can proceed.

### 5.4 Future-proofing is conditional

No architecture can guarantee it will outperform unknown future models. It can be designed to integrate them quickly, evaluate them safely, preserve user memory/workflows, and improve system-level performance without a full rewrite.

## 6. Candidate system domains for deep architecture research

This is a discovery taxonomy, not a final module list or a commitment that every domain requires a separate service.

1. Conversation gateway and OpenCode protocol compatibility.
2. Identity, owner settings and personal preferences.
3. Context assembly and conversation continuity.
4. Intent understanding and task classification.
5. Reasoning strategy selection and tool-augmented problem solving.
6. Planning, decomposition and acceptance-criteria generation.
7. Central assistant / executive intelligence.
8. Dynamic workforce registry and agent lifecycle.
9. Specialist skill and capability catalog.
10. Distributed orchestration and conflict resolution.
11. Durable task queue, leases, budgets and resumability.
12. Model/provider catalog and qualification.
13. Free-tier eligibility, quota and terms ledger.
14. Model router, collaboration and fallback.
15. Tool registry, adapters and permission brokerage.
16. MCP registry, sandbox and execution policy.
17. Research, retrieval and source verification.
18. Episodic, semantic, procedural and preference memory.
19. Knowledge ingestion, provenance and contradiction handling.
20. Evidence collection and independent verification.
21. Security, privacy, secrets and egress governance.
22. Approval policy, audit and emergency controls.
23. Continuous evaluation and benchmark laboratory.
24. Controlled self-improvement and release promotion.
25. Ecosystem discovery and supply-chain evaluation.
26. Local/cloud execution adapters and runtime federation.
27. Storage, backup, restore and disaster recovery.
28. Observability, health, alerts and cost/quota monitoring.
29. OpenCode-facing interaction and optional admin console.
30. Documentation, compatibility and migration governance.

## 7. Decisions explicitly not made

The owner has not yet approved:
- A final system name/branding beyond Independent OpenCode AI System.
- Final component boundaries, service topology or technology stack.
- Exact local-vs-cloud execution split.
- Which free providers qualify or their current no-card terms.
- Exact memory data model, retention periods or purge policy.
- Agent identity, count, concurrency and lifecycle limits.
- Exact autonomy tiers and approval matrix.
- Which operations may run unattended.
- MCP trust tiers and sandbox design.
- Benchmark suite, reference model versions and superiority thresholds.
- Native/web interface scope beyond retaining OpenCode as primary frontend.
- Whether to preserve, refactor, replace or retire existing modules.
- Whether to resume the original archived OpenCode session.
- Any database migration, code change, commit to the existing implementation branch, merge, deployment, paid activation or external execution.

Earlier architecture documents may describe a previously approved v1.1 design and current implementation. Treat those as **historical/current implementation baseline**, not as proof that this new ultimate vision has been fully explored or approved. Do not silently overwrite their history. A later architecture decision must explicitly supersede or retain each relevant ADR and module.

## 8. Governance and safety boundaries

- Session 2 only. Do not modify Session 1 or Session 3.
- Preserve original session ID, history, snapshot and existing implementation evidence.
- Do not resume/unarchive/repair the original session without a separately approved recovery plan.
- Do not modify live OpenCode server state, databases, configuration or credentials without explicit approval.
- Do not merge PR #7 or deploy production.
- Do not enable paid AI, billing, paid trials or paid fallback.
- Do not activate external MCP execution without explicit approval.
- No external provider receives SECRET or CONFIDENTIAL data unless a separately approved, verified policy explicitly permits it; default is fail-closed.
- Documentation on this branch is exploratory and must not be mistaken for production implementation or a final architecture approval.

## 9. Completion criteria for the brainstorming phase

The discovery phase is complete only when:
1. The owner confirms the product vision and constraints.
2. Ambiguous answers and trade-offs are resolved.
3. Existing v1.1 implementation is mapped against the new vision.
4. Architecture alternatives are researched and compared, including simpler and more ambitious options.
5. Free-tier provider and infrastructure assumptions are verified from current official terms.
6. A complete capability/module map and dependency graph are drafted.
7. Security, privacy, failure, recovery and cost models are reviewed.
8. Benchmark and acceptance methodology is defined.
9. A phased implementation and verification plan is prepared.
10. The owner explicitly approves the final blueprint.

**No implementation begins merely because this document exists.**

## 10. Immediate next discovery work

Proceed with architecture research and targeted follow-up questions in separate topic groups: (A) conversational product experience and OpenCode protocol; (B) intelligence and reasoning; (C) dynamic workforce and orchestration; (D) memory and learning; (E) model/provider/free-tier federation; (F) tools and MCP; (G) autonomy and governance; (H) security and recovery; (I) personal deployment and operations; (J) benchmarks and acceptance.

For each proposed capability, document: user value, prerequisites, alternatives, free-tier feasibility, privacy risk, security controls, failure modes, measurable acceptance criteria, and whether it is essential, optional, deferred or infeasible under the $0 policy.
