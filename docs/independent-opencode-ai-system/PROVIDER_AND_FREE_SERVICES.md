# Provider & Free Services (canonical entry point)

Status: TESTED (core routing/quota, local); live provider state UNVERIFIED.
Substantive doc: [`PROVIDER_AND_ROUTING_ARCHITECTURE.md`](PROVIDER_AND_ROUTING_ARCHITECTURE.md).
Seeded dated snapshots in `src/registry.mjs:seedVerifiedProviders`
(OpenRouter `:free` 50/day shared, Groq snapshot, Cloudflare Workers AI
freeVerified). Zen/Kilo explicitly UNVERIFIED. Paid references
(Astra 6.3 / Fable 5.2) are `freeEligible:false` — never routable.
Exhaustion fails closed (`NO_FREE_PROVIDER_AVAILABLE`); no paid fallback
exists anywhere in code. Live probes: workflow implemented in
`scripts/probe-providers.mjs` (credential presence → one models-list request,
no inference; `UNVERIFIED_NO_CREDENTIALS` when no keys) — running it for real
still needs Owner-supplied free-tier keys via secret store (O4) and a quota
reset-window record per provider before any dispatch relies on it.
