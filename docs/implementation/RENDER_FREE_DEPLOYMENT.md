# Render Free Deployment Blueprint (Session 1)

**Status (2026-12-20):** Render account/workspace is connected. The reusable
Render Blueprint **OpenCode App Server - Temporary Free** has been created
and its first sync planned, but the sync has **not** been approved or applied.
No Render service has been created or deployed. Blueprint ID:
`exs-dcjt1556e07s73e4hch0`; planned sync:
`exe-dcjt15d6e07s73e4hd50`. The plan targets the Free web-service tier and
uses `feat/remote-coordinator` at commit
`849421a8f3a7b5e58c660b6fe0b715ad2b8e5079`. Evidence level remains design /
local-test evidence only; no real Render daemon run or peer transfer is
claimed.

## Operating classification — reusable temporary host only

Render Free is retained as a **reusable temporary OpenCode App Server**.
It is not discarded simply because its free instance sleeps or has an
ephemeral filesystem. The same Render service/Blueprint may be reused for
bounded periods of access, temporary live operation, integration checks,
recovery exercises, and short-term continuity. Avoid creating duplicate
services for each use; retain and reuse this one service when it is qualified.

It may serve as a **temporary live/production-support endpoint** only after
the security, ingress, authority, and recovery gates below pass, and only
while the user accepts its free-tier limitations. "Temporary production
use" does not make Render the permanent Session 1 production host, does not
make it an authoritative data store, and does not satisfy the final 24/7
production-release requirement. It must remain replaceable and disposable.

Rules:
- Free plan only. No paid upgrade, payment-method addition, or billing
  commitment.
- Expect automatic spin-down after 15 minutes without inbound traffic and
  approximately one minute to wake.
- Treat the filesystem as disposable. Never keep the only copy of SQLite,
  task state, credentials, checkpoints, or other required data on Render.
- Keep authoritative state and verified backups on independently qualified
  durable systems; verify restore after Render restarts/redeploys.
- Use authenticated ingress and keep origin credentials out of the Android
  client. Do not expose the OpenCode daemon directly.
- Do not apply/deploy the planned sync until critical recovery/security
  findings and required environment values have been resolved and reviewed.
- Do not claim always-on uptime or permanent production readiness.

## Why this shape

Official Render Free facts that drive the design:

| Fact | Consequence for Session 1 |
|---|---|
| Spins down after 15 min without inbound HTTP/WebSocket traffic; wake ≈1 min | First request after idle is slow; Android reconnect must tolerate it (Phase 4 verifies) |
| Ephemeral filesystem — local files (incl. SQLite) lost on restart/spin-down/redeploy | Local disk is a cache only; durability = peer checkpoint |
| No persistent disk, no SSH/shell on Free | State recovery must be automatic at boot; no interactive repair path |
| 0.1 CPU / 512 MB RAM | Daemon footprint on Free is **unverified** — measure at G3, may OOM (flagged risk) |
| 750 free instance-hours/month | One always-on instance ≈720 h fits; spun-down time does not consume hours |
| Over included bandwidth/build minutes without a payment method: suspends, does not bill | $0 posture preserved with no card on file |

## Boot sequence (render.yaml startCommand)

1. `checkpoint-boot .state/ledger.db …` — recovery decision before anything
   else (**fail-closed**). If a remote checkpoint exists, the CLI reads
   the independent active-writer record from Cloudflare D1 and requires
   an enrolled, non-revoked writer with a currently unexpired lease before
   restore. The D1 read uses the Node REST adapter; it does not initialize
   or mutate the database:
   - local ledger valid → keep it only after the live peer writer authority
     exactly matches the expected D1 writer ID and fencing epoch, and an
     independent live D1 writer-authority recheck succeeds; if either source
     is unavailable, malformed, stale, or mismatched, refuse boot;
   - local missing/corrupt + verified checkpoint on peer → restore only after
     peer and D1 authority checks; corrupt file is quarantined to
     `<ledger>.corrupt-<ts>`, never deleted; bytes must pass GCM + sha256 +
     size checks, then re-probe valid;
   - neither → refuse (exit ≠ 0, service does not start). The blueprint
     deliberately does **not** pass `--allow-bootstrap`.
2. `serve --binary ./.runtime/opencode-bin …` — supervisor preflight
   (pinned OpenCode 2.6.4), daemon on loopback :4096 behind Node ingress
   bound to Render's `$PORT`. **Render is the origin, not the public
   Android endpoint.** Node ingress requires the private `x-origin-auth`
   header; the Cloudflare Worker is the public front door and injects that
   header from its `ORIGIN_AUTH_TOKEN` secret (same value as Render's
   `COORD_INGRESS_TOKEN`). Set Worker `ORIGIN_URL` to the Render HTTPS
   service URL, `ORIGIN_HEALTH_PATH=/healthz`, and a non-empty exact
   `ALLOWED_HOSTS` list containing the public Worker hostname(s). The Worker
   strips caller-supplied origin auth, injects the private token, and
   preserves the client's OpenCode `Authorization` header. The Android app
   connects to the Worker URL and uses OpenCode Basic auth username
   `opencode` with `OPENCODE_SERVER_PASSWORD`; never put
   `COORD_INGRESS_TOKEN` in the app. Render TLS protects the Worker-to-origin
   hop; Cloudflare terminates public client TLS.

**First deploy:** a brand-new filesystem has no ledger and no checkpoint,
so step 1 refuses by design unless an explicit one-time bootstrap is
authorized. The bootstrap flag is not enabled in this blueprint. Before
any real deployment, the initial D1 writer enrollment/lease establishment
must be designed and separately owner-approved; the default D1 row has no
active writer, so checkpoint-take and remote restore intentionally refuse
until that authority exists. Do not improvise a D1 write or leave bootstrap
enabled permanently.

## Checkpoint lifecycle

- **Take** (`checkpoint-take`): requires `--d1-account-id-env`,
  `--d1-database-id-env`, and `--d1-token-env`; it obtains the current
  enrolled writer identity and fencing epoch from D1 and refuses when
  the writer is missing, revoked, malformed, or its lease has expired.
  It no longer accepts operator-supplied writer/epoch values. VACUUM-consistent SQLite snapshot →
  sha256 manifest → AES-256-GCM encryption → immutable payload+latest manifest pointer stored on
  the authenticated peer node (`checkpoints/latest.enc.json` +
  `checkpoints/latest.manifest.json` under the peer's `peer/<peerId>/`
  namespace) → read-back decrypt+hash verification. A checkpoint that
  fails read-back is never reported as taken.
- **Boot** (`checkpoint-boot`): production boot requires live peer
  authority plus an independent D1 writer-authority recheck even when the
  local SQLite ledger is structurally valid; local integrity is not proof of
  current writer ownership. For a remote restore, the peer authority, D1
  writer ID/epoch, and checkpoint manifest lineage must all agree. Any
  missing, unavailable, malformed, expired, stale, or mismatched authority
  refuses boot. A partial checkpoint (payload without manifest or vice versa)
  is treated as corruption and refuses boot rather than falling through to
  bootstrap. The accepted writer identity/epoch must exactly match the
  checkpoint manifest.
- **Triggers:** manual CLI (`checkpoint-take`); automatic in `serve`
  via `--checkpoint-ledger … --checkpoint-key-env … --peer-url-env …
  --peer-token-env … --peer-id … --d1-account-id-env …
  --d1-database-id-env … --d1-token-env … --checkpoint-every-ms N` — a serialized,
  time-bounded (10 s) best-effort checkpoint on interval and on
  SIGINT/SIGTERM shutdown (after ingress close, before daemon stop;
  failures logged as codes, never blocking exit; RPO ≤ interval).
  render.yaml sets a 300 s interval. Without the flag group `serve`
  checkpoints nothing (manual CLI only). All-or-nothing validation runs
  before preflight/spawn, so a bad group cannot orphan a daemon.
- **Peer endpoint contract:** `PUT|GET|HEAD {origin}/objects/{url-encoded-key}`
  with an `Authorization` header; 404 on GET/HEAD means absent. Both ends
  are now implemented: client transport `createHttpPeerTransport`
  (`src/adapters/peer-node-server.mjs`, also used by the CLI) and the
  receiver `createPeerNodeServer` / CLI `peer-node --dir … --peer-token-env …`
  (loopback-only bind, constant-time auth, key-traversal refusal, bounded
  atomic PUT). Verified over real loopback HTTP incl. a full
  checkpoint→spin-down-loss→boot-restore roundtrip (L3-local transport);
  running it on a qualified G3 node behind a tunnel is still gated.

## render.yaml walkthrough

- `plan: free`, `autoDeploy: false` (manual deploy gate in dashboard),
  `healthCheckPath: /livez` (liveness only — readiness stays on
  `/healthz`, which probes the daemon).
- **buildCommand:** asserts `x86_64`, downloads the pinned
  `opencode-linux-x64.tar.gz` (v2.6.4, immutable release 2026-12-18),
  verifies sha256 `df2551f1e95cb7f2a2582643303693faf09d0cda16689d5f9f7b1ff380bdd170` via the release API digest,
  unpacks and installs `.runtime/opencode-bin`. (For non-Render hosts,
  `opencode-linux-arm64.tar.gz` sha256 `14416c34a8b777a9f4f1631eb17b6c4d075c0c7b9a715d45eb7782217437af19` exists; the official ARM64 archive now also passes the same native managed-service CI smoke. The Render blueprint remains x64.)
  Assumes the Render native build image provides curl/tar/coreutils —
  unverified until G3.
- **startCommand:** `checkpoint-boot … && serve … --ingress-port ${PORT:-8080}`.
- **envVars:** `NODE_VERSION=24`, `COORD_PEER_ID=peer-node-1` inline;
  secrets dashboard-only (`sync: false`): `COORD_CHECKPOINT_KEY_B64`
  (canonical base64, 32-byte AES key), `COORD_PEER_URL`,
  `COORD_PEER_TOKEN`, `COORD_INGRESS_TOKEN`,
  `OPENCODE_SERVER_PASSWORD`, `COORD_D1_ACCOUNT_ID`,
  `COORD_D1_DATABASE_ID`, `COORD_D1_API_TOKEN`. D1 identifiers and
  token are dashboard-only environment values; the token is used by this checkpoint flow only for SELECT-based
  writer-authority lookups; the API token's account-level permissions
  still need owner review and least-privilege configuration. It is never
  committed or logged.

## Limits accepted (no 24/7 guarantee)

Continuity is best-effort within documented free limits: idle spin-down
with ~1-minute wake, possible suspension at monthly caps, unverified
512 MB daemon footprint. No always-on or permanent-production uptime claim is made. Render Free is a reusable temporary host only; temporary live use requires separate qualification evidence. Rollback: code via dashboard redeploy of the previous commit
(`autoDeploy: false`); state via last verified checkpoint (rollback of
data = restore point before the change, corrupt locals quarantined).

## Gates before this can run

1. Render workspace is already connected; the reusable Blueprint exists
   and its first sync is awaiting review/approval. No service is deployed.
2. Peer node RUNNING the implemented `/objects` receiver on a qualified
   host (loopback bind behind tunnel/ingress) + dashboard secrets
   (`COORD_PEER_*`).
3. Temporary-host qualification: resolve critical boot-recovery, failover, checkpoint-evidence, snapshot-safety, and timeout-cancellation findings; verify external D1/peer authority and secret handling; then complete Android wake/reconnect and recovery tests. Do not label this Render resource as staging.
