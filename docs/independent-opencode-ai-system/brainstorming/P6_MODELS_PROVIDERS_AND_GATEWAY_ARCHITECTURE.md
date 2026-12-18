# P6 — Models, Providers and Gateway Target-State Architecture

**Status:** Architecture proposal; not provider onboarding or implementation authorization  
**Research snapshot:** 2026-12-19  
**Scope:** Session 2 — Independent OpenCode AI System  
**Constraints:** $0 mandatory spend; no card/billing/paid credits/trials; no provider connection or live inference during planning; privacy-first; OpenCode Android remains preferred client.

## 1. Executive design decision

Adopt a **provider-neutral model gateway** behind the deterministic IOAIS control plane, with native OpenCode provider compatibility at the client boundary.

The gateway owns capability-based model selection, provider/model eligibility, free-quota reservation/accounting, privacy/data-egress enforcement, request normalization, bounded retries, circuit breakers, fallback, streaming normalization, cancellation, privacy-safe telemetry, and the model/provider registry.

The gateway does not own owner approval authority, task completion acceptance, tool authorization, memory truth or policy. It never stores provider credentials in prompts or worker profiles and never bypasses provider limits or terms.

P3's deterministic control plane remains authoritative. Models are replaceable workers. OpenCode's native provider catalog/custom-provider support is useful at the client boundary, but its provider config alone is not the complete policy/quota/failover control plane.

## 2. Provider and model abstraction

Distinguish:
1. Provider: organization/service operating an inference endpoint.
2. Account/tenant: owner's legitimate account and its contractual/free entitlement.
3. Endpoint: API base URL and protocol.
4. Model: provider-specific model ID and version.
5. Capability profile: tested features and constraints (reasoning, tools, vision, audio, context, structured output, streaming).
6. Adapter: protocol translation and provider-specific behavior.
7. Route: policy-approved mapping from task requirements to an eligible model endpoint.
8. Quota bucket: provider/account/model-specific usage budget and reset window.
9. Qualification record: evidence for cost, terms, privacy, region, reliability and technical compatibility.
10. Runtime circuit: current health/availability state, distinct from long-term qualification.

Never treat a marketing model name as a stable identifier. Persist canonical provider ID, exact model ID, version/snapshot if supplied, capability evidence and last-checked date.

## 3. Canonical model capability registry

Each model record should include provider ID and exact model ID; display name and lifecycle status; modalities; context window and maximum output where documented; reasoning/effort support; tool/function calling and schema limitations; JSON/structured-output support; streaming protocol and cancellation behavior; prompt caching/batch support if available without paid activation; rate limits and reset rules; free/paid classification and card/billing requirements; region/age/account eligibility; data retention/training/review terms; safety constraints; measured latency/reliability/benchmarks; adapter version/conformance; and last verified timestamp.

Missing data is represented as **unknown**, never assumed supported.

## 4. Task capability requirements

P3 task classification emits a structured capability request: required modalities and formats; minimum context capacity; tool calling required/prohibited; structured output requirement; reasoning quality target; latency class; reliability requirement; data sensitivity and permitted region; max tokens/request budget/deadline; and whether a local-only route is required.

The router selects only candidates satisfying every hard constraint. Quality ranking is applied only after eligibility filtering.

## 5. Gateway request lifecycle

1. Receive task-scoped inference request from control plane.
2. Authenticate internal caller and validate task/worker scope.
3. Resolve capability requirements and data classification.
4. Apply provider allowlist, region, privacy tier, owner approvals and prohibited-data checks.
5. Select eligible models from registry.
6. Check qualification freshness.
7. Estimate token/compute use conservatively.
8. Reserve provider quota atomically.
9. Apply provider-specific adapter and context minimization.
10. Dispatch with bounded timeout and cancellation handle.
11. Normalize stream/chunks, usage, finish reason and provider errors.
12. Record privacy-safe usage metadata and settle quota reservation.
13. Return model output as untrusted content with provenance.
14. Let P3 verification and policy gates decide whether output can be used.

No platform-controlled task may bypass this gateway for direct model-to-provider requests.

## 6. Provider adapter contract

Every adapter implements a versioned contract:
- validateConfig: validates endpoint configuration without exposing credentials.
- probeCapabilities: read-only protocol/capability check where permitted.
- estimateUsage: conservative estimate, marked approximate.
- reserveQuota and settleQuota: integrate with authoritative quota ledger.
- invoke: non-streaming request.
- stream: normalized streaming events.
- cancel: best-effort cancellation with explicit guarantee level.
- normalizeError: stable error categories and retryability.
- normalizeUsage: canonical usage units while preserving safe raw source fields.
- healthCheck: safe, low-cost availability probe without prompt content.
- redactDiagnostics: ensure credentials and prompt content are not emitted to logs.

Adapter conformance suite covers schema compatibility, streaming, tool calls, structured output, usage accounting, errors, timeout, cancellation and secret redaction.

## 7. Canonical request and response envelopes

Request fields: request/task/node/worker IDs; idempotency key; capability requirements; model policy tier and allowed provider set; data classification and egress permissions; content references (never credential values); tool definitions only when task policy permits; sampling/effort/output limits; deadline, timeout, retry budget and cancellation token; quota reservation reference; trace/correlation ID.

Response fields: provider and exact model IDs; adapter/protocol versions; normalized content/events; tool-call proposals (not authorized execution); finish reason and normalized usage; safe provider request ID; latency/retry metadata; warnings, truncation and refusal indicators; evidence/provenance references; qualification snapshot ID. No API key, auth header or raw secret.

## 8. Routing policy

Two-stage decision:

**Stage A — hard eligibility**
- Zero-price entitlement currently active and no paid fallback.
- No card, billing, paid credits or paid trial requirement.
- Provider/model approved for task data classification.
- Region/age/account conditions satisfied.
- Required modalities and protocol supported.
- Quota available and safety reserve preserved.
- Qualification evidence current.
- No policy block, outage circuit or owner denial.

**Stage B — quality ranking**
- Task-specific benchmark score.
- Tool-call correctness and structured-output reliability.
- Context fit, latency and availability.
- Current quota headroom/reset time.
- Stability and deprecation risk.
- Privacy posture among already eligible candidates.

A free route is not automatically a good route. If no eligible candidate remains, return a transparent blocked/degraded result rather than silently selecting a paid model.

## 9. Fallback and retry semantics

- Retry transient network/5xx errors only within bounded attempt/deadline.
- Respect Retry-After and provider reset windows.
- Do not retry policy denial, unsupported modality, invalid request or owner denial.
- On 429/quota exhaustion, mark bucket exhausted and defer until verified reset/cooldown; another independently eligible provider may be used.
- Never switch to a paid model or endpoint.
- Never route sensitive data to a lower privacy tier because the preferred provider is unavailable.
- Do not retry ambiguous side-effecting tool actions through a model call.
- Preserve partial stream state and report interruption; avoid duplicate user-visible content on fallback.
- Apply circuit breakers and half-open probes.
- Prevent fallback loops and repeated provider selection.
- If all candidates fail, queue, use an approved local deterministic capability, or report unavailable.

No account rotation, key rotation, synthetic identities or other quota-circumvention patterns.

## 10. Quota and budget ledger

Track provider account RPM/RPD/TPM/TPD; model limits; organization/project limits; endpoint concurrency; daily/monthly free allocation; compute units such as Neurons; internal task/project budget; and safety reserve.

Each bucket stores source, observed value, unit, reset time/timezone, confidence, last checked time and expiry. Account dashboard values override generic public documentation.

Reserve before dispatch; settle using returned usage; reconcile discrepancies conservatively. Failed requests may consume quota depending on provider rules. Unknown usage is charged against a conservative estimated reserve.

A local quota ledger is advisory unless provider exposes authoritative usage. It must never claim more capacity than provider confirms.

## 11. Privacy tiers and egress control

| Tier | Data class | Allowed route |
|---|---|---|
| P0 | Public/non-sensitive | Any currently qualified provider permitted by owner policy |
| P1 | Low-sensitivity personal/project context | Only providers whose terms, retention and region have been reviewed and approved |
| P2 | Confidential/private project material | Local/self-hosted or explicitly owner-approved provider with suitable contractual/privacy terms |
| P3 | Secrets, credentials, highly sensitive personal data | Never sent to external inference; secret material excluded from model context |

Controls: classify before routing; minimize/redact context; never send credentials/auth headers/raw secret stores; keep P2/P3 blocked from unqualified free consumer services; disqualify providers whose data-use terms are unsuitable even if API is free; log decision/reason, not payload; recheck terms on provider changes.

## 12. Current candidate provider qualification snapshot

Initial research screen, not final approval or future availability promise. All candidates require owner/account-level verification before connection or use.

| Candidate | Current evidence | Preliminary status under strict $0/privacy policy | Key gate |
|---|---|---|---|
| GroqCloud Free | Official docs show Free Plan model-specific RPM/RPD/TPM/TPD; exact current limits are organization/account-specific. Developer upgrade requires payment method. | **Conditional candidate** for low-sensitivity data only after terms, regional eligibility and no-card onboarding verified. | Inspect exact account limits, free eligibility, data retention/training terms and supported models. |
| Google Gemini API Free | Free tier is model/project-specific; limits shown in AI Studio. Unpaid Services terms allow Google to use submitted prompts/responses to improve services and allow human review. Terms describe intended developer/professional use and region restrictions. | **Not approved for private/personal assistant context.** Possible only if terms explicitly fit actual use and data is public/non-sensitive; do not assume eligibility. | Confirm applicable terms, intended-use eligibility, card/billing requirement, region and account quota. |
| OpenRouter free models | Official free variants are $0, 20 RPM and 50 RPD unless credits have been purchased; 1,000 RPD threshold depends on buying credits and is excluded. Some catalog models are not :free and may have different requirements. | **Conditional low-sensitivity candidate**, restricted to explicit :free variants and 50/day; no paid fallback or credit purchase. | Verify model-specific upstream terms/privacy and ensure no paid fallback or balance-dependent route. |
| Cloudflare Workers AI Free | Official pricing says 10,000 Neurons/day on Workers Free; exceeding this requires Workers Paid. Some named models require paid plan/prepaid credits. | **Conditional candidate**, subject to account/card eligibility, model allowlist and strict daily cap. | Confirm separate Session 2 service availability without card; do not touch Session 1 Cloudflare resources. |
| Hugging Face Inference Providers | Prior research found no included recurring inference credit for free users; paid credits/PRO needed. | **Excluded under current evidence.** | Reopen only if official no-card recurring free entitlement changes. |
| Cerebras Inference | Prior research found starter credit is promotional, not standing recurring free entitlement. | **Excluded under current evidence.** | Reopen only with official recurring no-card free entitlement. |
| GitHub Models | Prior research recorded retirement on 2026-07-30. | **Excluded/retired per recorded evidence.** | No implementation dependency. |
| Local/self-hosted open-weight model | No provider API charge, but compute, power, memory, device and hosting are real constraints. | **Fallback architecture option, not qualified for production quality/capacity.** | Benchmark available hardware and hosting; do not assume Android can run frontier-scale models. |

### 12.1 Research source register

- OpenCode provider configuration/custom endpoints: https://opencode.ai/docs/providers
- OpenCode Console provider gateway overview: https://opencode.ai/docs/console/providers
- Groq official rate limits: https://console.groq.com/docs/rate-limits
- Groq official billing tiers: https://console.groq.com/docs/billing-faqs
- OpenRouter official free model catalog: https://openrouter.ai/collections/free-models/
- OpenRouter official pricing/limits: https://openrouter.ai/pricing
- OpenRouter official rate limits: https://openrouter.ai/docs/api-reference/limits
- Cloudflare Workers AI pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/
- Cloudflare model paid-plan restrictions: https://developers.cloudflare.com/changelog/post/2026-07-28-models-require-workers-paid/
- Google Gemini API pricing: https://ai.google.dev/gemini-api/docs/pricing
- Google Gemini API rate limits: https://ai.google.dev/gemini-api/docs/rate-limits
- Google Gemini API additional terms: https://ai.google.dev/gemini-api/terms

Research is dated 2026-12-19. Provider documentation and terms can change; revalidate immediately before owner-authorized onboarding.

## 13. Model selection profiles

Do not hard-code “best model” as permanent provider choice. Define task profiles: fast classification/routing; general conversation; deep reasoning/planning; coding/repository analysis; tool-use/structured actions; research synthesis; vision/document understanding; audio transcription/speech; independent verification/critic; embedding/reranking (optional).

Each profile has a capability contract, evaluation suite, latency budget, context needs, data tier and fallback chain. Exact model IDs are assigned only after provider qualification and benchmark evidence.

## 14. Multi-model collaboration and independence

- Use sequential specialist calls where tasks depend on prior results.
- Use parallel critics only when value exceeds quota and latency cost.
- Avoid identical prompts to many providers by default.
- Verifier independence requires a distinct evidence path or model/provider where feasible; provider difference alone does not guarantee independence.
- When only one free provider is available, use deterministic checks, tests and source evidence rather than pretending another model is independent.
- Preserve dissent and unresolved disagreement.
- Never ask a model to certify its own output as independently verified.

## 15. Streaming, tool calls and multimodal handling

Normalize SSE/provider streams into stable gateway events; maintain ordered chunks, request IDs and terminal finish reason; support cancellation where provider allows it and record best-effort vs guaranteed semantics. Tool calls returned by a model are proposals; IOAIS policy validates and authorizes execution separately. Adapter validates/normalizes provider-specific tool schemas. Reject unsupported modalities before dispatch. File/image/audio content follows P5 classification and retention rules. Avoid raw stream logging by default.

## 16. Credentials and account lifecycle

Credentials are owner-managed and stored only in an approved secret store. Never commit, log, print, echo, include in screenshots, or place credentials in docs, memory or model prompts.

Track provider account identity, key metadata, scope, created/rotated/expiry timestamps and owner without exposing key values. Use minimum scopes and separate credentials per environment when supported. Rotation/revocation is owner-gated with post-rotation validation. Missing/invalid credentials disable the provider; they do not trigger insecure fallback. No provider accounts are created or connected during planning.

## 17. Observability and audit

Record request/task IDs, provider/model ID, adapter version, eligibility/routing reason codes, quota reservation/settlement, remaining estimate, latency, retries, timeout, finish reason, normalized error, usage/reset window, circuit/fallback chain, qualification snapshot and policy version.

Do not record API keys/auth headers, raw prompts/responses by default, secrets/sensitive user content, or unredacted provider error bodies.

Owner dashboard shows provider status, free quota remaining/unknown, reset time, last qualification, data policy tier, failures and fallback availability.

## 18. Provider qualification and change management

Qualification checklist:
1. Legal terms, acceptable use and intended-use eligibility.
2. No-card signup and no billing activation.
3. Region and age requirements.
4. Free entitlement is recurring/standing, not promotional credit.
5. Exact model and quota conditions.
6. Data use, retention, human review and training policy.
7. Data residency and subprocessors.
8. API protocol, streaming, tools, structured output and multimodal support.
9. Reliability, latency and rate-limit behavior.
10. Security posture, incident history and credential handling.
11. Adapter conformance tests.
12. Task-specific benchmark score.
13. Exit strategy, export/deletion and provider revocation.
14. Owner approval before any live connection or inference.

Requalification triggers: terms/model/quota changes, region/account changes, new endpoint, security incident, repeated failures, unexplained data behavior, or material benchmark/latency change.

## 19. Acceptance criteria for P6 design

P6 is ready for P12 synthesis only when:
1. Provider/model/account/endpoint/capability/adapter distinctions are defined.
2. Canonical model registry schema is complete.
3. P3 capability requirements map to routing filters.
4. Gateway request/response and adapter contracts are specified.
5. Hard eligibility is separate from model ranking.
6. Fallback never routes to paid models or violates data tier.
7. Quota reservation, settlement, reset and conservative accounting are testable.
8. Provider terms and privacy tiers are mapped.
9. Candidate providers have dated evidence and clear qualification status.
10. Streaming, tool proposals, multimodal handling and cancellation are specified.
11. Credentials and provider lifecycle are owner-gated.
12. Observability excludes prompts/secrets by default.
13. Model selection profiles and independent verification strategy are defined.
14. Requalification and retirement processes are specified.
15. P1 model/provider/integration requirements are traceable.
16. No provider account was connected and no live inference performed.

## 20. Requirement traceability

| P1 requirement group | P6 sections | Future evidence |
|---|---|---|
| FR-MOD-001..006 | §§2–4,13 | Registry schema, capability conformance and task routing tests |
| FR-PRV-001..008 | §§5–12,16–18 | Adapter suite, free-only policy, quota, privacy and failover tests |
| FR-INT-001..005 | §§7,15,17 | Protocol/streaming/tool-call/error normalization tests |
| FR-SEC-004..008 | §§11,16–18 | Egress enforcement, secret redaction, credential and audit tests |
| FR-OPS-001..004 | §§9–10,17–18 | Outage, quota exhaustion, reset, circuit-breaker and recovery tests |

## 21. Open decisions and blockers

- Provider candidates are not approved; current terms and account-level no-card eligibility need owner-stage verification.
- Google unpaid API terms may be incompatible with private personal-assistant context and potentially the stated use case; do not route private data there.
- Groq account-specific free limits and privacy terms need direct verification.
- OpenRouter free tier's 50/day ceiling is the eligible baseline; higher threshold requires a prohibited credit purchase.
- Workers AI must be isolated from Session 1 resources and model allowlist must exclude paid-only models.
- Exact production routing/fallback order depends on actual qualification and benchmark evidence.
- No model superiority claim until P10 comparative testing; paid reference-model access remains prohibited without separate approval.

## 22. Explicit non-actions

No provider account was created or connected. No API key was requested, read, stored, changed or exposed. No live inference, paid usage, billing activation, Cloudflare resource modification, MCP execution, staging write or production action occurred.

**Next planned workstream:** P7 — tools, skills, integrations and ecosystem intelligence, including permission contracts, tool sandboxing, OpenCode extension points, MCP governance, continuous open-source discovery and safe update/retirement controls.
