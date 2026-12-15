# Architecture Decision Records

**Document:** `docs/architecture/ARCHITECTURE_DECISION_RECORDS.md`
**Date:** 2026-12-15
**Branch:** `docs/final-multi-provider-architecture` · **Status:** Decisions recorded · Implementation not started
**Format:** Context → Decision → Alternatives → Rationale/Evidence → Consequences. Superseding an ADR requires a new ADR referencing the old one; silent drift is prohibited.

---

## ADR-001 Strict no-card rule is absolute
- **Context:** Master Prompt requires total zero cost; several technically suitable providers (Northflank Sandbox, GCP) require payment methods, and hyperscalers gate activation variously.
- **Decision:** No payment method may be attached for any component. "Free only with payment method" (Class E) = UNQUALIFIED, however generous the tier.
- **Alternatives rejected:** "Attach a card but cap spend" — caps are provider promises, cards enable charges, and the user rule is explicit.
- **Evidence:** Northflank pricing page states the requirement verbatim (checked 2026-12-15); GCP billing-account requirement (prior passes).
- **Consequences:** Northflank/GCP/Fly excluded; compute node must come from grant/community/owned capacity; changing this rule needs explicit user instruction + superseding ADR.

## ADR-002 OCI Always Free is comparator-only
- **Context:** OCI offers the strongest free VM-class shape (2 OCPU/12 GB class, 200 GB volume) yet documents capacity allocation failures, home-region lock-in, and 7-day idle reclamation.
- **Decision:** OCI is UNQUALIFIED under strict $0 and retained only as the benchmark comparator for node requirements.
- **Alternatives:** OCI as primary node — rejected: reclamation + capacity errors violate persistence expectations for a session DB owner; payment-verification cohort variance conflicts with ADR-001 certainty.
- **Evidence:** Oracle Always Free documentation (prior passes, re-affirmed 2026-12-15 set).
- **Consequences:** If the user ever relaxes ADR-001, OCI requalification still needs capacity + reclamation acceptance. Until then: not built upon.

## ADR-003 Sponsorship applications are not submitted during research
- **Context:** The only strict-$0 path to a persistent node found is sponsored/community/donated capacity, which requires applications with real-world identity/terms commitments.
- **Decision:** Research phase prepares an application pack (Doc 3 WP1.4) but submits nothing. Submission is gate G2 with explicit user approval.
- **Alternatives:** Submit early to "save time" — rejected: violates approval boundaries; terms might also impose unacceptable-use clauses needing review first.
- **Consequences:** Project is honestly blocked on an external dependency; design completeness is not held hostage to paperwork.

## ADR-004 Minimal custom coordinator; autonomous orchestrators studied, not adopted
- **Context:** Multi-agent orchestrator patterns (registration, leases, result collection) are valuable; full platforms assume hosted/paid compute and obscure approvals.
- **Decision:** Build (in staging, post-approval) a minimal coordinator: provider registry + adapters + D1 ledger + lease/fencing + credential broker.
- **Alternatives rejected:** Adopting an autonomous orchestrator wholesale — attack surface, cost assumptions, approval-model mismatch.
- **Consequences:** Small auditable codebase; we own the fencing/approval semantics that protect the session DB.

## ADR-005 Single-writer session DB; snapshots are the only replication
- **Context:** OpenCode persists sessions in SQLite on the node. Sharing one live file across servers (even same-cloud) risks corruption; split-brain writes are unrecoverable silently.
- **Decision:** Exactly one promoted node owns the live DB; ownership moves only via ledger lease + fencing token + verified-snapshot restore onto the new node's own disks. Live file-sync replication is prohibited.
- **Alternatives rejected:** Shared network filesystem; rsync/periodic copy of the live file; active-active OpenCode clustering (assumed capabilities were never verified — native clustering is not assumed anywhere in this design).
- **Consequences:** Failover = restore+promote (minutes-to-an-hour class, measured at T14); integrity always preferred over speed.
- **AMENDED by ADR-017 (finalization):** the ledger token alone does *not* fence a node's local SQLite writes. Ownership now requires layered fencing (guard/host/ingress/lineage) with a demonstrable-inability promotion precondition; otherwise `FAIL_CLOSED_NO_PROMOTE`. ADR-005's single-writer *goal* stands; its implied mechanism is superseded.

## ADR-006 Task ledger on Cloudflare D1 Free; other DBs are documented alternatives
- **Context:** Ledger needs durable, fenced, low-write relational storage on a free tier that fails closed.
- **Decision:** Primary: D1 Free (5M reads/day, 100K writes/day, 5 GB — checked prior passes). Alternatives of record: Turso Free (now Supabase-governed), Supabase Free (pause risk), Neon Free (scale-to-zero).
- **Alternatives rejected:** Storing ledger rows inside the OpenCode session DB (ownership confusion); queue-as-source-of-truth (at-least-once semantics).
- **Consequences:** Ledger schema must stay small; provider swap is a registry + migration decision, rehearsed only if limits bite (U8).

## ADR-007 Encrypted backups: R2 primary, B2 ≤10 GB conditional second, local copy for transfer
- **Context:** Backups must survive provider loss, be useless if stolen, and count only when restore-tested.
- **Decision:** Client-side encryption + checksums before upload; R2 primary; B2 second copy only if gate G2 proves no payment method is required and a hard ≤10 GB lifecycle cap is enforced; local Termux copy solely as transfer convenience.
- **Alternatives rejected:** GitHub repos/releases for private snapshots (wrong tool, retention/abuse risk); unencrypted object storage (credential/session exposure); single-destination backups (F11 bound too weak).
- **Consequences:** Worst-case data loss is bounded by the last *externally held verified* snapshot; key custody = user's, tested by T13.

## ADR-008 Ingress: OpenTunnel primary (hosting form as amended below); Cloudflare Tunnel conditional
- **Context:** Android app needs HTTPS/WSS to a node without exposing :4096; phone must run no relay/VPN component; route ≠ authentication.
- **Decision:** Primary ingress OpenTunnel with self-hosted relay (`OPENTUNNEL_API`) for production; Cloudflare Tunnel acceptable only if on-device test T2 passes; pairing + Basic auth remain mandatory beneath either.
- **Alternatives rejected:** Public :4096 with "strong password" (rejected outright); phone-side Tailscale/ZeroTier as the app path (makes the phone a network participant that must stay alive — violates scope); raw WireGuard to the app (mobile NAT/UX fragility).
- **Consequences:** Ingress is provider-neutral by design; losing T2 for one option does not redesign the system, it switches the adapter.
- **AMENDED (finalization):** correct upstream is **anomalyco/opentunnel** (MIT); `okwn/opentunnel` (previously cited) is 404/withdrawn. The *hosted* relay is vendor infrastructure (Fly.io + PlanetScale MySQL per upstream `docs/server.md`) with UNVERIFIED free terms; a *self-hosted* relay requires a qualified host + MySQL-compatible DB and is failure-correlated if co-located with the server node. ADR-015 governs the stable-endpoint design that wraps either hosting form; AN-02 gates reliance.

## ADR-009 Node mesh: Tailscale Personal or NetBird Free (choose one)
- **Context:** Coordinator↔worker↔admin traffic needs a private, revocable mesh, separate from app ingress.
- **Decision:** Exactly one of Tailscale Personal ($0; ≤6 users, 3 ACL groups; tagged resources beyond 50 cost $1/mo each — never enable) or NetBird Free (5 users/100 machines). Headscale/WireGuard remain documented self-hosted options.
- **Alternatives rejected:** Running both meshes (surface without benefit); public SSH everywhere (credential sprawl).
- **Consequences:** Mesh enrolment/revocation is a per-node lifecycle (F9/T20); a paid-feature sweep (Z4) guards BR4.

## ADR-010 Edge/serverless platforms coordinate; they never execute OpenCode
- **Context:** Workers/Deno-class runtimes cannot host a long-lived binary with persistent disks. Deno Deploy additionally announced sunset (April 2027, checked 2026-12-15).
- **Decision:** Cloudflare Workers Free may host stateless coordination helpers; Deno Deploy is excluded entirely; GitHub Actions is CI/restore-test only.
- **Alternatives rejected:** "Serverless OpenCode" framings — Unsupported capability, rejected in every model.
- **Consequences:** Placement eligibility checks (Doc 1 §5.3) encode runtime-class rules; no availability claim may rest on ephemeral/streaming runtimes.

## ADR-011 GitHub credentials: central App key, per-task short-lived installation tokens
- **Context:** Workers need scoped git access across personal + org repos and multiple App installations, without ever holding durable powerful credentials.
- **Decision:** Broker holds App private key(s) centrally; mints short-lived, repo-scoped installation tokens per task after owner/repo/branch/commit authorization; logs metadata only. Actions OIDC is for CI identity, never a persistent credential.
- **Alternatives rejected:** Distributing App private keys or long-lived PATs to workers — explicitly prohibited; token values in logs/reports — prohibited.
- **Consequences:** Sensitive git operations still need recorded human approval (token possession ≠ permission); revocation = stop minting + token TTL.

## ADR-012 Model E (Hybrid A+B, staged C/D) selected; no guaranteed-24/7 claim
- **Context:** Models A–D compared in Doc 2 §7. No strict-$0 provider offers guaranteed always-on capacity; several popular runtimes sleep or sunset.
- **Decision:** Adopt Model E: primary + independent services now, cold standby via promotion protocol, workers/orchestration enabled strictly per qualified node. Communicate best-effort availability only.
- **Alternatives rejected:** Claiming 24/7 from marketing tiers; presenting *configured* multi-provider sprawl (sleeping PaaS + trials) as cooperation; active-active session DB.
- **Consequences:** The verdict stands until evidence changes it: *guaranteed 24/7 at strict $0 is not achievable from verified providers (checked 2026-12-15)*; best-effort design is complete and staging-ready.

## ADR-013 Documentation-only until explicit approval gates pass
- **Context:** Master Prompt §13 boundaries; Android-first user operates from the phone.
- **Decision:** All work remains on an isolated documentation branch in an unmerged PR. Gates G0 (architecture approval) → G2 (external commitments) → G4 (production) each need explicit user approval. Merges, DNS, secrets, paid anything: separately approved, never implied.
- **Consequences:** This set ends at "ready for review". The next action is the user's.

## ADR-014 Selected server/pairing model: V2 `opencode serve` + shared-service pairing
- **Context:** Finalization audit found ambiguity between generations (V1-era/phone-Termux framings vs current V2 client–server). Primary sources (official CLI/troubleshooting/API docs + source help fixtures, checked 2026-12-15) establish: shared background service owns sessions/config/permissions/tools; `opencode serve` starts "the v2 API and web server" (`--hostname/--port/--cors/--service/--stdio`); **pairing requires the shared service**; `opencode pair` issues one-time links (`--url`, `--remote` via OpenTunnel); DB at `~/.local/share/opencode/opencode.db`; Linux x86 needs SSE4.2/popcnt/AVX/AVX2 or the arm64 build.
- **Decision:** Pin current V2 (`v2.5.1` checked; re-pin at build), loopback/private bind, injected stable `OPENCODE_PASSWORD`, pairing via `--url <stable-name>` or `--remote`. V1 behaviours are not assumed. Android compatibility is **UNVERIFIED** until AN-01 on the physical device.
- **Alternatives rejected:** phone-hosted server (scope); phone VPN as app path; archived Android repos as target; assuming `/api/info` unauthenticated or a 5-minute pairing lifetime (both unverified — RT-04/AN-01 measure them).
- **Consequences:** Compatibility Matrix is normative; experimental HttpApi surface (215 ops) is pin-and-smoke-tested per upgrade.

## ADR-015 Stable endpoint with four separated continuities
- **Context:** Earlier text conflated "repoint DNS/route" with session survival. A DNS/route change moves addressing only.
- **Decision:** One stable DNS name (approval-gated) fronts swappable tunnel origins; endpoint, authentication, session, and task continuity are specified and tested separately (Doc 11, SE-01…07). Session continuity is bounded by snapshot lineage — post-snapshot writes on a fenced primary are quarantined, never promised continuous. No uninterrupted-connection promise during failover.
- **Consequences:** Cutover order is fencing-proof → epoch claim → ingress switch → revocation; pairing survival across restore is an AN-03 verdict, not an assumption.

## ADR-016 NO QUALIFIED COMPUTE PROVIDER AVAILABLE (formal verdict)
- **Context:** Finalization requalification across hyperscalers, PaaS, edge, CI, sponsored/community, university/nonprofit programmes, and donated/owned hardware (Qualification Matrix).
- **Decision:** Record the blocker verbatim: **NO QUALIFIED COMPUTE PROVIDER AVAILABLE** under strict no-card permanent-free rules as of 2026-12-15. Compute remains an externally-supplied CONDITIONALLY QUALIFIED dependency (sponsored/community/owned) gated at G2/G3.
- **Alternatives rejected:** quiet downgrade to trial/sleeping/card-gated hosts (violates ADR-001 and honesty rules); treating configured-but-unqualified services as a pool.
- **Consequences:** Deployment stays blocked until paperwork-level qualification exists; any user rule change requires a superseding ADR + Z-suite re-run.

## ADR-017 Layered fencing supersedes token-only fencing (amends ADR-005)
- **Context:** Audit showed the previous promotion protocol could split-brain: a ledger token cannot stop a partitioned node's local SQLite writes.
- **Decision:** Adopt Fencing Specification layers L1–L5. Promotion requires demonstrable inability (guard-attested stop or host termination + ingress revocation + epoch CAS); otherwise `FAIL_CLOSED_NO_PROMOTE`. Node-local fencing guard (epoch-validating gate before the loopback daemon) is a required node component; fault-injection suite FZ-01…08 gates any promotion automation.
- **Alternatives rejected:** token-only fencing (unsafe, as shown); shared-filesystem SQLite (unsupported); active-active anything.
- **Consequences:** Some sponsored hosts without termination control may make promotion *unavailable* (safe outage + human path) — accepted explicitly over split-brain risk.

## ADR-018 Finalized provider selection per role (16-role matrix, topology, independence rules)
- **Context:** The "Finalized Multi-Provider Free Infrastructure Architecture" prompt rightly rejects shortlists: every role needs a selected primary (+ independent secondary where viable), cooperation topology, and activation/failure/replacement procedures — or an explicit BLOCKED label.
- **Decision:** Adopt `PROVIDER_SELECTION_AND_TOPOLOGY.md` as normative: 16-role selection matrix, definitive topology diagram, capability matrix (VERIFIED/CONDITIONALLY QUALIFIED/UNVERIFIED/UNSUITABLE/BLOCKED), correlated-failure-domain register (notably the single Cloudflare account coupling Workers+D1+R2+CF-Tunnel+DNS, mitigated by Turso/OpenTunnel independence), quota threshold states, and the rule that two services count as independent backups only if they share no host/account/region/network/storage. Roles 1–3 (compute slots) and 11 (DNS domain) are **BLOCKED** pending G2 — slots defined, providers honestly uninvented. Netlify/Vercel researched and rejected for persistent roles (credit/CPU caps; Vercel Hobby's no-purchase cap noted with approval); Upstash Redis admitted only as non-authoritative transport (Free has no strong consistency).
- **Alternatives rejected:** leaving selection "to implementation time"; naming unqualified incumbents as primaries to fill cells; duplicate per-prompt document sprawl (existing specs mapped in Gap Analysis §7).
- **Consequences:** No provider is VERIFIED until staging tests pass; registry records now carry independence annotations; any provider swap follows the activation procedure (evidence → label → adapter conformance → role-scoped enablement).

---

## Decision index

| ADR | Decision in one line |
|---|---|
| 001 | No payment methods, ever (strict rule) |
| 002 | OCI comparator-only |
| 003 | No sponsorship submissions yet |
| 004 | Minimal custom coordinator |
| 005 | Single-writer DB; snapshot-only replication |
| 006 | D1 ledger primary, alternatives documented |
| 007 | Encrypted backups R2 (+B2≤10 GB if eligible) |
| 008 | OpenTunnel ingress primary, CF Tunnel conditional |
| 009 | One mesh: Tailscale Personal or NetBird Free |
| 010 | Edge coordinates, never executes; Deno excluded |
| 011 | Central App key; per-task short-lived tokens |
| 012 | Model E hybrid; best-effort honesty |
| 013 | Docs-only until G0/G2/G4 approvals |
| 014 | V2 `serve` + shared-service pairing; Android UNVERIFIED pending AN-01 |
| 015 | Stable endpoint; four continuities separated |
| 016 | NO QUALIFIED COMPUTE PROVIDER AVAILABLE (formal blocker) |
| 017 | Layered fencing supersedes token-only fencing (amends 005) |
| 018 | Finalized 16-role provider selection + topology + independence rules |

*Implementation and deployment have NOT started.*
