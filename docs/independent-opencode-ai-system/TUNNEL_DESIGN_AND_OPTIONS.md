# Tunnel Design & Options (Track B — design only, decision at gate)

Status: **DESIGN ONLY (2026-12-21).** Owner decision: "I-disenyo muna, piliin
mamaya." No tunnel is installed, no port is opened, nothing is exposed by this
document. The gateway remains **loopback-only** (`127.0.0.1:8790`) until the
owner signs the tunnel gate (see `MASTER_PLAN_V4_REVIEW_AND_ROADMAP.md` §5,
gated list).

## 1. Current state (verified 2026-12-21)

- Gateway binds loopback only; `/health` is unauthenticated read-only mesh
  visibility, chat endpoints require a hashed-API-key bearer token.
- Upstreams are the owner's provider credentials borrowed via the credential
  bridge (masked fingerprints; app credentials UNCHANGED — re-verified today).
- Streaming is buffered SSE (`streaming: "buffered-sse"`): the tunnel must not
  buffer/chunk-break SSE bodies and must allow long-lived responses (dispatch
  can take tens of seconds).
- The sandbox VM has no public address of its own (instabox) — any external
  access needs an outbound tunnel or a private overlay; inbound port-forward
  on the VM is not an option.

## 2. Requirements

1. Phone/outside access to the OpenAI-compatible facade only
   (`/v1/chat/completions`, `/health`) — never the app DB, never SSH by default.
2. Two independent auth layers: tunnel/overlay identity **and** the gateway
   API key (tunnel compromise alone must not yield chat access).
3. Keys never travel in URLs; no plaintext secret in tunnel config files that
   land in git (config lives outside the repo, like `opencode.json`).
4. Kill-switch = stop the tunnel process; loopback gateway must be unaffected
   (rollback is "stop one process", by design).
5. $0 recurring cost preferred; any paid tier is an explicit owner gate.

## 3. Options

### Option 1 — Tailscale (private overlay) ✅ simplest trust story
WireGuard mesh: this VM + phone/laptop join one tailnet; gateway reachable at
the VM's tailnet name/IP only from tailnet devices.
- **Exposure:** none public. Tailnet ACLs can restrict the gateway port to the
  owner's devices.
- **Client cost:** Tailscale app on each device (free personal tier).
- **Ops:** `tailscale up` needs owner auth (interactive or auth key — auth key
  flow is an owner action, never pasted into chat/repo). VM keeps the tunnel
  across reboots via the tailscale daemon.
- **SSE:** plain TCP — no buffering surprises.
- **Weakness:** devices without Tailscale get nothing (intended); tailnet
  account dependency.

### Option 2 — Cloudflare Tunnel + Access (public hostname, gated)
`cloudflared` runs outbound from the VM; named tunnel maps a hostname
(e.g. `gateway.<owner-domain>`) to `127.0.0.1:8790`. Cloudflare Access in
front: email-OTP / IdP policy for browser-class clients.
- **Exposure:** a real public hostname exists. Access must be configured
  **before** the route is live; API clients (OpenCode on a phone) need a
  service token or the Access bypass is meaningless — design must specify
  service-token auth for `/v1/*` and OTP for humans, or both paths fail.
- **Client cost:** zero install — works in any browser/app with the token.
- **Ops:** needs owner Cloudflare account + DNS zone; single binary, systemd-
  style supervision via `supervise.mjs` pattern.
- **SSE:** Cloudflare passes SSE through; verify chunk flushing in acceptance
  tests (some proxy tiers buffer — test, don't assume).
- **Weakness:** public hostname is permanent attack surface (scans, credential
  stuffing against the key endpoint); account dependency; Access misconfig
  risk is the classic failure.

### Option 3 — SSH reverse tunnel to an owner VPS (self-hosted hop)
`ssh -R` from the VM to a VPS the owner controls; VPS serves the port behind
its own auth (e.g. Caddy + authelia-ish, or plain key-auth tunnel for SSH
clients only).
- **Exposure:** VPS port is public; protection = VPS-side auth + gateway key.
- **Client cost:** zero if VPS serves HTTPS; otherwise SSH client needed.
- **Ops:** needs a VPS (not currently provisioned — recurring cost + new
  attack surface to patch). Most moving parts.
- **Weakness:** highest ops burden; only sensible if a VPS already exists.

### Option 4 — Defer (status quo)
Loopback only; outside access via the dashboard Computer tab / opening a
session on the VM itself. Zero new surface. This remains the default until
the gate says otherwise.

## 4. Comparison

| Criterion | Tailscale | CF Tunnel+Access | SSH→VPS | Defer |
|---|---|---|---|---|
| Public exposure | none | hostname (gated) | port (gated) | none |
| Client install | required | none | none/SSH | n/a |
| Recurring cost | $0 (personal) | $0 (free tiers) | VPS cost | $0 |
| SSE risk | none | verify flushing | low | — |
| Kill/rollback | stop daemon | stop cloudflared | kill ssh | — |
| New owner assets needed | tailnet login | CF acct + domain | VPS | none |
| Failure if misconfigured | devices can't reach | **public leak risk** | public leak risk | none |

## 5. Recommendation framework (decision at gate, not now)

- Need **phone browser anywhere, no installs** → Option 2, with Access +
  service token designed and tested before the hostname resolves publicly.
- Need **own devices only, CLI apps included** → Option 1 (recommended
  default: smallest trust story, no public hostname ever).
- Already own a VPS → Option 3 becomes viable; otherwise avoid.
- No urgency → Option 4 stays.

## 6. Implementation sketch (whichever is picked — build phase, gated)

1. Owner completes the account-side auth (interactive; secrets never in chat).
2. Install + supervise the tunnel process beside the gateway (same
   `nohup` + log pattern as `data/gateway.log` today, or `supervise.mjs`).
3. Bind tunnel target strictly to `127.0.0.1:8790`.
4. Acceptance tests: `/health` via tunnel; chat completion via tunnel with
   key; request **without** key rejected; request **without** tunnel-layer
   auth rejected; kill tunnel → loopback still healthy; SSE stream arrives
   unbuffered-enough (first chunk latency recorded).
5. Document the exact teardown (one command) in
   `UTAK_AETHERX_INTEGRATION.md`.

## 7. Non-goals

No router port-forwarding, no exposing the OpenCode app/DB, no key in query
strings, no anonymous public endpoint "for testing", no paid tier without a
separate owner budget gate.
