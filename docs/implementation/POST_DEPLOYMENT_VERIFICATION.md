# Post-Deployment Verification Plan — Session 1

## Purpose

Defines the verification steps to execute after a separately authorized
production deployment. Each step has an expected result and evidence level.
No step is executed without explicit owner approval for the deployment.

## Prerequisites (all must be true before deployment)

1. All internally executable implementation complete (this session)
2. Full local test suite: 537/537 pass, 0 fail, 0 cancelled
3. CI green on committed HEAD: 6/6 SUCCESS
4. ISSUE A fix + publish-phase hardening committed and pushed (owner approval)
5. Independent security review (E6) completed
6. Backup/restore drill verified on staging
7. Database migration tested against real D1 (G3)
8. All six persistent records current

## Verification Steps

### V1 — Service health

| Step | Command | Expected | Evidence |
|------|---------|----------|----------|
| V1a | `GET https://<host>/livez` | HTTP 200, public | E5 (production) |
| V1b | `GET https://<host>/healthz` with x-origin-auth | HTTP 200, daemon reachable | E5 |
| V1c | `GET https://<host>/healthz` without x-origin-auth | HTTP 401 | E5 |
| V1d | `GET https://<host>/api/info` with daemon Basic auth | HTTP 200, `{version:"2.6.4", pid, hostname, urls[], capabilities:{persistentPty:true}}` | E5 |

### V2 — Android connection

| Step | Command | Expected | Evidence |
|------|---------|----------|----------|
| V2a | OpenCode Android app connects to `<host>` | TLS handshake succeeds, certificate valid | E5 |
| V2b | App sends x-origin-auth + Basic auth | Session created, HTTP 201 | E5 |
| V2c | App sends message via SSE | Event stream received, text/event-stream | E5 |
| V2d | App disconnects and reconnects | Session resumes, message history intact | E5 |

### V3 — Session persistence

| Step | Command | Expected | Evidence |
|------|---------|----------|----------|
| V3a | Create session via app | Session ID returned, stored in config dir | E5 |
| V3b | Send message | Message retrievable via GET /api/session/{id}/message | E5 |
| V3c | Restart supervisor (simulated host restart) | Same session ID, messages survive | E5 |
| V3d | Verify config dir contents | service.json mode 0600, session DB present | E5 |

### V4 — Database operation

| Step | Command | Expected | Evidence |
|------|---------|----------|----------|
| V4a | D1 query `SELECT 1` | Returns 1 | E5 |
| V4b | Concurrent writes (8-way) | All 201/201 completed, 0 errors | E5 |
| V4c | Fencing epoch CAS | Stale epoch rejected, valid epoch advances | E5 |
| V4d | Crash-window reconcile | Stuck PENDING_APPROVAL tasks healed | E5 |

### V5 — Ingress authentication

| Step | Command | Expected | Evidence |
|------|---------|----------|----------|
| V5a | Request without x-origin-auth | HTTP 401 | E5 |
| V5b | Request without daemon Basic auth | HTTP 401 | E5 |
| V5c | Request with both | HTTP 200, proxied to daemon | E5 |
| V5d | Oversized body | HTTP 413 | E5 |
| V5e | SSE streaming | text/event-stream, client abort works | E5 |
| V5f | WebSocket upgrade | Connection established, auth preserved | E5 |

### V6 — Backup and restore

| Step | Command | Expected | Evidence |
|------|---------|----------|----------|
| V6a | Full backup → verify sha256+size | Verification passes | E5 |
| V6b | Restore into fresh directory | Ledger works, tasks present | E5 |
| V6c | Tampered ciphertext restore | GCM tag failure, restore refused | E5 |
| V6d | Retention: ≤2 backups exist | Newest never pruned | E5 |

### V7 — Failure and recovery

| Step | Command | Expected | Evidence |
|------|---------|----------|----------|
| V7a | SIGKILL supervisor | CRASHED within ~1.5s | E5 |
| V7b | Start new supervisor on same config | Session + messages survive | E5 |
| V7c | Second supervisor on occupied port | CRASHED (fail-closed), first daemon unaffected | E5 |
| V7d | Provider outage (simulated) | Fail-closed, no split-brain | E5 |

### V8 — Monitoring

| Step | Command | Expected | Evidence |
|------|---------|----------|----------|
| V8a | /api/info authenticated | 200 with version/pid/urls/capabilities | E5 |
| V8a | /api/info unauthenticated | 401 | E5 |
| V8c | Monitor probes | UNAVAILABLE on stale/missing probe (fail-closed) | E5 |

## Rollback Triggers

Any of the following triggers automatic rollback:

- V1a/V1b: health endpoint not returning 200
- V3a: session creation fails
- V4a: D1 query fails
- V5a/V5b: ingress auth not enforcing 401
- V6a: backup verification fails
- V7a: supervisor not detecting CRASHED within ~1.5s

Rollback procedure:
1. Stop current supervisor (graceful SIGTERM)
2. Redeploy previous Worker version (`wrangler rollback`)
3. Verify V1a/V1b on previous version
4. Record incident in EXECUTION_LOG.md

## Sign-off

Deployment is considered verified only when all V1–V8 steps pass on production.
Results recorded in EXECUTION_LOG.md with exact commands, timestamps, and outputs.
