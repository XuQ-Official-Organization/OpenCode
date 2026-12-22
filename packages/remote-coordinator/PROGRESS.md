# PROGRESS — Multi-Provider Architecture Implementation

## Verified State (all tests passing)
- Commit `241c562` on `feat/remote-coordinator`, pushed to origin
- Live endpoints: Render ✅, Railway ✅, Cloudflare Worker ✅ (failover script deployed v879df0f0)
- Android app: connected successfully
- `providers.mjs`: Render persistentDisk removed, Railway added (500 MB volume), Instabox added (TEMPORARY tier)
- `src/provider-registry.mjs`: Render=MAIN, Railway=BACKUP, Instabox=TEMPORARY; independence verified (render vs railway = true)
- `worker-failover.js`: Render → Railway automatic failover with retry + WebSocket passthrough (deployed to Cloudflare)
- `src/monitor-wire.mjs`: live health prober wiring to federation

## Acceptance Criteria — COMPLETED
- [x] Render catalog entry corrected (remove persistentDisk — ephemeral FS)
- [x] Railway added to catalog (card-free, B class, 500 MB persistent volume)
- [x] Instabox added to catalog + registry (TEMPORARY tier, NOT in Worker failover)
- [x] Provider records created with tier assignments + independence evidence
- [x] Worker failover script created and DEPLOYED to Cloudflare (v879df0f0, 100%)
- [x] Live monitoring health prober wiring created (monitor-wire.mjs)
- [x] All 243 tests pass (providers 10/10, federation 54/54, security 10/10, registry 18/18, compute 30/30, fencing 21/21, checkpoint 23/23, monitor-live 49/49, monitor-integration 9/9, ingress 12/12, integration 7/7)

## Acceptance Criteria — PENDING (owner/action gated)
- [ ] D1 ledger wired for epoch authority (G3/G6-gated — owner `production approved`)
- [x] Auto-sync: content sync Render → Railway → Proton/B2 (peer-node setup) — IMPLEMENTED, awaiting live credential wiring
- [ ] No card, no production write without explicit `production approved`
- [ ] Scale to 50+ providers (code ready — provider-registry + Worker PROVIDERS array extensible)

## Session-data auto-sync — IMPLEMENTED (tests passing)
The OpenCode session database (`opencode.db`) and service config are now snapshotted
to the authenticated peer node and restored at boot, closing the gap where the
ledger-only checkpoint did not protect user sessions. Verified end-to-end against
real OpenCode v2.6.4: create session → stop daemon → snapshot → wipe data/config
→ boot-restore → restart daemon → same session/messages survive.

Components:
- `src/session-snapshot.mjs` — consistent SQLite copies via `VACUUM INTO`,
  gzip + AES-256-GCM archive, immutable payload + latest manifest, read-back
  verification, safe path extraction, volatile-file exclusion (WAL/shm/log),
  corrupt-root quarantine, fail-closed boot.
- `test/session-snapshot.test.mjs` — 8 unit tests (roundtrip, keep-local never
  downgrades, corrupt quarantine, partial restore, fail-closed bootstrap,
  tamper refusal, archive traversal/duplicate rejection, size/file limits).
- `test/session-snapshot-real-daemon.test.mjs` — real OpenCode v2.6.4 daemon
  create → snapshot → wipe → boot-restore → same session/messages.
- `bin/remote-coordinator.mjs` — new `session-snapshot` and `session-boot`
  commands; `serve` gains `--session-data-dir`, `--session-config-dir`,
  `--session-key-env`, `--session-peer-url-env`, `--session-peer-token-env`,
  `--session-peer-id`, `--session-peer-port`, `--session-snapshot-every-ms`,
  `--allow-session-bootstrap`; boot restore runs before daemon start; periodic
  + final (shutdown) snapshots are best-effort and never block the daemon.
- `src/ingress-server.mjs` — optional `/peer/*` route proxies to a loopback
  peer node (`peerUpstreamPort`), preserving the client Authorization header
  and stripping the private `x-origin-auth`; the `/peer/` prefix is stripped
  before reaching the peer. Peer host must be loopback by construction.
- `test/ingress.test.mjs` — new `/peer/*` proxy test (36/36 ingress tests pass).
- `worker-failover.js` — `/peer/*` route proxies to the Railway peer node with
  `PEER_AUTH_HEADER` as the Authorization header; provider failover unchanged.
- `render.yaml` — serve command gains session snapshot flags + env vars
  (`COORD_SESSION_KEY_B64`, `COORD_SESSION_PEER_URL`, `COORD_SESSION_PEER_TOKEN`,
  `COORD_SESSION_PEER_ID`). D1 checkpointing (`checkpoint-boot`,
  `--checkpoint-ledger`, `--d1-*`) is temporarily excluded from the Render
  start command pending owner G3/G6 approval; session snapshot/peer config
  is independent of D1 and remains active.
- `packages/remote-coordinator/railway-start.sh` — Railway start command:
  loopback peer node (port 4199) + session-enabled serve. Both session data
  (`/data/opencode`) and config (`/data/config/opencode`) live under the
  single `/data` volume mount (Railway Free allows one volume, one mount path).

## Content sync/recovery — IMPLEMENTED (tests passing)

All OpenCode app content (DB, config, project files, coordinator repo/scripts)
now auto-syncs immediately to git + B2 + Proton, deletions propagate, no server
is the sole source of truth, and replaced/down servers auto-recover without
manual steps.

Components:
- `src/content-sync/config.mjs` — content scope roots (home=/data/home,
  tmp=/data/tmp/opencode) and explicit exclude rules (OS/package caches
  `.bun/.npm/.cache`, browser profile `.config/chromium`, binaries
  `.opencode/bin`/`.runtime`, logs/tool-output/shell dumps, test artifacts,
  Session 2/3/XûQ Central Command). Synced content ~250 MB (DB 121 MB,
  snapshot 7.3 MB, configs, repo 5.1 MB, small dirs).
- `src/content-sync/crypto-store.mjs` — content-addressed encrypted blob
  store ("OCBLB01" | iv | tag | ciphertext, AES-256-GCM), manifest hashing,
  atomic owner-only writes (0o600 blobs / 0o700 dirs), current/ready markers,
  referenced-blob tracking.
- `src/content-sync/builder.mjs` — consistent manifest builder: reuse
  unchanged non-DB chunks (size+mtime+ctime+mode) and unchanged DB chunks
  (dbSource WAL-stat signature); VACUUM INTO for consistent DB snapshots;
  fail-closed on any file-processing error (never publish a partial manifest);
  manifest finalized with SHA-256 hash.
- `src/content-sync/restore.mjs` — verify-then-assemble: decrypt every chunk,
  check chunk + whole-file hashes before writing; atomic temp+rename restore;
  stale SQLite sidecar (WAL/SHM/journal) removal for restored DBs; never
  writes the ready marker on failure; `pruneLocalRoots` removes
  non-manifested (deleted) files so deletions propagate.
- `src/content-sync/remote.mjs` — rclone wrapper: `rcloneSync` (destructive,
  writer-only, prunes remote orphans), `rcloneCopy` (additive, follower /
  bootstrap helper), `rcloneFetch` (download remote store), `readRemoteJson`,
  `remoteHas`; typed `RcloneError`.
- `src/content-sync/git-sync.mjs` — optional git commit/push of code/config;
  denies secrets (`.env`, keys, credentials, rclone.conf, `.wrangler/state`);
  rebasing pull then staged-only commit.
- `src/content-sync/orchestrator.mjs` — orchestration: `syncOnce` (build +
  upload to B2+Proton with verify-read-back, prune latest+1, ready marker),
  `bootstrapOnce` (B2 primary → Proton fallback; fail-closed if both down;
  ready marker only after verified restore), `verifyLocal`, `verifyRemotes`,
  `status`, `computeSignature` (file size+mtime+ctime hash), `watchOnce`
  (debounced change detection → sync; retry loop). Writer policy: destructive
  `rcloneSync` only on the active writer (`--no-destructive` to opt out);
  followers/bootstrap use additive copy/fetch. `syncOnce`/`bootstrapOnce` are
  `async`.
- `src/content-sync/git-sync.mjs` — optional git commit/push of code/config;
  denies secrets (`.env`, keys, credentials, rclone.conf, `.wrangler/state`);
  rebasing pull then staged-only commit.
- `bin/content-sync.mjs` — CLI: `sync|bootstrap|verify-local|verify-remotes|status|watch`
  with `--root NAME=PATH`, `--store`, `--key-env`/`--key`, `--key-id`, `--node-id`,
  `--b2-remote`/`--b2-path`, `--proton-remote`/`--proton-path`, `--chunk-size`,
  `--git-repo`/`--no-git`, `--debounce-ms`/`--interval-ms`/`--retry-every-ms`.
  Secrets read from env only; never logged.
- `test/content-sync.test.mjs` — 9 tests: initial sync to both stores +
  bootstrap restore on a second node (DB row + auth.json + big file restored),
  small-change chunk reuse + changed-byte restore, deletion propagation,
  excluded-path filtering, B2-empty failover to Proton, corrupt-blob local
  detection, corrupt-B2 failover to Proton, both-stores-down fail-closed,
  git sync commit/push + secret denial.
- `src/ingress-server.mjs` — public `/readyz` route: content-readiness gate
  backed by `contentReady` (verified ready marker); 200 when ready, 503 when
  not ready / store unreadable; gate open when content sync not configured.
- `bin/remote-coordinator.mjs` — `serve` wires `contentReady` from
  `CONTENT_STORE_DIR` (`/data/.content-sync/store`) into the ingress
  `createIngressServer({ contentReady })`.
- `worker-failover.js` — Worker `/readyz`: probes each provider's `/readyz`;
  forwards only to the first content-ready provider (200); returns 503 when
  no provider is content-ready (empty/booting providers fail closed).
- `railway-start.sh` — content bootstrap (B2 → Proton, `--skip-if-ready`) before
  serve; content-sync watcher loop in background (`--debounce-ms 20000`,
  `--interval-ms 10000`, `--retry-every-ms 60000`) as the transient active
  writer; both cleaned up on serve exit.
- `render.yaml` — startCommand gains content bootstrap + watcher loop before
  foreground serve; `CONTENT_KEY_B64` env var added (sync: false). Render's
  `/var/data` is ephemeral; content is restored from B2/Proton on every start.

Writer policy (technical necessity for one OpenCode DB): one transient active
writer via Worker failover/lease; all nodes pull/verify/recover; no reliance on
any one server for storage/recovery.

## Blockers
- D1 ledger live wiring requires Cloudflare D1 account setup (G3/G6-gated)
- Railway 500 MB volume must be attached via Railway dashboard (manual)
- Live wiring/deploy of session snapshots requires owner actions:
  redeploy Railway with peer-node + session-enabled `serve`, redeploy Render
  with session peer URL, set secrets/tokens, attach Railway volume, and
  update/deploy the Worker with a `/peer/*` route.
- Full live single-writer/fencing/failback is not enforced by the deployed
  Worker (simple HTTP failover proxy; no D1/federation authority, no failback
  cooldown).

## Owner redeploy steps (session-data auto-sync live wiring)
1. Railway dashboard: attach the 500 MB volume; mount at `/data` only
   (Railway Free allows one volume, one mount path). Both session data
   (`/data/opencode`) and config (`/data/config/opencode`) live under it.
   Set service variables — COORD_INGRESS_TOKEN,
   OPENCODE_SERVER_PASSWORD, COORD_SESSION_KEY_B64 (base64 32B),
   COORD_SESSION_PEER_URL, COORD_SESSION_PEER_TOKEN, PEER_TOKEN,
   COORD_SESSION_PEER_ID (default peer-node-1). Set Start Command to
   `packages/remote-coordinator/railway-start.sh`.
3. Render dashboard: set service variables — COORD_SESSION_KEY_B64,
   COORD_SESSION_PEER_URL, COORD_SESSION_PEER_TOKEN, COORD_SESSION_PEER_ID
   (default peer-node-1); apply render.yaml (session snapshot flags already
   in startCommand). Render's /var/data/opencode and /var/config/opencode are
   ephemeral; boot-restore from the peer repopulates them on every start.
4. Cloudflare Worker: add PEER_AUTH_HEADER secret (= Railway PEER_TOKEN);
   redeploy worker-failover.js with the /peer/* route (Railway peer).
5. D1 epoch authority remains owner `production approved` (G3/G6); not required
   for session snapshots (data replication, not fencing authority).

## Test totals
- 833/833 pass (providers, federation, security, registry, compute, fencing,
  checkpoint, monitor-live, monitor-integration, ingress, integration, worker,
  session snapshot, content sync (9), ingress /readyz (4), and all remaining suites).

## Provider Tier Assignments (Fixed Selection)
| Provider | Tier | Federation Role | Capabilities |
|----------|------|-----------------|--------------|
| render.com | MAIN | primary | longLivedDaemon, webhookIngress (NO persistentDisk) |
| railway.app | BACKUP | standby | longLivedDaemon, persistentDisk, webhookIngress |
| instabox | TEMPORARY | worker | longLivedDaemon (NOT in Worker failover — no public HTTPS) |