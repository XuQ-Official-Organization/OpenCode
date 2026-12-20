# Research Archive: The Edge-Native Adaptive Test-Time Compute Mesh (ATCM-0)

> **Provenance:** Owner-provided research (pasted 2026-12-20), archived verbatim
> in Session 2. The leaderboard/pricing/quotas cited below reflect the source's
> references as of late 2026; **Session 2 has not independently verified them**
> (verification would require live web access + owner-approved budget — see
> FEATURE_ROADMAP blocked list). The final section maps ATCM-0 onto the
> verified Session 2 v1/v1.2 implementation and separates what is local from
> what is owner-gated.

---

A recommended blueprint for building a zero-cost, serverless AI stack capable of
challenging top flagship systems in late 2026 is the **Edge-Native Adaptive
Test-Time Compute Mesh (ATCM-0)**: a Cloudflare-anchored orchestration plane
(Workers, AI Gateway, SQLite-backed Durable Objects, Queues, D1, R2, and
Vectorize) paired with a multi-provider permanent free LLM pool (Google AI
Studio, Groq, OpenRouter :free, Cloudflare Workers AI, and Z.ai), long-term
serverless state (Qdrant Cloud, Neon Postgres, and Upstash Redis),
recurring-credit executable verification (Modal Starter's $30/month free
compute credit), and Langfuse observability. Rather than competing head-to-head
on raw parameter count, ATCM-0 combines difficulty-aware routing,
heterogeneous Mixture-of-Agents (MoA) drafting, list-wise verification,
sandboxed execution, and persistent programmatic memory to convert
inference-time orchestration into higher accuracy per dollar.

A **candid boundary condition** must lead any serious assessment: no $0/month
serverless stack universally surpasses the Top 10 frontier models across all
tasks, latencies, and request volumes. On late-2026 Artificial Analysis
Intelligence Index rankings, closed frontier leaders score 47–62 (led by Claude
Fable 5.2 Max at 62 and GPT-6.3 Astra Max at 61), whereas top open-weight
models generally trail at roughly 32–46 depending on the index snapshot.
However, empirical scaling research shows that ATCM-0 can narrow that gap—and
in verifiable domains match or surpass single-shot flagship baselines—on
bounded-throughput tasks such as software engineering, mathematics, data
pipelines, structured reasoning, and tool-grounded workflows where smaller base
models already have a non-trivial pass rate. Because permanent free APIs enforce
strict daily token and request caps, the architecture trades raw concurrency
(roughly 80–250 deep multi-agent tasks/day on strict no-card quotas, based on
token-budget math detailed below) and higher end-to-end latency for $0
recurring cost and modular upgradeability.

## The Late-2026 Frontier Baseline to Beat

To engineer an architecture capable of challenging top flagship systems, the
target bar must be anchored to late-2026 independent leaderboards rather than
older benchmarks such as MMLU or HumanEval, which community evaluators now
treat as largely saturated. As of late 2026, the Top 10 models on the
Artificial Analysis Intelligence Index are dominated by Anthropic, OpenAI, and
Google, characterized by 1M-token context windows, multi-dollar task costs, and
reasoning latencies ranging from 11.2 to 51.3 minutes per benchmark task.

| Rank | Model | AA Intelligence Index | Cost / Task (USD) | Time / Task (min) | TTFT (s) | Context Window |
|---|---|---|---|---|---|---|
| 1 | Claude Fable 5.2 Max | 62 | $32.63 | 51.3 | 262.90 | 1M |
| 2 | GPT-6.3 Astra Max | 61 | $8.06 | 16.2 | 150.70 | 1M |
| 3 | Gemini 4 Neon Xhigh | 59 | $7.52 | 20.9 | 54.72 | 1M |
| 4 | Claude Opus 5.5 Max | 55 | $12.22 | 28.9 | 369.65 | 1M |
| 5 | Gemini 4 Carbon High | 55 | $8.80 | 25.7 | 63.79 | 1M |
| 6 | Gemini Helium Xhigh | 55 | $3.80 | 11.2 | 26.20 | 1M |
| 7 | GPT-6.2 Sol Max | 54 | $1.14 | 11.7 | 107.85 | 1M |
| 8 | Claude Sonnet 5.5 Max | 52 | $12.25 | 39.0 | 263.14 | 1M |
| 9 | Gemini 4 Hydrogen Xhigh | 50 | $3.61 | 14.2 | 36.90 | 1M |
| 10 | GPT-6.1 Terra Max | 47 | $1.08 | 21.1 | 247.25 | 1M |

Source: Artificial Analysis Intelligence Index leaderboard (late 2026); Claude
rows denote the leaderboard's Default Fallback entries. Arena.ai's December
2026 Agent Arena Index mirrors this hierarchy, placing Claude Fable 5.2 (Max)
at 1,448, GPT-6.3 Astra (Max) at 1,396, and Claude Opus 5.5 (Max) at 1,378.

This baseline exposes a clear strategic opening. First, the frontier gap is no
longer insurmountable on reasoning tasks backed by verification: on the ARC
Prize 2026 private evaluation dataset for ARC-AGI-2, open-source agentic systems
achieved 91.25% (Yi-Chia Chen @ Fields Model) and 90.00% (Tufa Labs),
approaching GPT-6.3 Astra (Max)'s 95.8% score on the separate Semi-Private
evaluation captured December 19, 2026 (note that competition private splits and
semi-private leaderboard runs are distinct test conditions). Second, flagship
"max reasoning" configurations burn 11.2–51.3 minutes and $1.08–$32.63 per
complex benchmark task. An orchestrator that spends tens of seconds running
parallel open-weight drafts through deterministic code execution is
substantially cheaper—and often far faster—than max-effort frontier reasoning.

## Why Architecture Can Narrow Raw Parameter Scale

Three peer-reviewed and competition-validated mechanisms explain how ATCM-0
closes part of the Intelligence Index gap between free-tier models and Top 10
flagships.

**Adaptive Test-Time Compute (TTS).** In their ICLR 2025 oral paper, Snell et
al. showed that allocating compute dynamically at inference time—pairing
sequential self-refinement on easier problems with verifier-guided parallel
search on harder problems—can outperform a 14× larger model under FLOPs-matched
evaluation on MATH. A third-party repository summary of the paper describes
these adaptive strategies as yielding up to roughly 4× higher compute efficiency
over static Best-of-N baselines. Crucially, the authors note that this
substitution holds only where the base model already exhibits a non-trivial
success rate on the target task; pure guesswork amplified by search fails.

**Heterogeneous Multi-LLM Collaboration (MoA).** Together AI's Mixture-of-Agents
documentation reports that layering open-source models to propose, critique, and
aggregate responses reached 65.1% on AlpacaEval 2.0, surpassing GPT-4 Omni's
57.5% using open-source models alone. Subsequent research on compute-optimal
multi-LLM collaboration graphs finds that combining heterogeneous model families
outperforms repeatedly sampling a single LLM because distinct architectures
bring complementary strengths across tasks. For verification, an agentic
ablation study (arXiv 2506.12928) found that list-wise verification—evaluating
candidate outputs side by side—consistently outperformed scalar scoring across
tested search methods (58.79 vs. 56.36 on BoN-wise, 56.97 vs. 53.94 on Beam
Search, and 55.76 vs. 50.91 on Tree Search).

**Verifiable Execution and Programmatic Memory.** A central takeaway of ARC
Prize 2026 was shifting from pure token prediction to executable synthesis and
explicit structured memory. The first-place Paper Award winner, PRO-LONG, added
18 percentage points on average across 25 public ARC-AGI-3 games by maintaining
programmatic memory across long horizons. Similarly, OPINE-World and the winning
ARC-AGI-2/3 systems combined symbolic world modeling with iterative code
verification. Wrapping free-tier LLMs inside a real Python/shell sandbox
replaces fuzzy model confidence with deterministic binary checks (passing tests
versus failing tests).

## Complete Zero-Cost Serverless Stack (Verified Late 2026)

Every core infrastructure component below offers a permanent $0/month tier
requiring no credit card where explicitly verified in late-2026 pricing docs,
alongside Modal Starter's recurring $30/month free compute credit (note that
Modal's payment-method requirement for Starter is not stated in the referenced
pricing summaries) and Upstash Redis (free-tier limits verified, though card
requirements are not stated in its pricing snippet). Defunct free tiers and
one-time sign-up trials are excluded from the critical path.

| Layer | Primary Component | Key Free-Tier Quotas (Late 2026) | Binding Constraint & Mitigation |
|---|---|---|---|
| Edge Orchestrator | Cloudflare Workers + AI Gateway | 100K req/day; 10 ms CPU/req; 50 subrequests; free Gateway core | 10 ms CPU cap; offload loops to Queues & Durable Objects |
| Workflow State | Cloudflare Durable Objects (SQLite) | 100K req/day; 13K GB-s/day; 5M reads, 100K writes/day; 5 GB | Resets 00:00 UTC; SQLite backend only on Free plan |
| Async Fan-Out | Cloudflare Queues | 10K ops/day; 24-hour message retention | Batch parallel proposal jobs to stay under op limits |
| Hot Cache / Metadata | Cloudflare KV & D1 | KV: 100K reads, 1K writes/day, 1 GB; D1: 5M reads, 100K writes/day, 5 GB | Avoid session state in KV (1K writes/day cap); use D1 or DO |
| Artifact Storage | Cloudflare R2 | 10 GB/mo; 1M Class A, 10M Class B ops; $0 egress (per third-party reference) | Ideal for storing verified code artifacts and prompt traces |
| Vector & Programmatic Memory | Qdrant Cloud + Vectorize | Qdrant: 1 GB RAM, 0.5 vCPU, 4 GB disk; Vectorize: 30M queried dims/mo | Reactivate Qdrant within 3 weeks if idle-suspended |
| Relational History | Neon Serverless Postgres | 100 projects; 1 GB/proj (20 GB total); 100 CU-hrs/proj/mo; 10 branches | 5-min scale-to-zero cold start; never pauses for inactivity |
| Rate Governor | Upstash Redis | 500K commands/mo; 250–256 MB storage; 10 GB monthly bandwidth | Use strictly for sliding-window API token buckets & hot dedup |
| Executable Verifier | Modal Starter | $30/mo free credits; 100 containers; 10 concurrent GPUs; 1 TiB egress | Keep-alive bills 60s default; egress billed above 1 TiB |
| Web Grounding | Tavily + Jina Reader | Tavily: 1,000 searches/mo (no card); Jina: keyless URL-to-Markdown | Cascade Jina for fetches; reserve Tavily for RAG-native search |
| Observability & Evals | Langfuse Cloud Free | 50K observations/mo; no credit card | Sample routine fast-path calls; trace 100% of deep-path loops |

**Why Neon over Supabase for $0 Serverless Agents.** Supabase Free provides
mature integrated authentication and realtime subscriptions, yet it limits
accounts to 2 active projects (500 MB database each) and pauses inactive
projects after 1 week, requiring manual reactivation in the dashboard. Neon
Free provides 1 GB per project across up to 100 projects (20 GB across the
account), includes 10 copy-on-write branches per project for isolated agent
experiments, and automatically wakes up from 5-minute scale-to-zero sleep
without manual intervention.

## The Multi-Provider Free Inference Pool

During 2026, several previously popular free APIs—including DeepSeek, xAI/Grok,
DeepInfra, Inference.net, and Venice.ai—ended their free tiers, and Cloudflare
Workers AI deprecated six older models on November 20, 2026. Likewise, Cerebras
moved to a card-required one-time $5 trial credit expiring after 30 days, and
Mistral's free mode excludes API usage (returning HTTP 402 until you pay).
Relying on any single free endpoint therefore guarantees brittle uptime.
ATCM-0 instead abstracts five active, no-card permanent pools behind Cloudflare
AI Gateway:

| Provider | Active Free Models (Late 2026) | Rate / Token Limits | Context | Trains on Free Tier? |
|---|---|---|---|---|
| Google AI Studio | Gemini 4 Hydrogen, 3.8 Flash, 3.6 Flash, 3.5 Flash-Lite, Gemma 4 | Per-project (console-only); resets midnight PT | Up to 1M | Yes (outside EEA/CH/UK) |
| Groq | openai/gpt-oss-120b, openai/gpt-oss-20b, qwen/qwen3.8-27b | 30 RPM; 1,000 RPD; 8K TPM; 200K TPD (~500 tok/s vendor-reported) | 131K | No |
| OpenRouter (:free) | 20–25+ rotating models (e.g., gemma-4-31b-it:free, nemotron-3-ultra-550b-a55b:free) | 20 RPM; 50 RPD (1,000 RPD after $10 credit purchase) | Up to 1M | Varies by model |
| Cloudflare Workers AI | @cf/openai/gpt-oss-120b, @cf/meta/llama-3.3-70b-instruct-fp8-fast, embeddings | 300 RPM; 10,000 Neurons/day hard stop | 24K–128K | No |
| Z.ai (Zhipu) | glm-4.7-flash, glm-4.5-flash | Console-only concurrency and rate limits | 128K–200K | No |

Optional non-production supplements include Cohere trial keys (1,000 calls/month,
evaluation only), SambaNova Free (20 RPD, 200K TPD on gpt-oss-120b and Llama
3.3 70B), and NVIDIA NIM prototype endpoints (including NV-EmbedQA embeddings
and Llama 3.1 70B, though NVIDIA API Trial ToS permits training on trial
inputs). Note that exact per-project quotas for Google AI Studio, Z.ai, and
NVIDIA NIM are exposed only inside their respective consoles rather than
published globally.

## Five-Stage Execution Pipeline

Every inbound request passes through a stateless Cloudflare Worker entry point
into a stateful SQLite-backed Durable Object coordinator executing five
sequential stages:

1. **Stage 0 — Dynamic Registry and Privacy/Budget Governor:** The Worker
   checks Upstash Redis for remaining sliding-window RPD, TPM, and TPD capacity
   across each provider and reads the KV model registry for active endpoints.
   Any request flagged as sensitive or containing PII is locked to zero-training
   providers (Groq, Cloudflare Workers AI, Z.ai) and excluded from Google AI
   Studio and NVIDIA NIM.
2. **Stage 1 — Semantic Cache and RouteLLM Difficulty Triage:** A Cloudflare
   Workers AI embedding queries Qdrant Cloud (or Vectorize) for near-identical
   previously solved tasks. Cache misses are scored by a lightweight classifier
   modeled on LMSYS RouteLLM, which LMSYS reported cuts heavy-model costs by
   over 85% on MT Bench, 45% on MMLU, and 35% on GSM8K while retaining roughly
   90% of GPT-4o quality. Simple queries take the Fast Path (single-shot Groq
   or Gemini Flash-Lite) and return immediately; hard analytical, coding, or
   multi-step queries enter the Deep Compute Path.
3. **Stage 2 — Heterogeneous Parallel Proposal (MoA Fan-Out):** Using Cloudflare
   Queues to stay within the Worker's 10 ms CPU ceiling, the Durable Object
   dispatches the prompt simultaneously to 3–4 architecturally distinct free
   endpoints—typically Gemini 3.8 Flash (or Hydrogen) for long-context
   synthesis, Groq gpt-oss-120b for low-latency drafting (~500 tokens/s
   vendor-reported), OpenRouter's nemotron-3-ultra-550b-a55b:free (or
   gemma-4-31b-it:free), and Z.ai glm-4.7-flash. When grounding requires
   current facts, Stage 2 injects Jina Reader Markdown fetches and Tavily RAG
   search snippets.
4. **Stage 3 — Sandboxed Verification and List-Wise Judging:** Whenever a task
   produces code, math, SQL, JSON schemas, or testable logic, candidate
   solutions execute in parallel inside Modal Starter containers ($30/month free
   credit) against unit tests, static analyzers, or solver assertions. Passing
   executable verification overrides stylistic confidence. For open-ended tasks
   lacking deterministic tests, a single list-wise judge (rotating away from the
   proposal models to reduce self-preference bias) evaluates all anonymized
   candidates together and selects or merges the strongest draft.
5. **Stage 4 — Selective Reflection and Programmatic Memory Consolidation:**
   Following arXiv 2506.12928's finding that selective, threshold-triggered
   reflection outperforms constant step-by-step revision, the Durable Object
   triggers a targeted revision pass only when sandbox tests fail or the
   list-wise critic scores the draft below threshold. Once resolved, reusable
   code helpers, tool patterns, and verified traces are indexed in Qdrant and
   Neon Postgres (PRO-LONG programmatic memory) and logged asynchronously to
   Langfuse.

## Throughput Math and Operational Reality Check

Free tiers break down when architects overlook daily token budgets rather than
request counts. Tracing an illustrative Deep Compute Path workload demonstrates
the practical ceiling of a strict no-card stack. Assume a single complex task
consumes roughly 600 tokens for triage, 7,500 tokens across three parallel
drafts (1,500 input + 1,000 output = 2,500 tokens per draft across Groq, Google
AI Studio, and Z.ai/OpenRouter), 4,500 tokens for list-wise judging/synthesis
(3,500 input + 1,000 output), and 2,000 amortized tokens for selective revision
on roughly 40% of tasks—totaling 14,600 tokens per Deep task spread across
three to four providers.

Under that illustrative budget, Groq's organization-wide cap of 200,000
tokens/day on gpt-oss-120b becomes the first hard bottleneck: at 2,500 tokens
per draft, Groq can participate in approximately 80 Deep tasks/day (200,000 ÷
2,500) before the router must substitute Cloudflare Workers AI (@cf/openai/
gpt-oss-120b, bounded by 10,000 Neurons/day) or Z.ai. Across the full no-card
pool, realistic sustained capacity is roughly 80–250 Deep Compute tasks/day
(exact headroom depends on console-only Google AI Studio and Z.ai quotas) plus
lightweight Fast Path requests, resetting daily at 00:00 UTC or midnight
Pacific depending on the provider.

Two optional low-cost upgrades exist if traffic ever outgrows the strict $0
envelope without abandoning serverless economics: a one-time $10 lifetime
OpenRouter credit purchase raises :free daily limits 20× from 50 RPD to 1,000
RPD, and Cloudflare Workers Paid ($5/month) replaces the 10 ms CPU ceiling with
up to 5 minutes of CPU time (default 30 seconds) and raises subrequests from 50
to 10,000 per invocation. Both remain optional; the core ATCM-0 architecture
operates indefinitely at $0.00/month within its daily quotas.

## Failure Modes and Future-Proofing Beyond 2026

No static model stack survives even one year of AI turnover, and ATCM-0
accounts for four structural risks. First, free-tier attrition and silent
deprecations are routine—as seen when DeepSeek, xAI, and DeepInfra discontinued
free tiers in October 2026 and Cloudflare retired six models in November 2026.
Deploying a daily Cloudflare Cron Trigger (5 free per account) to probe every
endpoint in the KV registry, auto-quarantine HTTP 402/410/429 failures, and log
uptime drift to Langfuse prevents silent breakage. Second, latency and
cold-start cascading occur when busy free APIs return 429 retries or Neon wakes
from 5-minute sleep; enforcing strict per-branch timeouts with quorum completion
(proceeding to list-wise judging once 2 of 3 providers respond) bounds tail
latency. Third, ATCM-0 cannot overcome the hard reasoning ceiling on genuinely
novel, non-decomposable tasks where free open-weight models have near-zero base
pass rates; as Snell et al. emphasize, test-time search amplifies non-trivial
capability rather than fabricating missing conceptual foundations. Finally,
ATCM-0's strongest hedge against future flagship releases is weight decoupling.
As frontier capabilities continue diffusing into open-weight releases hosted on
free or commodity endpoints—mirroring the late-2026 arrival of MIT-licensed
DeepSeek V4.1 Flash, Kimi K3.1 Pro, Gemma 4, and gpt-oss-120b—upgrading ATCM-0
requires updating a single KV JSON entry, instantly pairing stronger future base
models with your accumulated Qdrant programmatic memory, D1 routing weights, and
Modal regression test suites.

## Sources (as cited by the research)

- https://plugsky.com/free-llm-api
- https://concentrate.ai/blog/the-9-best-llm-gateways-in-2026-grouped-by-the-job-they-do
- https://developers.cloudflare.com/durable-objects/platform/pricing/
- https://developers.cloudflare.com/workers/platform/pricing/
- https://neon.com/pricing
- https://www.budgetforge.dev/tools/upstash-pricing-2026
- https://qdrant.tech/cloud/
- https://modal.com/pricing
- https://blaxel.ai/blog/modal-pricing-alternatives-guide
- https://langfuse.com/
- https://docs.together.ai/docs/mixture-of-agents
- https://arxiv.org/pdf/2511.00086
- https://arxiv.org/html/2506.12928v1
- https://www.pondhouse-data.com/blog/saving-costs-with-llm-routing
- https://arcprize.org/blog/arc-prize-2026-results-analysis
- https://artificialanalysis.ai/leaderboards/models
- https://infro.io/blog/ai-models-comparison-2026
- https://arxiv.org/abs/2408.03314
- https://openreview.net/forum?id=4FWAwZtd2n
- https://github.com/adikal25/Scaling-LLM-Test-Time-Compute-Optimally-can-be-More-Effective-than-Scaling-Model-Parameters
- https://vaaya.ai/blog/free-llm-api
- https://www.reddit.com/r/LocalLLaMA/comments/1rovfbw/i_made_a_list_of_every_ai_benchmark_that_still/
- https://arena.ai/leaderboard
- https://benchlm.ai/benchmarks/arc-agi-2
- https://arcprize.org/competitions/2026
- https://blog.imfsoftware.com/sandbox/learn-cloudflare/reference/free-tier-limits.html
- https://developers.cloudflare.com/workers/platform/limits/
- https://www.activepieces.com/blog/cloudflare-workers-pricing-2026-free-vs-paid-plans
- https://klymentiev.com/blog/supabase-vs-neon
- https://www.mykavo.app/blog/supabase-vs-neon
- https://upstash.com/blog/redis-cloud-pricing-in-2026-plans-costs-and-real-examples
- https://buildmvpfa.st/blog/best-databases-for-startups-2026
- https://synthhires.com/journal/best-web-search-api-2026-ai-agents-2026
- https://supabase.com/pricing
- https://github.com/nejib1/Free-LLM/blob/main/FREE-TIER-CHANGELOG.md
- https://novita.ai/compare/best-free-llm-api
- https://openrouter.ai/blog/tutorials/free-llm-apis-compared/
- https://belski.me/blog/ai_inference_providers_2026_free_tier_deep_dive/
- https://creditforstartups.com/resources/free-ai-api

---

# Session 2 Mapping: ATCM-0 ↔ Verified Local Implementation

*The mapping below is Session 2's honest assessment (not part of the archived
research). It separates mechanisms that already exist locally and tested from
those requiring the external stack (owner-gated).*

| ATCM-0 concept | Session 2 equivalent (verified, local, $0) | Status |
|---|---|---|
| Stage 0: privacy/budget governor | D0–D4 classification + egress tiers (`v1-egress`), hard budgets (`v1-runtime` createBudget/consumeBudget), $0-enforced cost ledger (`v1-cost-ledger`, schema CHECK cost_usd=0), zero-training-provider preference via qualification flags (`v1-gateway`) | ✅ Local |
| Stage 1: semantic cache | Deterministic normalized-question + prefix-reuse cache (`v1-response-cache`) — no neural embeddings locally (model decision documented) | ✅ Local (deterministic proxy) |
| Stage 1: RouteLLM difficulty triage | Deterministic triage with fail-safe escalation (`v1-tiered-routing`), anytime-answer planning (`v1-pacing`) | ✅ Local |
| Stage 2: heterogeneous MoA fan-out | Best-of-N + self-consistency + bounded critique-revise (`v1-consensus`); multi-provider fan-out needs ≥2 onboarded free providers | 🟡 Local core; 🔒 provider onboarding |
| Stage 3: sandboxed verification | Six-gate patch pipeline with injectable typecheck/test runners (`v1-patch-pipeline`); live execution sandbox = owner action #8 | 🟡 Framework local; 🔒 sandbox approval |
| Stage 3: list-wise judging | Independent verification with evidence-cited criteria (`verifyTask`), consensus gate (`v1-consensus`), ablation-proven security architecture | ✅ Local |
| Stage 4: selective reflection | Threshold-triggered bounded critique loops; anti-pattern memory gating (`v1-skill-store`) | ✅ Local |
| Stage 4: programmatic memory | Playbook crystallization from verified traces (`v1-skill-store`), knowledge ingestion + hybrid retrieval (`v1-hybrid-retrieval`), RAG hit-rate tuning (`v1-rag-tuning`) | ✅ Local |
| Rate governor (Upstash Redis) | Token-bucket pacing (`v1-pacing`), rate limiting + replay guard (`v1-abuse-guard`) | ✅ Local |
| Provider registry + drift probes | Qualification lifecycle + eligibility (`v1-gateway`), drift detection + auto-suspend (`v1-provider-drift`) | ✅ Local (live probing = 🌐 external) |
| Throughput math (80–250 deep tasks/day) | Per-completed-task efficiency metrics (`v1-efficiency`) — footprint measured per verified task | ✅ Local |
| Weight decoupling / future-proofing | Capability descriptors, adapter contracts, crypto-suite agility (`v1-efficiency`), OpenAI-compatible facade (`v1-openai-facade`), provider swap tests (TC-NFR-MNT-001/002) | ✅ Local |
| Observability (Langfuse) | OTel-shaped local trace export (`v1-otel-export`), trace replay/debugger (`v1-trace-replay`), causal analysis (`v1-causal-trace`) | ✅ Local |
| External stack (Cloudflare/Qdrant/Neon/Upstash/Modal/Tavily/Jina/Langfuse cloud) | — | 🌐 BLOCKED-EXTERNAL + 🔒 owner accounts/approval |
| Frontier baseline comparison (AA Index, Astra/Fable) | Tier-B paid benchmarks — blocked by $0 policy | 💳 BLOCKED-$0 (owner action #3) |

**The research's own boundary condition matches Session 2's honesty policy:**
no $0 stack universally surpasses frontier models; test-time compute amplifies
existing capability rather than fabricating it. Session 2 therefore claims only
what is measured: local deterministic Tier-A 1.0/1.0, ablation proof (full
system 1.0 vs bare 0.778 vs minus-egress 0.722), and the ATCM-0-aligned
orchestration mechanisms above — never an unmeasured "number 1" claim.

**Adoption path if the owner approves the external stack:** the ATCM-0 five
stages map onto owner actions already queued (provider onboarding, execution
sandbox approval #8, topology decision #7, Tier-B budget #3). The local v1.2
modules are designed as drop-in control planes: qualification/quota/egress/budget
gates already enforce the same privacy and $0 rules ATCM-0's Stage 0 governs,
so an approved cloud deployment would wrap the existing contracts rather than
replace them.