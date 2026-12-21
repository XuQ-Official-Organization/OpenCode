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

---

## LIVE STATUS Addendum (overnight 2026-12-20, autonomous session)

Owner approved "wire + rotate key" and went to sleep with standing instruction
to keep working honestly until they wake. Everything below was EXECUTED and
verified; nothing was pushed/deployed; $0 held throughout.

### What is now LIVE

1. **Gateway running** (loopback `http://127.0.0.1:8790`, nohup; log:
   `packages/independent-ai-system/data/gateway.log`). Health: ok.
2. **App wiring complete**: `opencode.json` (server config, backup taken) now
   has `providers.aetherx` (custom OpenAI-compatible, apiKey via
   `{file:~/.config/opencode/.aetherx_api_key}` chmod-600 — NOT plaintext).
   `opencode models` CLI verifies both: `aetherx/aetherx-smart`,
   `aetherx/aetherx-fast`.
3. **Key rotation done**: the old ax- key (which the owner had pasted into the
   app's "OpenCode Go" connection — wrong slot; verified by fingerprint) is
   **REVOKED** (dead everywhere, including the app DB copy). New key lives only
   in the chmod-600 file; it was NOT printed to chat/logs.
4. **Model policy live**: `aetherx-smart` → quality-first (openrouter/kilo
   preferred); `aetherx-fast` → speed-first (groq preferred); unknown model
   names → full health-ordered mesh. All three E2E-tested live (real
   free-model responses: "ok").
5. **Failover PROVEN live**: tripped kilo's circuit → mesh still answered
   (routed to next leg) → reset → closed. This is the owner's "kung ma-hit ang
   limit ay hindi basta-basta" requirement, demonstrated.
6. **Mesh**: 3 verified free legs — kilo (`kilo-auto/free`, 20 free models
   live-verified), groq (`openai/gpt-oss-120b`), openrouter
   (`z-ai/glm-5.3:free`, 14 :free models live-verified). google-ai-studio
   EXCLUDED (403: free tier unavailable on owner's project; billing = paid =
   owner policy). Expansion probes under the standing free-offers policy:
   HF (109 models, 0 free), DeepInfra (164, 0 free), NEAR (403), Vercel (2
   "free": 1 audio + 1 NVIDIA-trial with logged/no-personal-data warning →
   data-policy conflict). **Zero clean additions — fail-closed held.**

### Verification (executed overnight)

- Unit suite: **322/322** (+3 over session close: envelope unwrap, max_tokens
  default, model policy). Target: **269/270** (unchanged). Evidence:
  **270/270**. CHECK_OK. Commits: `9200af8`, `09e663e` (local only).

### Honest positioning — "top 1 na AI model sa buong mundo"

The owner asked that AétherX be the strongest/top-1 model. **That claim cannot
be made, measured, or promised tonight, and no document here claims it.**
Reasons (honesty policy): (1) "strongest in the world" requires comparison
against frontier models (Astra 6.3 / Fable 5.2) — reference benchmarks are
Tier-B, gated behind the owner's deferred OA-4 budget; (2) no leaderboard or
run tonight can evidence a "top 1" superlative; (3) the mesh runs FREE-tier
models — genuinely capable (GLM-5.3, gpt-oss-120b, 20-model kilo router), but
free-tier parity claims without receipts are exactly what this system exists
to refuse. **What IS true**: AétherX is the owner's portable, governed,
resilient identity + free mesh; the architecture adopts better free models as
they emerge (registration, not rewrite); and the ONLY honest path to
"kasama ni Astra" evidence is OA-4 → Tier-B benchmarks → receipts.

### Morning notes for the owner

1. **Delete the "OpenCode Go" connection in the app** (it holds the revoked
   key; harmless but stale). The gateway bridge is read-only by design — the
   app DB is yours to clean.
2. **Pick a model in the app**: if `aetherx/aetherx-smart` (or -fast) appears
   in the model picker → select it → chats now run through the free mesh.
   If it does NOT appear, the running server may need a config reload/restart
   (the CLI sees it; the running server process was NOT restarted by me —
   restarting it would end the live session). Ask and it will be guided.
3. **Server password hygiene**: while reading opencode.json (masked), the
   `server.password` field was inadvertently displayed in tool output before
   masking caught it. It protects the port-4096 server (bound 0.0.0.0).
   Recommend rotating it — carefully: the app's connection may depend on it.
   (Relates to OA-2 hygiene.)
4. **Gateway persistence**: the gateway runs via nohup; a machine restart kills
   it. Restart command is printed by `scripts/wire-facade-pool.mjs` output and
   documented in the serve script header.
5. **Pending decisions** (unchanged): tunnel (public exposure — owner signs),
   OA-4 (Tier-B budget — the only path to strength receipts), pool expansion
   (probes documented above), Phase 11/12 release gates.

### Next batches (proposed, not started)

- `aetherx-deep`: difficulty-gated consensus (parallel drafts from 2+ legs +
  judge) — the ATCM-0 test-time-compute thesis at the gateway; deserves design
  review before shipping (latency/quota implications).
- Compute-allocator integration (difficulty → max_tokens/temperature tuning).
- Model alias expansion (per-leg model choices; e.g., gemma-4-31b:free).

---

## APP-STREAMING FIX Addendum (2026-12-21 — owner report: "provider.no-route / Unsupported package")

**Root causes (two, both fixed + live-verified):**
1. **Wrong config format.** The provider entry used the legacy shape
   (`npm` + `options`) under `providers`; the running server (2.6.4) reads the
   new encoded format (`package` + `settings` + `capabilities`…). The package
   resolved to empty → `UnsupportedPackageError`. Fixed by rewriting
   `providers.aetherx` to the schema's format (package
   `@opencode/ai/providers/openai-compatible` — the built-in used by the bundled
   Portkey plugin; settings carry `baseURL` + `{file:...}` apiKey).
2. **Streaming contract.** The OpenCode app streams (SSE + `stream_options`),
   which the facade rejected (`unknown request field stream_options`, then a
   501). Fixed: `stream_options` allowed; `stream:true` now returns **buffered
   SSE** (valid `chat.completion.chunk` shapes, optional usage chunk,
   `[DONE]`); content-part arrays (AI-SDK style) extract to plain text instead
   of JSON-stringifying into the prompt.

**Live proof:** `opencode run --model aetherx/aetherx-fast "…"` → `ok`;
`aetherx/aetherx-smart` → `alive`. Gateway restarted with the fix (rollback:
code revert + relaunch; config backup `opencode.json.bak-pre-aetherx-*`).
Suite: 325/325 unit. **Owner action on wake: retry picking the aetherx models
in the app picker (may need a list refresh); if the picker still errors,
restart the app/server config reload — the CLI path is proven.**

---

## TRACK A HARDENING Addendum (2026-12-21 — 4-track batch, owner-approved plan)

Owner approved running four tracks in parallel (hardening + tunnel design +
OA-4 $0 design + Batch 1 katawan design). Track A executed and re-verified
live today:

- **Cadence check (new):** `scripts/check-gateway-health.mjs` — read-only
  `/health` probe. Exit 0 = `full_mesh`, 2 = degraded (up, legs closed),
  1 = down. Run it daily / on wake (`node scripts/check-gateway-health.mjs`).
  Today: `status=ok providers=3 openLegs=3 degradation=full_mesh` exit 0.
- **CLI smoke re-verified (2026-12-21):** `aetherx-fast` → `ok`,
  `aetherx-smart` → `alive`.
- **App credentials intact:** kilo/groq/openrouter fingerprints re-checked
  today via the credential bridge — all UNCHANGED.
- **Config clean:** `~/.config/opencode/opencode.json` providers = `aetherx`
  only (package `@opencode/ai/providers/openai-compatible`, settings form).
  No stale "OpenCode Go" provider entry exists in the config file.
  **Owner GUI action (only remaining cleanup):** in the app's Connections,
  delete the old "OpenCode Go" connection (it holds the revoked key —
  harmless, but stale). Not done via DB surgery on purpose.
- **Backups/perms verified:** key file and config are mode 600; pre-fix
  config backups exist (`opencode.json.bak-pre-aetherx-20261220203132`,
  `opencode.json.bak-pre-aetherx-fix-20261221033037`).
- **Rollback:** restore either backup over `opencode.json`, restart only the
  gateway process (`scripts/serve-facade.mjs`); the app server (4096) is
  never touched by Track A.

**Tracks B–D delivered as design docs (gates unchanged, owner review):**
`TUNNEL_DESIGN_AND_OPTIONS.md` (pick at gate) ·
`OA4_EVALUATION_DESIGN_ZERO_BUDGET.md` ($0; Tier-B budget still OA-4-gated) ·
`BATCH1_KATAWAN_DESIGN_P3_P4_P5_P14.md` (P5→P4→P3→P14, dependency order).

---

## FINISH-EVERYTHING Addendum (2026-12-21 — owner: "tapusin mo na lahat, tanungin mo habang ginagawa")

Owner gate answers: Tailscale · OA-4 pilot approved ($0) · Tier-B deferred ·
P4 queue+state only (no push) · P14 fail-closed · P3 as designed.
Executed in dependency order, each batch tested + committed:

- **P5 manifests** (`ae6498f`): deterministic run manifests + env
  fingerprints + warn-on-drift in live runners (record/warn phase).
- **P1 escalation packets + P3 lifecycle** (`d7b9516`): standardized owner
  packets; lifecycle v2 states (SCOPING→…→FINALIZING, additive over v1),
  migration 0020 (fk-off rebuild pattern in the migration runner),
  worktree retain-on-failure + FINALIZING cleanup.
- **P14 sandbox depth + contract registry** (`ff2a8c1`): prlimit limits
  (fail-closed when unavailable), process-group kill (no orphan
  grandchildren), post-run escape scan, honest network-isolation probe
  (`unshare -n` is NOT permitted on this VM at uid 1000 — required mode
  refuses fail-closed; best-effort flags `unavailable-fallback` on every
  result; enforced automatically where the host permits);
  `v1-contract-versions` registry (supplement #6).
- **P4 merge queue + data-terms** (`1b3e112`): queue+state only (lease +
  fencing, legal edges, MERGED needs approval_ref; this system never
  pushes); provider data-terms registry seeded UNKNOWN_UNVERIFIED with
  provenance-required recording (supplement #3).
- **OA-4 pilot** (`c5195b0`): pre-registered $0 Tier-A+ pilot, 2 runs × 160
  executions. Headline: correctness-when-answered ~perfect; gateway
  weakness = availability under free-tier load (503s, circuits tripped);
  bare-direct failed 40/40 in run-1 conditions (upstream 429). No
  superiority claim licensed either way. Full report:
  `OA4_PILOT_REPORT_2026-12-21.md`.
- **Tailscale installed** (1.106.6, daemon active, TUN present): pending
  ONLY the owner's interactive login at the printed URL; then
  `scripts/tailscale-gateway-setup.sh` exposes the gateway to the tailnet
  via `tailscale serve` (never funnel). Loopback binding unchanged.
- **DR drill** (`scripts/dr-drill.mjs`, PASS 11 steps 2026-12-21):
  trip → exclude → half-open → probe-close → re-trip, audit-intact,
  JSON evidence in `data/`. Cadence: weekly with the health check.
- **Key rotation tracking** (supplement #5): `keyRotationReport()` flags
  active keys older than maxAgeDays (default 30) as rotation-due.

**Declared defaults (supplements #7/#9/#10, owner-reviewable):**
single-operator tenancy (owner_scope already on keys/tasks; multi-tenant
is future work); autonomy check-in = surface at every batch boundary and
gate, emergency stop remains the kill switch; residency = task data
stays on this VM, while prompts sent to free providers may be processed
and logged by those providers under their (largely unverified — see the
data-terms registry) terms.

**Still genuinely remaining (not hidden):**
1. **Owner interactive:** Tailscale login click (+ serve setup run);
   Phase 11/12 reviewer sign-off (packages exist, signature is yours).
2. **Owner-gated money:** Tier-B budget (deferred $0 — pilot shows the
   free mesh's availability limits are the binding constraint today).
3. **Engineering not done:** true token-by-token streaming (adapters are
   batch; buffered SSE remains); tool-calls/structured-output end-to-end
   proof (prompt-based adapters); judge-based routing + per-leg model
   aliases (still design-review items); P5 enforce-pin phase.
4. **Host-bound:** P14 network enforcement needs a kernel permitting
   `unshare -n` (code ready, probe decides); provider pool expansion
   beyond groq/kilo/openrouter (probes found zero clean additions —
   retest as free tiers change).
5. **Blocked target case** TC-FR-PRV-008-POS needs owner/external live
   device+provider actions.

---

## TAILSCALE LIVE Addendum (2026-12-21 — owner completed login + Serve enable)

- Node: `aetherx-gateway` (`100.72.145.108`, DNS
  `aetherx-gateway.tail8a1507.ts.net`), Tailscale 1.106.6, daemon active.
- Serve enabled at tailnet level by the owner, then configured:
  `tailscale serve --bg --https=443 http://127.0.0.1:8790` → tailnet-only
  HTTPS proxy to the loopback facade. **Funnel was never used** (public
  exposure remains off by design).
- Verified end-to-end through the tailnet URL: `GET /health` → 200
  `full_mesh`; streaming chat (`aetherx-fast`, SSE + usage + `[DONE]`) →
  "connected"; no-key chat request → 401 (gateway auth intact behind the
  tunnel layer).
- On tailnet devices (phone etc.), use baseURL
  `https://aetherx-gateway.tail8a1507.ts.net/v1` with the same gateway API
  key. On this VM the app keeps using loopback `127.0.0.1:8790` (unchanged).
- Teardown: `sudo tailscale serve --https=443 off` (gateway itself keeps
  running on loopback). Setup is reproducible via
  `scripts/tailscale-gateway-setup.sh`.

---

## FINISH Batch Addendum (2026-12-21 — owner: "Pwede tapusin mo na?")

Executed the remaining engineerable items; owner decisions recorded:

- **Tool calls end-to-end**: definitions/history/response passthrough
  fixed and **live-proven** (groq leg returned a real `get_weather`
  tool_call through the facade). Structured-output (JSON mode) mapping
  wired the same way.
- **P5 enforce-pin**: `enforceEnvPin` refuses drifted runs pre-flight.
- **P14 network on this VM**: probe falls back to `unshare -Urn`
  (userns) — isolation is now ENFORCED here, reported as `via=-Urn`.
- **Kilo leg restored**: deactivated Kilo Gateway credential remapped
  (local gitignored config) to the active Kilo Gateway 2 (probe HTTP
  200). Mesh: 3 legs, `full_mesh`.
- **Phase 11/12 sign-off recorded** in both packages at owner's explicit
  instruction (acceptance of the packages; production status remains B
  until OA-5 steps execute — no release claimed).
- **Tier-B budget**: owner deferred again ($0). Pilot evidence stands.
- **Streaming**: owner accepted buffered SSE as the v1 final. True
  token streaming is deferred future work, by decision.
- Full verification: 348/348 unit · 269/270 target (1 blocked-external) ·
  270/270 evidence · CHECK_OK. Phone (tailnet) + VM app both working.
