# Audit — Passes 15–24 Research Publication and Technical Claims

**Audit date:** 2026-12-15  
**Repository:** `XuQ-Official-Organization/OpenCode`  
**Branch audited:** `docs/free-zero-cost-24x7-research`  
**PR:** #2 — open, draft, unmerged  
**Audit scope:** Remote GitHub state plus independent verification of material claims visible in the execution report. The claimed local commit `af755bd` and its 401-line diff were not available in the remote repository or this audit environment; therefore the local content itself is not certified.

## 1. Executive finding

**Publication status: BLOCKED.** The GitHub PR description says Passes 15–24 are complete, but the remote PR head does not contain the reported commit `af755bd`. The PR description itself says the push is pending shell Git credentials.

Verified remote state at audit time:

- PR #2: open, draft, not merged.
- PR head branch: `docs/free-zero-cost-24x7-research`.
- Remote PR head SHA: `a2551d61903d65b7328291f1d9990c639e4c1b73`.
- `main` SHA: `cd26849907670521ec74a25874d1d40e0fd9cfe9`.
- Compare: 16 commits ahead, 0 behind.
- PR reports one changed file and 2,520 additions.
- Remote research document blob SHA: `b8fff1d75c408ee30d7d99d222b4893ab8714652`.
- The remote document tail contains the permanent Phase A / Phase B project-order decision, but the remote document does not contain the claimed Passes 15–24 content.
- PR body contains a Passes 15–24 summary and says `af755bd` is prepared locally and awaiting push.

**Do not mark Passes 15–24 as published, reviewed, or accepted until the actual commit is pushed and the remote document is read back.** A PR body is metadata, not evidence that the underlying code/document changes are present.

## 2. Independent technical claim audit

### 2.1 OpenCode server and pairing — substantially supported, with security conditions

Official OpenCode documentation confirms:

- `opencode serve` starts the API and web server.
- The server defaults to localhost; remote binding must be configured deliberately.
- V2 HTTP Basic authentication uses username `opencode`; `OPENCODE_PASSWORD` sets a stable password.
- If no password is set for `opencode serve`, a new password is generated on each start. A persistent service must explicitly set and protect a stable password.
- Pairing links are one-time and expire after five minutes.
- `opencode pair --remote` uses the OpenTunnel relay and explicitly warns that it exposes the server to the internet.
- Docker deployments must persist both `/root/.local/share/opencode` (session database/data) and `/root/.config/opencode` (global configuration).
- The documented readiness check is authenticated `GET /api/info`.

Additional qualification:

- The 215-operation / 617-schema API reference is explicitly described as an **Experimental HttpApi surface**. Do not treat every operation as a stable long-term contract. Pin the OpenCode version, use the generated client where possible, and run compatibility tests before upgrades.
- A successful pairing link is not proof that the Android app can reconnect reliably after process suspension, network switching, password rotation, or server restart. Those are staging tests, not research-only claims.
- Basic authentication must only be used over TLS. Never expose the server on public plain HTTP. Add ingress restrictions, rate limiting where available, secret rotation, and a tested recovery path.

Sources:
- https://opencode.ai/docs/cli/commands/
- https://opencode.ai/docs/cli/web/
- https://opencode.ai/docs/migrate-v1/
- https://opencode.ai/docs/build/api/

### 2.2 Android application source moved — material omission requiring correction

The old official repository `anomalyco/opencode-android` was archived on 2026-12-10. Its README states that Android development moved to `anomalyco/opencode-mobile`, and that v0.8.30 is the last release in the archived repository.

The Google Play listing identifies OpenCode by Anomaly Innovations, Inc. as a companion app for an OpenCode server. The current upstream mobile repository contains the Android application under `android/` and describes the mobile apps and shared packages.

Consequences:

1. Pass 15 must inspect the **current** `anomalyco/opencode-mobile` repository, not only the archived `opencode-android` repository.
2. Record the Android app package ID, installed version, build/channel, and current upstream release corresponding to the user's actual Play Store installation.
3. Verify the exact current app's server protocol, pairing flow, authentication, reconnect behavior, and compatibility with the pinned OpenCode server version.
4. Do not infer the user's installed version from the Play Store listing or an archived repository release.

Sources:
- https://github.com/anomalyco/opencode-android
- https://github.com/anomalyco/opencode-mobile
- https://play.google.com/store/apps/details?id=ai.opencode.mobilecode

### 2.3 OpenTunnel — correct architecture, but not a free-hosting guarantee

The official `anomalyco/opentunnel` repository describes OpenTunnel as a blind TLS tunnel: the relay forwards encrypted TLS traffic and the client terminates TLS locally. Its repository is MIT licensed. The README also states that a random tunnel hostname is not authentication; anyone who obtains the URL can reach the service, so the OpenCode server's own authentication remains essential.

The hosted OpenTunnel architecture described in its README uses Fly.io and a MySQL/PlanetScale backend. Self-hosting the relay therefore requires operating its own server and supporting infrastructure.

Consequences:

- OpenTunnel is a transport/ingress candidate, not compute hosting.
- Do not describe the hosted relay as guaranteed permanent free or SLA-backed without separate terms evidence.
- Self-hosting OpenTunnel does not remove the need for a persistent host.
- Keep OpenCode authentication enabled and use TLS; random hostnames are obscurity, not access control.
- Document relay outage and account/service dependency as a separate risk.

Sources:
- https://github.com/anomalyco/opentunnel
- https://opencode.ai/docs/cli/web/

### 2.4 Compute conclusion — strict-$0 verdict is appropriately conservative

Rejecting OCI Always Free as a strict no-card candidate is consistent with the user's constraints if the account requires a payment instrument or the free compute can be reclaimed. Sponsorship offers should remain conditional until eligibility, resource allocation, private workload permission, renewal, no-card status, and no-overage terms are confirmed in writing.

No compute provider is qualified by the evidence visible in the remote branch. Therefore:

- No permanent server can be called provisioned.
- No 24/7 uptime guarantee can be claimed.
- The architecture remains contingent on a persistent compute sponsor or a future change to the zero-cost constraints.
- Multiple serverless quotas do not add up to a persistent VM unless a supported execution model is demonstrated.

### 2.5 Storage — B2 description needs precise wording

Backblaze B2 currently advertises the first 10 GB as free and storage above that at published paid rates. Its signup page says no credit card is required to start. Therefore the accurate classification is:

- Up to 10 GB: potentially usable without a card, subject to account and service terms.
- Above the free allowance: paid usage; do not enable or rely on it under this project policy.
- Egress and transaction allowances have their own conditions and should not be summarized as universally unlimited.

The report's phrase “first 10 GB free then paid/card” is directionally cautious, but should distinguish no-card signup from the payment requirement for paid overage. Configure hard storage caps and never add billing details.

Sources:
- https://www.backblaze.com/cloud-storage/pricing
- https://www.backblaze.com/sign-up/cloud-storage

### 2.6 Free quotas and monitoring — claims independently supported

Current official documentation supports the following claims:

- Cloudflare Workers AI Free includes 10,000 Neurons/day; over-limit requests fail on Workers Free. Some models require paid billing or prepaid credits and must be excluded.
- Cloudflare D1 Free daily read/write quota exhaustion causes queries to fail until reset; it is not a durable unlimited task database.
- Tailscale Personal lists up to six users and 50 tagged resources.
- NetBird Free lists up to five users and 100 machines.
- UptimeRobot Free lists 50 monitors, five-minute checks, and no credit card.

These services remain bounded supporting components, not persistent compute. Verify the account-specific plan and terms before activation.

Sources:
- https://developers.cloudflare.com/workers-ai/platform/pricing/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/
- https://tailscale.com/pricing
- https://docs.netbird.io/manage/settings/plans-and-billing
- https://uptimerobot.com/free-uptime-monitoring/

## 3. Architecture review — conditions that must be explicit

1. **Single OpenCode writer:** Treat the OpenCode session database as owned by one active server instance. Do not run active-active servers against the same SQLite data directory.
2. **Worker federation is not OpenCode clustering:** Remote workers require a separately specified and tested task execution contract. Do not imply OpenCode natively schedules arbitrary external worker nodes unless official support is proven.
3. **Failover is recovery, not transparent session migration:** A standby must be fenced from writes until promoted. Recover from a consistent backup/checkpoint and reconcile task state. Do not copy a live SQLite database as if it were a safe shared volume.
4. **One stable endpoint:** DNS/tunnel routing, server identity, TLS, authentication, and health checks must be tested together. A stable URL alone does not prove availability.
5. **Task idempotency:** GitHub writes and other external side effects need idempotency keys, approval binding, and an uncertain-side-effect reconciliation state.
6. **Free-tier exhaustion:** Every provider adapter must fail closed. Never silently upgrade, add a card, or route to paid usage.
7. **Privacy classification:** Do not route private repository contents to a free model solely because the endpoint is free.
8. **Monitoring is not recovery:** An uptime monitor can detect outages; it cannot replace persistent compute, backups, failover, or an on-call/recovery process.
9. **No-SLA language:** Describe the target as best-effort continuous service unless a provider contract actually supplies an SLA.
10. **Android verification:** Test the actual Play Store build on the user's device; docs and source inspection cannot prove app behavior on that device.

## 4. Audit verdict by work status

| Area | Audit status |
|---|---|
| Passes 15–24 local worktree content | Not independently inspectable; commit not published |
| Passes 15–24 remote GitHub publication | **Blocked / not present at remote PR head** |
| PR summary | Updated, but cannot substitute for document publication |
| Official OpenCode server claims | Mostly supported; experimental API caveat must be explicit |
| OpenTunnel architecture | Supported; no free/SLA guarantee established |
| Android app research | **Needs correction: current repo moved to anomalyco/opencode-mobile** |
| Compute qualification | No provider qualified |
| B2 no-card/overage classification | Needs more precise wording |
| Federation design | Plausible as a design; not implemented or tested |
| Security and recovery | Design requirements only; not verified operationally |
| Android staging | Not performed |
| Production deployment | Not performed |
| Phase B model/capability work | Correctly blocked pending Phase A |

## 5. Required remediation before accepting Passes 15–24

1. Publish the actual `af755bd` commit to `docs/free-zero-cost-24x7-research`, or recreate its changes from the bundle in an authenticated GitHub workflow. Do not ask the user to paste secrets or tokens into chat.
2. Verify the remote branch head equals the published commit and fetch the document from GitHub again.
3. Confirm Passes 15–24 headings and expected content exist in the remote file; record the new blob SHA, commit SHA, line count, and PR head.
4. Add the Android repository migration finding and update all client compatibility research to use `anomalyco/opencode-mobile`.
5. Label the OpenCode API as experimental and version-sensitive; add compatibility tests.
6. Clarify OpenTunnel's public relay dependency, authentication boundary, and self-hosting resource requirements.
7. Correct B2 wording to distinguish no-card signup/free allowance from paid overage.
8. Keep all provider applications, account creation, provisioning, secrets, DNS, deployments, merges, paid activation, and Bridge changes gated by explicit user approval.

## 6. Final audit conclusion

The work report describes a useful and appropriately conservative research direction. The strict-$0 / guaranteed-24/7 conclusion is credible, and the OpenCode server fundamentals are supported by official documentation. However, the claimed Passes 15–24 are **not yet part of the remote repository**, and the local commit could not be independently inspected. There is also a material Android source migration that must be incorporated before client compatibility research is accepted.

**Acceptance decision: NOT ACCEPTED YET.** Reassess after the actual commit is published, the remote document is verified, and the Android source migration and API-version caveats are addressed.

No merge, deployment, provider activation, account creation, payment method, secret change, production mutation, or Termux/Bridge modification was performed during this audit.
