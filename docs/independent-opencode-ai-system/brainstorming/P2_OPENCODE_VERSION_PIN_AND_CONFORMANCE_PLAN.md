# P2 — OpenCode Version Pin and Conformance Plan

**Status:** Planning specification; **pin values BLOCKED pending owner-side device capture**. Not implementation authorization.  
**Date:** 2026-12-19  
**Scope:** Session 2 — Independent OpenCode AI System only.  
**Canonical branch:** `docs/session2-ultimate-vision-brainstorm`  
**Consumes:** `OPENCODE_CLIENT_SERVER_COMPATIBILITY.md`, `IOAIS_SERVER_TO_OPENCODE_ROUTE_GAP_MAP.md`, `OPENCODE_PLUGIN_EXTENSION_FEASIBILITY.md`, `P12_CANONICAL_CONTRACT_SPECIFICATIONS.md` (C-001–C-020, C-029), `P12_DETAILED_TEST_SPECIFICATIONS_AND_FIXTURES.md`.  
**Feeds:** P12 adaptation plan, Complete Master Prompt, implementation phases I1–I8 and release gates G1–G7.

## 1. Purpose and governing rule

P2 fixes **how** the exact OpenCode Android client/server/plugin/API pair will be pinned, proven compatible, upgraded and rolled back. It does not claim a pin that has not been captured.

The target integration **must not** assume that any documented route, event or plugin hook is stable merely because it appears in today's public API reference. The current reference labels the HttpApi surface experimental for selected instance routes, documents 217 operations and 633 schemas, and explicitly marks some routes experimental/prototype. Therefore:

1. Exact installed Android app build and matching OpenCode server release must be captured by the owner before implementation integration begins.
2. A versioned pin manifest and schema snapshot become part of the verified release evidence.
3. Unsupported or unpinned combinations fail closed with `UNSUPPORTED` (C-001) before task admission.
4. Experimental capabilities are feature-gated per C-001/NFR-COMP-002 and never silently enabled.
5. No route path, payload field, event type or plugin signature in code may be based on planning prose alone; it must cite the pinned schema fixture.

## 2. Pin artifacts and capture checklist

### 2.1 Required pin manifest fields (`PIN-001`..`PIN-012`)

| ID | Field | Source of truth | Capture method | Status |
|---|---|---|---|---|
| PIN-001 | Android application package ID | Installed app / system app info | Owner reads app info screen (no credentials) | **BLOCKED — owner input** |
| PIN-002 | Android version name and version code/build number | Installed app / store listing | Owner reads app info; store listing may confirm channel | **BLOCKED — owner input** |
| PIN-003 | Release channel / install source (Play Store production/beta, APK, other) | Owner device/store | Owner records channel; never infer from version string alone | **BLOCKED — owner input** |
| PIN-004 | Matching official Android source tag/commit | Official `anomalyco/opencode-mobile` repository | Read-only source inspection against PIN-002 build | **BLOCKED on PIN-001..003** |
| PIN-005 | OpenCode server release tag and commit | Official OpenCode repository | Read-only fetch after server build is known | **BLOCKED — planning start value unknown** |
| PIN-006 | OpenCode plugin SDK/package version | Matching server/plugin package | Read-only package/type inspection | **BLOCKED on PIN-005** |
| PIN-007 | OpenAPI/HttpApi schema snapshot and digest | Exact server release source/spec | Fetch spec/source at pinned commit; compute SHA-256 over canonical snapshot | **BLOCKED on PIN-005** |
| PIN-008 | Event payload/type schema snapshot and digest | Exact pinned release | Extract event definitions and compute digest | **BLOCKED on PIN-005** |
| PIN-009 | Route inventory and stable/experimental classification | Exact pinned implementation/spec | Generate route/method table with flags | **BLOCKED on PIN-005** |
| PIN-010 | Capability/feature matrix (session, messages, streaming, permissions, forms, attachments, PTY, MCP status, compaction, import/export, push) | Exact pinned release + client parity docs | Diff route/event inventory against required journeys | **BLOCKED on PIN-005** |
| PIN-011 | Compatibility range and deprecation policy | Architecture + release policy | Freeze supported exact pair and explicit adjacent-version rules | **PENDING PIN-001..010** |
| PIN-012 | Contract fixture set for CI/tests | Generated from PIN-007/008 | Versioned fixture files with digest and provenance | **PENDING PIN-007/008** |

### 2.2 Owner-side safe capture procedure

Owner actions are deferred to the designated device-capture gate. They require no credential disclosure.

1. On the Android device, open the OpenCode app settings/About screen and record PIN-001, PIN-002 and PIN-003 as plain text. Do not capture pairing codes, server URLs, tokens, message content or screenshots containing secrets.
2. Record the server version/API version from an authenticated, owner-authorized safe status view or local server command that does **not** print environment variables, configuration files or tokens.
3. Optionally, for a local development server, run a read-only version command only if it prints no credentials. Never run a configuration dump that may include secrets.
4. Provide the captured values in the owner approval channel; values are non-secret. Do not provide API keys or session tokens.

If the app build cannot be matched to a public source tag, record that fact as an assumption/blocker and treat the build as unsupported until a matching contract fixture is produced. Do not guess.

### 2.3 Server/API evidence capture (read-only, no device secret)

Once a candidate server release is identified, planning/implementation agents may:

- fetch the exact official source tag/commit read-only;
- extract route/method/schema/event definitions into a versioned snapshot;
- compute schema digest and commit hash;
- compare against the pinned Android client expectations and parity documentation;
- record stable/experimental/deprecated/absent flags per operation;
- produce the capability diff.

They must not connect to a live owner provider, alter OpenCode configuration, install plugins, or expose IOAIS internal endpoints.

## 3. Canonical pin manifest

```json
{
  "manifest_version": 1,
  "generated_at": "ISO-8601",
  "manifest_digest": "sha256:...",
  "client": {
    "platform": "android",
    "package_id": "PIN-001",
    "version_name": "PIN-002",
    "version_code": "PIN-002",
    "channel": "PIN-003",
    "source_tag": "PIN-004",
    "source_commit": "PIN-004"
  },
  "server": {
    "release_tag": "PIN-005",
    "commit": "PIN-005",
    "api_schema_version": "from PIN-007",
    "api_schema_digest": "sha256:...",
    "event_schema_digest": "sha256:..."
  },
  "plugin": {
    "package": "PIN-006",
    "version": "PIN-006",
    "sdk_api_version": "from pinned types"
  },
  "compatibility": {
    "exact_pair_supported": true,
    "accepted_minor_range": "explicitly listed only",
    "unsupported_result": "UNSUPPORTED",
    "experimental_feature_policy": "off_by_default_explicit_flag"
  },
  "capabilities": {
    "route_group": {"state": "supported|experimental|absent|unknown", "schema_ref": "...", "test_refs": ["..."]}
  }
}
```

Rules:
- `manifest_digest` is computed over the canonical manifest and embedded in server health/evidence.
- A release artifact and its pin manifest are bound in the evidence pack (C-030).
- Missing `PIN-007`/`PIN-008` digests block integration tests and production promotion.

## 4. Compatibility policy

### 4.1 Handshake and pin check (C-001)

On connection, the bridge checks client package/version/build/channel and server/contract versions against the pin manifest. Result:
- exact match within declared compatibility range and known schema digest → proceed;
- missing/unknown schema digest, unsupported version, unknown required capability → `UNSUPPORTED`; no session/task admission; safe remediation text; no stack/secret leakage;
- experimental capability not enabled → route/event omitted or explicit unsupported capability; never silently emulated with weaker security/approval semantics.

### 4.2 Version skew matrix (policy slot)

| Combination | Policy | Verification |
|---|---|---|
| Exact pinned Android build ↔ pinned server/plugin | Supported | Full contract fixture suite plus device acceptance (owner-gated) |
| Declared adjacent minor client/server with the same required capability set | Supported only if explicitly listed in pin manifest | Compatibility matrix test; no assumption of silent compatibility |
| Experimental route added/removed/changed within experimental range | Gated off unless enabled and tested | Stable/experimental route tests; fallback to unsupported response |
| Unpinned client or server | Fail closed (`UNSUPPORTED`) before admission | Negative test |
| Schema drift in CI fixture vs pin digest | CI fail; release blocked | Schema diff test |
| Plugin SDK mismatch | Plugin disabled; stable bridge remains isolated | Plugin load/contract test |

### 4.3 Upgrade/rollback

1. A new pin requires a recorded change request (frozen-baseline §4.3): source evidence, schema diff, affected contracts/tests, risk review, compatibility window, rollback target.
2. Upgrade sequence: capture pin → generate fixture/diff → run conformance suite against old and new pairs → owner-gated device test → release with migration/compatibility notes → old pin retained for rollback.
3. Rollback: restore previous server/plugin/bridge artifact + compatible schema; never downgrade a DB schema in place without a documented forward/backup-restore plan (C-025).
4. Unknown/new route or event type: preserved/quarantined per C-005 if non-privileged, never executed/trusted; schema-drift alert recorded.

## 5. Integration architecture candidate and decision gates

**Leading candidate (ADR-005, not final):** hybrid — small version-pinned native OpenCode plugin for curated agents/tools/context/permission presentation, plus a narrow versioned OpenAI-compatible/provider gateway and session bridge where plugin hooks cannot own dynamic cross-provider routing or durable control-plane state.

Why plugin-only is insufficient as an unproven assumption:
- prompt hook cannot redirect admission, is not an exactly-once side-effect boundary, and has no typed rejection API;
- experimental model-resolve hook is same-provider only;
- plugin state is not a durable external event store;
- native permissions are presentation/checks, not the IOAIS approval ledger.

Decision gates before ADR-005 is confirmed:
1. Exact pin captured (PIN-001..012).
2. Plugin SDK types inspected at the pinned release; every relied-on hook/route has a source citation.
3. Provider transform/gateway can expose one selected gateway model with streaming, tool-call, structured-output and multimodal capability flags as required by the pinned client.
4. Permission/form UX can represent IOAIS approval states or fail closed without lying to the user.
5. Session/message ↔ task/run mapping can be transactional and idempotent through the chosen path.
6. Security review of plugin/gateway/bridge trust boundaries completes.
7. Static and dynamic route conformance demonstrations pass on mocks/fixtures.
If gates fail, fall back to Option B (narrow façade) only through recorded change control; still preserve the deterministic core.

## 6. Canonical conformance surface and contract mapping

The pinned reference currently documents these domains. Exact paths/schemas must come from PIN-007/008. Priority: P0 = required for core journeys; P1 = required for full product; P2 = optional/gated.

| # | Domain | Requirement / contract refs | Priority | Stable/experimental at planning | Planned evidence test IDs |
|---|---|---|---|---|---|
| 1 | Server identity/readiness/auth status | FR-CON-001/003/004, C-001/C-029 | P0 | Verify at pin | TC-FR-CON-001-*, TC-FR-CON-003-*, TC-FR-CON-004-* |
| 2 | Pairing, redemption, session token, device registration/revocation | FR-CON-002, C-002 | P0 | Preserve native flow; verify at pin | TC-FR-CON-002-* |
| 3 | Projects/locations and directory scoping | FR-CON-005, FR-SES-001, C-004 | P0 | Verify at pin (location fan-out noted in parity docs) | TC-FR-CON-005-*, TC-FR-SES-001-* |
| 4 | Session lifecycle (list/get/create/update/archive/unarchive/fork/move/delete) | FR-SES-001/003, C-004/C-006 | P0 | Some operations experimental; verify at pin | TC-FR-SES-001-*, TC-FR-SES-003-* |
| 5 | Messages, parts, transcript paging/ordering | FR-SES-005, FR-INT-006, C-005 | P0 | Verify at pin; unknown parts quarantined | TC-FR-SES-005-*, TC-FR-INT-006-* |
| 6 | Prompt/command admission and wait semantics | FR-SES-002/007, C-007/C-008 | P0 | Accepted ≠ completed; exact route verified at pin | TC-FR-SES-002-*, TC-FR-SES-007-* |
| 7 | Event/SSE stream + durable/experimental log cursor | FR-CON-006, FR-SES-004/005, C-009/C-010 | P0 | Stream explicitly volatile; REST snapshot authoritative | TC-FR-CON-006-*, TC-FR-SES-004-* |
| 8 | Interrupt/cancel/inbox operations | FR-SES-006, C-008 | P0 | Verify cancel semantics at pin | TC-FR-SES-006-* |
| 9 | Permissions (list/get/reply, events) | FR-TOL-002/003/004, FR-AUT-001, C-012 | P0 | Several routes experimental; native UI not authority | TC-FR-TOL-002-*, TC-FR-TOL-003-*, TC-FR-TOL-004-* |
| 10 | Forms/questions (list/create/get/reply/cancel) | FR-TOL-002, FR-AUT-001, C-013 | P1 | Verify at pin; fail closed if absent | TC-FR-TOL-002-*, TC-FR-AUT-001-* |
| 11 | Agents/models/providers catalog and switching | FR-CON-005, FR-PRV-001/003/006, C-014 | P0 | Some model routes experimental; show only eligible | TC-FR-CON-005-*, TC-FR-PRV-001-*, TC-FR-PRV-006-* |
| 12 | Context usage/compaction | FR-SES-005, FR-INT-006, C-005 | P1 | Experimental/mixed; preserve history rules | TC-FR-SES-005-*, TC-FR-INT-006-* |
| 13 | Blob/media upload, attachment references, media retrieval | FR-FIL-001/002/003/004, C-017/C-018 | P0 | Experimental at planning; classify/hash/retain | TC-FR-FIL-001-*, TC-FR-FIL-002-*, TC-FR-FIL-003-*, TC-FR-FIL-004-* |
| 14 | PTY REST/WebSocket tickets/terminal UI | Optional owner-gated capability; ADR-023, C-019 | P2 | Experimental; disabled unless owner approves | Added contract/case under change control; blocked now |
| 15 | MCP status/resources and configuration surfaces | FR-MCP-001/002, C-020 | P0 (read-only status); execution P2 disabled | Experimental; execution disabled | TC-FR-MCP-001-*, TC-FR-MCP-002-* (with default-disabled expectation) |
| 16 | Session export/import | FR-MEM-004, C-004/C-027 | P2 | Experimental export; sanitized export only | Existing deletion/export IDs plus added conformance case |
| 17 | Push/background notifications | Optional; ADR-026 | P2 | Build/release-specific; in-app baseline | Added conformance case if adopted; blocked now |
| 18 | Health/metrics/degraded status | FR-OPS-001, FR-ADM-001, C-029 | P0 | Internal; minimal safe projection only | TC-FR-OPS-001-*, TC-FR-ADM-001-* |

Note: requirement IDs not mentioned in a row (e.g., overall provider routing) are verified by their own detailed test rows; this table is the client/server contract surface, not the whole product traceability matrix.

## 7. Session/message ↔ task/run identity and admission contract (C-006/C-007)

Implementation rules (semantics frozen; exact wire mapping pin-gated):

1. Store OpenCode session/message/part IDs only in client projection/mapping tables; IOAIS task/run/attempt IDs remain independent.
2. A single client admission request with a given idempotency key maps to **at most one** logical task admission; mapping creation, task creation and outbox event creation occur in one transaction.
3. `prompt`/message submission returns an admission receipt (`accepted` or `queued`/`blocked`/`degraded`) and never implies model completion.
4. Fork creates a new client session mapping with no shared mutable task state.
5. Delete/archive of a client session does not cascade into destroying audit/evidence or a running task lineage; task retention follows C-035.
6. Orphan mappings and crash boundaries are detectable and reconcilable; stale mapping writes fail.
7. Native tool/permission events reference IOAIS tool-invocation/approval IDs and must not fabricate success or completion.

## 8. Event stream, snapshot reconciliation and recovery

1. Authoritative state = durable relational records exposed via REST/snapshot endpoints (C-010). SSE/events are low-latency projections only (ADR-013).
2. On connect/reconnect/background-resume: resubscribe, refresh session/message/permission/form snapshots, reconcile versions/cursors/IDs, then apply live events.
3. Bounded buffers; slow consumer overflow emits a gap indicator requiring resync; events can be lost, duplicated or arrive after reconnect.
4. Deduplication by event ID/cursor/version where available; monotonic per-session ordering applied when supported; never assume global ordering.
5. Unknown/experimental durable-log cursors are optional enhancements and cannot be the sole recovery foundation.
6. Cancellation acknowledgement (`cancel_requested`) is distinct from a confirmed terminal state; timeout/network ambiguity is resolved against durable state before retry of non-idempotent actions.
7. Side-effect operations are idempotent by key; if an outcome is unknown, expose `unknown_outcome` rather than guessing.

## 9. Security boundary requirements for the integration

- Do not expose the existing loopback-only IOAIS control-plane API (`src/server.mjs`) to the Android client or public network; preserve its token principals, server-derived roles, CSRF/origin checks, rate limits and loopback binding.
- The OpenCode-facing bridge/gateway is a separate trust boundary with explicit auth (C-002), TLS for non-loopback, strict origin/CORS, server-side authorization, request-size limits and rate limiting.
- Client credentials/pairing codes/session tokens never reach model workers/providers, logs, events, evidence or docs; tokens stored hashed/reference-only.
- Provider/model catalog projection exposes only qualified eligible models and safe metadata; no provider key, internal endpoint or entitlement claim leaks.
- Attachments follow C-017/C-018: content validation, hashing, classification, quarantine/anti-injection, bounded storage, explicit retention/deletion.
- Permission UI is presentation; IOAIS policy/approval ledger remains authoritative; unsupported approval states fail closed.
- PTY/terminal and MCP execution remain disabled unless separately owner-approved with sandbox/egress proof.
- No forwarding of arbitrary client headers or raw provider errors to the app.

## 10. Conformance test plan (design; execution gated)

Detailed positive/negative/boundary cases already exist for CON-*, SES-*, FIL-*, MCP-* and related requirements in `P12_DETAILED_TEST_SPECIFICATIONS_AND_FIXTURES.md`. P2 adds the following contract-suite structure and fixtures:

- **Fixtures:** `FX-COMPAT-VALID`, `FX-COMPAT-INCOMPATIBLE`, `FX-AUTH-*`, `FX-SESSION-OWNED`, `FX-MSG-1/2`, `FX-EVENT-STREAM`, `FX-EVENT-GAP`, `FX-RESTART`, `FX-BOUNDARY-LOOPBACK`, `FX-FILE-*`, `FX-DATA-*`. Exact wire fixture files are generated only from PIN-007/008 and stored with schema digest.
- **Suite groups:** handshake/pin; pairing/auth/revocation; session/message CRUD and paging; admission idempotency and mapping; full transcript part types; event streaming/overflow/reconnect/resync; permission/form bridge; tool lifecycle projection; catalog/filter truthfulness; attachments/blob lifecycle; health/minimal errors; experimental route gating; security redaction; restart/crash recovery.
- **Negative/boundary emphasis:** wrong schema digest; adjacent unsupported version; expired/replayed pairing code; cross-origin/cookie tampering; duplicate/out-of-order events; server restart mid-response; stale mapping race; large/oversized transcript; unknown part type; spoofed attachment; session deletion vs blob retention; stale/duplicate permission reply; PTY disabled bypass attempt.
- **Real-device acceptance:** owner-gated after exact pin capture and safe isolated environment; records redacted screenshots/video and reviewer sign-off; cannot run during planning.
- **Test ID rule:** existing 270 IDs map by requirement; any P2-specific contract case added later gets a new stable ID under change control and must not collide with frozen IDs.

## 11. Exit criteria, gates and blocked items

### P2 planning exit (met when)
- Pin fields and safe capture procedure documented. ✔
- Compatibility/conformance surface, contracts mapping, security boundary, event/recovery rules, tests and upgrade/rollback policy documented. ✔
- Blocked fields explicitly recorded. ✔

### P2 implementation exit (future; NOT met)
- PIN-001..012 captured and manifest approved.
- Schema snapshots/digests and generated fixtures committed.
- Chosen integration option proven through contract suite and security review.
- ABI/client behavior proven on exact Android build in owner-authorized isolated environment.
- No P0 surface unaccounted; experimental routes gated and tested.

### Blocked / owner-only items
| ID | Item | Owner/evidence dependency | Safe behavior meanwhile |
|---|---|---|---|
| P2-B1 | Exact Android package/build/channel (PIN-001..004) | Owner device capture | Treat all client builds as unpinned; no real-device integration claims |
| P2-B2 | Matching server/plugin/API/event schema (PIN-005..010) | Official release inspection after B1 | Mock fixtures only; no hard-coded route assumptions |
| P2-B3 | Real-device contract acceptance | Owner-authorized test environment/device | Mark device tests `BLOCKED`, not passed |
| P2-B4 | PTY/terminal and external MCP execution | Owner scope/security approval | Disabled |
| P2-B5 | Push/background notification integration | Optional later scope decision | In-app status only |

## 12. Explicit non-actions

This plan changes documentation only. It does not read or modify the installed Android app, install a plugin, change OpenCode configuration, connect a provider, touch credentials, run live inference/network tests against a live server, modify implementation code/migrations/DB/session, update PR #7, stage/deploy or execute MCP.
