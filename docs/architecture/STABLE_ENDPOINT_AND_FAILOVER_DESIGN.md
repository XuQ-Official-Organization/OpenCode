# Stable Endpoint and Failover Design

**Document:** `docs/architecture/STABLE_ENDPOINT_AND_FAILOVER_DESIGN.md` (Supporting Document 11)
**Date:** 2026-12-15 · **Branch:** `docs/final-multi-provider-architecture` (PR #5 draft)
**Status:** Design completed · DNS/ingress changes are approval-gated and NOT made · Tests specified, NOT RUN (suite SE-*)
**Companion:** Fencing Specification §3 (promotion proofs precede any cutover in this document)

---

## 1. The four continuities (never conflated)

| Continuity | Meaning | Achievable by |
|---|---|---|
| **Endpoint continuity** | The Android app's configured server address stays valid across provider/node changes | Stable DNS name (or stable tunnel hostname) fronting a swappable origin — this document's design |
| **Authentication continuity** | The paired credential keeps working after failover | Same `OPENCODE_PASSWORD` injected on standby + pairing state present in restored snapshot; **UNVERIFIED until AN-03** (does pairing survive snapshot restore onto another node? test it) |
| **Session continuity** | Sessions visible in the app are the same sessions (incl. post-snapshot activity) | Only up to the restored snapshot — **post-snapshot session writes on the old primary are NOT continuous** (they are quarantined divergence, Fencing Spec §5). Promising seamless sessions across failover would be false. |
| **Task continuity** | Ledger tasks/approvals survive and resume | Ledger durability + lease re-claim under new epoch (Ledger Spec Op-4/Op-2) — the strongest continuity in the design |

Moving a DNS record changes *endpoint* addressing only. It does not move sessions, pairings, or in-flight work — those ride on snapshots, secrets, and the ledger respectively.

## 2. Stable endpoint design

- **Canonical name:** one DNS name under a user-controlled zone (e.g. `oc.<user-domain>`) — creation is approval-gated (G2/G4); until a domain exists, the OpenTunnel route URL is the de-facto endpoint and continuity is weaker (see §4).
- **TLS strategy:** with OpenTunnel, TLS terminates *locally on the node* (blind relay; the hosted relay never sees plaintext and holds no node certificate) — standby must present a valid cert for its tunnel hostname or reuse the tunnel's per-client cert material via its own tunnel. With Cloudflare Tunnel, TLS terminates at the Cloudflare edge (Cloudflare-managed cert for the zone hostname); origin transport is tunnelled. Either way the *app-facing* name/cert story stays stable while origins swap.
- **Routing model:** DNS name → ingress (tunnel hostname / CF Tunnel) → guard → daemon (loopback). Failover cutover = (1) fencing preconditions proven (Fencing Spec §3), (2) standby guard claims new epoch, (3) ingress origin/route target switched to standby, (4) old route revoked, (5) monitors re-pointed. Reverse cutover uses the same steps.
- **Pairing with stable URL:** `opencode pair --url https://<stable-name>` embeds the stable endpoint in pairing links (CLI help: `--url "Use an external HTTP(S) server URL in pairing links"`), so re-pairing after failover — if AN-03 shows pairings don't survive — targets the same name. This is precisely why the stable name matters even when auth continuity holds.
- **Connection recovery (app side):** during cutover the app sees disconnects; expected behaviour is reconnect to the same endpoint once the standby guard is live. **Uninterrupted connections during failover are NOT promised.** WebSocket event streams drop and re-subscribe; in-flight prompts at the cutover instant are handled per task-ledger reconciliation, not by transport magic.

## 3. DNS failure behaviour

DNS is addressing, not security: failure ⇒ app cannot resolve the stable name (availability loss, zero confidentiality/integrity loss). Mitigations: keep the zone on a major provider, document the fallback OpenTunnel route URL (full auth still required), and monitor resolution as its own probe (SE-04). No IP-direct fallback is designed (cert/hostname mismatch + pairing embeds names).

## 4. Relay dependence (corrected — see also Doc 2 §3.1 as amended)

- **OpenTunnel hosted relay** (`anomalyco/opentunnel`, MIT; hosted service = one Rust binary on Fly.io + PlanetScale MySQL per its `docs/server.md`): endpoint continuity rides on `<route>.<id>.opentunnel.xyz` hostnames issued by the vendor relay. The vendor is a *single external dependency* whose free-hosted terms/retention are **UNVERIFIED** (G2 check). Hosted-relay failure = F4 (app cannot connect; node state intact).
- **OpenTunnel self-hosted relay:** removes the vendor dependency but **requires a qualified host + a MySQL-compatible database** (per upstream server docs). Hosting it on the *same* node as OpenCode makes relay+server failures correlated (still useful: survives vendor loss, dies with the node — F1 then covers both). Hosting it on the standby node only helps if the primary dies alone. **A self-hosted relay is not independent infrastructure unless its host is itself qualified and failure-independent.** This sentence corrects looser phrasing in the previous set.
- **Cloudflare Tunnel:** `cloudflared` runs on the node; the stable hostname is ours (zone), the tunnel control plane is Cloudflare's. Node swap = config/origin swap behind the same name — the cleanest endpoint-continuity story, hence retained as co-primary pending AN-02 (app-through-tunnel test). If AN-02 fails for CF Tunnel, OpenTunnel + stable DNS via tunnel-hostname CNAME-class setups are re-evaluated at G1; the four-continuities analysis above is ingress-neutral and survives either choice.

## 5. Credential rotation & pairing behaviour

Password rotation deliberately breaks pairings (revocation lever). Planned rotations occur with the user present to re-pair via one-time link (5-minute-class expiry **UNVERIFIED** — measure at AN-01; do not design runbooks around a number not yet measured). Rotation during an incident is a human decision recorded in audit; automated rotation is prohibited.

## 6. Acceptance tests (specified, NOT RUN — suite SE-*)

SE-01 Stable-name cutover primary→standby ⇒ app reconnects without reconfiguration (endpoint continuity). SE-02 Same cutover ⇒ pairing survives *or* documented re-pair flow succeeds <15 min (auth continuity verdict recorded honestly either way). SE-03 Session visibility diff across cutover = exactly post-snapshot divergence (session continuity bound). SE-04 DNS kill ⇒ specified user-visible failure only. SE-05 Relay kill (hosted and self-hosted variants) ⇒ F4 behaviour, no fallback to unauthenticated access. SE-06 Cert rotation on standby ⇒ no app trust errors. SE-07 Mid-prompt cutover ⇒ task reconciles via ledger, no duplicate execution.

*Do not confuse a stable URL with session continuity. Implementation and deployment have NOT started.*
