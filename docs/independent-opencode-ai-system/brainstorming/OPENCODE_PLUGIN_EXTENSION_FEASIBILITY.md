# OpenCode Plugin / Provider Extension Feasibility Assessment

**Research date:** 2026-12-19  
**Mode:** PLAN ONLY; official documentation research only  
**Status:** architecture option assessment, not implementation approval.

## 1. Executive finding

OpenCode V2's server plugin system exposes meaningful integration points: register agents, providers/models, tools, commands, skills and VCS providers; subscribe to events; intercept prompt/context/model/permission/tool operations; and use session APIs. This makes a native plugin a strong preservation-first integration candidate.

However, the documented extension API does **not by itself prove** that a plugin can replace OpenCode's entire model/session execution loop with the IOAIS control plane, nor does it eliminate the need for a provider-compatible gateway. Some critical capabilities are experimental. The prompt hook cannot redirect session admission, and it is not an exactly-once side-effect boundary. The experimental model-resolve hook can only select another model from the same provider. Thus a pure-plugin architecture may be insufficient for IOAIS dynamic multi-provider orchestration.

**Provisional conclusion:** evaluate a hybrid architecture first: a small version-pinned OpenCode plugin for catalog, tools, context and permission integration, plus a narrowly scoped OpenAI-compatible model gateway / internal adapter backed by the existing IOAIS control plane. Keep the current IOAIS server and control plane intact. This remains a candidate pending proof-of-concept design and owner approval.

## 2. V2 plugin capabilities verified in official docs

Official sources:
- Server plugin API: https://opencode.ai/docs/build/plugins/server
- Plugin overview: https://opencode.ai/docs/build/plugins
- V1→V2 migration: https://opencode.ai/docs/build/plugins/migrate-v1
- Agent configuration: https://opencode.ai/docs/agents
- Provider configuration: https://opencode.ai/docs/providers
- Permission rules: https://opencode.ai/docs/permissions

| Extension point | Documented capability | Value to IOAIS | Limitation / caution |
|---|---|---|---|
| Plugin lifecycle | V2 `Plugin.define({ id, setup(ctx) })`, cleanup function | controlled bootstrap/shutdown | plugin package/API version must match OpenCode release |
| Agent transform | list/get/create/update/remove/default agents | expose a single IOAIS primary agent and selected specialist profiles | agent definitions are catalog profiles, not the whole IOAIS workforce runtime |
| Provider/model transform | register/update/remove provider/model definitions and reload catalogs | expose only qualified free models or an IOAIS gateway model | does not itself implement the provider HTTP endpoint or dynamic routing |
| Tool transform | add namespaced tools with JSON schemas, progress and AbortSignal | expose safe IOAIS actions to OpenCode's agent loop | every tool must still enforce IOAIS RBAC/approval/egress internally |
| Session APIs | create/list/get/context/prompt/command/interrupt/wait/compact/forms | bridge existing session lifecycle where needed | plugin methods operate on OpenCode sessions; do not replace their durable source of truth |
| Prompt hook | inspect/modify prompt text/files/metadata/delivery before admission | attach routing metadata, safe context hints, policy tags | cannot redirect admission; not exactly-once; concurrent prompts may execute hook more than once; no typed rejection API |
| Context hook | modify system instructions/messages/tools/options before model dispatch | inject compact IOAIS policy/context and restrict tools | changes outgoing request only, not persisted history; multiple request kinds need separate handling |
| Model resolve hook | experimental model selection hook | potentially support automatic model choice | experimental; only another model from same provider; cannot be assumed for cross-provider router |
| Native HTTP hooks | alter provider request/response | possible protocol adaptation/metadata | body streams are one-shot; high risk of coupling to internal provider transport |
| Permission APIs/hooks | assert action/resource, list/get/reply pending permission; evaluate hooks | map high-risk actions to owner approval | native permission is not a substitute for IOAIS's own policy/approval ledger |
| Event subscription | subscribe to typed server events with AbortSignal | progress/status synchronization | plugin receives server-side events; it is not a durable external event store |
| Commands/skills | register commands and skills | user-invokable IOAIS actions / workflow entrypoints | do not use commands as the sole route for all chat requests |
| RPC | typed server plugin RPC contract can be exposed | potential diagnostics/integration interface | mobile app does not automatically expose a custom GUI for arbitrary RPC; verify exact client support |
| MCP transforms | list/set/update/remove server configuration | registry/disablement only | all MCP execution remains disabled unless owner separately approves |

## 3. Critical behavioral constraints

### 3.1 Prompt hooks are not a durable execution handoff

The official docs say the prompt hook:
- runs before attachment/skill resolution and durable inbox admission;
- receives a mutable prompt draft and may update text/files/metadata/delivery;
- cannot change session/message IDs or redirect admission;
- runs once during admission, not before every model call;
- does not run for synthetic messages, shell messages, compaction controls or move controls;
- is retry-safe only in the limited sense that already-pending/delivered IDs return the original admission; concurrent submissions may run the hook more than once, with only the first successful admission winning;
- does not expose a typed rejection API.

Therefore, do not perform irreversible task creation, external tool execution, provider billing or side effects directly inside a prompt hook. If a hook calls IOAIS, use a durable idempotency key and a separate transactional admission boundary. Prefer a provider gateway or registered tool for actual execution.

### 3.2 Model routing has an important same-provider limitation

The current experimental `session.hook("experimental.model.resolve")` can change the model for a request only to another model from the **same provider**. Cross-provider model selection fails as unavailable. This is insufficient as the sole dynamic multi-provider router for the user's free-provider federation goal.

Provider transforms can register multiple providers/models, but the actual model request still follows the selected provider's API protocol. A gateway endpoint that implements the required OpenAI-compatible or other supported protocol may be needed for central routing.

### 3.3 Tool registration is a good extension seam, not a security boundary by itself

Plugins can register namespaced tools with schemas, progress callbacks and cancellation signals. OpenCode passes an AbortSignal to Promise tool executors. This is useful for safe IOAIS operations such as "plan", "status", "search knowledge" or "request approval".

But every tool must call the IOAIS service through a server-authenticated internal channel. The tool's visibility or description is not authorization. Do not expose raw arbitrary SQL, shell, provider credentials, unrestricted MCP execution or privileged administrative routes as model-callable tools.

### 3.4 Permissions must remain layered

OpenCode's `ctx.permission.assert` checks session rules and saved permissions, then prompts if a rule resolves to ask. IOAIS must still enforce its own owner/role authority, security veto, quota/egress policy and completion evidence. A client-level "allow" must never bypass an IOAIS approval requirement.

## 4. Architecture option comparison (updated)

| Criterion | A. Native plugin only | B. Full compatible façade | C. Hybrid plugin + provider gateway |
|---|---|---|---|
| Keep Android app unchanged | Strong candidate | Possible if API fidelity is complete | Strong candidate |
| Reuse OpenCode session/message/events | Strong | Must reimplement/project | Strong |
| Register IOAIS agent/profile | Native support | Implement API projection | Native support |
| Dynamic cross-provider routing | Not established; experimental resolver is same-provider only | Full control if gateway is implemented | Gateway provides central routing |
| Rich IOAIS tools | Native tool registration | Must implement tool protocol | Native tool registration |
| Approval mapping | Native permission hooks available; IOAIS policy still required | Full custom mapping | Native UI + IOAIS authority |
| Attachments/media | Reuse OpenCode path; plugin access still needs design | Full custom implementation | Reuse OpenCode path plus narrow bridge |
| SSE reliability | Reuse OpenCode event system; IOAIS state still needs mapping | Must implement | Reuse native event path + IOAIS event projection where needed |
| API/version drift | Plugin SDK/version coupling | Full protocol drift burden | Plugin SDK + gateway contract; moderate |
| Engineering scope | Lowest apparent scope, but may not meet router requirement | Highest scope | Moderate; likely best balance |
| Main unresolved risk | Cannot own entire control plane/router through plugin hooks alone | Large reimplementation and compatibility burden | Gateway and transaction/event mapping complexity |

**No final architecture is selected.** The option comparison must be validated against exact release tags and the full set of required journeys.

## 5. Provisional hybrid design

### 5.1 OpenCode-facing layer

A version-pinned plugin would:
- register one visible primary agent such as `ioais` (subject to owner naming approval);
- optionally register a small number of stable user-facing specialist profiles;
- register a limited, curated set of safe tools (status, plan, memory search, task inspect, approval request, etc.);
- use context hooks for safe metadata/context injection;
- use permission hooks to enforce OpenCode-side asks and denials;
- subscribe to relevant session/tool/permission events for state projection;
- avoid using plugin storage for canonical task/session state.

### 5.2 IOAIS control plane

The existing IOAIS modules remain authoritative for:
- identity and role mapping;
- intent/planning/decomposition;
- logical workforce registry and dynamic agent instances;
- quotas and provider qualification;
- task DAG, leases, fencing and recovery;
- memory/knowledge policy;
- security/egress and secret rejection;
- approvals and veto;
- evidence and independent verification;
- audit, checkpoints and deletion ledger.

No alternate weaker route is allowed for operations merely because they came from an OpenCode plugin tool.

### 5.3 Provider gateway

A separate versioned gateway may present one IOAIS-owned model endpoint using the protocol supported by the pinned OpenCode provider adapter (candidate: OpenAI-compatible chat/completions or Responses, to be confirmed). Behind that endpoint:
- IOAIS selects among currently qualified free providers;
- quota reservations and data classification are checked before dispatch;
- provider credentials remain server-side;
- fallback is only to another independently qualified, terms-compliant free provider;
- provider errors and quota exhaustion map to truthful retryable/non-retryable responses;
- streaming chunks map to the protocol expected by OpenCode;
- no provider key, internal endpoint secret or upstream error payload is exposed to the app/model;
- if no provider is qualified, return a clear unavailable state rather than silently switch to a paid model.

This gateway must not assume that an arbitrary provider supports every OpenCode tool-calling, JSON schema, image, audio or reasoning feature. Per-model capability conformance is required.

### 5.4 Workforce scale

Do not register 1,000+ active OpenCode agents or launch 1,000 concurrent model calls. Proposed separation:
- IOAIS holds 1,000+ logical role/agent profiles and saved configurations.
- A small number of visible OpenCode entrypoint agents are the user-facing controls.
- IOAIS instantiates logical workers on demand and enforces bounded concurrency, per-provider quotas, queue fairness and budget reserves.
- OpenCode child sessions are created only when they materially improve user-visible traceability or require independent context; internal IOAIS worker records are not automatically one OpenCode child session each.
- UI catalog pagination/search and role filtering are required if a large subset is ever surfaced.

This preserves the ambition without confusing agent count with simultaneous compute capacity.

## 6. Decision gates before choosing the hybrid

- [ ] Confirm exact OpenCode server release and compatible `@opencode/plugin` version.
- [ ] Inspect official plugin SDK type definitions/source for all relied-on hooks and route contracts.
- [ ] Prove provider transform can expose a gateway model with required capabilities.
- [ ] Verify whether the gateway can stream and support tool calls / structured output / multimodal content expected by the selected app build.
- [ ] Verify plugin session prompt and tool execution semantics with duplicate, timeout and cancellation cases.
- [ ] Determine whether native permission/form UX can represent IOAIS approval states without custom app changes.
- [ ] Determine whether IOAIS task status can be surfaced through normal assistant/tool events without inventing success.
- [ ] Define transactional session/message/task mapping and crash recovery.
- [ ] Verify app-visible agent catalog behavior and how one primary IOAIS agent coexists with built-in agents.
- [ ] Complete security threat model for plugin compromise, provider gateway, internal authentication and egress.
- [ ] Compare ongoing maintenance cost of plugin-only, façade-only and hybrid.
- [ ] Obtain owner approval for final architecture before any implementation.

## 7. Planning recommendation

Continue with **Option C as the leading candidate for investigation**, not as a settled decision. The next design work should focus on provider gateway protocol, event projection, session/task mapping, and exact plugin API compatibility. If those cannot be proven with a narrow contract, reassess Option B or another architecture before coding.

## 8. Non-actions

No plugin was created or installed. No OpenCode configuration was changed. No provider/model was registered. No MCP server was enabled. No API credentials were read or modified. No implementation code, app source, server, database, session, PR, staging or production resource was changed.
