# UTAK — AétherX Integration: Status, Blockers, Runbook

**Date:** 2026-12-20 · **Mode:** build executed locally; live validation PENDING (no key yet).

## 1. Honest status — what is DONE vs PENDING

**DONE (built + locally verified, $0, synthetic):**
- `src/v1-live-adapter.mjs` — the LIVE gateway adapter (OpenAI-compatible chat/completions). Same contract as the mock adapter, so it plugs into the existing `dispatchGateway` (egress + quota + qualification + $0 guards unchanged).
- Fail-closed: missing baseUrl/model/apiKey → `PROVIDER_NOT_CONFIGURED`, **no network call**. Can be wired before the key arrives.
- Injectable `fetchImpl` → all 13 tests run fully synthetic (no live call, no key, $0).
- API key **never** appears in output/provenance/logs (tested).
- $0 policy **not bypassed**: adapter asserts `cost_must_be_zero=true` only when owner-attested (`zeroCostVerified`); otherwise the gateway rejects (`COST_VIOLATION`). Governance stays in charge.
- `test/v1-live-adapter.test.mjs` — 13 tests: fail-closed config, request/response normalization, key non-leakage, tool calls, $0 enforcement (both directions), secret-output rejection, HTTP/timeout/cancellation error handling, end-to-end `dispatchGateway` wiring with a qualified free provider.
- Full suite: **263/263 unit**, 269/270 target, CHECK_OK — no regressions.

**PENDING (cannot be done without owner input / external access):**
- **AétherX is NOT a documented public provider** — web research (free methods) returned zero results. Unknown: base URL, API format, model name, free-tier status. I assumed OpenAI-compatible (the safe default for 2026 LLM providers) — **needs confirmation**.
- **API key** — owner will connect via `/connect` (secure channel). Not provided yet; live inference cannot be tested without it.
- **Qualification evidence** — `registerProvider` requires free-tier status + terms digest + evidence refs. Unknown until AétherX docs/owner input.
- **Live validation + smoke test + Tier-A baseline** — all require the key + endpoint.

## 2. ⚠️ The $0 policy tension (must be resolved before live use)

The IOAIS gateway **hard-enforces $0** (`cost_must_be_zero`, billing prohibited, `verified_free_no_card` required). This is the governance you built — it is working as designed.

- **If AétherX is free-tier** → qualify it (`freeStatus: verified_free_no_card`) → it dispatches under $0. ✅
- **If AétherX is paid** → the gateway **rejects it** (`PAID_OR_NOT_VERIFIED_FREE` / `COST_VIOLATION`). To use a paid key you (owner) must **explicitly relax the $0 policy** — that is decision **OA-4** (budget), NOT something I will bypass unilaterally. Your "existing consumption is OK" intent is respected, but the *policy gate* is yours to open, not mine to skip.

## 3. GitHub / Cloudflare access — reality

You granted the AetherX GitHub org + Cloudflare (`aether.intelligence@gmail.com`). Important:
- I **cannot log into** those accounts — I have no credentials, and **I will not ask you to paste credentials/keys in chat** (that is the exact exposure class OA-2/canary-traps guard against).
- The GitHub MCP available here is for *this environment's* account, not your org.
- **Local utak work does not need GitHub or Cloudflare.** They become relevant only for *deployment/hosting* — an **owner action** (you said owner actions are paused). When you want that, access must be set up properly (e.g., invite as collaborator / scoped deploy token via a secure mechanism), never via chat.

## 4. Runbook — what happens when the key is ready

1. **You:** `/connect` the AétherX key in the OpenCode app → it lands in the server auth store (secure; not chat, not repo).
2. **You tell me (NOT the key):** AétherX **base URL**, **model name(s)**, and confirm **OpenAI-compatible** + **free-tier or paid**.
3. **If free-tier:** I qualify it (`registerProvider` with free evidence) → `createLiveGatewayAdapter({ baseUrl, model, apiKey: <read from secure store, masked>, zeroCostVerified: true })` → validate (one minimal call) → smoke task through the 6-gate pipeline → Tier-A baseline.
   **If paid:** stop — OA-4 budget decision required first (you open the $0 gate explicitly).
4. Every step writes evidence; the key is read masked and never logged.

## 5. What I need from you now (clarifications — NOT the key)

- AétherX **base URL** (e.g., `https://api.aetherx.../v1`)?
- **Model name(s)** to register?
- Is it **OpenAI-compatible** (`/chat/completions`)? (docs link if any)
- **Free-tier or paid?** (decides whether $0 policy allows it, or OA-4 is needed)

Until these arrive, the integration layer is built + locally verified, and the live path is one owner step away.
