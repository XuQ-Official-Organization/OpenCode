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
- [ ] Auto-sync: checkpoint replication Render → Railway (peer-node setup)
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

## Owner redeploy steps (private peer + session-data auto-sync)
1. Railway dashboard: attach the 500 MB volume; mount at `/data` only
   (Railway Free allows one volume, one mount path). Both session data
   (`/data/opencode`) and config (`/data/config/opencode`) live under it.
   Set service variables — COORD_INGRESS_TOKEN, OPENCODE_SERVER_PASSWORD,
   COORD_SESSION_KEY_B64 (base64 32B), COORD_SESSION_PEER_TOKEN,
   PEER_TOKEN (same value), and COORD_SESSION_PEER_ID (default peer-node-1).
   Do NOT set Railway COORD_SESSION_PEER_URL: railway-start.sh forces the
   colocated peer transport to `http://127.0.0.1:4199`. Set Start Command to
   `packages/remote-coordinator/railway-start.sh`.
2. Cloudflare Worker: configure COORD_INGRESS_TOKEN and PEER_AUTH_HEADER
   (same Bearer token as Railway PEER_TOKEN); deploy worker-failover.js with
   the authenticated `/peer/*` route. The peer process remains loopback-only;
   the Worker reaches it through Railway's origin-authenticated ingress.
3. Render dashboard: set COORD_SESSION_KEY_B64 (same as Railway),
   COORD_SESSION_PEER_URL to the Cloudflare Worker URL ending in `/peer/`
   (include the trailing slash), COORD_SESSION_PEER_TOKEN (same Bearer token),
   and COORD_SESSION_PEER_ID (peer-node-1); apply render.yaml. The transport
   preserves the `/peer/` path prefix so object, authority, and manifest
   requests reach the Worker peer route. Render's session directories are
   ephemeral; boot-restore repopulates them from the Railway peer on restart.
4. D1 epoch authority remains owner `production approved` (G3/G6); not required
   for session snapshots (data replication, not fencing authority).

## Private peer routing correction (implementation branch: fix/session1-private-peer-transport)
- The peer-node process remains bound to loopback only; Railway's public ingress
  exposes only the authenticated `/peer/*` proxy route, not the peer listener.
- Railway's own session snapshot/restore transport is forced to
  `http://127.0.0.1:4199`; its startup script waits for peer `/livez` readiness
  before starting session boot, avoiding a startup race.
- Render's `COORD_SESSION_PEER_URL` must be the Cloudflare Worker endpoint ending
  in `/peer/`. The HTTP transport now preserves a base path prefix for object,
  writer-authority, and checkpoint-manifest requests instead of resetting to
  the origin root.
- Worker `PEER_AUTH_HEADER` is the raw Railway peer token; the Worker adds the
  `Bearer ` scheme and injects `x-origin-auth` before proxying to Railway.
- Added transport path-prefix and Worker authentication regression tests.
- Status: implementation committed on a separate branch; PR CI passed on
  2026-12-21 (822/822 coordinator tests; Workerd SDK and D1 qualification;
  Linux ARM64 runtime smoke). No dashboard, secret, Worker, Railway, Render,
  D1, or production configuration was changed.
 
## Test totals
- 822/822 pass on PR #9 CI (providers, federation, security, registry, compute, fencing,
  checkpoint, monitor-live, monitor-integration, ingress, integration, worker,
  session snapshot, and all remaining suites).

## Provider Tier Assignments (Fixed Selection)
| Provider | Tier | Federation Role | Capabilities |
|----------|------|-----------------|--------------|
| render.com | MAIN | primary | longLivedDaemon, webhookIngress (NO persistentDisk) |
| railway.app | BACKUP | standby | longLivedDaemon, persistentDisk, webhookIngress |
| instabox | TEMPORARY | worker | longLivedDaemon (NOT in Worker failover — no public HTTPS) |