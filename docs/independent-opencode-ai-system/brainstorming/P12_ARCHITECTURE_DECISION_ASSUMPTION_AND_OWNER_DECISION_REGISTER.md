# P12 — Architecture Decision, Assumption and Owner Decision Register

**Status:** Consolidated planning register; provisional decisions are not implementation authorization.  
**Scope:** Session 2 — Independent OpenCode AI System.  
**Rule:** Evidence first, owner question second. The original 50-question questionnaire is a baseline only; discovery remains adaptive and unbounded by a fixed count.

## 1. Decision classes and authority

| Class | Meaning | Who/what can resolve it | Until resolved |
|---|---|---|---|
| Owner constraint | Explicit requirement or prohibition already given by owner | Owner only | Must be enforced |
| Evidence decision | Determined by official docs, exact version, source, test or measurement | Reproducible evidence + review | Mark unknown/blocked; do not guess |
| Architecture decision (ADR) | Selection among viable technical alternatives | Technical analysis and review; owner approval where material | Keep alternatives and trade-offs |
| Owner decision | Product, privacy, risk, retention, cost or irreversible behavior preference | Explicit owner choice | Safe restrictive default |
| Operational parameter | Numeric value derived from actual runtime and tests | Measurement and controlled tuning | Conservative cap; never claim capacity |
| External owner action | Account, credential, provider, device or production action only owner can perform | Owner, at a late gated phase | Defer; no simulated completion |

Decision statuses: proposed, evidence-pending, owner-pending, accepted-for-design, superseded, rejected, blocked. Accepted-for-design is not implementation approval.

## 2. Consolidated ADR register

The ADR IDs below extend the provisional ADR-001..010 in the architecture synthesis. ADR-001..010 remain the existing source of record; this table adds resolution detail and does not silently overwrite them.

| ADR | Topic | Current direction | Status | Evidence required / revisit trigger |
|---|---|---|---|---|
| ADR-001 | Primary client | Existing OpenCode Android app remains primary client | Owner-directed baseline | Exact package/build and native capability pin |
| ADR-002 | Policy and durable state authority | Deterministic IOAIS control plane owns identity, policy, approvals, task state and completion | Proposed | Threat model, route contract and invariant tests |
| ADR-003 | Model/provider gateway | Provider-neutral gateway with hard eligibility filters before ranking | Proposed | Adapter contract, privacy and quota conformance |
| ADR-004 | Workforce scale | 1,000+ logical profiles; bounded, measured runtime instances | Owner-directed target | Profile catalog test, actual resource/load measurements |
| ADR-005 | OpenCode integration | Hybrid plugin + narrow bridge is leading candidate; compare plugin-only and façade | Candidate | Exact pinned client/server contract and compatibility prototype after approval |
| ADR-006 | Hosting topology | Hybrid/federated topology is leading candidate, not selected | Candidate | No-card account/region, data consistency, endpoint, recovery and cost proof |
| ADR-007 | Memory search | FTS-first; embeddings optional and only if measurable benefit and safe cost/privacy | Proposed | Retrieval benchmark and storage/compute measurements |
| ADR-008 | MCP | External MCP execution disabled by default | Owner-directed constraint | Separate exact-scope owner approval and sandbox/egress proof |
| ADR-009 | Release artifact | Immutable build and evidence-bound promotion; deploy exact verified artifact | Proposed | CI/artifact attestation and release rehearsal |
| ADR-010 | Discovery process | Adaptive discovery; no fixed questionnaire ceiling | Owner-directed clarification | Add questions only when evidence identifies material unresolved decisions |
| ADR-011 | Durable execution authority | Relational durable state is authoritative; queues/caches/indexes are rebuildable projections where possible | Proposed | Transaction boundary, crash recovery and migration tests |
| ADR-012 | Session/task identity | OpenCode session/message IDs remain distinct from IOAIS task/run/attempt IDs; explicit mapping contract | Proposed | Exact native schema and duplicate/restart/fork tests |
| ADR-013 | Event delivery | SSE/event stream is notification/projection, not source of truth; snapshot resync repairs gaps | Proposed | Exact event semantics and reconnect/duplicate/gap tests |
| ADR-014 | Approval binding | Owner approvals bind exact action, normalized arguments, target, environment, data egress, expiry and policy version | Owner safety constraint + proposed schema | TOCTOU, replay, stale and argument-tampering tests |
| ADR-015 | Sensitive-data egress | Owner policy answered: tiered egress; D0/D1 to qualified free providers under policy/qualification; D2/D3 local by default with exact per-task provider/endpoint/payload approval; D4 never leaves | Accepted-for-design (owner policy) | Task-approval binding, egress negative tests and provider qualification; exact task approval flows remain implementation-tested |
| ADR-016 | Secrets | Secrets are references/injected material, never memory, logs, metrics, fixtures or model prompts | Owner security constraint | Secret scanning, runtime isolation and rotation tests |
| ADR-017 | Quota governance | Respect provider quotas; no account rotation, quota evasion, hidden spend or paid fallback | Owner cost constraint | Provider terms/usage audit; any terms change |
| ADR-018 | Provider fallback | Fallback only across currently eligible providers and only when privacy/capability/cost filters still pass | Proposed | Fault injection, quota races and privacy negative tests |
| ADR-019 | 1,000-agent representation | Profiles are definitions; workers are ephemeral and admission-controlled | Owner target + P4 design | Profile registry load test and bounded scheduler tests |
| ADR-020 | Concurrency | Initial concurrency remains conservative and is derived from measured bottleneck across host, DB, provider, tools and task budget | Proposed | Actual selected runtime and repeatable load tests |
| ADR-021 | Memory authority | Canonical memory records + provenance are authoritative; search indexes and summaries are derived | Proposed | Memory poisoning, correction and deletion tests |
| ADR-022 | Deletion and backup | Deletion ledger must be applied before restored backups become available; disclose immutable backup expiry | Proposed; owner policy pending | Restore/deletion drill and retention decisions |
| ADR-023 | PTY/terminal | Treat as a separate high-risk capability; disabled until scope, sandbox and owner approval | Blocked pending owner | Exact OpenCode support and process isolation proof |
| ADR-024 | Voice/audio/video | Preserve as capability requirements; no provider or external media processing activated by this design | Scope evidence pending | Exact Android support, data-flow and provider qualification |
| ADR-025 | Device scope | Owner answered: one owner, one primary Android device first; schema/contracts retain extension path for additional owner devices without cross-device sync in first release | Accepted-for-design (owner policy) | Device registration/revocation tests; multi-device expansion requires new decision |
| ADR-026 | Notifications | In-app status is baseline; external notification integrations are optional and off until privacy and channel decision | Proposed | Journey evidence and owner egress preference |
| ADR-027 | Data retention | Separate schedules per data domain; no indefinite retention by default | Owner decision pending | Use-case/legal/platform/storage analysis |
| ADR-028 | Data residency | Do not select hosting/provider regions until residency/jurisdiction requirements are known | Owner decision pending | Owner jurisdiction requirement and provider region evidence |
| ADR-029 | Encryption/key custody | Encrypt sensitive data and backups; select key custody only after topology and recovery analysis | Evidence/owner pending | No-card-compatible key lifecycle and restore test |
| ADR-030 | Open-source adoption | Continuous discovery; evaluate license, maintenance, security, privacy, compatibility, cost and measurable value before adoption | Owner-directed process | Per-dependency evidence dossier and approval |
| ADR-031 | Benchmark claims | Compare against plain OpenCode with held-out tasks, repeatable conditions and system/model attribution; no unsupported superiority claim | Proposed | Executed benchmark corpus and independent review |
| ADR-032 | Paid reference models | No paid reference-model inference under current $0 constraint | Owner cost constraint | Only changes with separate explicit approval |
| ADR-033 | Original Session 2 continuity | Preserve original session snapshot/history; no unsafe resume, overwrite or restoration | Owner safety constraint | Separate recovery plan and explicit approval |
| ADR-034 | Existing implementation adaptation | No adaptation until target blueprint is stable; later classify assets before changes | Owner-directed sequence | Read-only fresh audit after P12 blueprint exit |
| ADR-035 | Staging and production | Staging writes, production writes, settings/secrets, merge, deployment and external execution require separate explicit approval | Owner authorization constraint | Exact operation-specific approval and readiness dossier |
| ADR-036 | Competitive evidence and improvement | Compete on measured system-level outcomes with held-out corpus, system-vs-model attribution, statistical uncertainty, no universal superiority claims; continuous evidence-gated experiments only | Owner policy + P10 design | Versioned benchmark corpus, repeatable reports, review of claims |
| ADR-037 | Future-proofing | Freeze canonical contracts/adapters/capability registry and portable data so new models/providers can be qualified and integrated without product rewrite; unsupported capabilities fail closed explicitly | Owner policy + P11/P12 design | Adapter conformance suite, capability-gap tests, migration/portability rehearsal |
| ADR-038 | Availability policy | Best-effort availability with honest degradation, durable queue/resume, truthful status and no 24/7 guarantee or paid fallback; SLO/RPO/RTO published only after measurement | Accepted-for-design (owner policy) | Degraded-mode tests, measured recovery/availability report |
| ADR-039 | Frozen planning baseline | Approved planning baseline v1.0 freezes IDs, semantics, tests, policies and evidence gates; changes require recorded impact analysis and owner approval where material | Proposed pending owner approval | Baseline tag/commit, final consistency audit, owner approval record |

## 3. Assumption register

Assumptions are hypotheses for planning, not verified facts.

| ID | Assumption | Confidence | Validation method | Consequence if false | Safe treatment |
|---|---|---|---|---|---|
| A-001 | OpenCode Android app can connect to a compatible remote server using supported connection flow | Medium | Pin exact app/server build and test native client | May require bridge or supported alternative | No custom frontend assumption |
| A-002 | A plugin can expose useful native UX but cannot alone guarantee all required route/session semantics | Medium-high | Exact version API/source inspection | Integration topology changes | Hybrid remains candidate only |
| A-003 | At least one free/no-card inference path may qualify for some low-sensitivity tasks | Low-medium | Account/region/terms/limits verification | Lower capability or offline/queued mode | Never rely on a single provider |
| A-004 | Free inference availability is bursty and quotas may change | High | Provider terms and runtime observations | Queue/degraded behavior | Quota ledger and graceful degradation |
| A-005 | No single free provider will reliably meet all modalities and high-quality reasoning needs | Medium-high | Capability matrix and benchmark | Narrow supported capability set | Route by capability, not brand |
| A-006 | 1,000 logical profiles can be stored without 1,000 live runtimes | High | Catalog/load test | Registry optimization may be needed | Definitions only; instantiate on demand |
| A-007 | FTS can provide useful initial memory retrieval without vector infrastructure | Medium | Retrieval benchmark | Retrieval quality may be insufficient | Embeddings optional, not assumed |
| A-008 | Free hosting may sleep, throttle, cap storage or change eligibility | High | Official terms and owner-account validation | Availability/recovery constraints | Publish truthful degraded states |
| A-009 | OpenCode protocol compatibility must be pinned to exact versions | High | Official schema/source capture | Upgrade breakage | Versioned adapters and CI matrix |
| A-010 | Existing IOAIS assets may be reusable but may not meet final product contracts | High | Read-only adaptation audit after blueprint | Refactor/replace/new work may be required | No premature preservation or deletion decision |
| A-011 | Personal use means one human owner, not necessarily one device | High | Owner clarification if device sync affects design | Pairing and sync scope changes | Keep device count open |
| A-012 | $0 mandatory spend may constrain uptime, storage, modalities and concurrency | High | Candidate service and workload measurements | Some goals may be infeasible simultaneously | Report trade-offs, never introduce hidden spend |
| A-013 | External providers may process or retain prompts under terms that vary | High | Per-endpoint current terms and privacy review | Private tasks may be ineligible | Default-deny sensitive egress |
| A-014 | Backup restore may reintroduce deleted data unless deletion ledger is replayed | High | Isolated restore/deletion test | Privacy failure | Enforce deletion ledger before access |

## 4. Owner decision register — ask only when needed

| ID | Decision | Why owner input is material | Current safe default | When to ask |
|---|---|---|---|---|
| OD-001 | Exact data residency/jurisdiction requirements | Determines allowed host, provider and backup regions | No region selected | Before topology/provider selection |
| OD-002 | Whether D2 personal data may leave trusted boundary | Changes available models and privacy | **Answered 2026-12-19:** denied by default; allowed only for exact task/provider/endpoint/payload scope explicitly approved by owner per task | Implementation of per-task approval flow; no blanket egress |
| OD-003 | Whether D3 confidential data may leave trusted boundary | High leakage consequence | **Answered 2026-12-19:** denied by default; allowed only for exact task/provider/endpoint/payload scope explicitly approved by owner per task; private code remains D3 unless documented declassification; secrets never leave | Implementation of per-task approval flow; no blanket egress |
| OD-004 | Retention durations by data category | Privacy vs retrieval/recovery/storage | No indefinite retention; do not finalize durations yet | Before schema/release policy freeze |
| OD-005 | Device count and cross-device sync | Identity and pairing complexity | **Answered 2026-12-19:** one owner and one Android device first; retain extension path for additional devices later, no cross-device sync required in first release | Device registration/revocation; multi-device expansion gate |
| OD-006 | PTY/terminal execution required in full release? | Arbitrary command execution risk | Disabled | Before any PTY implementation |
| OD-007 | Voice/audio/video required for full release? | Modality providers and data lifecycle | Keep capability in scope inventory; gate activation | When exact Android support is known |
| OD-008 | External notifications allowed? | Third-party disclosure/account dependency | In-app only | If long-running task journey needs it |
| OD-009 | Emergency stop behavior for active tasks | Pause vs cancel vs terminate has data implications | Block new work; safely cancel/quarantine; preserve state | Before runbook acceptance |
| OD-010 | Private repository classification | Determines source-code egress | D3 by default | Before repository content reaches any external provider |
| OD-011 | Maximum attachment size and accepted types | Depends on client/runtime/provider capacity | Conservative measured limits | After runtime profile selection |
| OD-012 | Backup expiry vs immediate physical erasure expectation | Immutable backup limits | Immediate access revocation; disclose expiry | Before publishing retention promises |
| OD-013 | Acceptable task wait when all free providers are unavailable | UX and queue policy | Queue/pause with explicit degraded status; no paid fallback | Before UX freeze |
| OD-014 | Whether optional open-source dependencies/models with material license obligations are acceptable | Redistribution/use restrictions | Exclude unclear/high-obligation licenses pending review | Per candidate adoption |
| OD-015 | Acceptable service availability under free-tier sleep/quotas | Cannot promise 24/7 under uncertain free services | **Answered 2026-12-19:** best-effort with honest degradation, durable queue/resume, truthful status, no 24/7 guarantee and no paid fallback; measure and publish limits later | Topology measurement and degraded-mode verification |
| OD-016 | Key recovery responsibility and acceptable owner recovery steps | Data may be unrecoverable if keys are lost | No selected key custody until recovery plan proven | Before encrypted production data |
| OD-017 | Whether benchmark scope includes external paid competitors | Conflicts with $0 constraint | No paid reference inference | Only if owner explicitly changes cost rule |
| OD-018 | Whether the owner accepts a feature being implemented but disabled until external approval | Important for tools/MCP/provider features | Build safe disabled state where feasible | At feature-specific release review |
| OD-019 | Whether owner delegates technical/planning choices and wants minimal repetitive questions | Determines autonomy of planning decisions and batched owner gates | **Answered 2026-12-19:** owner delegated technical/planning choices ("ikaw na ang bahala"); ask only material owner-only/external decisions at designated gates and batch them | Record internal decisions as ADRs; do not treat delegation as implementation approval |
| OD-020 | Measurable competitiveness/future-proofing priority and claim policy | Defines product improvement direction and evidence standard | **Answered via delegation/policy 2026-12-19:** target measured competitiveness via benchmark-driven continuous improvement, model/provider-agnostic replaceable architecture, no unsupported superiority claims; paid reference benchmarking remains blocked | Corpus and benchmark reports at implementation verification |

## 5. Evidence register requirements

Every evidence decision must record:
- Evidence ID, question/claim, source URL or repository commit/blob, publication/retrieval date.
- Exact version, account/region/plan assumptions and observed conditions.
- Method, fixture, sample size and limitations.
- Result, confidence, reviewer and expiry/recheck trigger.
- Affected ADR, requirement, contract, test and release gate.
- Whether the evidence is authoritative, corroborative or merely anecdotal.

Screenshots containing credentials, pairing tokens, account IDs or personal information must not be committed. Redact and store only the minimum proof.

## 6. Decision governance and change control

1. Search existing docs and evidence before asking the owner.
2. A new issue becomes a decision only if it materially changes scope, security, privacy, cost, data lifecycle, compatibility, reliability or irreversible behavior.
3. Add a new question/ADR with reason, evidence, options, trade-offs, recommended safe default, timing and affected requirements.
4. Record owner answers exactly and distinguish explicit approval from general encouragement.
5. A decision is not approval to perform a separate gated action.
6. Revisit ADRs when version, terms, quota, security posture, resource profile, tests or owner constraints change.
7. Superseded decisions remain traceable; do not erase history.
8. Never mark a decision resolved solely because a document contains a proposed answer.

## 7. Exit criteria

- [x] ADR-001..039 reconciled with P0–P12 and current source docs (planning level).
- [ ] Assumptions A-001..A-014 validated, rejected or retained with explicit blocker.
- [~] Owner decisions resolved where phase requires: OD-002, OD-003, OD-005, OD-015, OD-019, OD-020 answered; deferred owner/external decisions remain explicitly open.
- [x] Each accepted decision links to requirement, contract, test/evidence and release gate.
- [x] No contradiction with zero mandatory spend, Android-first, personal single-owner use, 1,000+ logical profiles, no premature coding, no unsafe original-session recovery and separate approval gates.
- [x] New discoveries can be added without a fixed questionnaire limit.

**Current exit status:** PLANNING-COMPLETE PENDING OWNER APPROVAL. Authoritative policy record: `P12_OWNER_POLICY_CLARIFICATIONS_AND_FROZEN_BASELINE.md`. Remaining owner/evidence decisions (retention, residency, key custody, PTY, voice/media, notifications, attachments, backup expiry, device expansion) are explicitly deferred to their gates; none blocks blueprint closure because their safe defaults are frozen and tests are defined.

## 8. Explicit non-actions

No code, tests, migrations, database, original session, app, server, provider, credential, MCP, staging or production resource was changed. No external account was connected, no live inference, PR merge or deployment occurred.
