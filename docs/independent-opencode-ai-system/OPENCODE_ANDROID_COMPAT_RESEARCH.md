# OpenCode Android Compatibility Research (Master Prompt §5)

**Research date:** 2026-12-20 · **Method:** read-only public Play Store research
(webfetch; the workspace websearch provider is payment-gated — HTTP 402 — and
was NOT used, per the $0 policy). **No owner input was requested first**, per
§5 instruction. All facts below come from the public listings fetched; nothing
is invented.

## Official Listing (verified)

| Field | Value | Source |
|---|---|---|
| Application title | **OpenCode** | play.google.com listing |
| Developer identity | **Anomaly Innovations, Inc.** (contact@anoma.ly; 3500 S Dupont Hwy, Dover, DE 19901-6041, United States; +1 647-806-1629) | listing "About the developer" |
| Package identifier | **`ai.opencode.mobilecode`** | listing URL + store data |
| Rating | 3.8★ (462 reviews); phone + tablet | listing |
| Downloads | 100K+ | listing |
| Updated / release | **Dec 11, 2026** (latest "What's new" build) | listing |
| Category / age | Productivity · USK: All ages | listing |
| Data safety | "No data shared with third parties" · "No data collected" (developer-declared) | listing |
| Price | Free listing (companion app; no in-app purchase tier noted on the official listing) | listing |
| Positioning | "**companion app**, not a standalone AI service. You need a compatible **OpenCode V2 installation** running on a computer or server that your phone can reach. Model access is configured through OpenCode on that computer or server." | listing description |

## Confirmed Client/Server Contract Properties (from the official description)

1. **Companion/thin-client architecture**: "Your computer does the work. You
   supervise from somewhere more comfortable." — the server holds sessions,
   agents, providers, and execution; the phone renders and supervises.
2. **Pairing-code connection**: "There is no separate account to create in the
   app. Connect to your OpenCode server by scanning its **pairing code** or
   entering its connection details." — matches the Session 2 v1 pairing model
   (`v1-auth`: createPairing → code → redeemPairing → token; devices/pairings
   tables in migration 0010).
3. **Session continuity**: "Browse your sessions, read responses as they
   arrive, and continue where you left off." — matches `v1-sessions`
   (sessions, messages, part streams, snapshot/resync).
4. **Permission/approval interaction**: "Review tool activity and **respond
   when your agent needs permission** or an answer." — matches `v1-approvals`
   (A2/A3 gated actions, exact-task approvals, owner decisions) and the
   owner-queue escalation model.
5. **Server-side provider config**: "Use the models and providers available on
   your connected OpenCode server" + "/connect: add a provider and manage its
   accounts from your phone" (release notes) — matches `v1-gateway`
   provider registry/qualification/routing; provider accounts stay server-side
   (owner-gated actions in our policy).
6. **Attachments + voice input**: "Attach images to your prompts or dictate a
   message" — attachment pipeline exists (`v1-memory` uploadAttachment with
   MIME sniffing/quarantine); voice STT is app-side.
7. **MCP Apps**: "interactive tool views show live in the chat" (release notes)
   — MCP appears client-side in the product; our external MCP execution stays
   disabled pending owner approval (policy), with `v1-mcp` isolation ready.
8. **Server reachability**: works over "Cloudflare Tunnel, SSH tunnels, VPNs,
   or other secure network configurations" (per the related community listing
   ecosystem; official listing says "your phone can reach") — network topology
   is an owner decision (owner action #7).

## Unresolved / Cannot Be Established From Public Sources (honest)

- **Exact version/build/versionCode**: the public web listing shows the update
  date (Dec 11, 2026) but not the internal versionCode. PIN-001..012 owner
  device capture remains the evidence path (owner action #1).
- **Source repository / binary parity**: the official listing does not link a
  source repository; binary↔source parity cannot be established. Per §5, this
  uncertainty is documented and compatibility must be demonstrated via
  black-box fixtures once capture happens — never invented endpoints.
- **Exact wire protocol** (REST/SSE routes, event names, schemas): not
  published. The Session 2 bridge contract (`v1-compat`) ships a SYNTHETIC pin
  manifest (`SYNTHETIC-PIN-PENDING-OWNER-CAPTURE`) and fails closed on any
  mismatch — no endpoint is claimed compatible until captured.
- **OpenCode V2 server protocol versioning**: the listing references "OpenCode
  V2"; the server-side contract version mapping is part of PIN capture.

## Adjacent Listings (context, NOT the official app)

- `app.getopencode` — "Opencode Mobile" by alvarolorentedev (4.1★, 10K+, beta,
  community-built unofficial, OSS on GitHub, paid cloud-link tier). Explicitly
  "community-built unofficial". NOT the Anomaly app; not used as a pin source.
- Numerous third-party clients exist (OpenCode Mobile, Pocket Agent, CodeReach,
  etc.). Per §5 ("Do not assume the Play Store binary is identical to an
  accessible source build"), none are pinned; the official listing above is
  the compatibility target.

## Addendum (2026-12-20, OA-1 Stage 1 capture)

Owner confirmed from device: **beta channel, versionName 0.9.11** (Play beta
program). The store page researched above reflects the **stable** listing
(updated 2026-12-11). Owner device values are authoritative for pin records;
the compatibility pins will record the exact beta build in use
(`ai.opencode.mobilecode` @ 0.9.11, beta). Build parity between the stable
store page and the owner's beta build is unverified and not claimed.

## Impact on Session 2 Status

- The companion-app + pairing-code + server-side-provider + permission-prompt
  model **corroborates the v1 architecture choices** (pairing, approvals,
  sessions, provider registry) — design alignment, not wire-level proof.
- Wire-level compatibility still requires **PIN-001..012 owner capture**
  (owner action #1) — this research narrows the capture checklist (package
  `ai.opencode.mobilecode`, Dec 11 2026 build, pairing flow, permission flow,
  provider management flow) but cannot replace it.
- The 2 blocked target cases (TC-FR-PRV-008-POS, TC-NFR-UX-001-POS) remain
  blocked until capture; no status change claimed from this research.