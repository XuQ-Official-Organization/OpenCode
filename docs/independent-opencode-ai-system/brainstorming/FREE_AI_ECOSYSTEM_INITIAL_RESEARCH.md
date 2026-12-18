# Free AI Intelligence Ecosystem — Initial Research Register

**Research date:** 2026-12-19  
**Status:** INITIAL SCREENING — NOT PROVIDER QUALIFICATION  
**Policy:** $0 mandatory spend; no payment card; no prepaid credits; no paid trial; no billing activation; ordinary sign-up/sign-in only.  
**Scope:** Session 2 only.

## 1. Executive findings

The free inference landscape is fragmented and changeable. There is no evidence that a single free provider currently guarantees permanent, unlimited frontier-model API access. The viable design direction is a provider-neutral capability federation that uses only individually qualified free entitlements, tracks quotas and terms, fails closed before chargeable routes, queues or degrades safely, and never circumvents provider limits.

This may create a richer system experience than one provider alone, but does not guarantee paid-frontier-model quality or unlimited usage.

## 2. Strict qualification rules

A provider is QUALIFIED only after evidence confirms:
1. Ordinary sign-up/sign-in works.
2. No card, bank method, billing account, prepaid credits or chargeable trial is required.
3. A recurring or clearly defined free entitlement exists, not merely a one-time promotional credit.
4. API access and intended personal/agent usage are permitted by terms.
5. Quota, reset, concurrency, model availability and rate limits are documented.
6. Data retention, training use, region and privacy are understood.
7. No automatic paid overage can occur.
8. Safe quota-exhaustion and fail-closed tests can be performed.
9. The owner explicitly approves connecting/using the account.

Statuses: UNSCREENED, CANDIDATE, CONDITIONAL, EXCLUDED, QUALIFIED, SUSPENDED. Marketing copy or third-party summaries alone cannot qualify a provider.

## 3. Provider findings

### 3.1 GroqCloud — CANDIDATE

Official rate-limit documentation describes a Free Plan with model-specific limits for requests/minute, requests/day, tokens/minute and tokens/day. Exact limits vary by model and organization; the account console is authoritative. The documentation states that limits apply at organization level and exceeding them results in throttling/errors.

Official source: https://console.groq.com/docs/rate-limits

Research interpretation:
- Strong candidate for a replaceable OpenAI-compatible inference adapter.
- Verify signup/payment-card requirements, free-plan availability, actual account limits, model catalog, data policy and permitted personal use.
- Never upgrade to Developer or any paid tier.

Status: CANDIDATE — account-level no-card and policy verification pending.

### 3.2 Google Gemini API — CONDITIONAL

Google's official getting-started documentation explains API-key creation through AI Studio and that paid-tier upgrade requires Cloud Billing, a payment method and prepaid credits. A free tier exists for eligible accounts/projects, but eligibility can vary. Google's developer forum responses indicate some projects/accounts are not eligible for free tier and require billing.

Official sources:
- https://ai.google.dev/gemini-api/docs/get-started
- https://ai.google.dev/gemini-api/docs/pricing
- https://ai.google.dev/gemini-api/docs/rate-limits

Research interpretation:
- Free tier exists for eligible accounts/models, but is not universally available.
- Any setup screen requesting billing, card, prepaid credits or paid upgrade means immediate exclusion for this project.
- Verify current model-specific quotas and free-tier data-use terms.

Status: CONDITIONAL — account eligibility and no-card flow unverified.

### 3.3 OpenRouter free models — CONDITIONAL

Official documentation describes free model variants, a free platform tier and a baseline free-model limit of 20 requests/minute and 50 requests/day. The higher daily limit is tied to purchasing credits, prohibited by this project's policy. Free model availability and per-model/provider limits can vary.

Official sources:
- https://openrouter.ai/collections/free-models/
- https://openrouter.ai/pricing
- https://openrouter.ai/api_reference/limits

Research interpretation:
- May provide a convenient adapter to selected $0 model variants.
- Only the no-purchase baseline may be considered.
- Never purchase credits to raise limits.
- Exclude routes requiring a funded account or paid entitlement.
- Verify upstream provider data policies; router availability does not establish privacy suitability.

Status: CONDITIONAL — free-only account flow, exact models and data policy need verification.

### 3.4 Cloudflare Workers AI — CONDITIONAL / INFRASTRUCTURE COUPLED

Official pricing documentation reports a Workers Free allocation of 10,000 Neurons/day, with further usage requiring Workers Paid. Some models require paid billing or prepaid AI Gateway credits.

Official source: https://developers.cloudflare.com/workers-ai/platform/pricing/

Research interpretation:
- Potentially useful for bounded inference, embeddings or classification if account and model are eligible.
- No paid Workers plan or prepaid credits may be enabled.
- Verify whether the intended account can use the selected model without a payment method.
- Assess account/project constraints separately; do not modify Session 1 infrastructure.

Status: CONDITIONAL — account, model and no-card eligibility pending.

### 3.5 Hugging Face Inference Providers — EXCLUDED for required runtime under current evidence

Current official pricing says free users have no included monthly Inference Provider credits and can use inference by purchasing credits or upgrading. Older documentation snapshots have described small free credits, so the current canonical pricing page takes precedence.

Official sources:
- https://huggingface.co/docs/inference-providers/main/pricing
- https://huggingface.co/docs/inference-providers/en/pricing

Research interpretation:
- Model hosting/catalog and open-source discovery remain useful.
- Hosted Inference Providers should not be a required runtime dependency unless recurring no-card free entitlement is independently confirmed.
- Do not buy credits or upgrade.

Status: EXCLUDED as a required hosted inference service under current evidence; ecosystem/catalog remains useful.

### 3.6 Cerebras Inference — EXCLUDED under strict policy

Official product/pricing pages describe a $5 free credit to start, followed by self-serve pay-per-token usage. This is promotional credit, not evidence of recurring no-payment-method free inference.

Official sources:
- https://www.cerebras.ai/inference
- https://www.cerebras.ai/pricing

Status: EXCLUDED from mandatory $0 provider pool. Revisit only if official terms later establish a recurring no-card free entitlement.

### 3.7 GitHub Models — EXCLUDED (retired)

GitHub's official changelog and documentation state GitHub Models was fully retired on July 30, 2026, including playground, catalog and inference API.

Official sources:
- https://blog.github.com/changelog/2026-08-09-github-models-is-now-retired/
- https://docs.github.com/en/github-models

Status: EXCLUDED — service retired. Do not design against old SDK examples or historical free-tier claims.

## 4. Preliminary comparison

| Service | Status | Free access evidence | Main blocker |
|---|---|---|---|
| GroqCloud | CANDIDATE | Official model-specific Free Plan limits | Actual account no-card signup, terms, data policy and exact limits |
| Gemini API | CONDITIONAL | Free tier for eligible projects | Account/project eligibility; some accounts require billing |
| OpenRouter | CONDITIONAL | Free models and 50/day baseline | No credit purchases; selected models/upstreams and data policies |
| Cloudflare Workers AI | CONDITIONAL | 10,000 Neurons/day on Workers Free | Some models require paid billing; account no-card verification |
| Hugging Face hosted inference | EXCLUDED for required runtime | Current free users have no included credits | Purchased credits or paid plan |
| Cerebras Inference | EXCLUDED | $5 initial credit | Promotional credit, not recurring free entitlement |
| GitHub Models | EXCLUDED | Historical free tier only | Fully retired July 30, 2026 |

This table is a research status, not a declaration that any account is ready to connect. No credentials were requested, inspected or activated.

## 5. Architecture implications

### 5.1 Provider adapter contract

Each adapter should expose:
- Provider and non-secret account identifier.
- Model ID and immutable version metadata where available.
- Supported modalities and context/output limits.
- Streaming, tool-call and structured-output capabilities.
- Quota dimensions and reset windows.
- Free entitlement status and last verification time.
- Data classification, retention and training policy.
- Timeout, cancellation and retry semantics.
- Error taxonomy: quota, auth, policy, transient, unavailable, malformed.
- Health and circuit-breaker state.
- Estimated resource and latency usage.
- A hard billing_allowed=false guard.

Unknown price or entitlement means deny by default.

### 5.2 Quota ledger

Track per provider, account, model and quota window:
- Request count and input/output tokens where exposed.
- Daily/monthly allowance and reset timestamp.
- Concurrency, cooldown and throttling responses.
- Last observed remaining quota.
- Confidence and source of quota data.
- Safety reserve to avoid overshooting.
- Last successful non-billing verification.

Unknown or stale quota means conservative routing or stop. Never probe aggressively to discover limits.

### 5.3 Router policy

1. Enforce data classification and provider eligibility.
2. Enforce zero-cost entitlement and quota availability.
3. Match task capabilities and modalities.
4. Consider measured task-specific quality.
5. Consider latency, context, reliability and remaining quota.
6. Select bounded strategy: single model, fallback or small ensemble.
7. Verify output and record evidence.
8. Stop, queue or explain when no eligible route remains.

Parallel model calls consume more quota. Use only when expected quality gain justifies the cost in free quota.

### 5.4 User-visible degradation

When all eligible providers are exhausted:
- Explain that free inference quota is unavailable.
- Preserve task state and draft.
- Queue/resume only where safe.
- Use deterministic local tools where helpful.
- Never silently switch to paid billing or an unqualified endpoint.
- Never present deterministic local processing as equivalent to LLM inference.

## 6. Open questions for next research pass

1. Official no-card signup and API-key requirements for Groq, Gemini, OpenRouter and Cloudflare in the owner's country/account.
2. Current free model catalog and model-specific limits, with dated official source captures.
3. Data retention, model training use, abuse monitoring and regional processing.
4. Terms governing personal use, proxies and multi-agent calls.
5. Whether usage can be safely constrained to a non-billable state.
6. Whether each entitlement is recurring or promotional.
7. Local inference feasibility on actual server/device hardware; do not assume GPU availability.
8. Additional candidates from official documentation and maintained open-source projects.
9. Provider status-change detection and requalification cadence.

## 7. Sources and freshness

Research snapshot: 2026-12-19. Provider terms, free-tier limits and model availability are volatile. Re-check official sources before account setup, implementation and release. Third-party summaries are discovery leads only.

No provider account was connected or modified. No inference call was made. No paid service was activated.
