# Threat Model — Session 1 Remote OpenCode Server

## Scope

This threat model covers the Session 1 architecture: coordinator, supervisor,
OpenCode daemon, ingress proxy, ledger, federation, backup, and monitoring.
It covers threats mitigated by the current implementation and threats
deferred to G3+ (staging/production) with owner approval.

## Trust Boundaries

| Boundary | Direction | Trust Assumption | Mitigation |
|----------|-----------|-------------------|-------------|
| Android app → Ingress (TLS) | Inbound | Client presents OpenCode Basic auth + session cookie | Daemon owns Basic auth; ingress preserves client headers |
| Worker → Node ingress | Inbound | Worker presents x-origin-auth (>=32 chars, shared secret) | Ingress validates and strips x-origin-auth before proxying |
| Node ingress → OpenCode daemon | Outbound (loopback) | Daemon on 127.0.0.1:4096 is trusted local process | Loopback-only bind; daemon refuses :4096 tunnel target |
| Coordinator → D1 adapter | Outbound (REST API) | Caller-supplied API token, never logged | Token redacted in errors; adapter contract validated at construction |
| Coordinator → GitHub API | Outbound (REST API) | App JWT + installation token, scoped per approval | JWT exp <=600s; RS256 signature; tokens never logged |
| Peer node → Peer node | Outbound (loopback HTTP) | Peer presents valid Authorization | Fail-closed at construction without authHeader |
| Supervisor → OpenCode binary | Local spawn | Binary verified by SHA-256 pin + version token match | Preflight fail-closed on version/sha256 mismatch |

## Threat Inventory

### T1 — Credential leakage in logs/error bodies

**Asset:** OpenCode daemon password, INGRESS_TOKEN, GitHub tokens, D1 API token  
**Threat:** Secret material surfaced in error messages, logs, or HTTP response bodies  
**Severity:** High  
**Mitigation:**
- `redactSecrets()` redacts Bearer/Basic/JWT/GitHub/AWS-key/URL-userinfo shapes before surfacing
- D1 adapter redacts upstream error text; retains only redacted cause
- Supervisor redacts stdio; child env excludes coordinator secrets (INGRESS_TOKEN, BASIC_PASSWORD, OPENCODE_PASSWORD)
- Secret scan CI step rejects committed secrets
**Status:** Mitigated at E2 (10 security-review tests pass)

### T2 — Unauthorized daemon access

**Asset:** OpenCode sessions, messages, filesystem  
**Threat:** Attacker bypasses Basic auth and sends commands to the daemon  
**Severity:** High  
**Mitigation:**
- Daemon enforces Basic auth on /api/info and all session endpoints (verified: unauthenticated → 401)
- Ingress requires x-origin-auth (Worker-only) + daemon Basic auth (client-only); 401 if either missing
- Loopback-only daemon bind; ingress is the only upstream
**Status:** Mitigated at E2/E3-local (Phase 4.2/4.3 ingress tests against real daemon)

### T3 — Temp-stream orphan / ENOENT uncaughtException (ISSUE A)

**Asset:** Peer node server process availability  
**Threat:** Streamed oversize PUT destroys temp write stream and removes temp path before async open/close completes, causing ENOENT uncaughtException on cleanup  
**Severity:** High  
**Mitigation:**
- `wsFailed`/`wsSettled` promise contains stream errors (never uncaughtException)
- `settleTempStream()` settles stream before temp removal; unref'd backstop timer
- `removeQuietly()` cleans temp on every failure path
- 413-once with no partial publish
**Status:** Fixed and tested (19/19 peer-node-server tests, 20/20 clean runs)

### T4 — Split-brain / duplicate writer

**Asset:** Ledger single-writer invariant  
**Threat:** Two workers both believe they are the active writer; concurrent writes corrupt state  
**Severity:** Critical  
**Mitigation:**
- Fencing epoch CAS: `incrementEpoch` requires `EXISTS (SELECT 1 FROM workers WHERE worker_id=?)` and `epoch=?`
- `replaceProvider` refuses current writer replacement without fenced promotion
- `promoteStandby` has rollback: failed proof → incrementEpoch to fence stale candidate
- `getWriterAuthority` requires enrolled + non-revoked + unexpired lease + matching worker_id
**Status:** Mitigated at E2 (38 federation + 13 integration tests pass)

### T5 — Replay / duplicate task creation

**Asset:** Ledger idempotency  
**Threat:** Redelivered webhook creates duplicate tasks or approvals  
**Severity:** Medium  
**Mitigation:**
- Webhook processor dedupes `X-GitHub-Delivery` within bounded replay window
- `idempotency_key` UNIQUE constraint on tasks; `ON CONFLICT DO NOTHING`
- `approvals` UNIQUE (task_id, operation)
- `consumeApproval` sets consumed_at; second consume returns ok=false
**Status:** Mitigated at E2 (webhook-router + broker-exchange tests pass)

### T6 — Path traversal / filesystem escape

**Asset:** Local filesystem (backup dirs, temp files, ledger DB)  
**Threat:** Malicious object key traverses directories or writes outside intended tree  
**Severity:** High  
**Mitigation:**
- Peer node refuses traversal/absolute/backslash/control-char/empty keys (400)
- Valid namespaced keys work (peer/peer-node-1/checkpoints/latest.enc.json)
- Temp files created with `wx` flag (mode 0o600) in object directory only
**Status:** Mitigated at E2 (security-review + reliability D1 tests pass)

### T7 — Quota exhaustion bypass

**Asset:** Provider resource quotas  
**Threat:** Lease acquired past CRITICAL quota (>=85%)  
**Severity:** Medium  
**Mitigation:**
- `acquireLease` includes quota backstop: `NOT EXISTS (SELECT 1 FROM quota_records ... WHERE used * 100 >= limit_value * 85)`
- `recordQuota` updates used/limit; lease acquisition checks before granting
**Status:** Mitigated at E2 (security-review test 7 + reliability F3 tests pass)

### T8 — Self-approval / separation of duties violation

**Asset:** Approval workflow integrity  
**Threat:** Requester approves their own request, bypassing separation of duties  
**Severity:** Medium  
**Mitigation:**
- `decideApproval` CAS: `requested_by IS NULL OR requested_by <> decidedBy` for approved decisions
- Self-approval rejected: `self-approval` reason; audit row written
- Rejection by other actor allowed; replay denied
**Status:** Mitigated at E2 (security-review test 6 + d1-ledger tests pass)

### T9 — Audit log tampering

**Asset:** Audit trail integrity  
**Threat:** UPDATE/DELETE on audit_log to hide malicious activity  
**Severity:** High  
**Mitigation:**
- SQLite triggers `audit_log_no_update` / `audit_log_no_delete` RAISE(ABORT)
- D1 ledger mirrors: audit INSERT is post-state-derived in the same batch as the transition
**Status:** Mitigated at E2 (security-review + migration tests pass)

### T10 — Supply chain / dependency compromise

**Asset:** Code integrity  
**Threat:** Malicious or vulnerable dependency introduced  
**Severity:** Medium  
**Mitigation:**
- `package.json` has zero dependencies (verified by CI zero-dependency gate)
- All modules are pure Node.js built-ins only
- Secret scan CI step rejects committed credentials
**Status:** Mitigated at E2 (CI zero-dependency gate)

### T11 — Denial of service via oversized payload

**Asset:** Peer node / ingress availability  
**Threat:** Attacker streams arbitrarily large body to exhaust memory/disk  
**Severity:** Medium  
**Mitigation:**
- `maxBytes` body size cap; oversized → 413 before publish
- Streaming counting generator: counts chunks as they arrive; destroys stream on overflow
- Webhook: `maxBytes` default 1 MiB; oversize → 413 before handler
- D1 adapter: bounded read; oversize response refused
**Status:** Mitigated at E2 (reliability D2 + webhook oversize tests pass)

### T12 — Unrelated process termination

**Asset:** System stability  
**Threat:** Supervisor accidentally kills a process it doesn't own (e.g., pre-existing daemon on :4096)  
**Severity:** High  
**Mitigation:**
- Supervisor only manages its own spawned child PID (tracked via `spawnImpl`)
- `terminateChild` sends SIGTERM to the tracked child PID only
- Protected daemon on port 4096 (PID 42393) is never touched by tests or supervisor
**Status:** Mitigated by design (verified: only own child PID managed)

## Deferred Threats (G3+ / owner-gated)

| Threat | Reason deferred | Required |
|--------|----------------|----------|
| Real D1 credential theft | No real D1 credentials exist yet | Cloudflare account + D1 database (G3) |
| Real GitHub App compromise | No real GitHub App registered | GitHub App + private key (G3) |
| Real tunnel / domain hijacking | No real tunnel or domain | Cloudflare tunnel + zone (G3/G6) |
| Real provider failover proof | No real providers qualified | Provider accounts + nodes (G3) |
| Production security load testing | No production environment | Staging + production approval (G6) |
| Independent security review (E6) | Requires external reviewer | Owner approval to engage |

## Evidence Levels

- **E1:** Source inspection — threat model documented here
- **E2:** Local tests — 10 security-review + 22 reliability + Phase 4 tests pass
- **E3:** Local runtime — Phase 4.1-4.3 verified against real OpenCode v2.6.4 binary
- **E4/E5:** Not yet — requires real D1, real GitHub App, real tunnel, staging/production

## Review Cadence

- Threat model reviewed at every phase transition
- New threats added when new modules are introduced
- E6 independent security review required before production (G6)
