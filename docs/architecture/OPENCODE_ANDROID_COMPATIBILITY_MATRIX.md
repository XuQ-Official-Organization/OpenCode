# OpenCode Android Compatibility Matrix

**Document:** `docs/architecture/OPENCODE_ANDROID_COMPATIBILITY_MATRIX.md` (Supporting Document 7)
**Date:** 2026-12-15 · **Branch:** `docs/final-multi-provider-architecture` (PR #5, draft, unmerged)
**Status:** Research completed · Design completed · **On-device verification NOT performed — Android compatibility is PENDING, not claimed**
**Companion:** ADR-014 (server/pairing model), `ARCHITECTURE_ACCEPTANCE_TEST_MATRIX.md` tests RT-01…RT-08 / AN-01…AN-06

---

## 1. Resolution of the runtime/pairing ambiguity (primary-source based)

Two server generations must not be conflated. Official current documentation (checked 2026-12-15) establishes a **client–server model with a shared background service**:

- OpenCode "uses a client-server architecture. A background server owns sessions, plugins, permissions, and other application state." (Troubleshooting, https://opencode.ai/docs/troubleshooting/)
- By default OpenCode "discovers or starts one shared background server for your user account. Every local OpenCode client connects to that server"; `--standalone` runs a private server; `--server http://localhost:4096` connects a client to a specific server. **"Pairing requires the shared service and is unavailable while it is disabled."** (CLI docs, https://opencode.ai/docs/cli/)
- Foreground server mode exists: `opencode serve --cors <origin>` (repeatable), and `opencode serve --service` uses persisted service configuration (cors list in service config). Serve flags from the shipped CLI help fixture (source repo, `packages/cli-rs/crates/cli/tests/fixtures/cli/help/serve.txt`): `--hostname`, `--port`, `--cors`, `--service`, `--stdio`; description: *"Start the v2 API and web server."*
- Pairing: `opencode pair` — *"Print one-time links to connect a browser or app"*; flags `--url <external HTTP(S) URL>`, `--remote` (*"Pair through the OpenTunnel remote address… (exposes the server to the internet)"*), `--yes` to accept exposure non-interactively. Source: `pair.txt` help fixture in the same repo.
- Service lifecycle: `opencode service start|stop|restart|status`, `service set/unset/get` (e.g. `cors`, `env`, `remote`); registration file `~/.local/state/opencode/service.json`; private service config `~/.config/opencode/service.json`; database normally `~/.local/share/opencode/opencode.db`, overridable via `OPENCODE_DB`; logs `~/.local/share/opencode/log/opencode.log`. (Troubleshooting "Service files".)
- API: the current reference is explicitly an **"Experimental HttpApi surface"** — "215 operations and 617 schemas from the OpenAPI 3.1.0 document" (https://opencode.ai/docs/build/api, checked 2026-12-15). Pairing endpoints in that reference: `POST /api/pair` (create pairing code), `GET /auth/connect/{code}` (redeem). Readiness/info: `GET /api/info` — invoked in docs via `opencode api get /api/info`, which "uses the local service discovery and authentication flow"; therefore **whether `/api/info` is reachable unauthenticated over the network is UNVERIFIED** and must be tested (RT-04), not assumed.
- Authentication: server password via `OPENCODE_PASSWORD` environment variable is referenced in official troubleshooting (`opencode debug heap-dump --server … Set OPENCODE_PASSWORD if it has one`). The prior-passes finding "if unset, a password is generated per start; username is `opencode`" (Basic auth) is retained as CONDITIONALLY VERIFIED from prior primary checks and must be re-confirmed on the pinned build in staging (RT-03). **Do not rely on generated passwords in production: always inject a stable secret.**
- CPU requirement (Linux): builds may require SSE4.2/popcnt/AVX/AVX2 (`grep -o -w -E 'sse4_2|popcnt|avx|avx2' /proc/cpuinfo` per troubleshooting). This is a **node eligibility criterion**: x86 nodes must pass the flag check; ARM64 nodes must use the linux-arm64 build instead. SIGILL/`CPU lacks AVX support` is the documented failure mode on incapable CPUs.
- V1 vs V2: the API reference includes migration status (`GET /api/experimental/migration/v1`) and the docs site carries a V1 section. **This architecture selects the current V2 server (`opencode serve` / shared service) only.** V1-era connection behaviours from archived material must not be assumed compatible.

## 2. Selected mode (ADR-014)

**Selected:** standalone foreground server on a dedicated node — `opencode serve` (with `--service` persisted config where the shared-service lifecycle is wanted, or plain foreground under a supervisor), pinned version, `--hostname` bound to loopback/private only, stable `OPENCODE_PASSWORD` injected, pairing via `opencode pair --remote` (OpenTunnel) or `--url <stable ingress URL>` for the Cloudflare Tunnel variant. The Android app connects over HTTPS/WSS to that endpoint; the server's own HTTP API + WebSocket event stream (`GET /api/event`, PTY connect tokens, etc. per the Experimental HttpApi reference) carry the session.

**Not selected:** (a) phone-hosted Termux server (scope violation); (b) phone-side VPN/mesh as the app path (makes the phone a network participant); (c) V1/archived Android repos as the compatibility target.

## 3. Compatibility matrix

| Component | Version | Protocol | Authentication | Status |
|---|---|---|---|---|
| Android App (official) | **Exact installed build: UNVERIFIED** (must be recorded from the user's device at test time) | HTTPS/WSS to server URL (per pairing flow) | Pairing link (one-time) + server password | **UNVERIFIED — pending on-device test AN-01** |
| OpenCode Server | `v2.5.1` (latest release checked 2026-12-15; linux-arm64/x64/x64-baseline/musl assets + `SHA256SUMS`) | HTTP API + WebSocket event/PTY streams | Basic auth (`opencode` + `OPENCODE_PASSWORD`); pairing codes | **CONDITIONALLY VERIFIED** (docs/source; runtime test pending) |
| HTTP API | V2 Experimental HttpApi, 215 ops / 617 schemas (OpenAPI 3.1) | REST-style routes under `/api/*` | Authenticated (flow-verified via `opencode api`); `/api/info` unauthenticated reachability **UNVERIFIED** | **CONDITIONALLY VERIFIED** (experimental surface — pin + test) |
| WebSocket | Event stream + PTY connect (per reference) | WSS through ingress | Connect-token endpoints (`/api/pty/{id}/connect-token`) | **UNVERIFIED through tunnels** (test RT-06/AN-02 through each ingress) |
| Pairing | `opencode pair` (shared service required) | One-time links; `--remote` via OpenTunnel route; `--url` for custom ingress URL | One-time code redeem (`/auth/connect/{code}`) | **CONDITIONALLY VERIFIED** (CLI source/docs; expiry duration UNVERIFIED — prior "5-minute" figure must be re-measured in staging, AN-01) |
| Database | `~/.local/share/opencode/opencode.db` (`OPENCODE_DB` override) | Local SQLite (node-local) | Filesystem ownership only | **VERIFIED (path/behaviour per official troubleshooting)** |
| CPU platform | Linux x86-64 needs SSE4.2/popcnt/AVX/AVX2 *or* linux-arm64 build | — | — | **VERIFIED requirement; node check = RT-01 precondition** |

## 4. Correction of earlier statements

- Earlier-set text said pairing links "expire in 5 minutes." Current official CLI help says **one-time links**; duration is **UNVERIFIED** and is a staging measurement (AN-01), not a design assumption.
- Earlier-set text called `GET /api/info` an "unauthenticated probe." Official tooling reaches it through the authenticated service-discovery flow; network-level unauthenticated reachability is **UNVERIFIED** (RT-04). Monitoring design must not depend on unauthenticated `/api/info` until RT-04 passes.
- Earlier-set Docker/image and directory statements are retained with the corrected service-file locations above (`service.json` ×2, `opencode.db`). Volume-mount set for containerised staging: data dir (db + logs), config dir (incl. private service config), state dir (service registration). Exact container image coordinates must be re-verified against the pinned release at staging build time (RT-01); do not assume a `:latest` image.

## 5. Upgrade compatibility rules

Pin server version; snapshot before upgrade (Doc 12); verify `SHA256SUMS`; run RT-01…RT-08 + AN suite against the *installed* Android build before declaring an upgrade compatible; keep prior binary + snapshot until sign-off; experimental API routes used by approval records (`/api/experimental/*`) are re-validated every upgrade — breakage ⇒ rollback, not silent adaptation. Android app updates on the phone are likewise a re-test trigger (AN-01 re-run), since app↔server pairing is version-paired in practice.

*No Android compatibility is claimed until AN-01 passes on the physical device. Implementation and deployment have NOT started.*
