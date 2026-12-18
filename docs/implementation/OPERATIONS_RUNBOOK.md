# Operations Runbook (WS-16)

Consolidates CLI, Worker, tunnel, backup, and incident procedures.
Commands marked **[GATED]** require the corresponding gate approval first
(G3 staging / G6 production). Nothing here creates external resources by itself.

## 0. Local verification (no gate)

```
cd packages/remote-coordinator
node bin/staging-rehearsal.mjs          # full suite + CLI scenario checks (L3-local)
node bin/staging-rehearsal.mjs --skip-suite   # scenario checks only
npm test                                 # 444 unit/integration tests (canonical count: gap matrix)
```

## 1. Ledger CLI (node-local or staging)
Secrets via env only (base64 32-byte key), never argv:

```
export COORD_KEY=$(...from secret store...)   # never echo/commit
node bin/remote-coordinator.mjs init-db /var/lib/oc/ledger.db
node bin/remote-coordinator.mjs backup /var/lib/oc/ledger.db /var/lib/oc/snap.enc.json --key-env COORD_KEY --writer w1
node bin/remote-coordinator.mjs restore /var/lib/oc/snap.enc.json /var/lib/oc/restored.db --key-env COORD_KEY --manifest manifest.json
node bin/remote-coordinator.mjs quota --used 90 --limit 100   # -> CRITICAL
```
`serve` is preflight-gated: it refuses (exit 2) unless the pinned Linux
binary exists and reports the pinned version. Android binaries always refuse.

## 2. Backup / disaster recovery drill
1. Snapshot: `backup` CLI or `createEncryptedBackup` (VACUUM INTO, never live-copy).
2. Copy ciphertext to an independently qualified peer node over the
   authenticated channel (no R2 — see `NO_R2_STORAGE_AND_BACKUP.md`); the
   receiving node re-verifies size/hash before accepting the copy. The
   legacy `backupToR2` path is optional/disabled and never required.
3. Restore drill: supervisor `restoreSnapshot` (or the peer-copy restore)
   into a fresh directory; open ledger; confirm task state + approval
   flow intact.
4. Retention: `planRetention` (newest verified never pruned; the last
   remaining backup is never pruned even if unverified/past TTL). A backup
   counts as ready only after a successful restore verification.
5. Restore safety: `restoreSnapshot` refuses while the daemon child is
   RUNNING/STARTING or STOPPING-unconfirmed (possible live writer), publishes
   via temp+rename (a failed restore leaves the existing DB byte-identical),
   and requires explicit `force` to overwrite. Backup payload creation and
   peer-copy restore/CLI restore use the same temp+rename publication.
   Scheduler/lease quota guard: new leases are refused for providers with
   recorded CRITICAL+ quota.

### Ephemeral-host checkpoint (Render Free blueprint)

Free-tier hosts that spin down and wipe local disk (see
`RENDER_FREE_DEPLOYMENT.md`): durability comes from peer checkpoints,
not the local filesystem.

- `checkpoint-take <dbPath> --key-env NAME --peer-url-env NAME --peer-token-env NAME --peer-id ID --d1-account-id-env NAME --d1-database-id-env NAME --d1-token-env NAME`
  snapshots → encrypts → stores on the peer → read-back verifies.
  Refuses missing/corrupt locals; a failed read-back is never "taken".
- `checkpoint-boot <dbPath> …` (runs before `serve` in render.yaml):
  validates the peer authority watermark against the current D1 writer;
  a valid local ledger is kept, or a missing/corrupt ledger is restored
  from the last verified checkpoint (corrupt file quarantined
  `<db>.corrupt-<ts>`, preserved). It then advances peer authority and
  publishes/read-back-verifies a fresh checkpoint at the current D1 writer
  epoch before boot reports success. A peer watermark ahead of or conflicting
  with D1, an unavailable verifier, or a tampered checkpoint blocks boot.
  `--allow-bootstrap` starts empty only when no prior checkpoint exists and
  remains a first-deploy-only operation; it still requires the live D1/peer
  authority protocol.
- Peer receiver (run on the peer node, loopback bind behind
  tunnel/ingress): `peer-node --dir <object-root> --peer-token-env NAME --d1-account-id-env NAME --d1-database-id-env NAME --d1-token-env NAME [--port N] [--max-bytes N]`
  — constant-time Bearer auth, traversal-refusing keys, bounded atomic PUT,
  and authenticated authority/manifest control endpoints. All three D1
  environment-name flags and their private values are required to enable
  authority verification; without them the control API returns 503 and
  production checkpoint operations fail closed. The object root must be
  owner-only (0700); the SQLite control DB and new objects are owner-only
  (0600). Owner-only file modes do not protect against another process
  running under the same OS UID; use a dedicated OS identity/container.
  Token values are never printed.
- Automatic triggers: `serve --checkpoint-ledger … --checkpoint-every-ms N`
  checkpoints on interval (serialized, 10 s bound) and on SIGINT/SIGTERM
  shutdown; failures are logged as codes, never blocking exit. Without
  the flag group, take is manual only (RPO = last manual take).

### GitHub webhooks **[registration GATED G3]**

`createGitHubWebhookProcessor` (`src/adapters/github-webhook.mjs`) +
`createGitHubWebhookHttpHandler`: HMAC-SHA256 `X-Hub-Signature-256`
verified in constant time before JSON parsing, 1 MiB bound, delivery-id
replay dedup (24 h window, bounded; recorded only after the handler
succeeds, so GitHub redelivery retries failures). The processor only
authenticates/classifies `{event, deliveryId, payload}`. The reference
`onEvent` policy is `createGitHubEventRouter`
(`src/adapters/github-webhook-router.mjs`): branch pushes and
same-repository PR-opens (fork PRs/tags/deletes ignored with stable
reasons) become one `CREATED` ledger task per delivery
(idempotency key `gh-delivery-<id>`), so redelivery after the replay
window still cannot duplicate work.
Registering the hook on the real GitHub App (dashboard/API write) is a
G3 operator action; nothing is registered today.

## 3. Ingress & tunnel **[setup GATED G3]**
- Node side: daemon binds loopback only (`opencode serve --hostname 127.0.0.1`
  via supervisor). Public side: authenticated ingress (`ingress-server.mjs`,
  bearer/basic + rate-limit + optional TLS; upstream host must be loopback;
  HTTP request and response bodies stream with backpressure rather than
  buffering whole payloads, WebSocket upgrade bytes are preserved) or
  Cloudflare Worker (`workers/ingress`) in front of a tunnel
  origin.
- OpenCode v2.6.4 managed-service auth: supervisor writes the daemon's
  Basic password to the channel-specific `service.json` with mode 0600;
  it does **not** inject `OPENCODE_PASSWORD` into the child environment.
  Upstream OpenCode also records the password in its service-registration
  file (mode 0600). These files are still readable by same-UID shell tools:
  file permissions are not a sandbox boundary. Production remains blocked
  until the daemon/tool execution identity is isolated from coordinator
  credentials and host secrets.
- The Cloudflare Worker is the public endpoint; Render/tunnel is an
  origin-only endpoint. Worker injects private `x-origin-auth` from
  `ORIGIN_AUTH_TOKEN`; Node ingress validates and strips it. Node ingress
  preserves the client's OpenCode `Authorization` header, which the daemon
  itself verifies. The Android app therefore uses OpenCode HTTP Basic auth
  with username `opencode` and the `OPENCODE_SERVER_PASSWORD` value.
  `COORD_INGRESS_TOKEN` / `ORIGIN_AUTH_TOKEN` is Worker-to-origin only and
  must never be entered in the app. The current design does not implement a
  separate ingress Bearer/client-token translation layer. Direct Render
  origin access without the private origin header returns 401.
- Health chain: Cloudflare Worker's `ORIGIN_HEALTH_PATH=/healthz`
  probes Node ingress readiness; Node ingress `/healthz` probes daemon
  `/api/info` with the daemon-only Basic header. The monitor and supervisor
  probes use the same daemon header.
- Upstream v2.6.4 source contracts: `server-process.ts` reads
  `service.json` in `--service` mode and `service-registration.ts` persists
  registration credentials:
  https://github.com/anomalyco/opencode/blob/v2.6.4/packages/cli/src/server-process.ts
  https://github.com/anomalyco/opencode/blob/v2.6.4/packages/cli/src/services/service-config.ts
  https://github.com/anomalyco/opencode/blob/v2.6.4/packages/cli/src/services/service-registration.ts
- Tunnel: generate config with `buildCloudflaredConfig` (loopback origin
  enforced); user runs `cloudflared tunnel route dns` (their account). Tunnel
  hostname is **not** authentication — Worker/ingress bearer still required.
- DNS: generate the single proxied CNAME with `buildDnsPlan({hostname,
  tunnelId})` (content `<tunnelId>.cfargotunnel.com`); apply only at G3 with
  explicit approval. Rollback = delete that exact record; never touch other
  zone records. Cloudflare Access was read-only probed 2026-12-15 and is
  **not enabled** on the target account (403) — enabling it is a dashboard
  action for the account owner; ingress bearer auth does not depend on it.
- OpenTunnel alternative: see `buildOpenTunnelPlan` (hosted = vendor
  dependency; self-hosted needs qualified host + MySQL via env DSN name).
- Health contract (both ingress surfaces): `GET /livez` = liveness only
  (200, never probes upstream); `GET /healthz` = readiness — probes the
  upstream daemon and returns 502/503 `ready:false` when it is unhealthy or
  unreachable. Never advertise readiness while the daemon is down.
- Rate limiting: generate the deployable edge config with
  `buildRateLimitPlan({environment, namespaceId})` (Workers `EDGE_RATE_LIMITER` binding +
  zone http_ratelimit ruleset; health/livez exempt, auth paths stricter).
  The Worker's isolate-local limiter is a fallback only — never claim
  distributed enforcement without the binding/ruleset deployed.
- Repository governance (PREPARED, not activated): before any merge-track
  work, activate least-privilege branch protection via explicit approval —
  required `test` check on `main` and `feat/remote-coordinator`, required
  review from a non-author, block force-push and branch deletion, and keep
  deployment credentials separate from review permissions. Until activated,
  PR #6 stays draft/unmerged and all branches remain unprotected — do not
  treat draft status as a substitute for protection.

## 4. Cloudflare staging sequence **[GATED G3/G4]**
Account: `auxqent@gmail.com` (user-owned/confirmed). Scoped token only.
Generate the gated step sequence (incl. per-step rollback) with
`buildDeploymentPlan({environment: "staging"|"production", accountId,
workerName, d1Name, hostname, tunnelId})` — it refuses protected
resource names, cross-environment names, and any non-target account, and
performs no live writes itself. **No R2 bucket is required or created**
(owner cannot enable R2 without a payment card; `r2Bucket` is an optional
disabled-legacy parameter only — see `NO_R2_STORAGE_AND_BACKUP.md`).
1. `wrangler d1 create oc-ledger-staging`; apply `migrations/d1/0001_init.sql`.
2. (No R2 step.) Backups: encrypted node-local snapshots + authenticated
   peer-node ciphertext copies per `NO_R2_STORAGE_AND_BACKUP.md`.
3. Deploy Worker with placeholder config filled; `wrangler secret put INGRESS_TOKEN`.
   Add the `[[ratelimits]]` binding from `buildRateLimitPlan({environment, namespaceId})`
   (confirm namespace uniqueness first) and apply the zone ruleset once a
   zone exists.
4. Point adapter env (account/db ids + token) at staging; run L3 suites:
   D1Ledger parity, node-local/peer-node backup roundtrip, Worker
   auth/proxy probes.
5. Rollback: redeploy previous Worker version; D1 rollback = forward-fix
   migration (ledger is append/audit-oriented); backup copies are
   immutable ciphertext — delete by exact key/path only with approval.
6. Public endpoint decision (resolve BEFORE step 3; account currently has
   zero zones and the Worker manifest sets `workers_dev = false`, so no
   reachable public endpoint exists yet):
   - **A (preferred):** add a user-owned domain as a Cloudflare zone, route
     the Worker via custom domain, generate the tunnel CNAME with
     `buildDnsPlan`, and apply the zone rate-limit ruleset from
     `buildRateLimitPlan`. Stable hostname; all changes gated at G3.
   - **B (staging-only interim):** enable `workers_dev` on a staging-named
     Worker (`<name>.<account-subdomain>.workers.dev`) with tunnel origin
     still authenticated at ingress. Throwaway, non-stable URL — acceptable
     for L4 probes only, never production pairing.
   - **C (no public endpoint):** LAN/tailnet-only access to the local
     ingress; no tunnel/DNS/Worker exposure. Simplest trust boundary, but
     Android remote use depends on that private network being up.
   Record the chosen option in the change evidence; switching options is a
   new gated change, not an in-place edit.

## 5. Incident response
- **Quota CRITICAL/EXHAUSTED**: scheduler stops new assignments
  (`FREE_QUOTA_EXHAUSTED`); redistribute only checkpointed task work to
  qualified providers; never upgrade/pay. Writer stays put.
- **Suspected split-brain**: do NOT promote. `FAIL_CLOSED_NO_PROMOTE` until
  old writer is proven terminated/isolated (guard attestation or host
  termination) + epoch CAS + verified snapshot lineage.
- **Stale writer writes**: fenced at ledger (`fencing.reject` audit) — investigate
  host isolation before any promotion attempt.
- **Backup corruption**: restore verification fails closed (GCM tag / sha256);
  mark snapshot unusable, take a fresh snapshot, never mark restored-verified.
- **Provider outage**: registry marks UNAVAILABLE (fail-closed monitoring);
  correlated-domain check before claiming independent failover exists.

## 6. Secrets & approvals
- Plaintext server secret was previously observed in a local log (value never
  reproduced): treat as exposed; rotate only with explicit approval, then
  scrub the log. Rotation procedure: generate new secret in store -> restart
  daemon with new env -> verify Android pairing -> revoke old -> scrub logs.
- Deployment credential model (least privilege; prepare at G3, never widen
  the broad membership token): one scoped API token per environment,
  account-scoped to `70b7e76c…` only, with the minimum product permissions
  actually used (Workers Scripts Edit on the named staging/prod Worker, D1
  Edit on the named database — nothing else; no R2 permission is requested
  because R2 is not part of the required path),
  injected via the secret store / `wrangler secret put`, never in git or
  chat. Review/CI permissions stay separate from deploy permissions.
  Zero Trust Access is not enabled on this account (read-only probed
  2026-12-15, HTTP 403); bearer-authenticated ingress operates independently
  of it. Enabling Access is an account-owner dashboard decision — treat it
  as defense-in-depth only, never as a substitute for ingress auth.
- Sensitive ops (push/PR/merge/release/deploy/prod-data/secrets/paid-AI/MCP)
  require ledger-recorded, one-time, scope-bound approval. GitHub token
  permissions are server-derived by approved operation (`resolveTokenPermissions`);
  callers may only narrow them and excess requests are denied before the
  approval is consumed. Audit is metadata-only.
  Separation of duties: the requester may never approve their own request
  (enforced at ledger decision time in both ledgers and again at broker
  validation; rejections are audited). Self-rejection (withdrawing your own
  request) remains allowed. Lease renewal after expiry is rejected in both
  ledgers (ownership is lost at expiry; the sweep reschedules). Approval
  decisions commit atomically with their audit rows (SQLite transaction; D1
  single batch); `reconcileDecidedApprovals(now)` idempotently heals any
  crash-window task stuck in PENDING_APPROVAL — run it in the coordinator
  loop. Promotion evaluator fails closed (`FAIL_CLOSED_NO_PROMOTE`) unless
  every layered proof is exactly `true`.

## 7. Promoting evidence levels
L2 (local tests) -> L3 (this runbook §0 + composed stack) -> L4 (real staging
per §4 + AN-01 device) -> L5 (post-deploy verification). Never skip.

## 7. GitHub repository security controls — owner verification required

The connected GitHub integration could not read main-branch protection (API 403). The repository rulesets endpoint returned an empty list, and repository metadata did not expose the `security_and_analysis` settings. Treat all unobserved controls as **UNKNOWN**, not disabled or enabled.

Before production approval, the repository owner should verify in GitHub settings:

1. Protect `main` against direct pushes, force pushes, and deletion.
2. Require pull requests and at least one independent owner review; dismiss stale approvals when new commits change reviewed code.
3. Require the relevant CI checks, including `test` and `runtime-arm64`, before merge; require conversation resolution.
4. Verify secret scanning and push protection availability/enabled state, plus private vulnerability reporting.
5. Add a `CODEOWNERS` file only after confirming the exact GitHub username or team slug responsible for this repository.
6. Keep draft PR #6 unmerged until independent security review, staging, and the explicit production approval gate are complete.

These are owner-dashboard checks only. No repository settings or branch protection were changed by this workflow.
