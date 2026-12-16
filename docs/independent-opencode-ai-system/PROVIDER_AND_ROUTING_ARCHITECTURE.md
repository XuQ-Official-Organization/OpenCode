# Provider and Routing Architecture (Modules 07–08, 18)

Provider-agnostic registry: identity, model/version/family, capabilities,
context limits, availability, quotas, latency, reliability, data policy,
independence domain, historical performance. Routing considers task type,
capability, quota, latency, reliability, context, data class, independence
requirement, rate limits, privacy terms — never names/marketing alone.

$0 rule (U5b): only eligible verified-free providers; exhaustion ⇒
BLOCKED/QUEUED (`NO_FREE_PROVIDER_AVAILABLE`/`QUOTA_EXHAUSTED`), never paid
fallback, never account multiplication. Verified ceilings at last check:
OpenRouter `:free` 50/day shared (1,000/day needs ~$10 purchase — rejected);
Groq ~100 RPD/model token-capped; Workers AI 10k Neurons/day; Zen/Kilo
catalog-$0 only (quotas UNVERIFIED, qualifier probes Phase 4).

Independence: domains by model/upstream/backend/family/gateway/hosted
evidence with confidence; UNKNOWN sticky, never auto-promoted; verdicts
snapshot domain-at-verification-time. Gemini unpaid use is
human-review/improvement per terms — U6-restricted accordingly.
