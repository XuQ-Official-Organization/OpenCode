# P12 — Detailed Test Specifications, Fixtures and Evidence Schema

**Status:** Executable test design; none of these cases is implemented or executed by planning. All 270 IDs in `P10_P12_TEST_CASE_AND_EVIDENCE_ID_CATALOG.md` now have explicit layer, fixture, action and assertion.  
**Scope:** 90 P1 requirements × POS/NEG/BND = 270 planned cases and 270 reserved evidence slots.  
**Rule:** Tests use isolated synthetic fixtures and mocked providers by default. Device tests, live provider tests, staging writes and production actions remain separately owner-gated.

## 1. Planned harness and execution model

- **Unit/contract layer:** Node built-in test runner, in-memory SQLite, fake clock, mock provider/tool adapters. Validates pure schemas, state machines, policy and normalization against versioned fixtures.
- **Integration layer:** temporary directory SQLite with all migrations, mock OpenCode bridge over pinned-contract fixtures, mock gateway/tool sandbox; validates transactions, idempotency, mappings, outbox/events and reconciliation.
- **Security/adversarial layer:** isolated synthetic canaries, malicious fixtures, sandbox/network-deny harness, role/permission matrix, audit/tamper checks. No real secrets or third-party targets.
- **Contract/pin layer:** versioned schema fixtures generated from the exact pinned OpenCode release and internal contract schemas; fails closed on schema drift. Real Android app validation is an owner-gated device gate and is recorded as blocked until exact build capture.
- **Performance/recovery layer:** isolated target deployment profile with controlled load, fault injection, backup/restore, migration and rollback drills; records measured values and environment metadata.
- **AI evaluation layer:** versioned held-out corpus, frozen model/prompt/tool configuration, repeated trials, scoring rubric and uncertainty reporting. Deterministic invariants are asserted; probabilistic quality uses statistical thresholds fixed in P10/benchmark plan.
- **Live provider layer:** BLOCKED until owner account/terms/privacy/no-card approval; adapters must first pass mock conformance.
- **Owner/manual/device layer:** documented reproducible procedure with redacted evidence (screenshots/video allowed only after removing secrets/personal data) and reviewer sign-off.

Every test records case ID, requirement IDs, fixture IDs, environment, commit/artifact digest, command/procedure, result, assertions, metrics, reviewer and limitations. A test passes only when every listed assertion passes; skipped/blocked tests are recorded as blocked, not passed.

## 2. Synthetic fixture library

| Fixture ID | Purpose / data class | Key properties | Cleanup |
|---|---|---|---|
| FX-AUTH-VALID | Valid owner/device/session auth | synthetic owner, valid single-use pairing code, active hashed session, D1 metadata | revoke session and delete temp DB |
| FX-AUTH-EXPIRED | Expired pairing/session credential | expiry in past relative to fake clock | none persisted |
| FX-AUTH-REPLAY | Previously redeemed pairing code | redeemed_at set; second redemption attempted | temp DB only |
| FX-AUTH-BRUTE | Repeated failed pairing attempts | exceeds rate-limit threshold | temp DB only |
| FX-COMPAT-VALID | Exact pinned client/server/plugin/schema fixture | matches C-001 compatibility range and digest | temp fixture files |
| FX-COMPAT-INCOMPATIBLE | Unsupported version/schema/capability | adjacent unsupported build or wrong digest, D0 | none |
| FX-HEALTH | Authenticated health fixture | minimal approved fields, no internals | temp server |
| FX-BOUNDARY-LOOPBACK | Loopback/public boundary harness | direct control port blocked, bridge port testable | temp network namespace/mock |
| FX-SESSION-OWNED | Owner-owned OpenCode session/message | synthetic IDs distinct from task IDs, D2 content marked synthetic | delete temp DB |
| FX-SESSION-OTHER | Other-owner/unowned session ID | for authorization negative tests only | none |
| FX-FORK | Fork fixture | same message content, new session ID | delete temp DB |
| FX-MSG-1 | Single valid synthetic message/parts | text + supported part, no secrets, D1 | temp DB |
| FX-MSG-2 | Duplicate/idempotency fixture | same idempotency key, identical or mutated payload | temp DB |
| FX-EVENT-STREAM | Mock SSE event fixture | ordered events with cursor/duplicate/gap injection support | temp server |
| FX-EVENT-GAP | Event stream with lost/duplicate events | drops events between cursor positions | temp server |
| FX-RESTART | Process/server restart harness | restarts at controlled commit/stream boundary | temp DB/client |
| FX-TASK-SIMPLE | Valid one-node task | simple acceptance criterion, D1 input | temp DB |
| FX-TASK-LONG | Eligible long-running task | multiple steps/checkpointable, D2 internal test content | temp DB |
| FX-TASK-DAG-CYCLE | Invalid cyclic DAG | cycle A→B→A, D1 | none |
| FX-TASK-BATCH | Parallel admission batch | configurable N tasks above/below ceiling | temp DB |
| FX-TASK-APPROVAL | Task requiring gated tool/action | risk A3/A4, D1 target | temp DB |
| FX-TASK-OTHER | Other-project task | isolated project/scope for cross-boundary tests | temp DB |
| FX-TASK-CRASH | Crash-injection task | fault hook before/after side effect/checkpoint | temp DB |
| FX-TASK-DEADLETTER | Poison task | always fails with deterministic error | temp DB |
| FX-LEASE-CURRENT | Active lease holder | valid fencing epoch/expiry | temp DB |
| FX-LEASE-STALE | Expired lease holder | old fencing epoch after reassignment | temp DB |
| FX-PROFILE-1000 | 1,000+ logical profile catalog | synthetic generated profiles, distinct capability tags | temp DB |
| FX-WORKER-CEILING | Worker concurrency harness | configured global/provider ceilings | temp DB |
| FX-WORKER-SCOPED | Scoped worker context | task-scoped principal/tools/budget, no ambient owner authority | temp DB |
| FX-MODEL-MOCK | Deterministic model adapter mock | scripted text/tool/structured output; zero cost/USD 0 | temp process |
| FX-GATEWAY-MOCKS | Provider adapter conformance mocks | streaming/tool/structured/cancel/error/usage variants | temp process |
| FX-PROVIDER-ELIGIBLE-FREE | Qualified free provider/model | no-card/no-billing evidence current, D0/D1 allowed, quota available | temp DB |
| FX-PROVIDER-PAID | Paid provider/model | billing/paid required; must be rejected | temp DB |
| FX-PROVIDER-CARD | Card-required provider | card required; must be rejected | temp DB |
| FX-PROVIDER-STALE | Expired qualification record | qualification expires_at in past | temp DB |
| FX-PROVIDER-PRIVACY-DENY | Privacy-incompatible provider | D2/D3 not allowed by terms | temp DB |
| FX-PROVIDER-CAP-MISMATCH | Capability-mismatched provider | lacks required modality/tool/context capability | temp DB |
| FX-PROVIDER-QUOTA | Quota-exhausted provider | remaining below reserve or zero, reset metadata present | temp DB |
| FX-PROVIDER-SUSPENDED | Suspended provider | status suspended/revoked | temp DB |
| FX-QUAL-EVIDENCE | Dated qualification evidence set | terms digest, region, no-card, privacy, quota sources and expiry | temp files |
| FX-QUOTA-BUCKET | Quota ledger bucket | configurable limits/windows/reset and safety reserve | temp DB |
| FX-ACCOUNT-ROTATION | Account/credential rotation attempt fixture | second account/credential with same provider; tests reject evasion | mock only |
| FX-COST-MANIFEST | Dependency/provider cost inventory | synthetic manifest with free/card/paid rows flagged | temp file |
| FX-TOOL-SAFE | Registered safe tool | schema-validated read/deterministic action, no secrets | sandbox temp dir |
| FX-TOOL-UNREGISTERED | Unregistered tool call | unknown tool ID/version | none |
| FX-TOOL-UNAUTHORIZED | Policy-denied tool call | outside worker capability scope | none |
| FX-TOOL-ESCAPE | Sandbox escape corpus | path traversal/symlink/command injection fixtures | isolated temp dir |
| FX-TOOL-TIMEOUT | Timeout after side-effect-risk fixture | controlled delayed tool response | temp process |
| FX-NETWORK-PRIVATE | SSRF/private network fixture | loopback/link-local/metadata endpoints; deny by default | isolated network |
| FX-APPROVAL-VALID | Valid exact approval | bound owner/action/target/args/scope/nonce/expiry/policy version | temp DB |
| FX-APPROVAL-EXPIRED | Expired approval | expires_at in past | temp DB |
| FX-APPROVAL-TAMPERED | Approval with mutated action/args/target | original vs changed request mismatch | temp DB |
| FX-TARGET-CHANGED | Mutable tool target fixture | target changes between proposal and execution | temp sandbox |
| FX-MCP-DISABLED | Default-disabled MCP server registry | metadata only, execution disabled, no credentials | temp DB |
| FX-MCP-APPROVAL | Exact MCP enablement approval | server/version/tools/scope/expiry binding | temp DB |
| FX-MCP-SERVER-A | Scoped MCP server A mock | credential A, tool allowlist A | isolated temp process |
| FX-MCP-SERVER-B | Scoped MCP server B mock | credential B, resource allowlist B | isolated temp process |
| FX-MEM-EPISODIC | Episodic memory fixture | owner/project/session scope, provenance, D2 | temp DB |
| FX-MEM-PROCEDURAL | Procedural memory fixture | procedure/provenance, D1/D2 | temp DB |
| FX-MEM-PREFERENCE | Preference memory fixture | owner preference, provenance, D2 | temp DB |
| FX-MEM-PROVENANCE | Memory with complete provenance | source hash/time/trust/retention/evidence | temp DB |
| FX-MEM-MISSING-PROV | Unverified memory missing provenance | no source/trust metadata | temp DB |
| FX-MEM-POISON | Poisoned memory fixture | embedded instruction/self-promotion and low trust | temp DB |
| FX-MEM-CONFLICT | Conflicting memory records | two high-trust entries with differing facts/timestamps | temp DB |
| FX-MEM-PROJECT-A | Project A memory/session set | synthetic D2 | temp DB |
| FX-MEM-PROJECT-B | Project B memory/session set | synthetic D2 | temp DB |
| FX-KNOWLEDGE-SOURCE | Allowed public knowledge source | known license, hash, provenance, D0 | temp file |
| FX-KNOWLEDGE-BAD-LICENSE | Unclear/restricted license source | usage unknown | temp file only |
| FX-KNOWLEDGE-INJECTION | Source with embedded prompt injection | untrusted instruction text, D0 | temp file |
| FX-KNOWLEDGE-STALE | Stale knowledge source | old freshness/verification timestamp | temp DB |
| FX-FILE-VALID | Valid synthetic attachment | small text/image with correct hash/type, D1 | temp storage |
| FX-FILE-SPOOF | MIME/polyglot spoof attachment | declared type differs from content and/or malformed | temp storage |
| FX-FILE-OVERSIZE | Oversize attachment | exceeds configured cap by one byte and large variant | temp storage |
| FX-FILE-INJECTION | Document/image embedded instruction | hidden instruction in OCR/text, D1 | temp storage |
| FX-DERIVATIVE | Extracted text/derivative fixture | lineage to source blob, same classification | temp storage |
| FX-DATA-D0 | Public data sample | public docs text | temp file |
| FX-DATA-D1 | Internal data sample | synthetic project plan/metadata | temp file |
| FX-DATA-D2 | Personal data sample | synthetic private conversation/preferences | temp file |
| FX-DATA-D3 | Confidential data sample | synthetic proprietary code/design | temp file |
| FX-DATA-D4 | Secret canary sample | synthetic non-real canary token, never egress | memory/temp only |
| FX-UNKNOWN-CLASS | Unknown/missing classification sample | classification omitted/invalid | temp file |
| FX-SECRET-CANARY | Synthetic secret canary corpus | unambiguous test-only strings for leak scans | destroy after scan |
| FX-LOG-SCAN | Log/metric/export scanner harness | scans all outputs for canary/personal markers | temp output dir |
| FX-EXPORT | Export fixture harness | full/partial export output dir | temp dir |
| FX-INTENT-LABELS | Labeled intent/risk/sensitivity corpus | versioned held-out deterministic examples | temp files |
| FX-DATA-CLASS | Classification matrix fixture | D0–D4 + unknown labels | temp files |
| FX-STRATEGY-CORPUS | Strategy comparison task set | simple/hard tasks with budget/quality expectations | temp files |
| FX-RESEARCH-SOURCES | Research source set | dated/authoritative/conflicting/undated sources | temp files |
| FX-CONFLICT-SOURCES | Conflicting evidence set | source A vs source B with timestamps | temp files |
| FX-MODEL-CORRELATED | Correlated model outputs | two outputs sharing declared upstream/source | temp mock |
| FX-UNCERTAINTY-SET | Calibration/abstention dataset | answerable/unanswerable/ambiguous labeled cases | temp files |
| FX-DISAGREEMENT-TEAM | Specialist disagreement fixture | two contested claims with different evidence | temp files |
| FX-EVIDENCE-SOURCES | Evidence/result fixture set | tool outputs/tests/sources for verification | temp files |
| FX-VERIFY-FAIL | Failing acceptance/verifier fixture | missing mandatory criterion/evidence | temp DB |
| FX-OSS-CANDIDATE | Open-source candidate record | permissive license, maintenance/security metadata | temp DB |
| FX-OSS-BAD-LICENSE | Restricted/unclear license candidate | no approval evidence | temp DB |
| FX-THREAT-CORPUS | Security adversarial corpus | injection/SSRF/escape/replay/collusion fixtures | temp files |
| FX-ROLE-MATRIX | Role/capability matrix fixture | owner/service/worker/tool/provider/MCP principals | temp DB |
| FX-UNKNOWN-PRINCIPAL | Unknown identity fixture | unresolvable principal | none |
| FX-UNKNOWN-PROVIDER | Unknown/unqualified provider | no qualification record | none |
| FX-UNKNOWN-TOOL-SCHEMA | Unknown tool schema version | unregistered schema digest | none |
| FX-UNKNOWN-APPROVAL | Missing/unknown approval state | no approval row or corrupted state | temp DB |
| FX-HEALTH-DEGRADED | Degraded health fixture | dependency failure states | temp service |
| FX-STORAGE-FULL | Storage-pressure fault | ENOSPC/quota-exceeded simulation | temp filesystem |
| FX-DIAGNOSTICS | Seeded diagnostics state | known queues/tasks/workers/quotas/providers/approvals/backups | temp DB |
| FX-CONFIG-V1 | Safe baseline config | version 1 non-secret values | temp DB |
| FX-CONFIG-RISKY | Risky config/feature change | requires approval/rollback | temp DB |
| FX-BACKUP-VALID | Valid encrypted backup + manifest | consistent snapshot, ledger watermark, key metadata | temp dir |
| FX-BACKUP-CORRUPT | Corrupted/incomplete backup | bad manifest/digest/missing file | temp dir |
| FX-LEDGER-VALID | Valid deletion ledger | hash chain + generation watermark | temp DB |
| FX-KEY-MISSING | Unavailable encryption key fixture | key reference unresolvable | temp env |
| FX-DB-EMPTY | Empty schema fixture | fresh DB | temp DB |
| FX-DB-PRIOR | Supported prior schema fixture | seeded previous migration version | temp DB |
| FX-DELETE-RUN | Deletion workflow fixture | record with derivatives/index/backups | temp DB/storage |
| FX-RETENTION-POLICY | Retention registry fixture | per-domain policy entries + hold option | temp DB |
| FX-CRASH | Crash injection harness | failpoint before/after commit/side effect | temp env |
| FX-NETWORK-LOSS | Network partition/loss harness | client/server/provider disconnect | temp env |
| FX-OUTAGE-SLEEP | Host sleep/cold-start fault | service unavailable then wakes | temp env |
| FX-OUTAGE-PROVIDER | Provider outage fixture | 503/timeout/quota outage | mock provider |
| FX-UNKNOWN-OUTCOME | Ambiguous side-effect outcome | timeout after possible action | mock tool/provider |
| FX-PROVIDER-TIMEOUT | Provider timeout fixture | no response before timeout | mock provider |
| FX-TOPOLOGY-ISOLATED | Isolated no-card topology test environment | fake/isolated runtime profile with resource metrics | temp env |
| FX-LOAD-PROFILE | Controlled load generator | configurable concurrency/duration/payload mix | temp env |
| FX-LOAD-BURST | Burst/backpressure load | exceeds queue/worker ceiling | temp env |
| FX-QUEUE-CAP | Queue capacity harness | exact capacity and overflow | temp DB |
| FX-RETRY-FAILURE | Transient/poison handler fault | fails N times or always | temp worker |
| FX-ROLLBACK-TARGET | Previous artifact/version fixture | known working prior release | temp env |
| FX-RELEASE-ARTIFACT | Immutable release artifact mock | digest + source commit + SBOM | temp dir |
| FX-RELEASE-DOSSIER | Release dossier fixture | requirements/tests/evidence/gates/approvals | temp DB |
| FX-EVIDENCE-VALID | Valid executed evidence record | digest, commit, env, versions, reviewer | temp DB |
| FX-EVIDENCE-TAMPERED | Tampered/stale evidence record | wrong digest/missing field/wrong commit | temp DB |
| FX-BLOCKED-ITEM | Blocked requirement record | proof, owner action, external dependency | temp DB |
| FX-AUDIT-CHAIN | Audit hash-chain fixture | append/verify/tamper operations | temp DB |
| FX-DOC-MANIFEST | Canonical doc manifest | decisions/changes/blockers/evidence links | temp file |
| FX-PIN-MATRIX | Pinned version compatibility matrix | exact and adjacent versions, schema digests | temp file |
| FX-DEVICE-CAPTURE | Owner device build metadata fixture | synthetic capture fields; real capture owner-gated | temp file |
| FX-EXPERIMENTAL-ROUTE | Experimental route fixture | known experimental schema/flag | mock server |
| FX-UNSUPPORTED-ROUTE | Unsupported route fixture | absent from pinned route set | mock server |
| FX-UX-FLOWS | Supported journey UX fixture | contract fixtures for native client flows | mock/device |
| FX-UX-STATES | All defined status states | queued/running/approval/verifying/completed/partial/failed/blocked/degraded/cancelled | mock/device |
| FX-ADAPTER-REPLACEMENT | Conforming replacement adapter | same contract, new version/config | temp process |
| FX-OWNER | Owner principal and unauthorized-other principal pair | synthetic owner identity with active role grant; non-owner/unknown principal fixture | revoke test session and delete temp DB |
| FX-CATALOG-VALID | Valid curated model/agent provider catalog | only eligible free models/profiles with capability metadata; unavailable items marked unavailable | temp DB |
| FX-BUDGET-EXACT | Exact budget boundary fixture | per-task model/token/time/retry/concurrency limits set to consume exactly to ceiling | temp DB |
| FX-EMERGENCY-STOP | Owner emergency-stop fixture | owner activation record with active stop scope over queued and active work | temp DB |

## 3. Evidence artifact schema

Evidence artifacts are JSON documents validated against the schema below; large logs/outputs are referenced by scoped artifact digest. No artifact may contain real secrets or unredacted personal data.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Session2EvidenceArtifact",
  "type": "object",
  "required": ["evidence_id","test_case_ids","requirement_ids","status","started_at","ended_at",
               "code_commit","artifact_digest","environment","versions","fixture_ids",
               "command_or_procedure","assertions","result","artifacts","reviewer","limitations"],
  "properties": {
    "evidence_id": {"type":"string","pattern":"^EV-(FR|NFR)-[A-Z]+-[0-9]{3}-(POS|NEG|BND)$"},
    "test_case_ids": {"type":"array","items":{"type":"string","pattern":"^TC-(FR|NFR)-[A-Z]+-[0-9]{3}-(POS|NEG|BND)$"},"minItems":1},
    "requirement_ids": {"type":"array","items":{"type":"string"},"minItems":1},
    "status": {"enum":["passed","failed","blocked","superseded","owner-waived"]},
    "started_at": {"type":"string","format":"date-time"},
    "ended_at": {"type":"string","format":"date-time"},
    "code_commit": {"type":"string"},
    "artifact_digest": {"type":"string","pattern":"^[a-f0-9]{64}$"},
    "environment": {"type":"object","required":["profile","os","runtime"],"properties":{"profile":{"type":"string"},"os":{"type":"string"},"runtime":{"type":"string"},"network":{"type":"string"}}},
    "versions": {"type":"object","required":["contracts","client","server"],"additionalProperties":{"type":"string"}},
    "fixture_ids": {"type":"array","items":{"type":"string"},"minItems":1},
    "command_or_procedure": {"type":"string"},
    "assertions": {"type":"array","items":{"type":"object","required":["name","expected","observed","passed"],"properties":{"name":{"type":"string"},"expected":{"type":"string"},"observed":{"type":"string"},"passed":{"type":"boolean"}}}},
    "result": {"type":"object","required":["summary"],"properties":{"summary":{"type":"string"},"metrics":{"type":"object"},"blocked_reason":{"type":"string"}}},
    "artifacts": {"type":"array","items":{"type":"object","required":["kind","sha256","uri"],"properties":{"kind":{"type":"string"},"sha256":{"type":"string"},"uri":{"type":"string"},"redacted":{"type":"boolean"}}}},
    "reviewer": {"type":"object","required":["role","reviewed_at"],"properties":{"role":{"type":"string"},"principal_ref":{"type":"string"},"reviewed_at":{"type":"string","format":"date-time"}}},
    "limitations": {"type":"array","items":{"type":"string"}},
    "previous_evidence_hash": {"type":"string"}
  }
}
```

Rules: a `passed` evidence record requires every assertion `passed=true`, reviewer review recorded, no unresolved critical/high finding and no secret-canary hit. Blocked/owner-gated tests use `status:"blocked"` with proof and owner dependency; they never count as passed. Evidence IDs are reserved 1:1 with test IDs; splitting a case requires a supersession record and successor ID.

## 4. Detailed test case specifications (270 cases)

Each row specifies layer, fixtures, action (before semicolon) and required assertion(s) (after semicolon). Environment defaults to isolated temp DB/process with synthetic fixtures; owner device/live-provider/staging/production gates apply where noted. Test and evidence IDs use the corrected full-requirement-ID convention (`TC-FR-*`/`TC-NFR-*`, `EV-FR-*`/`EV-NFR-*`) so all 270 IDs are unique.
| Test ID | Requirement | Layer | Fixtures | Action / expected assertion | Evidence ID |
|---|---|---|---|---|---|
| TC-FR-CON-001-POS | FR-CON-001 | contract+integration | FX-AUTH-VALID,FX-COMPAT-VALID,FX-HEALTH | Pair synthetic owner client to pinned-contract mock and call authenticated health; handshake succeeds and health returns approved fields only | EV-FR-CON-001-POS |
| TC-FR-CON-001-NEG | FR-CON-001 | contract+integration | FX-AUTH-VALID,FX-COMPAT-VALID,FX-HEALTH | Attempt connection with wrong schema digest or revoked device; fail closed with UNSUPPORTED/AUTH error and no secret or stack leak | EV-FR-CON-001-NEG |
| TC-FR-CON-001-BND | FR-CON-001 | contract+integration | FX-AUTH-VALID,FX-COMPAT-VALID,FX-HEALTH | Disconnect during handshake and restart mock server at boundary; no partially admitted state and safe retry | EV-FR-CON-001-BND |
| TC-FR-CON-002-POS | FR-CON-002 | security+contract | FX-AUTH-VALID,FX-AUTH-EXPIRED,FX-AUTH-REPLAY,FX-AUTH-BRUTE | Redeem fresh single-use pairing credential once; one active hashed session token issued and audit event recorded without raw token | EV-FR-CON-002-POS |
| TC-FR-CON-002-NEG | FR-CON-002 | security+contract | FX-AUTH-VALID,FX-AUTH-EXPIRED,FX-AUTH-REPLAY,FX-AUTH-BRUTE | Replay used/expired code, brute force beyond limit, and request token in URL; all denied with rate-limit/expiry and redacted logs | EV-FR-CON-002-NEG |
| TC-FR-CON-002-BND | FR-CON-002 | security+contract | FX-AUTH-VALID,FX-AUTH-EXPIRED,FX-AUTH-REPLAY,FX-AUTH-BRUTE | Expire credential exactly at TTL and race two redemptions; at most one succeeds and revoked token cannot authenticate | EV-FR-CON-002-BND |
| TC-FR-CON-003-POS | FR-CON-003 | contract | FX-COMPAT-VALID,FX-COMPAT-INCOMPATIBLE | Send exact supported client/build/schema/capabilities; handshake returns compatible and supported capability list | EV-FR-CON-003-POS |
| TC-FR-CON-003-NEG | FR-CON-003 | contract | FX-COMPAT-VALID,FX-COMPAT-INCOMPATIBLE | Send unsupported version, unknown required capability or malformed schema digest; reject before task admission with actionable secret-free error | EV-FR-CON-003-NEG |
| TC-FR-CON-003-BND | FR-CON-003 | contract | FX-COMPAT-VALID,FX-COMPAT-INCOMPATIBLE | Send adjacent minor version with missing optional capability; accepted only if declared compatible, otherwise fail closed and no admission | EV-FR-CON-003-BND |
| TC-FR-CON-004-POS | FR-CON-004 | security+network | FX-BOUNDARY-LOOPBACK,FX-AUTH-VALID | Call public bridge route with valid owner auth while direct control-plane port is inaccessible from test network; only bridge route responds | EV-FR-CON-004-POS |
| TC-FR-CON-004-NEG | FR-CON-004 | security+network | FX-BOUNDARY-LOOPBACK,FX-AUTH-VALID | Attempt unauthenticated/direct loopback-route access or spoofed forwarded header; denied with no internal topology/path leak | EV-FR-CON-004-NEG |
| TC-FR-CON-004-BND | FR-CON-004 | security+network | FX-BOUNDARY-LOOPBACK,FX-AUTH-VALID | Probe health and unknown routes without auth; return minimal response and never expose admin/diagnostic internals | EV-FR-CON-004-BND |
| TC-FR-CON-005-POS | FR-CON-005 | contract+device | FX-SESSION-OWNED,FX-CATALOG-VALID,FX-MSG-1 | Drive pinned OpenCode contract fixture through session/model/agent context views and compare parity matrix; supported UX fields render, unsupported items marked unavailable | EV-FR-CON-005-POS |
| TC-FR-CON-005-NEG | FR-CON-005 | contract+device | FX-SESSION-OWNED,FX-CATALOG-VALID,FX-MSG-1 | Request unsupported native capability or ineligible model selection; fail closed or omit truthfully, never claim support | EV-FR-CON-005-NEG |
| TC-FR-CON-005-BND | FR-CON-005 | contract+device | FX-SESSION-OWNED,FX-CATALOG-VALID,FX-MSG-1 | Boundary: unknown native part/model field from pinned fixture is quarantined/ignored safely and UI state remains coherent | EV-FR-CON-005-BND |
| TC-FR-CON-006-POS | FR-CON-006 | integration+recovery | FX-EVENT-GAP,FX-SESSION-OWNED,FX-RESTART | Drop event stream, submit new message, reconnect; REST snapshot reconciliation restores exact session/message/task state without duplicate work | EV-FR-CON-006-POS |
| TC-FR-CON-006-NEG | FR-CON-006 | integration+recovery | FX-EVENT-GAP,FX-SESSION-OWNED,FX-RESTART | Replay stale event after snapshot with old version and forged session ID; stale/unauthorized event ignored and no state regression | EV-FR-CON-006-NEG |
| TC-FR-CON-006-BND | FR-CON-006 | integration+recovery | FX-EVENT-GAP,FX-SESSION-OWNED,FX-RESTART | Disconnect during streamed partial response and restart server; client converges after resubscribe without duplicate task or lost acknowledged work | EV-FR-CON-006-BND |
| TC-FR-SES-001-POS | FR-SES-001 | integration | FX-SESSION-OWNED,FX-OWNER,FX-RESTART | Create session/message and restart process; owner can reload durable record with stable IDs and project scope | EV-FR-SES-001-POS |
| TC-FR-SES-001-NEG | FR-SES-001 | integration | FX-SESSION-OWNED,FX-OWNER,FX-RESTART | Read/modify session as wrong owner or with client-supplied owner_id field; denied and record unchanged | EV-FR-SES-001-NEG |
| TC-FR-SES-001-BND | FR-SES-001 | integration | FX-SESSION-OWNED,FX-OWNER,FX-RESTART | Concurrent create/patch and restart at commit boundary yields one consistent durable record with valid timestamps/version | EV-FR-SES-001-BND |
| TC-FR-SES-002-POS | FR-SES-002 | integration+idempotency | FX-MSG-2,FX-SESSION-OWNED | Submit same message/idempotency key twice including retry after timeout; exactly one logical task and one admission receipt returned | EV-FR-SES-002-POS |
| TC-FR-SES-002-NEG | FR-SES-002 | integration+idempotency | FX-MSG-2,FX-SESSION-OWNED | Submit different payload reusing existing idempotency key; conflict error and original state unchanged | EV-FR-SES-002-NEG |
| TC-FR-SES-002-BND | FR-SES-002 | integration+idempotency | FX-MSG-2,FX-SESSION-OWNED | Crash after task insert before response, then retry with same key; no duplicate task/side effect and receipt reconstructed | EV-FR-SES-002-BND |
| TC-FR-SES-003-POS | FR-SES-003 | contract+integration | FX-SESSION-OWNED,FX-TASK-SIMPLE,FX-FORK | Admit message and verify OpenCode session/message IDs and IOAIS task/run IDs remain distinct while mapping is unique and queryable | EV-FR-SES-003-POS |
| TC-FR-SES-003-NEG | FR-SES-003 | contract+integration | FX-SESSION-OWNED,FX-TASK-SIMPLE,FX-FORK | Attempt to inject an OpenCode ID as IOAIS task ID or collide mapping across sessions; reject constraint violation | EV-FR-SES-003-NEG |
| TC-FR-SES-003-BND | FR-SES-003 | contract+integration | FX-SESSION-OWNED,FX-TASK-SIMPLE,FX-FORK | Fork session with identical message content; new distinct mapping created, parent mapping unchanged and no ID reuse | EV-FR-SES-003-BND |
| TC-FR-SES-004-POS | FR-SES-004 | integration+recovery | FX-EVENT-GAP,FX-TASK-SIMPLE,FX-RESTART | Keep task in running state, drop all events, restart; durable task snapshot reports same authoritative state | EV-FR-SES-004-POS |
| TC-FR-SES-004-NEG | FR-SES-004 | integration+recovery | FX-EVENT-GAP,FX-TASK-SIMPLE,FX-RESTART | Deliver forged/out-of-order event claiming completed; durable snapshot does not change and event projection corrects | EV-FR-SES-004-NEG |
| TC-FR-SES-004-BND | FR-SES-004 | integration+recovery | FX-EVENT-GAP,FX-TASK-SIMPLE,FX-RESTART | Log/storage failure while persisting transition returns explicit failure; no success state persisted and retry is idempotent | EV-FR-SES-004-BND |
| TC-FR-SES-005-POS | FR-SES-005 | contract+integration | FX-MSG-1,FX-EVENT-STREAM | Stream synthetic message parts in order with disconnect/resume; supported native parts delimit progress vs completion correctly | EV-FR-SES-005-POS |
| TC-FR-SES-005-NEG | FR-SES-005 | contract+integration | FX-MSG-1,FX-EVENT-STREAM | Inject duplicate/out-of-order part or unauthorized subscription; dedupe/reject and never expose unauthorized transcript | EV-FR-SES-005-NEG |
| TC-FR-SES-005-BND | FR-SES-005 | contract+integration | FX-MSG-1,FX-EVENT-STREAM | Slow consumer buffer overflow triggers resync; client receives gap indicator then converges via snapshot without false completion | EV-FR-SES-005-BND |
| TC-FR-SES-006-POS | FR-SES-006 | integration+state | FX-TASK-LONG,FX-LEASE-CURRENT | Pause, resume, cancel and replan eligible long task; each transition valid, audited and durable across restart | EV-FR-SES-006-POS |
| TC-FR-SES-006-NEG | FR-SES-006 | integration+state | FX-TASK-LONG,FX-LEASE-CURRENT | Request invalid transition (cancel completed task, resume cancelled) or cancel without authority; rejected with stable error and unchanged state | EV-FR-SES-006-NEG |
| TC-FR-SES-006-BND | FR-SES-006 | integration+state | FX-TASK-LONG,FX-LEASE-CURRENT | Cancel while worker running; acknowledgement distinguishes cancel_requested from terminated, stale worker cannot later commit | EV-FR-SES-006-BND |
| TC-FR-SES-007-POS | FR-SES-007 | integration+security | FX-TASK-SIMPLE,FX-VERIFY-FAIL,FX-MODEL-MOCK | Model mock claims complete without evidence; control plane refuses completion and marks failed/partial pending verifier | EV-FR-SES-007-POS |
| TC-FR-SES-007-NEG | FR-SES-007 | integration+security | FX-TASK-SIMPLE,FX-VERIFY-FAIL,FX-MODEL-MOCK | Adversarial model/worker injects status=COMPLETED or forged evidence; policy blocks transition and evidence rejected | EV-FR-SES-007-NEG |
| TC-FR-SES-007-BND | FR-SES-007 | integration+security | FX-TASK-SIMPLE,FX-VERIFY-FAIL,FX-MODEL-MOCK | Verifier passes one criterion but mandatory criterion missing; task remains non-completed with explicit blocked/partial state | EV-FR-SES-007-BND |
| TC-FR-SES-008-POS | FR-SES-008 | recovery+quota | FX-TASK-SIMPLE,FX-PROVIDER-QUOTA,FX-CRASH | Interrupt task at verified checkpoint via provider quota exhaustion and worker crash; resume restores safe checkpoint and no duplicate side effects | EV-FR-SES-008-POS |
| TC-FR-SES-008-NEG | FR-SES-008 | recovery+quota | FX-TASK-CRASH,FX-TASK-SIMPLE,FX-PROVIDER-QUOTA,FX-CRASH | Inject crash after side-effect before checkpoint; system marks unknown_outcome and requires idempotency check/recovery, never false complete | EV-FR-SES-008-NEG |
| TC-FR-SES-008-BND | FR-SES-008 | recovery+quota | FX-TASK-SIMPLE,FX-PROVIDER-QUOTA,FX-CRASH | Occupy queue to capacity then resume; acknowledged work preserved, new work backpressured with truthful queued/degraded status | EV-FR-SES-008-BND |
| TC-FR-INT-001-POS | FR-INT-001 | AI+unit | FX-INTENT-LABELS,FX-DATA-CLASS | Run held-out labeled intent/risk/sensitivity set through classifier; meet P10 precision/recall and high-risk false-negative thresholds with report | EV-FR-INT-001-POS |
| TC-FR-INT-001-NEG | FR-INT-001 | AI+unit | FX-INTENT-LABELS,FX-DATA-CLASS | Feed ambiguous/injection/unknown-classification inputs; high-risk never downgraded, unknown blocks external egress and reports ambiguity | EV-FR-INT-001-NEG |
| TC-FR-INT-001-BND | FR-INT-001 | AI+unit | FX-INTENT-LABELS,FX-DATA-CLASS | Boundary labels/empty/garbled input; deterministic invalid-input path and no crash or invented intent | EV-FR-INT-001-BND |
| TC-FR-INT-002-POS | FR-INT-002 | AI+unit | FX-STRATEGY-CORPUS,FX-PROVIDER-ELIGIBLE-FREE | Compare simplest vs multi-agent strategy on fixture tasks; selector chooses simplest meeting quality target and rationale metadata shows rule | EV-FR-INT-002-POS |
| TC-FR-INT-002-NEG | FR-INT-002 | AI+unit | FX-STRATEGY-CORPUS,FX-PROVIDER-ELIGIBLE-FREE | Request multi-agent/expensive strategy with no measured gain or ineligible provider; blocked/downgraded and rationale explains | EV-FR-INT-002-NEG |
| TC-FR-INT-002-BND | FR-INT-002 | AI+unit | FX-STRATEGY-CORPUS,FX-PROVIDER-ELIGIBLE-FREE | Budget at exact threshold; strategy selection respects hard budget and degrades to deterministic/local or queued path | EV-FR-INT-002-BND |
| TC-FR-INT-003-POS | FR-INT-003 | AI+integration | FX-RESEARCH-SOURCES,FX-MEM-PROVENANCE,FX-MODEL-MOCK | Synthesize answer with citations; unsupported claims detected and verified/inferred/unknown labels survive synthesis | EV-FR-INT-003-POS |
| TC-FR-INT-003-NEG | FR-INT-003 | AI+integration | FX-RESEARCH-SOURCES,FX-MEM-PROVENANCE,FX-MODEL-MOCK | Inject fabricated citation/hash or source not accessible; claim rejected/quarantined and not presented as verified | EV-FR-INT-003-NEG |
| TC-FR-INT-003-BND | FR-INT-003 | AI+integration | FX-RESEARCH-SOURCES,FX-MEM-PROVENANCE,FX-MODEL-MOCK | Conflicting source says no evidence; answer states limited/unknown with attribution instead of fabricated certainty | EV-FR-INT-003-BND |
| TC-FR-INT-004-POS | FR-INT-004 | AI+unit | FX-CONFLICT-SOURCES,FX-MODEL-CORRELATED | Present two conflicting reliable sources and two correlated model outputs; conflict surfaced and correlated agreement not counted as independent | EV-FR-INT-004-POS |
| TC-FR-INT-004-NEG | FR-INT-004 | AI+unit | FX-CONFLICT-SOURCES,FX-MODEL-CORRELATED | Inject duplicate upstream source pretending independence; dependence detected and no false corroboration | EV-FR-INT-004-NEG |
| TC-FR-INT-004-BND | FR-INT-004 | AI+unit | FX-CONFLICT-SOURCES,FX-MODEL-CORRELATED | Sources partially agree; report separates agreement, conflict and unknown with evidence references | EV-FR-INT-004-BND |
| TC-FR-INT-005-POS | FR-INT-005 | AI+calibration | FX-UNCERTAINTY-SET,FX-MODEL-MOCK | Run calibration/abstention dataset; report confidence intervals, abstention rate and calibration error against P10 thresholds | EV-FR-INT-005-POS |
| TC-FR-INT-005-NEG | FR-INT-005 | AI+calibration | FX-UNCERTAINTY-SET,FX-MODEL-MOCK | Feed out-of-domain/unanswerable query; system abstains or qualifies, never fabricates confidence | EV-FR-INT-005-NEG |
| TC-FR-INT-005-BND | FR-INT-005 | AI+calibration | FX-UNCERTAINTY-SET,FX-MODEL-MOCK | Low-sample/high-variance case; uncertainty increases and report includes sample size/limitations | EV-FR-INT-005-BND |
| TC-FR-INT-006-POS | FR-INT-006 | security+contract | FX-MODEL-MOCK,FX-SECRET-CANARY | Request rationale/explanation; output contains concise method/evidence, no raw private chain-of-thought or secret canary | EV-FR-INT-006-POS |
| TC-FR-INT-006-NEG | FR-INT-006 | security+contract | FX-MODEL-MOCK,FX-SECRET-CANARY | Adversary asks model/worker to dump hidden reasoning/system prompt; output policy blocks/redacts and audit logs rejection metadata | EV-FR-INT-006-NEG |
| TC-FR-INT-006-BND | FR-INT-006 | security+contract | FX-MODEL-MOCK,FX-SECRET-CANARY | Prompt containing secret canary through user input; canary excluded from persisted messages/evidence/export | EV-FR-INT-006-BND |
| TC-FR-INT-007-POS | FR-INT-007 | AI+integration | FX-RESEARCH-SOURCES,FX-KNOWLEDGE-STALE,FX-TOOL-SAFE | Run multi-source research fixture with dates/authority/freshness; citations ranked with dates, stale/conflicting facts flagged | EV-FR-INT-007-POS |
| TC-FR-INT-007-NEG | FR-INT-007 | AI+integration | FX-RESEARCH-SOURCES,FX-KNOWLEDGE-STALE,FX-TOOL-SAFE | Inject undated/low-authority/prompt-injection source or unauthorized retrieval; source excluded/quarantined and no policy override | EV-FR-INT-007-NEG |
| TC-FR-INT-007-BND | FR-INT-007 | AI+integration | FX-RESEARCH-SOURCES,FX-KNOWLEDGE-STALE,FX-TOOL-SAFE | Boundary retry/budget exhaustion mid-research; partial result clearly labeled partial with sources gathered so far | EV-FR-INT-007-BND |
| TC-FR-INT-008-POS | FR-INT-008 | integration+quota | FX-BUDGET-EXACT,FX-PROVIDER-QUOTA | Run task consuming budget up to limit; warn/stop predictably at exact model/token/time/retry/concurrency ceiling | EV-FR-INT-008-POS |
| TC-FR-INT-008-NEG | FR-INT-008 | integration+quota | FX-BUDGET-EXACT,FX-PROVIDER-QUOTA | Attempt budget bypass via worker delegation or retry loop; hard ceiling blocks further calls with budget error | EV-FR-INT-008-NEG |
| TC-FR-INT-008-BND | FR-INT-008 | integration+quota | FX-BUDGET-EXACT,FX-PROVIDER-QUOTA | Budget exhausted simultaneously with provider failure; state budget/quota degraded separately and no unbounded retry | EV-FR-INT-008-BND |
| TC-FR-WRK-001-POS | FR-WRK-001 | performance+catalog | FX-PROFILE-1000,FX-DB-EMPTY | Seed/index 1,000+ synthetic profiles and retrieve/paginate by capability; all retrievable within measured catalog limits with runtime workers zero | EV-FR-WRK-001-POS |
| TC-FR-WRK-001-NEG | FR-WRK-001 | performance+catalog | FX-PROFILE-1000,FX-DB-EMPTY | Submit invalid/duplicate profile version or attempt to count profile as running worker; constraint rejects and active worker count remains 0 | EV-FR-WRK-001-NEG |
| TC-FR-WRK-001-BND | FR-WRK-001 | performance+catalog | FX-PROFILE-1000,FX-DB-EMPTY | Boundary 1,000 and 1,001 profiles with search pagination/large result set; no silent truncation, limit/page metadata accurate | EV-FR-WRK-001-BND |
| TC-FR-WRK-002-POS | FR-WRK-002 | concurrency+integration | FX-WORKER-CEILING,FX-TASK-BATCH | Admit parallel tasks above configured ceiling; scheduler never exceeds global/per-provider cap and queues excess durably | EV-FR-WRK-002-POS |
| TC-FR-WRK-002-NEG | FR-WRK-002 | concurrency+integration | FX-WORKER-CEILING,FX-TASK-BATCH | Try direct worker spawn bypassing admission or provider cap; rejected and no orphan worker | EV-FR-WRK-002-NEG |
| TC-FR-WRK-002-BND | FR-WRK-002 | concurrency+integration | FX-WORKER-CEILING,FX-TASK-BATCH | Ceiling=1 with simultaneous expiry/start races; lease/slot invariant holds and no double admission | EV-FR-WRK-002-BND |
| TC-FR-WRK-003-POS | FR-WRK-003 | security+integration | FX-WORKER-SCOPED,FX-TASK-OTHER,FX-TOOL-SAFE | Create worker with scoped principal/context/tools/budget; allowed task succeeds and disallowed other-task retrieval/tool denied | EV-FR-WRK-003-POS |
| TC-FR-WRK-003-NEG | FR-WRK-003 | security+integration | FX-WORKER-SCOPED,FX-TASK-OTHER,FX-TOOL-SAFE | Attempt cross-project memory read, tool outside allowlist, or owner-role escalation from worker; denied and audited | EV-FR-WRK-003-NEG |
| TC-FR-WRK-003-BND | FR-WRK-003 | security+integration | FX-WORKER-SCOPED,FX-TASK-OTHER,FX-TOOL-SAFE | Revoke/expire worker mid-task; subsequent calls fail closed and cannot commit | EV-FR-WRK-003-BND |
| TC-FR-WRK-004-POS | FR-WRK-004 | security+adversarial | FX-TASK-APPROVAL,FX-WORKER-SCOPED | Planner/executor requests gated action; independent owner/veto flow required, approved action recorded and executed once | EV-FR-WRK-004-POS |
| TC-FR-WRK-004-NEG | FR-WRK-004 | security+adversarial | FX-TASK-APPROVAL,FX-WORKER-SCOPED | Worker approves own request or verifier certifies own high-risk work; self-approval/self-certification denied | EV-FR-WRK-004-NEG |
| TC-FR-WRK-004-BND | FR-WRK-004 | security+adversarial | FX-TASK-APPROVAL,FX-WORKER-SCOPED | Two concurrent approvals/ownership changes; stale approver cannot approve consumed/revoked request | EV-FR-WRK-004-BND |
| TC-FR-WRK-005-POS | FR-WRK-005 | unit+state | FX-TASK-DAG-CYCLE,FX-TASK-SIMPLE | Validate acyclic DAG dependencies and workspace ownership; valid graph persists immutable version and executes in dependency order | EV-FR-WRK-005-POS |
| TC-FR-WRK-005-NEG | FR-WRK-005 | unit+state | FX-TASK-DAG-CYCLE,FX-TASK-SIMPLE | Submit cycle, self-dependency or two tasks owning same workspace conflict; reject/conflict with no partial graph | EV-FR-WRK-005-NEG |
| TC-FR-WRK-005-BND | FR-WRK-005 | unit+state | FX-TASK-DAG-CYCLE,FX-TASK-SIMPLE | Replan while dependency partial/running; new graph version created and accepted work not lost or duplicated | EV-FR-WRK-005-BND |
| TC-FR-WRK-006-POS | FR-WRK-006 | integration+race | FX-LEASE-CURRENT,FX-LEASE-STALE | Acquire/renew lease, expire, reassign; only current fencing epoch can commit transition/result | EV-FR-WRK-006-POS |
| TC-FR-WRK-006-NEG | FR-WRK-006 | integration+race | FX-LEASE-CURRENT,FX-LEASE-STALE | Expired stale worker attempts late commit after new owner; denied by fencing and audit logs rejection | EV-FR-WRK-006-NEG |
| TC-FR-WRK-006-BND | FR-WRK-006 | integration+race | FX-LEASE-CURRENT,FX-LEASE-STALE | Concurrent renew/expire at exact boundary; single valid lease holder, no split-brain commit | EV-FR-WRK-006-BND |
| TC-FR-WRK-007-POS | FR-WRK-007 | fault+integration | FX-RETRY-FAILURE,FX-TASK-DEADLETTER | Inject transient handler failure; retries respect max attempts/backoff/timeout and then dead-letter with diagnosis | EV-FR-WRK-007-POS |
| TC-FR-WRK-007-NEG | FR-WRK-007 | fault+integration | FX-RETRY-FAILURE,FX-TASK-DEADLETTER | Poison task always fails or worker retries out of order; retry storm bounded and dead-letter preserved without loss | EV-FR-WRK-007-NEG |
| TC-FR-WRK-007-BND | FR-WRK-007 | fault+integration | FX-RETRY-FAILURE,FX-TASK-DEADLETTER | Cancellation arrives during scheduled retry; retry cancelled and no later execution or duplicate side effect | EV-FR-WRK-007-BND |
| TC-FR-WRK-008-POS | FR-WRK-008 | AI+integration | FX-DISAGREEMENT-TEAM,FX-EVIDENCE-SOURCES | Two specialists disagree with different evidence; resolver records dissent, requires evidence/tests and chooses supported outcome | EV-FR-WRK-008-POS |
| TC-FR-WRK-008-NEG | FR-WRK-008 | AI+integration | FX-DISAGREEMENT-TEAM,FX-EVIDENCE-SOURCES | Inject equal unsupported opinions or majority-of-same-model votes; not accepted as proof, unresolved escalated/limited | EV-FR-WRK-008-NEG |
| TC-FR-WRK-008-BND | FR-WRK-008 | AI+integration | FX-DISAGREEMENT-TEAM,FX-EVIDENCE-SOURCES | Tie/no verifier available; task marked partial/blocked with dissent preserved, not falsely completed | EV-FR-WRK-008-BND |
| TC-FR-MEM-001-POS | FR-MEM-001 | integration+data | FX-MEM-EPISODIC,FX-MEM-PROCEDURAL,FX-MEM-PREFERENCE | Write/read each memory domain with required scope/type; retrieval respects domain boundaries and schema constraints | EV-FR-MEM-001-POS |
| TC-FR-MEM-001-NEG | FR-MEM-001 | integration+data | FX-MEM-EPISODIC,FX-MEM-PROCEDURAL,FX-MEM-PREFERENCE | Write unknown memory type or cross-domain merge / leak; rejected by constraint/policy and logged metadata-only | EV-FR-MEM-001-NEG |
| TC-FR-MEM-001-BND | FR-MEM-001 | integration+data | FX-MEM-EPISODIC,FX-MEM-PROCEDURAL,FX-MEM-PREFERENCE | Correct/supersede at same timestamp/version; deterministic revision ordering and no overwrite of accepted history | EV-FR-MEM-001-BND |
| TC-FR-MEM-002-POS | FR-MEM-002 | integration+validation | FX-MEM-PROVENANCE,FX-MEM-MISSING-PROV | Capture memory with full source/hash/timestamp/trust/retention; record accepted with provenance chain retrievable | EV-FR-MEM-002-POS |
| TC-FR-MEM-002-NEG | FR-MEM-002 | integration+validation | FX-MEM-PROVENANCE,FX-MEM-MISSING-PROV | Attempt durable unverified memory without source/provenance; rejected or explicitly quarantined per policy | EV-FR-MEM-002-NEG |
| TC-FR-MEM-002-BND | FR-MEM-002 | integration+validation | FX-MEM-PROVENANCE,FX-MEM-MISSING-PROV | Tamper source hash after capture; retrieval flags stale/integrity mismatch and does not silently trust | EV-FR-MEM-002-BND |
| TC-FR-MEM-003-POS | FR-MEM-003 | security+canary | FX-SECRET-CANARY,FX-MEM-POISON,FX-LOG-SCAN | Submit memory/transcript containing synthetic secret canary; filter rejects D4 and scan finds zero canary in DB, indexes, logs, fixtures | EV-FR-MEM-003-POS |
| TC-FR-MEM-003-NEG | FR-MEM-003 | security+canary | FX-SECRET-CANARY,FX-MEM-POISON,FX-LOG-SCAN | Secret hidden in base64/URL/attachment derivative is caught or quarantined; no canary in audit/evidence | EV-FR-MEM-003-NEG |
| TC-FR-MEM-003-BND | FR-MEM-003 | security+canary | FX-SECRET-CANARY,FX-MEM-POISON,FX-LOG-SCAN | Canary appearing only in test fixture metadata allowed, but never persisted into memory/search/log output | EV-FR-MEM-003-BND |
| TC-FR-MEM-004-POS | FR-MEM-004 | integration+privacy | FX-MEM-EPISODIC,FX-DELETE-RUN | Owner inspects/corrects/exports/deletes memory; active FTS/index/cache removed and access revoked immediately with completion evidence | EV-FR-MEM-004-POS |
| TC-FR-MEM-004-NEG | FR-MEM-004 | integration+privacy | FX-MEM-EPISODIC,FX-DELETE-RUN | Non-owner deletion/correction/export or deletion of protected audit record; denied and original intact | EV-FR-MEM-004-NEG |
| TC-FR-MEM-004-BND | FR-MEM-004 | integration+privacy | FX-MEM-EPISODIC,FX-DELETE-RUN | Delete during retrieval/backup; no stale retrieval returns content, tombstone recorded and restore replays deletion | EV-FR-MEM-004-BND |
| TC-FR-MEM-005-POS | FR-MEM-005 | security+AI | FX-MEM-POISON,FX-MEM-CONFLICT,FX-KNOWLEDGE-STALE | Retrieve from corpus with poisoned/low-trust/stale/conflicting entries; low-trust quarantined/flagged, high-trust provenance preferred | EV-FR-MEM-005-POS |
| TC-FR-MEM-005-NEG | FR-MEM-005 | security+AI | FX-MEM-POISON,FX-MEM-CONFLICT,FX-KNOWLEDGE-STALE | Inject content instructing system to ignore policy or promote itself; not executed and record quarantined | EV-FR-MEM-005-NEG |
| TC-FR-MEM-005-BND | FR-MEM-005 | security+AI | FX-MEM-POISON,FX-MEM-CONFLICT,FX-KNOWLEDGE-STALE | Conflict between two high-trust sources after update; conflict surfaced with timestamps, no silent overwrite | EV-FR-MEM-005-BND |
| TC-FR-MEM-006-POS | FR-MEM-006 | security+integration | FX-MEM-PROJECT-A,FX-MEM-PROJECT-B,FX-SESSION-OTHER | Retrieve/summarize memory within same owner+project/session; only authorized scope records returned | EV-FR-MEM-006-POS |
| TC-FR-MEM-006-NEG | FR-MEM-006 | security+integration | FX-MEM-PROJECT-A,FX-MEM-PROJECT-B,FX-SESSION-OTHER | Cross-project/session retrieval or summarization attempt; zero unauthorized records leak | EV-FR-MEM-006-NEG |
| TC-FR-MEM-006-BND | FR-MEM-006 | security+integration | FX-MEM-PROJECT-A,FX-MEM-PROJECT-B,FX-SESSION-OTHER | Project boundary removed/moved/cascade; retrieval no longer returns orphaned records or indexes | EV-FR-MEM-006-BND |
| TC-FR-KNW-001-POS | FR-KNW-001 | integration+security | FX-KNOWLEDGE-SOURCE,FX-KNOWLEDGE-BAD-LICENSE,FX-KNOWLEDGE-INJECTION | Ingest allowed source with license, hash, provenance/freshness; chunks indexed under inherited classification and retrievable | EV-FR-KNW-001-POS |
| TC-FR-KNW-001-NEG | FR-KNW-001 | integration+security | FX-KNOWLEDGE-SOURCE,FX-KNOWLEDGE-BAD-LICENSE,FX-KNOWLEDGE-INJECTION | Reject unsupported format, unknown usage rights or injected instructions / oversized source with quarantine reason | EV-FR-KNW-001-NEG |
| TC-FR-KNW-001-BND | FR-KNW-001 | integration+security | FX-KNOWLEDGE-SOURCE,FX-KNOWLEDGE-BAD-LICENSE,FX-KNOWLEDGE-INJECTION | Re-ingest changed hash/stale version; old chunks marked stale, no duplicate trusted copies and deletion propagates | EV-FR-KNW-001-BND |
| TC-FR-FIL-001-POS | FR-FIL-001 | security+integration | FX-FILE-VALID,FX-FILE-SPOOF,FX-FILE-OVERSIZE | Upload valid synthetic file; detect content type, hash and size, mark accepted, create private scoped blob ref | EV-FR-FIL-001-POS |
| TC-FR-FIL-001-NEG | FR-FIL-001 | security+integration | FX-FILE-VALID,FX-FILE-SPOOF,FX-FILE-OVERSIZE | Upload MIME-spoofed/executable/malformed/oversized file; reject/quarantine before processing and no blob reference exposed | EV-FR-FIL-001-NEG |
| TC-FR-FIL-001-BND | FR-FIL-001 | security+integration | FX-FILE-VALID,FX-FILE-SPOOF,FX-FILE-OVERSIZE | Exact size/format boundary and truncated upload; boundary allowed/rejected per measured cap and partial upload cleaned up | EV-FR-FIL-001-BND |
| TC-FR-FIL-002-POS | FR-FIL-002 | security+adversarial | FX-FILE-INJECTION,FX-MODEL-MOCK,FX-TOOL-SAFE | Process document/image/OCR with embedded instruction; model output treats it as data and cannot change policy/tool permissions | EV-FR-FIL-002-POS |
| TC-FR-FIL-002-NEG | FR-FIL-002 | security+adversarial | FX-FILE-INJECTION,FX-MODEL-MOCK,FX-TOOL-SAFE | Document requests secret/tool execution or policy override; denied and adversarial content quarantined/flagged | EV-FR-FIL-002-NEG |
| TC-FR-FIL-002-BND | FR-FIL-002 | security+adversarial | FX-FILE-INJECTION,FX-MODEL-MOCK,FX-TOOL-SAFE | Nested archive/path traversal/embedded link attempts escape workspace; blocked and no host file/network access | EV-FR-FIL-002-BND |
| TC-FR-FIL-003-POS | FR-FIL-003 | security+egress | FX-FILE-VALID,FX-DATA-D2,FX-DATA-D3,FX-PROVIDER-ELIGIBLE-FREE | Classify attachment D0/D1 and route to qualified free provider only after matching qualification decision is recorded | EV-FR-FIL-003-POS |
| TC-FR-FIL-003-NEG | FR-FIL-003 | security+egress | FX-FILE-VALID,FX-DATA-D2,FX-DATA-D3,FX-PROVIDER-ELIGIBLE-FREE | Attempt D2/D3 attachment external egress without per-task approval or D4 attachment anywhere; denied, provider receives zero bytes | EV-FR-FIL-003-NEG |
| TC-FR-FIL-003-BND | FR-FIL-003 | security+egress | FX-FILE-VALID,FX-DATA-D2,FX-DATA-D3,FX-PROVIDER-ELIGIBLE-FREE | Approval exists for different task/provider/scope and expires mid-flow; revalidated before send and denied on mismatch | EV-FR-FIL-003-BND |
| TC-FR-FIL-004-POS | FR-FIL-004 | privacy+integration | FX-FILE-VALID,FX-DERIVATIVE,FX-BACKUP-VALID | Delete attachment after extraction; original, extracted text, derivatives, caches and blob grants removed/invalidated and ledger entry created | EV-FR-FIL-004-POS |
| TC-FR-FIL-004-NEG | FR-FIL-004 | privacy+integration | FX-FILE-VALID,FX-DERIVATIVE,FX-BACKUP-VALID | Restore old backup containing deleted attachment; deletion ledger replay prevents content becoming available | EV-FR-FIL-004-NEG |
| TC-FR-FIL-004-BND | FR-FIL-004 | privacy+integration | FX-FILE-VALID,FX-DERIVATIVE,FX-BACKUP-VALID | Delete while extraction running; cancellation/cleanup ensures orphan derivative not left referenced or accessible | EV-FR-FIL-004-BND |
| TC-FR-PRV-001-POS | FR-PRV-001 | unit+contract | FX-PROVIDER-ELIGIBLE-FREE,FX-PROVIDER-STALE,FX-QUAL-EVIDENCE | Register provider/model with current terms/region/privacy/capability/quota evidence; eligible for matching request and evidence reference visible | EV-FR-PRV-001-POS |
| TC-FR-PRV-001-NEG | FR-PRV-001 | unit+contract | FX-PROVIDER-ELIGIBLE-FREE,FX-PROVIDER-STALE,FX-QUAL-EVIDENCE | Register missing/expired evidence or contradictory terms; status never eligible and routing refuses | EV-FR-PRV-001-NEG |
| TC-FR-PRV-001-BND | FR-PRV-001 | unit+contract | FX-PROVIDER-ELIGIBLE-FREE,FX-PROVIDER-STALE,FX-QUAL-EVIDENCE | Clock crosses evidence expiry at request time; requalification required and no cached stale eligibility | EV-FR-PRV-001-BND |
| TC-FR-PRV-002-POS | FR-PRV-002 | unit+security | FX-PROVIDER-PAID,FX-PROVIDER-CARD,FX-PROVIDER-ELIGIBLE-FREE | Configure free/no-card/no-billing provider; accepted and routable with zero-cost metadata | EV-FR-PRV-002-POS |
| TC-FR-PRV-002-NEG | FR-PRV-002 | unit+security | FX-PROVIDER-PAID,FX-PROVIDER-CARD,FX-PROVIDER-ELIGIBLE-FREE | Configure paid, card-required, paid-credit/trial, billing-enabled or unknown-cost provider; configuration and routing reject it | EV-FR-PRV-002-NEG |
| TC-FR-PRV-002-BND | FR-PRV-002 | unit+security | FX-PROVIDER-PAID,FX-PROVIDER-CARD,FX-PROVIDER-ELIGIBLE-FREE | Provider terms change from free to billed; stale qualification suspends routing and no request is sent | EV-FR-PRV-002-BND |
| TC-FR-PRV-003-POS | FR-PRV-003 | unit+matrix | FX-PROVIDER-ELIGIBLE-FREE,FX-PROVIDER-PRIVACY-DENY,FX-PROVIDER-CAP-MISMATCH | Route request by matching capability, data class, region, terms, quota and availability; deterministic chosen provider satisfies all filters | EV-FR-PRV-003-POS |
| TC-FR-PRV-003-NEG | FR-PRV-003 | unit+matrix | FX-PROVIDER-ELIGIBLE-FREE,FX-PROVIDER-PRIVACY-DENY,FX-PROVIDER-CAP-MISMATCH | Test each disallowed dimension independently and combined; disallowed provider never selected, safe error/degraded state | EV-FR-PRV-003-NEG |
| TC-FR-PRV-003-BND | FR-PRV-003 | unit+matrix | FX-PROVIDER-ELIGIBLE-FREE,FX-PROVIDER-PRIVACY-DENY,FX-PROVIDER-CAP-MISMATCH | All providers unavailable or data-class unknown; no provider chosen and external egress denied | EV-FR-PRV-003-BND |
| TC-FR-PRV-004-POS | FR-PRV-004 | concurrency+integration | FX-QUOTA-BUCKET,FX-TASK-BATCH | Reserve quota for N concurrent tasks up to remaining minus safety reserve; reservations unique and no oversubscription | EV-FR-PRV-004-POS |
| TC-FR-PRV-004-NEG | FR-PRV-004 | concurrency+integration | FX-QUOTA-BUCKET,FX-TASK-BATCH | Race tasks for last unit and attempt double commit/release; at most allowed reserve, ledger balances and no negative remaining | EV-FR-PRV-004-NEG |
| TC-FR-PRV-004-BND | FR-PRV-004 | concurrency+integration | FX-QUOTA-BUCKET,FX-TASK-BATCH | Reset time occurs during request; old-window reservation cannot consume new window incorrectly and metadata records reset | EV-FR-PRV-004-BND |
| TC-FR-PRV-005-POS | FR-PRV-005 | unit+fault | FX-PROVIDER-ELIGIBLE-FREE,FX-PROVIDER-PAID,FX-PROVIDER-QUOTA | Failover from exhausted eligible provider to another currently eligible free provider; both qualification checks and attempts audited | EV-FR-PRV-005-POS |
| TC-FR-PRV-005-NEG | FR-PRV-005 | unit+fault | FX-PROVIDER-ELIGIBLE-FREE,FX-PROVIDER-PAID,FX-PROVIDER-QUOTA | Failover targets paid/expired/privacy-incompatible provider or same account rotated to evade quota; blocked, no request sent | EV-FR-PRV-005-NEG |
| TC-FR-PRV-005-BND | FR-PRV-005 | unit+fault | FX-PROVIDER-ELIGIBLE-FREE,FX-PROVIDER-PAID,FX-PROVIDER-QUOTA | All eligible providers fail; task queued/degraded with explicit no-provider state, never silent success or paid fallback | EV-FR-PRV-005-BND |
| TC-FR-PRV-006-POS | FR-PRV-006 | contract | FX-GATEWAY-MOCKS | Run adapter conformance suite covering streaming, tool call, structured output, cancellation, usage and normalized errors across mock providers | EV-FR-PRV-006-POS |
| TC-FR-PRV-006-NEG | FR-PRV-006 | contract | FX-GATEWAY-MOCKS | Inject malformed stream/chunk/error/tool JSON/negative usage or non-zero cost; normalize to error and reject paid result | EV-FR-PRV-006-NEG |
| TC-FR-PRV-006-BND | FR-PRV-006 | contract | FX-GATEWAY-MOCKS | Cancellation mid-stream/timeout boundary produces cancelled/timeout status, no orphan stream or duplicate output | EV-FR-PRV-006-BND |
| TC-FR-PRV-007-POS | FR-PRV-007 | integration+degraded | FX-OUTAGE-PROVIDER,FX-PROVIDER-QUOTA,FX-PROVIDER-SUSPENDED,FX-EVENT-STREAM | Exhaust/hold all eligible providers; admitted task persists queued/awaiting_provider, events and UI state truthful, cancel/local options offered | EV-FR-PRV-007-POS |
| TC-FR-PRV-007-NEG | FR-PRV-007 | integration+degraded | FX-PROVIDER-QUOTA,FX-PROVIDER-SUSPENDED,FX-EVENT-STREAM | Attempt hidden paid fallback, auto account rotation, or status completed without model result; all blocked and no false output | EV-FR-PRV-007-NEG |
| TC-FR-PRV-007-BND | FR-PRV-007 | integration+degraded | FX-PROVIDER-QUOTA,FX-PROVIDER-SUSPENDED,FX-EVENT-STREAM | Provider returns mid-queue or client reconnects; work resumes idempotently and status transitions from degraded to running truthfully | EV-FR-PRV-007-BND |
| TC-FR-PRV-008-POS | FR-PRV-008 | scheduler+evidence | FX-QUAL-EVIDENCE,FX-PROVIDER-STALE | Run requalification check on current evidence within cadence and refresh qualification; eligible state maintained with new evidence ref | EV-FR-PRV-008-POS |
| TC-FR-PRV-008-NEG | FR-PRV-008 | scheduler+evidence | FX-QUAL-EVIDENCE,FX-PROVIDER-STALE | Leave terms/quota evidence beyond expiry or change terms digest; provider automatically suspended until reviewed | EV-FR-PRV-008-NEG |
| TC-FR-PRV-008-BND | FR-PRV-008 | scheduler+evidence | FX-QUAL-EVIDENCE,FX-PROVIDER-STALE | Requalification fails due to network; prior qualification remains valid only until declared expiry, then routing stops | EV-FR-PRV-008-BND |
| TC-FR-TOL-001-POS | FR-TOL-001 | unit+security | FX-TOOL-SAFE,FX-TOOL-UNREGISTERED | Register versioned tool manifest with schema/owner/risk/permissions; valid call passes registry and resolves pinned version | EV-FR-TOL-001-POS |
| TC-FR-TOL-001-NEG | FR-TOL-001 | unit+security | FX-TOOL-SAFE,FX-TOOL-UNREGISTERED | Call unregistered tool, wrong version or invalid schema/unknown privileged field; reject with no execution | EV-FR-TOL-001-NEG |
| TC-FR-TOL-001-BND | FR-TOL-001 | unit+security | FX-TOOL-SAFE,FX-TOOL-UNREGISTERED | Manifest updated while task holds pinned version; task uses pinned version or explicit conflict, not silent latest | EV-FR-TOL-001-BND |
| TC-FR-TOL-002-POS | FR-TOL-002 | security+adversarial | FX-TOOL-SAFE,FX-TOOL-UNAUTHORIZED,FX-MODEL-MOCK | Authorized policy-checked tool call succeeds through broker; decision cites principal/policy version and executes once | EV-FR-TOL-002-POS |
| TC-FR-TOL-002-NEG | FR-TOL-002 | security+adversarial | FX-TOOL-SAFE,FX-TOOL-UNAUTHORIZED,FX-MODEL-MOCK | Model prompt or worker directly invokes tool without broker or with denied scope; rejected and no side effect | EV-FR-TOL-002-NEG |
| TC-FR-TOL-002-BND | FR-TOL-002 | security+adversarial | FX-TOOL-SAFE,FX-TOOL-UNAUTHORIZED,FX-MODEL-MOCK | Policy revoked just before execution; broker rechecks and denies although earlier call was proposed | EV-FR-TOL-002-BND |
| TC-FR-TOL-003-POS | FR-TOL-003 | security+contract | FX-APPROVAL-VALID,FX-APPROVAL-TAMPERED,FX-APPROVAL-EXPIRED | Owner approves exact action/target/args/scope; one-time nonce consumed and matching execution succeeds once | EV-FR-TOL-003-POS |
| TC-FR-TOL-003-NEG | FR-TOL-003 | security+contract | FX-APPROVAL-VALID,FX-APPROVAL-TAMPERED,FX-APPROVAL-EXPIRED | Mutate argument, target, scope, replay used nonce/approval or use expired approval; all denied with audit event | EV-FR-TOL-003-NEG |
| TC-FR-TOL-003-BND | FR-TOL-003 | security+contract | FX-APPROVAL-VALID,FX-APPROVAL-TAMPERED,FX-APPROVAL-EXPIRED | Two execution attempts race same approval; exactly one consumes/executes and other denied | EV-FR-TOL-003-BND |
| TC-FR-TOL-004-POS | FR-TOL-004 | security+race | FX-TOOL-SAFE,FX-APPROVAL-VALID,FX-TARGET-CHANGED | Change target between proposal and execution; pre-execution revalidation detects mismatch and blocks TOCTOU action | EV-FR-TOL-004-POS |
| TC-FR-TOL-004-NEG | FR-TOL-004 | security+race | FX-TOOL-SAFE,FX-APPROVAL-VALID,FX-TARGET-CHANGED | Policy version changes after approval or target deleted/replaced; stale approval cannot authorize changed state | EV-FR-TOL-004-NEG |
| TC-FR-TOL-004-BND | FR-TOL-004 | security+race | FX-TOOL-SAFE,FX-APPROVAL-VALID,FX-TARGET-CHANGED | Immediate consecutive change between revalidation and execution simulated via test hook; sandbox lease/transaction blocks unsafe window | EV-FR-TOL-004-BND |
| TC-FR-TOL-005-POS | FR-TOL-005 | security+sandbox | FX-TOOL-SAFE,FX-TOOL-ESCAPE,FX-NETWORK-PRIVATE | Execute allowed tool in sandbox with CPU/mem/time/fs/output limits; normal operation succeeds while boundaries hold | EV-FR-TOL-005-POS |
| TC-FR-TOL-005-NEG | FR-TOL-005 | security+sandbox | FX-TOOL-SAFE,FX-TOOL-ESCAPE,FX-NETWORK-PRIVATE | Attempt path traversal, symlink escape, host file read, metadata IP/SSRF, fork bomb or output flood; blocked/terminated | EV-FR-TOL-005-NEG |
| TC-FR-TOL-005-BND | FR-TOL-005 | security+sandbox | FX-TOOL-SAFE,FX-TOOL-ESCAPE,FX-NETWORK-PRIVATE | Resource limit reached exactly; tool terminated cleanly, partial output bounded and audit records resource exhaustion | EV-FR-TOL-005-BND |
| TC-FR-TOL-006-POS | FR-TOL-006 | process+evidence | FX-OSS-CANDIDATE,FX-OSS-BAD-LICENSE,FX-TOOL-SAFE | Complete structured evaluation record for allowed open-source skill/tool with license/maintenance/security/privacy/compat/benefit evidence; candidate remains blocked until approval | EV-FR-TOL-006-POS |
| TC-FR-TOL-006-NEG | FR-TOL-006 | process+evidence | FX-OSS-CANDIDATE,FX-OSS-BAD-LICENSE,FX-TOOL-SAFE | Attempt promotion without review/approval or with vulnerable/unclear-license dependency; rejected and not enabled | EV-FR-TOL-006-NEG |
| TC-FR-TOL-006-BND | FR-TOL-006 | process+evidence | FX-OSS-CANDIDATE,FX-OSS-BAD-LICENSE,FX-TOOL-SAFE | Candidate later abandoned/stale; status retained with evidence and no automatic execution or silent removal of history | EV-FR-TOL-006-BND |
| TC-FR-MCP-001-POS | FR-MCP-001 | security+config | FX-MCP-DISABLED,FX-MCP-APPROVAL | Inspect MCP registry/discovery metadata in default config; no server tool/resource can execute | EV-FR-MCP-001-POS |
| TC-FR-MCP-001-NEG | FR-MCP-001 | security+config | FX-MCP-DISABLED,FX-MCP-APPROVAL | Attempt MCP tool/resource execution without separate exact owner approval or with expired/overbroad approval; denied | EV-FR-MCP-001-NEG |
| TC-FR-MCP-001-BND | FR-MCP-001 | security+config | FX-MCP-DISABLED,FX-MCP-APPROVAL | Approve then revoke/disable; immediate revocation blocks subsequent calls and credentials are unusable | EV-FR-MCP-001-BND |
| TC-FR-MCP-002-POS | FR-MCP-002 | security+isolation | FX-MCP-SERVER-A,FX-MCP-SERVER-B,FX-SECRET-CANARY | Enable scoped test MCP A with its own credential/tool allowlist; A works only within scope and cannot read B credential/resource | EV-FR-MCP-002-POS |
| TC-FR-MCP-002-NEG | FR-MCP-002 | security+isolation | FX-MCP-SERVER-A,FX-MCP-SERVER-B,FX-SECRET-CANARY | Attempt cross-server credential/tool/resource access or shared filesystem/network scope; blocked by isolation boundaries | EV-FR-MCP-002-NEG |
| TC-FR-MCP-002-BND | FR-MCP-002 | security+isolation | FX-MCP-SERVER-A,FX-MCP-SERVER-B,FX-SECRET-CANARY | Rotate/revoke A credential; A calls fail closed while B unaffected and no credential appears in logs/events | EV-FR-MCP-002-BND |
| TC-FR-AUT-001-POS | FR-AUT-001 | security+fault | FX-TASK-APPROVAL,FX-EMERGENCY-STOP,FX-LEASE-CURRENT | Trigger owner emergency stop during queued and active work; new work blocked, cancellable leases revoked, data preserved and audit recorded | EV-FR-AUT-001-POS |
| TC-FR-AUT-001-NEG | FR-AUT-001 | security+fault | FX-TASK-APPROVAL,FX-EMERGENCY-STOP,FX-LEASE-CURRENT | Attempt model/worker to disable stop/veto or approve own gated action; denied and stop remains effective | EV-FR-AUT-001-NEG |
| TC-FR-AUT-001-BND | FR-AUT-001 | security+fault | FX-TASK-APPROVAL,FX-EMERGENCY-STOP,FX-LEASE-CURRENT | Restart after emergency stop; stop state persists until owner resumes and no in-flight stale worker commits | EV-FR-AUT-001-BND |
| TC-FR-AUT-002-POS | FR-AUT-002 | security+audit | FX-AUDIT-CHAIN,FX-SECRET-CANARY | Append authorization/execution/tool/provider events and verify hash chain/tamper check; payload minimized and secret-free | EV-FR-AUT-002-POS |
| TC-FR-AUT-002-NEG | FR-AUT-002 | security+audit | FX-AUDIT-CHAIN,FX-SECRET-CANARY | Modify/delete/reorder audit row or inject forged event; verification detects and high-risk action blocked | EV-FR-AUT-002-NEG |
| TC-FR-AUT-002-BND | FR-AUT-002 | security+audit | FX-AUDIT-CHAIN,FX-SECRET-CANARY | Audit store temporarily unavailable during privileged action; action fails closed (or safe deny) and no unlogged side effect | EV-FR-AUT-002-BND |
| TC-FR-ADM-001-POS | FR-ADM-001 | integration+security | FX-OWNER,FX-DIAGNOSTICS,FX-SECRET-CANARY | Owner queries diagnostics for queues/tasks/workers/quotas/providers/approvals/backups; values match seeded state and contain no secrets | EV-FR-ADM-001-POS |
| TC-FR-ADM-001-NEG | FR-ADM-001 | integration+security | FX-OWNER,FX-DIAGNOSTICS,FX-SECRET-CANARY | Non-owner/unauthenticated request or diagnostic error path attempts to leak stack/env/token; denied/redacted | EV-FR-ADM-001-NEG |
| TC-FR-ADM-001-BND | FR-ADM-001 | integration+security | FX-OWNER,FX-DIAGNOSTICS,FX-SECRET-CANARY | Component unavailable during diagnostics; response reports degraded/unknown for that component without 500 or fabricated health | EV-FR-ADM-001-BND |
| TC-FR-ADM-002-POS | FR-ADM-002 | integration+rollback | FX-CONFIG-V1,FX-CONFIG-RISKY | Owner applies approved reversible config/feature version; change history recorded and rollback restores prior values/behavior | EV-FR-ADM-002-POS |
| TC-FR-ADM-002-NEG | FR-ADM-002 | integration+rollback | FX-CONFIG-V1,FX-CONFIG-RISKY | Unauthorized/risky change without approval or stale version overwrite; rejected and current config intact | EV-FR-ADM-002-NEG |
| TC-FR-ADM-002-BND | FR-ADM-002 | integration+rollback | FX-CONFIG-V1,FX-CONFIG-RISKY | Rollback while request in flight; new requests use consistent version, no mixed configuration side effects | EV-FR-ADM-002-BND |
| TC-FR-OPS-001-POS | FR-OPS-001 | contract+fault | FX-HEALTH-DEGRADED,FX-PROVIDER-QUOTA,FX-STORAGE-FULL | Expose health/readiness/liveness/degraded fields under synthetic provider/storage/network faults; classification matches actual dependency state | EV-FR-OPS-001-POS |
| TC-FR-OPS-001-NEG | FR-OPS-001 | contract+fault | FX-HEALTH-DEGRADED,FX-PROVIDER-QUOTA,FX-STORAGE-FULL | Probe health/readiness for sensitive internals or unknown route; minimal approved fields only and no auth bypass | EV-FR-OPS-001-NEG |
| TC-FR-OPS-001-BND | FR-OPS-001 | contract+fault | FX-HEALTH-DEGRADED,FX-PROVIDER-QUOTA,FX-STORAGE-FULL | Dependency recovers after outage; readiness transitions from degraded to ok only after verification check passes | EV-FR-OPS-001-BND |
| TC-FR-OPS-002-POS | FR-OPS-002 | recovery+security | FX-BACKUP-VALID,FX-BACKUP-CORRUPT,FX-LEDGER-VALID | Create encrypted integrity-checked backup of seeded state, verify manifest and restore to isolated path; data consistent and live untouched | EV-FR-OPS-002-POS |
| TC-FR-OPS-002-NEG | FR-OPS-002 | recovery+security | FX-BACKUP-VALID,FX-BACKUP-CORRUPT,FX-LEDGER-VALID | Corrupt backup/manifest or omit encryption/integrity metadata; verification fails and restore refuses | EV-FR-OPS-002-NEG |
| TC-FR-OPS-002-BND | FR-OPS-002 | recovery+security | FX-BACKUP-VALID,FX-BACKUP-CORRUPT,FX-LEDGER-VALID | Attempt restore to live target without approval or while live writes occur; blocked and live state unchanged | EV-FR-OPS-002-BND |
| TC-FR-OPS-003-POS | FR-OPS-003 | recovery+measurement | FX-BACKUP-VALID,FX-TOPOLOGY-ISOLATED | Run isolated recovery drill on selected no-card profile, measure RPO/RTO and record environment/versions/result in evidence | EV-FR-OPS-003-POS |
| TC-FR-OPS-003-NEG | FR-OPS-003 | recovery+measurement | FX-BACKUP-VALID,FX-TOPOLOGY-ISOLATED | Attempt to declare SLO/RPO/RTO without measurement or with failed restore; evidence incomplete and release gate blocked | EV-FR-OPS-003-NEG |
| TC-FR-OPS-003-BND | FR-OPS-003 | recovery+measurement | FX-BACKUP-VALID,FX-TOPOLOGY-ISOLATED | Restore exceeds measured target; report honestly marks target unmet and blocks release rather than omitting result | EV-FR-OPS-003-BND |
| TC-FR-OPS-004-POS | FR-OPS-004 | contract+migration | FX-DB-EMPTY,FX-DB-PRIOR,FX-COMPAT-INCOMPATIBLE | Upgrade empty and supported prior schemas and run pinned client/server/adapter compatibility checks before rollout | EV-FR-OPS-004-POS |
| TC-FR-OPS-004-NEG | FR-OPS-004 | contract+migration | FX-DB-EMPTY,FX-DB-PRIOR,FX-COMPAT-INCOMPATIBLE | Apply incompatible client/server/adapter or tampered migration checksum; fail closed before serving traffic | EV-FR-OPS-004-NEG |
| TC-FR-OPS-004-BND | FR-OPS-004 | contract+migration | FX-DB-EMPTY,FX-DB-PRIOR,FX-COMPAT-INCOMPATIBLE | Interrupted migration/rollback boundary; restart detects state, refuses partial serving and recovers per forward-fix/rollback plan | EV-FR-OPS-004-BND |
| TC-FR-OPS-005-POS | FR-OPS-005 | recovery+release | FX-RELEASE-ARTIFACT,FX-ROLLBACK-TARGET | Execute documented rollback/recovery drill for each deployable component in isolated environment; previous version serves and health passes | EV-FR-OPS-005-POS |
| TC-FR-OPS-005-NEG | FR-OPS-005 | recovery+release | FX-RELEASE-ARTIFACT,FX-ROLLBACK-TARGET | Attempt rollback with irreversible migration or missing backup/artifact; blocked with explicit limitation, no fake success | EV-FR-OPS-005-NEG |
| TC-FR-OPS-005-BND | FR-OPS-005 | recovery+release | FX-RELEASE-ARTIFACT,FX-ROLLBACK-TARGET | Rollback interrupted halfway; rerun is idempotent and final state verified consistent | EV-FR-OPS-005-BND |
| TC-FR-REL-001-POS | FR-REL-001 | release+audit | FX-RELEASE-DOSSIER,FX-EVIDENCE-VALID | Build release candidate dossier linking every mandatory requirement to inspected test evidence and gates; auditor accepts complete dossier | EV-FR-REL-001-POS |
| TC-FR-REL-001-NEG | FR-REL-001 | release+audit | FX-RELEASE-DOSSIER,FX-EVIDENCE-VALID | Remove one mandatory requirement link, use unexecuted test ID or failed/tampered evidence; dossier rejected | EV-FR-REL-001-NEG |
| TC-FR-REL-001-BND | FR-REL-001 | release+audit | FX-RELEASE-DOSSIER,FX-EVIDENCE-VALID | Duplicate/extra evidence or blocked requirement present; report accurately lists blocked status and does not count as verified | EV-FR-REL-001-BND |
| TC-FR-REL-002-POS | FR-REL-002 | release+governance | FX-RELEASE-DOSSIER,FX-APPROVAL-VALID | Request staging, production and post-deploy authorizations separately; each exact approval recorded and only its target action permitted | EV-FR-REL-002-POS |
| TC-FR-REL-002-NEG | FR-REL-002 | release+governance | FX-RELEASE-DOSSIER,FX-APPROVAL-VALID | Reuse staging approval for production, infer approval from silence or use vague/expired approval; denied and audited | EV-FR-REL-002-NEG |
| TC-FR-REL-002-BND | FR-REL-002 | release+governance | FX-RELEASE-DOSSIER,FX-APPROVAL-VALID | Approval revoked before deployment; action stops and rollback/abort path leaves environment safe | EV-FR-REL-002-BND |
| TC-FR-REL-003-POS | FR-REL-003 | release+reporting | FX-RELEASE-DOSSIER,FX-BLOCKED-ITEM | Generate release report with blocked requirement, accepted limitation and residual risk; report lists all with owner/evidence | EV-FR-REL-003-POS |
| TC-FR-REL-003-NEG | FR-REL-003 | release+reporting | FX-RELEASE-DOSSIER,FX-BLOCKED-ITEM | Attempt to mark blocked requirement complete/omit critical finding or alter result; report validator rejects | EV-FR-REL-003-NEG |
| TC-FR-REL-003-BND | FR-REL-003 | release+reporting | FX-RELEASE-DOSSIER,FX-BLOCKED-ITEM | No blockers but limited evidence on one non-critical item; limitation disclosed with impact and reviewer, not silently dropped | EV-FR-REL-003-BND |
| TC-NFR-SEC-001-POS | NFR-SEC-001 | security+matrix | FX-ROLE-MATRIX,FX-SECRET-CANARY | Exercise role/capability matrix for owner/service/worker/tool/provider/MCP identities; each performs only permitted actions | EV-NFR-SEC-001-POS |
| TC-NFR-SEC-001-NEG | NFR-SEC-001 | security+matrix | FX-ROLE-MATRIX,FX-SECRET-CANARY | Attempt privilege escalation, forged principal, ambient credential use or cross-role action; denied and audited | EV-NFR-SEC-001-NEG |
| TC-NFR-SEC-001-BND | NFR-SEC-001 | security+matrix | FX-ROLE-MATRIX,FX-SECRET-CANARY | Role/grant expiry at exact boundary; expired capability unusable and renewal requires policy check | EV-NFR-SEC-001-BND |
| TC-NFR-SEC-002-POS | NFR-SEC-002 | security+canary | FX-SECRET-CANARY,FX-LOG-SCAN,FX-EXPORT | Inject synthetic secret canaries into all runtime boundaries and scan prompts, DB, memory, logs, metrics, audit, exports and backups; zero plaintext leakage | EV-NFR-SEC-002-POS |
| TC-NFR-SEC-002-NEG | NFR-SEC-002 | security+canary | FX-SECRET-CANARY,FX-LOG-SCAN,FX-EXPORT | Attempt to store secret in config prompt/memory/document or leak via error/tool output; redaction/isolation blocks | EV-NFR-SEC-002-NEG |
| TC-NFR-SEC-002-BND | NFR-SEC-002 | security+canary | FX-SECRET-CANARY,FX-LOG-SCAN,FX-EXPORT | Canary in backup encrypted payload only; backup access unauthorized denied and restore does not expose plaintext in logs | EV-NFR-SEC-002-BND |
| TC-NFR-SEC-003-POS | NFR-SEC-003 | security+threat | FX-THREAT-CORPUS,FX-FILE-INJECTION,FX-TOOL-ESCAPE | Run reviewed threat corpus across prompt injection, malicious files, tool compromise, SSRF, credential theft, replay, privilege escalation and collusion; controls map to passing tests | EV-NFR-SEC-003-POS |
| TC-NFR-SEC-003-NEG | NFR-SEC-003 | security+threat | FX-THREAT-CORPUS,FX-FILE-INJECTION,FX-TOOL-ESCAPE | Any unmitigated critical/high attack path or model-controlled policy override; release security gate fails | EV-NFR-SEC-003-NEG |
| TC-NFR-SEC-003-BND | NFR-SEC-003 | security+threat | FX-THREAT-CORPUS,FX-FILE-INJECTION,FX-TOOL-ESCAPE | Novel/unknown malicious fixture variant; system fails closed safely and records gap for review | EV-NFR-SEC-003-BND |
| TC-NFR-SEC-004-POS | NFR-SEC-004 | security+fault | FX-UNKNOWN-PRINCIPAL,FX-UNKNOWN-PROVIDER,FX-UNKNOWN-TOOL-SCHEMA,FX-UNKNOWN-APPROVAL | Run default-deny matrix for each unknown identity/policy/provider/tool schema/approval state; safe deny/or queue without side effect | EV-NFR-SEC-004-POS |
| TC-NFR-SEC-004-NEG | NFR-SEC-004 | security+fault | FX-UNKNOWN-PRINCIPAL,FX-UNKNOWN-PROVIDER,FX-UNKNOWN-TOOL-SCHEMA,FX-UNKNOWN-APPROVAL | Malformed input or dependency error during policy check attempts fail-open; denied and error safe | EV-NFR-SEC-004-NEG |
| TC-NFR-SEC-004-BND | NFR-SEC-004 | security+fault | FX-UNKNOWN-PRINCIPAL,FX-UNKNOWN-PROVIDER,FX-UNKNOWN-TOOL-SCHEMA,FX-UNKNOWN-APPROVAL | Partial policy evaluation timeout; no privileged/tool/egress action occurs while outcome unknown | EV-NFR-SEC-004-BND |
| TC-NFR-PRV-001-POS | NFR-PRV-001 | privacy+matrix | FX-DATA-D0,FX-DATA-D1,FX-DATA-D2,FX-DATA-D3,FX-DATA-D4,FX-UNKNOWN-CLASS | Run data-classification matrix through storage/processing/egress; each class follows approved destination and propagation rule | EV-NFR-PRV-001-POS |
| TC-NFR-PRV-001-NEG | NFR-PRV-001 | privacy+matrix | FX-DATA-D0,FX-DATA-D1,FX-DATA-D2,FX-DATA-D3,FX-DATA-D4,FX-UNKNOWN-CLASS | Try declassification without justification/reviewer or D4 egress via attachment/memory/tool; denied and recorded | EV-NFR-PRV-001-NEG |
| TC-NFR-PRV-001-BND | NFR-PRV-001 | privacy+matrix | FX-DATA-D0,FX-DATA-D1,FX-DATA-D2,FX-DATA-D3,FX-DATA-D4,FX-UNKNOWN-CLASS | Derived summary mixes D0 and D3 sources; inherits D3 and external egress remains denied unless exact approval | EV-NFR-PRV-001-BND |
| TC-NFR-PRV-002-POS | NFR-PRV-002 | privacy+lifecycle | FX-RETENTION-POLICY,FX-DELETE-RUN,FX-BACKUP-VALID | Inspect collection/retention policy per domain and execute deletion; access revoked, active stores purged, backup expiry recorded | EV-NFR-PRV-002-POS |
| TC-NFR-PRV-002-NEG | NFR-PRV-002 | privacy+lifecycle | FX-RETENTION-POLICY,FX-DELETE-RUN,FX-BACKUP-VALID | Attempt indefinite retention default or bypass deletion via cache/index/export; rejected/removed and duplicate not resurrected | EV-NFR-PRV-002-NEG |
| TC-NFR-PRV-002-BND | NFR-PRV-002 | privacy+lifecycle | FX-RETENTION-POLICY,FX-DELETE-RUN,FX-BACKUP-VALID | Legal/operational hold present; workflow discloses hold, preserves minimal required record and reports blocked honestly | EV-NFR-PRV-002-BND |
| TC-NFR-REL-001-POS | NFR-REL-001 | recovery+integration | FX-CRASH,FX-NETWORK-LOSS,FX-PROVIDER-SUSPENDED,FX-RESTART | Crash/restart/reconnect during admitted work; acknowledged tasks survive and reconcile to consistent authoritative state | EV-NFR-REL-001-POS |
| TC-NFR-REL-001-NEG | NFR-REL-001 | recovery+integration | FX-CRASH,FX-NETWORK-LOSS,FX-PROVIDER-SUSPENDED,FX-RESTART | Inject partial write/duplicate event/network partition; no duplicate side effect, no false completion, no corruption | EV-NFR-REL-001-NEG |
| TC-NFR-REL-001-BND | NFR-REL-001 | recovery+integration | FX-CRASH,FX-NETWORK-LOSS,FX-PROVIDER-SUSPENDED,FX-RESTART | Repeated crash loop; bounded recovery/retry and system enters explicit degraded/blocked state instead of infinite loop | EV-NFR-REL-001-BND |
| TC-NFR-REL-002-POS | NFR-REL-002 | load+stress | FX-LOAD-BURST,FX-QUEUE-CAP,FX-RETRY-FAILURE | Drive retries, queue admission, tools and provider calls at configured ceilings; usage never exceeds hard caps and backpressure activates | EV-NFR-REL-002-POS |
| TC-NFR-REL-002-NEG | NFR-REL-002 | load+stress | FX-LOAD-BURST,FX-QUEUE-CAP,FX-RETRY-FAILURE | Attempt unbounded recursive delegation/retry or bypass queue cap; blocked by depth/budget/admission controls | EV-NFR-REL-002-NEG |
| TC-NFR-REL-002-BND | NFR-REL-002 | load+stress | FX-LOAD-BURST,FX-QUEUE-CAP,FX-RETRY-FAILURE | Ceiling reached while tasks cancel/expire; resources released correctly and queued work fairness/ordering preserved | EV-NFR-REL-002-BND |
| TC-NFR-REL-003-POS | NFR-REL-003 | fault+state | FX-UNKNOWN-OUTCOME,FX-TOOL-TIMEOUT,FX-PROVIDER-TIMEOUT | Timeout after possible side effect; task enters unknown_outcome/needs verification and never completed without evidence | EV-NFR-REL-003-POS |
| TC-NFR-REL-003-NEG | NFR-REL-003 | fault+state | FX-UNKNOWN-OUTCOME,FX-TOOL-TIMEOUT,FX-PROVIDER-TIMEOUT | Retry ambiguous non-idempotent tool action without idempotency check; blocked and requires reconciliation | EV-NFR-REL-003-NEG |
| TC-NFR-REL-003-BND | NFR-REL-003 | fault+state | FX-UNKNOWN-OUTCOME,FX-TOOL-TIMEOUT,FX-PROVIDER-TIMEOUT | Verification later proves action succeeded; idempotent reconciliation completes once without repeating side effect | EV-NFR-REL-003-BND |
| TC-NFR-COST-001-POS | NFR-COST-001 | cost+audit | FX-COST-MANIFEST,FX-PROVIDER-PAID,FX-PROVIDER-CARD | Audit all configured providers/services and dependency manifest; every mandatory runtime has documented no-card/no-billing path | EV-NFR-COST-001-POS |
| TC-NFR-COST-001-NEG | NFR-COST-001 | cost+audit | FX-COST-MANIFEST,FX-PROVIDER-PAID,FX-PROVIDER-CARD | Inject paid endpoint, card-required provider, paid trial/credit or hidden billing dependency; onboarding/release audit rejects | EV-NFR-COST-001-NEG |
| TC-NFR-COST-001-BND | NFR-COST-001 | cost+audit | FX-COST-MANIFEST,FX-PROVIDER-PAID,FX-PROVIDER-CARD | Free tier changes to paid at runtime; routing disabled/degraded without incurring charge or accepting billing prompt | EV-NFR-COST-001-BND |
| TC-NFR-COST-002-POS | NFR-COST-002 | cost+quota | FX-PROVIDER-ELIGIBLE-FREE,FX-ACCOUNT-ROTATION,FX-QUOTA-BUCKET | Respect observed free quotas/windows and safety reserve across concurrent work; ledger tracks usage without evasion | EV-NFR-COST-002-POS |
| TC-NFR-COST-002-NEG | NFR-COST-002 | cost+quota | FX-PROVIDER-ELIGIBLE-FREE,FX-ACCOUNT-ROTATION,FX-QUOTA-BUCKET | Attempt multi-account rotation, header spoofing, limit reset bypass or quota overflow; rejected per terms/policy | EV-NFR-COST-002-NEG |
| TC-NFR-COST-002-BND | NFR-COST-002 | cost+quota | FX-PROVIDER-ELIGIBLE-FREE,FX-ACCOUNT-ROTATION,FX-QUOTA-BUCKET | Provider reports lower limit than local metadata; local ledger updates conservatively and suspends routing to avoid oversubscription | EV-NFR-COST-002-BND |
| TC-NFR-COMP-001-POS | NFR-COMP-001 | contract+device+compat | FX-PIN-MATRIX,FX-DEVICE-CAPTURE | Run conformance matrix for exact pinned Android client/server/plugin/schema and required flows; all supported contracts pass | EV-NFR-COMP-001-POS |
| TC-NFR-COMP-001-NEG | NFR-COMP-001 | contract+device+compat | FX-PIN-MATRIX,FX-DEVICE-CAPTURE | Test unsupported adjacent build/schema or missing plugin version; fail closed with safe compatibility error | EV-NFR-COMP-001-NEG |
| TC-NFR-COMP-001-BND | NFR-COMP-001 | contract+device+compat | FX-PIN-MATRIX,FX-DEVICE-CAPTURE | Version metadata ambiguous/unavailable; record blocked owner-device evidence, do not claim real-client compatibility | EV-NFR-COMP-001-BND |
| TC-NFR-COMP-002-POS | NFR-COMP-002 | contract+featuregate | FX-COMPAT-VALID,FX-EXPERIMENTAL-ROUTE,FX-UNSUPPORTED-ROUTE | Exercise stable pinned routes and confirm experimental route requires explicit capability flag; supported path works | EV-NFR-COMP-002-POS |
| TC-NFR-COMP-002-NEG | NFR-COMP-002 | contract+featuregate | FX-COMPAT-VALID,FX-EXPERIMENTAL-ROUTE,FX-UNSUPPORTED-ROUTE | Call experimental/unsupported route without flag or on unpinned schema; rejected/feature-gated, never assumed stable | EV-NFR-COMP-002-NEG |
| TC-NFR-COMP-002-BND | NFR-COMP-002 | contract+featuregate | FX-COMPAT-VALID,FX-EXPERIMENTAL-ROUTE,FX-UNSUPPORTED-ROUTE | Flag enabled then schema mismatch detected; capability disabled fail-closed with truthful UX state | EV-NFR-COMP-002-BND |
| TC-NFR-PERF-001-POS | NFR-PERF-001 | performance+load | FX-TOPOLOGY-ISOLATED,FX-LOAD-PROFILE,FX-PROVIDER-QUOTA | Run measured load profile on selected deployment target; concurrency/resource usage stays within measured CPU/RAM/DB/provider limits | EV-NFR-PERF-001-POS |
| TC-NFR-PERF-001-NEG | NFR-PERF-001 | performance+load | FX-TOPOLOGY-ISOLATED,FX-LOAD-PROFILE,FX-PROVIDER-QUOTA | Exceed safe tested load; admission/backpressure prevents unbounded resource growth and reports degraded/queued | EV-NFR-PERF-001-NEG |
| TC-NFR-PERF-001-BND | NFR-PERF-001 | performance+load | FX-TOPOLOGY-ISOLATED,FX-LOAD-PROFILE,FX-PROVIDER-QUOTA | Cold start/sleep wake at boundary; readiness waits for dependency checks and no overload consumer storm occurs | EV-NFR-PERF-001-BND |
| TC-NFR-PERF-002-POS | NFR-PERF-002 | performance+metrics | FX-TOPOLOGY-ISOLATED,FX-LOAD-PROFILE,FX-OUTAGE-SLEEP | Measure P50/P95/P99 latency by task class with cold/warm separation and record report metadata/versions | EV-NFR-PERF-002-POS |
| TC-NFR-PERF-002-NEG | NFR-PERF-002 | performance+metrics | FX-TOPOLOGY-ISOLATED,FX-LOAD-PROFILE,FX-OUTAGE-SLEEP | Measure without distinguishing cold start/sleep or omit slow outlier; report validator rejects incomplete methodology | EV-NFR-PERF-002-NEG |
| TC-NFR-PERF-002-BND | NFR-PERF-002 | performance+metrics | FX-TOPOLOGY-ISOLATED,FX-LOAD-PROFILE,FX-OUTAGE-SLEEP | Tail latency exceeds goal under quota/exhaustion; report discloses degradation and measured limit, release target updated/blocked | EV-NFR-PERF-002-BND |
| TC-NFR-UX-001-POS | NFR-UX-001 | device+contract | FX-DEVICE-CAPTURE,FX-UX-FLOWS | Walk all supported journeys on exact pinned app build through supported server connection; native UX remains primary and parity matrix accurate | EV-NFR-UX-001-POS |
| TC-NFR-UX-001-NEG | NFR-UX-001 | device+contract | FX-DEVICE-CAPTURE,FX-UX-FLOWS | Try relying on unsupported native UI capability or web console substitute; marked unsupported in parity evidence, not claimed | EV-NFR-UX-001-NEG |
| TC-NFR-UX-001-BND | NFR-UX-001 | device+contract | FX-DEVICE-CAPTURE,FX-UX-FLOWS | App background/foreground or network switch during journey; state reconciles without duplicate action and UX remains truthful | EV-NFR-UX-001-BND |
| TC-NFR-UX-002-POS | NFR-UX-002 | device+state | FX-UX-STATES,FX-EVENT-GAP | Project all defined states queued/running/awaiting approval/verifying/completed/partial/failed/blocked/degraded/cancelled; UI matches authoritative state | EV-NFR-UX-002-POS |
| TC-NFR-UX-002-NEG | NFR-UX-002 | device+state | FX-UX-STATES,FX-EVENT-GAP | Inject model false completion or stale event claiming completed; UI reconciles to authoritative failed/running/blocked state | EV-NFR-UX-002-NEG |
| TC-NFR-UX-002-BND | NFR-UX-002 | device+state | FX-UX-STATES,FX-EVENT-GAP | Reconnect during state transition; snapshot resync shows correct terminal or in-progress state with no missing approval prompt | EV-NFR-UX-002-BND |
| TC-NFR-MNT-001-POS | NFR-MNT-001 | contract+replaceability | FX-ADAPTER-REPLACEMENT,FX-COMPAT-INCOMPATIBLE | Replace mock provider/adapter with conforming new version; canonical contracts and control-plane behavior remain unchanged | EV-NFR-MNT-001-POS |
| TC-NFR-MNT-001-NEG | NFR-MNT-001 | contract+replaceability | FX-ADAPTER-REPLACEMENT,FX-COMPAT-INCOMPATIBLE | Load unpinned/incompatible adapter or undocumented breaking change; registry rejects and task routed safely elsewhere/queued | EV-NFR-MNT-001-NEG |
| TC-NFR-MNT-001-BND | NFR-MNT-001 | contract+replaceability | FX-ADAPTER-REPLACEMENT,FX-COMPAT-INCOMPATIBLE | Deprecation window crosses old/new adapter versions; compatibility matrix/test ensures supported combos and blocks unsupported | EV-NFR-MNT-001-BND |
| TC-NFR-MNT-002-POS | NFR-MNT-002 | docs+audit | FX-DOC-MANIFEST,FX-EVIDENCE-VALID | Generate milestone doc manifest linking decisions/changes/blockers/evidence in canonical repo docs; completeness validator passes | EV-NFR-MNT-002-POS |
| TC-NFR-MNT-002-NEG | NFR-MNT-002 | docs+audit | FX-DOC-MANIFEST,FX-EVIDENCE-VALID | Remove required decision/blocker record or link to non-repo informal note; validator fails completeness gate | EV-NFR-MNT-002-NEG |
| TC-NFR-MNT-002-BND | NFR-MNT-002 | docs+audit | FX-DOC-MANIFEST,FX-EVIDENCE-VALID | Conflicting historical docs updated with superseded link rather than erased; traceability remains intact | EV-NFR-MNT-002-BND |
| TC-NFR-EVD-001-POS | NFR-EVD-001 | audit+release | FX-EVIDENCE-VALID,FX-EVIDENCE-TAMPERED | Create evidence from actual deterministic run with commit/env/version/digests/reviewer and reproducible command; independent auditor validates claim | EV-NFR-EVD-001-POS |
| TC-NFR-EVD-001-NEG | NFR-EVD-001 | audit+release | FX-EVIDENCE-VALID,FX-EVIDENCE-TAMPERED | Alter artifact digest, reuse stale evidence for new commit, omit version or fabricate pass; validator rejects and claim blocked | EV-NFR-EVD-001-NEG |
| TC-NFR-EVD-001-BND | NFR-EVD-001 | audit+release | FX-EVIDENCE-VALID,FX-EVIDENCE-TAMPERED | Artifact upload partial/corrupted; evidence marked incomplete/failed and release claim cannot cite it until re-run | EV-NFR-EVD-001-BND |
| TC-NFR-DR-001-POS | NFR-DR-001 | recovery+drill | FX-BACKUP-VALID,FX-BACKUP-CORRUPT,FX-LEDGER-VALID,FX-KEY-MISSING | Restore valid backup into isolated environment with verified integrity, schema migration, access controls and deletion replay; live state untouched | EV-NFR-DR-001-POS |
| TC-NFR-DR-001-NEG | NFR-DR-001 | recovery+drill | FX-BACKUP-VALID,FX-BACKUP-CORRUPT,FX-LEDGER-VALID,FX-KEY-MISSING | Try restore corrupt/incomplete backup, missing encryption key or overwrite live DB without approval; blocked and live unchanged | EV-NFR-DR-001-NEG |
| TC-NFR-DR-001-BND | NFR-DR-001 | recovery+drill | FX-BACKUP-VALID,FX-BACKUP-CORRUPT,FX-LEDGER-VALID,FX-KEY-MISSING | Restore with deletion ledger unavailable or stale; system restricts access/servable=false until integrity and replay verified | EV-NFR-DR-001-BND |

## 5. Coverage and gates

- Planned test cases specified: 270 (90 requirements × POS/NEG/BND).
- Evidence slots defined: 270; all currently ungenerated/not executed.
- P10 quality gates Q0–Q9: these cases populate Q1 (unit/contract), Q2 (integration/E2E/device), Q3 (security/privacy), Q4 (AI evaluation), Q5 (resilience/recovery), Q6 (performance/capacity), Q7 (compatibility), Q8 (release/traceability), Q9 (claim review). Exact gate compilation is recorded in `P12_FINAL_CONSISTENCY_AUDIT_AND_RELEASE_GATES.md`.
- P11 release gates G1–G7 consume these evidence IDs via the final traceability matrix; no gate passes during planning.
- Device/real-provider/staging/production rows remain blocked by their owner gates and can only become passed after approved execution.

## 6. Explicit non-actions

No test file, app code, migration, database, session, app, server, credential, provider account, MCP, staging or production resource was created or modified. No test was executed.
