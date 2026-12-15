# Multi-Provider Failure and Recovery

**Document:** `docs/architecture/MULTI_PROVIDER_FAILURE_AND_RECOVERY.md`
**Date:** 2026-12-15
**Branch:** `docs/final-multi-provider-architecture` · **Status:** Design completed · Tests not run (every procedure below is a *design* until its drill in Document 3 passes)
**Golden rules:** (1) Integrity over availability — ambiguous ownership ⇒ fail closed. (2) Monitoring detects; procedures recover — monitoring is not failover, and failover is not disaster recovery. (3) A backup is UNVERIFIED until restoration succeeds — backup creation is not proof of recoverability. (4) The ledger epoch is the promotion *authority*, but a fencing token alone does **not** isolate a stale node (corrected at finalization): promotion additionally requires demonstrable inability via guard/host termination + ingress revocation (`SPLIT_BRAIN_AND_FENCING_SPECIFICATION.md` §3), failing which the system must `FAIL_CLOSED_NO_PROMOTE`.

---

## 1. Recovery objectives (best-effort targets, to be measured in staging)

| Objective | Target | Honest caveat |
|---|---|---|
| RPO (session data) | ≤24 h (daily snapshot) | Tighter only if snapshot frequency fits quotas; measured in T12/T25 |
| RPO (task ledger) | ~0 (remote DB, durable) | Bounded by provider durability; not $0-guaranteed |
| RTO (node loss → standby promoted) | <1 h from detection | Unproven until T14 drill; sponsored hardware may add days |
| RTO (worker loss) | Minutes (lease expiry + re-claim) | Lease TTL trades detection speed vs false-positive reclaim |
| Data-loss risk ceiling | ≤1 snapshot interval for session DB; 0 for ledger-committed approvals | Worktree-only uncommitted work may be lost — by design, quarantined not merged |

## 2. Detection catalogue

| Signal | Source | Latency |
|---|---|---|
| Ingress/node health | UptimeRobot Free (5-min) vs `/api/info` via route | ≤5 min + alert delivery |
| Node capacity/health | Node agent heartbeat → registry | Per-heartbeat interval (staging-tuned) |
| Lease anomalies | Ledger (expiry spike, fencing rejections) | Real-time log + daily probe |
| Backup freshness/integrity | Ledger probe + Actions restore-test | Daily |
| Quota burn | Ledger/R2/D1 quota monitors (80% alert) | Hourly–daily probes |
| Auth/security events | Node + broker audit logs | Real-time capture, alert on threshold |
| Provider status | Provider status pages (manual check during incidents) | Human-in-loop |

## 3. Scenario procedures

### F1 Primary compute provider outage
- **Detection:** monitors fail ingress + node probes; agent heartbeat stops; other providers unaffected.
- **Containment:** scheduler stops new placements on primary; writer lease left to expire (no forced seizure before expiry — prevents split-brain with a merely partitioned primary).
- **Recovery (CORRECTED):** after lease expiry (or recorded human revocation), promotion requires Fencing Spec §3 proof: former primary demonstrably unable to serve/write (L2 guard-attested stop *or* L3 host-termination proof) **and** ingress revoked (L4) **and** epoch CAS-incremented. Only then: restore latest *verified* snapshot on standby's own disks → start pinned server with same injected password → cutover stable endpoint (Doc 11) → audit. **Lease expiry alone never suffices.** If proof is unavailable the outcome is `FAIL_CLOSED_NO_PROMOTE` + human page — the old primary, if revived, presents a stale epoch, refuses the writer role via its guard, and its divergent DB is quarantined (a ledger-token check alone would *not* have stopped its local writes — that earlier implication is withdrawn).
- **Data-loss risk:** ≤ snapshot interval for sessions; ledger intact.
- **User-visible:** app shows connection failure during outage window; after promotion, existing pairing works (same password); sessions resume from snapshot point.

### F2 Secondary/standby provider outage
- **Detection:** standby heartbeat/health probes fail; primary unaffected.
- **Containment:** none needed for service; mark standby degraded in registry.
- **Recovery:** rebuild standby from latest verified snapshot when provider returns (or provision replacement standby under a new registry record). No promotion attempted from a degraded standby.
- **Data-loss risk:** none (primary authoritative). **User-visible:** none, unless followed by F1.

### F3 Storage provider outage (R2 / ledger DB)
- **Detection:** snapshot upload failures / ledger probe failures; quota probes stale.
- **Containment:** if ledger (D1) is down: coordinator fails closed — no new leases, no promotions (cannot fence safely); running workers finish current checkpoint then pause. If only R2 is down: snapshots queue locally on node (bounded disk), alert fires.
- **Recovery:** retry with backoff; if outage persists, documented alternative-ledger decision point (Turso/Supabase/Neon per Doc 2 §2) — a human-approved registry change, never automatic DB migration mid-incident. Local queued snapshots upload on recovery; gap analysis recorded.
- **Data-loss risk:** R2-only outage: none beyond delay; ledger outage beyond provider durability: ledger provider's own recovery bounds apply.
- **User-visible:** tasks may pause ("waiting for coordinator"); sessions on primary node remain readable.

### F4 Network tunnel / relay outage
- **Detection:** external monitors fail while node-local `/api/info` (mesh path) succeeds.
- **Containment:** node keeps serving via mesh for admin; no security posture change (never fall back to public unauthenticated :4096 — there is no such fallback in this design).
- **Recovery:** restart/repair relay (`cloudflared` or OpenTunnel relay process); if relay host is lost, rebuild relay from config-as-code on standby/another qualified host; repoint route. **Corrected hosting note:** a self-hosted OpenTunnel relay needs its own qualified host + MySQL-compatible DB (upstream `docs/server.md`); co-locating it with the server node keeps recovery "in our control" but correlates relay+node failures. The hosted relay instead depends on the vendor's Fly.io/PlanetScale deployment (terms UNVERIFIED). Choose per Doc 11 §4 at G1/G2 — never describe either as independent free infrastructure without its host qualified.
- **Data-loss risk:** none. **User-visible:** app cannot connect (explicit error); remote state intact on recovery.

### F5 DNS failure
- **Detection:** monitors resolve-fail; tunnel route healthy by IP.
- **Containment:** none available at $0 beyond provider redundancy.
- **Recovery:** if DNS is Cloudflare-hosted, provider status + zone checks; documented manual workaround: temporary route URL/IP-based access path *with full auth* (pairing/password still required — DNS is addressing, not security). Long-term: keep a provider-independent fallback hostname documented.
- **Risk:** low integrity risk; availability risk only. **User-visible:** same as F4.

### F6 OpenCode Server crash (process)
- **Detection:** readiness probe fails; node alive.
- **Containment:** supervisor restarts pinned binary; sessions persist on disk (SQLite WAL recovery is the daemon's own job).
- **Recovery:** auto-restart with crash-loop guard (N failures/ window ⇒ stop restarting, page human, preserve disks for forensics/snapshot). Tasks mid-flight: leases expire → re-claim (F7).
- **Data-loss:** none expected; corrupt-DB path is F8. **User-visible:** brief disconnect; reconnect with same pairing.

### F7 Worker crash / interrupted task execution
- **Detection:** heartbeat stops; lease approaches expiry.
- **Containment:** no other worker touches the task until lease expiry + fencing increment (prevents duplicate execution).
- **Recovery:** task returns to SCHEDULED with attempt+1; new claim resumes from last checkpoint artifact or restarts idempotently (idempotency key prevents double-apply); exhausted attempts ⇒ DEAD_LETTER for human review. Partial worktree of crashed worker is quarantined, never auto-merged.
- **Data-loss:** at most since-last-checkpoint execution progress. **User-visible:** task shows retrying state; results unchanged until a fenced completion lands.

### F8 Database corruption (session SQLite)
- **Detection:** server fails to open DB / integrity check (`PRAGMA integrity_check` in runbook) fails / crash-loop with DB errors.
- **Containment:** stop the daemon; preserve corrupt file read-only for forensics; **never** attempt live repair on the only copy.
- **Recovery:** restore latest verified snapshot to a clean directory; integrity-check; start pinned server; promote if this is standby, or resume if primary (with ledger fencing unchanged — same node, same ownership, data rolled to snapshot point). Reconciliation: ledger records the rollback point; tasks completed after snapshot but before corruption are marked for re-validation (their artifacts in R2 may still allow shortcut recovery — human-checked).
- **Data-loss:** ≤ snapshot interval. **User-visible:** sessions appear rolled back to snapshot time; explicit user notice required.

### F9 Expired credentials
- **Detection:** auth failures spike; broker/mesh logs show expiry.
- **Containment:** expired credential is simply rejected (by design); no grace extension.
- **Recovery:** per credential class — server password: rotate via secret store (breaks pairings; re-pair via 5-min link); node mesh credential: re-enrol node (revoke old first); GitHub App token: broker mints fresh per task (short TTL makes this routine); backup key rotation: re-encrypt future snapshots, retain old key for old snapshots until retention expiry (key custody procedure in Doc 1 §9).
- **Risk:** mishandled rotation ⇒ lockout; runbook-first, staging-rehearsed (T20).

### F10 Quota exhaustion (any free tier)
- **Detection:** 80% pre-alerts; hard-limit events (D1 query failures, R2 allowance errors, sponsored-node caps).
- **Containment (fail-closed):** scheduler pauses new tasks (`FREE_QUOTA_EXHAUSTED` state); snapshot/uploads retry-bounded; **no paid upgrade, no fallback billing — by policy, not by hope.**
- **Recovery:** human decision: wait for quota reset (daily/monthly windows), reduce retention/snapshot frequency within policy, or execute exit plan (F13) to another qualified provider. Automated "top-up" paths do not exist.
- **Data-loss:** none if pause discipline holds. **User-visible:** app sessions continue (existing server), new compute tasks pause with clear state.

### F11 Provider suspension / account restriction
- **Detection:** provider notices + probe failures + agent silence.
- **Containment:** assume hostile/lost: freeze ledger writes *to that provider's services* where possible; protect remaining copies; revoke that node's credentials promptly (it may be compromised or merely disabled — either way it must not rejoin silently).
- **Recovery:** exit plan (F13): build replacement node from latest encrypted snapshot obtained *before* suspension if possible; if snapshot access is lost, recovery bound = last backup held elsewhere (this is why two destinations + local copy exist). Post-incident: registry record → UNQUALIFIED with reason; terms post-mortem before any future use.
- **Data-loss:** bounded by last externally-held verified snapshot. **User-visible:** extended outage possible; honest status communication required.

### F12 Backup failure / restore failure
- **Detection:** backup job error; restore-test failure (Actions or node-local); freshness probe stale > threshold.
- **Containment:** failed snapshot marked UNVERIFIED and excluded from promotion candidates automatically; alert as incident (backup failure is a severity-1 leading indicator).
- **Recovery:** diagnose (disk, quota, network, key); re-run; if restore-test fails on a previously-good snapshot, treat as potential corruption: quarantine snapshot, verify manifest hashes, fall back to prior verified generation, and re-verify chain before resuming "healthy" status. **Promotion from unverified snapshots is prohibited by the coordinator** (Doc 3 §6).
- **User-visible:** none immediately; risk window grows until a verified backup exists — communicate.

### F13 Simultaneous failures / provider-independent exit
- **Detection:** composite signals (e.g. F1+F4, or primary suspension F11).
- **Rules:** one recovery at a time in dependency order: (1) establish ledger access + fencing authority, (2) establish a trustworthy data copy (verified snapshot), (3) establish compute (promote/create node), (4) establish ingress, (5) resume tasks. Never promote on ambiguous fencing to save time.
- **Exit procedure:** provision replacement node (any qualified provider) → restore latest verified snapshot → integrity + smoke tests → rotate all credentials the old provider touched → repoint ingress → revoke old node everywhere → post-mortem. Rehearsed as T28 before production approval.
- **User-visible:** outage duration = sum of step recoveries; status updates at each step boundary.

## 4. Failover rules (normative, as corrected)

1. Only the ledger grants ownership (lease + epoch CAS increment). No manual "start the standby" shortcuts.
2. Lease expiry (or recorded human revocation) precedes any fencing increment — **and** promotion additionally requires Fencing Spec §3 demonstrable-inability proof (guard/host stop + ingress revocation). Without proof: `FAIL_CLOSED_NO_PROMOTE`.
3. Promotion requires a VERIFIED snapshot (restore-test passed for that generation, correct epoch lineage).
4. A revived old primary presenting a stale epoch must refuse the writer role (guard-enforced), quarantine its divergent DB, and re-enter only via fresh snapshot restore as standby — never resume as writer silently. (Token *detection* is ledger+L2-guard behaviour; the token alone stops nothing local.)
5. Worker failover never touches session-DB ownership; only task leases move.
6. Any failover during a network partition defaults to *no failover* until §3 proof exists (minority self-fences via guard; safe outage beats split-brain).

## 5. Consistency and reconciliation after recovery

- Ledger history is authoritative for task/approval/fencing facts; node session DB is authoritative for session content *within its ownership epoch* (fencing token).
- Post-recovery reconciliation checklist: (a) ledger vs node task states diffs listed; (b) tasks marked SUCCEEDED on ledger whose artifacts are missing ⇒ requeue with idempotency key; (c) approvals recorded ⇒ never re-executed blindly (their effects are checked against repo state first); (d) minority-partition worktrees quarantined for human diff review.
- No automatic merges of diverged workspaces. Humans resolve; the system preserves evidence.

## 6. Known limitations

- All RTO/RPO figures are targets until drills measure them (T12–T14, T28).
- Sponsored/community nodes can vanish with their disks: only externally-held encrypted snapshots bound the loss.
- 5-minute external probe granularity bounds detection speed; node-local probes are faster but share fate with the node.
- Free-tier quota resets and provider incident communications are outside our control; F10/F11 procedures assume silence eventually breaks.
- Simultaneous loss of primary + R2 + ledger providers exceeds the $0 design envelope: recovery then depends on the local copy + manual rebuild (documented, slow, honest).

## 7. Drill schedule (design commitment)

Weekly: restore-test of latest snapshot (automated). Monthly: one Document-4 scenario drill rotated (F1/F7/F10 minimum quarterly). Quarterly: promotion drill (T14) + exit drill (T28) in staging; credential-rotation drill (F9/T20). Every drill: dated evidence record; failed drill = incident until re-passed.

*Design only — no procedure above has been executed. Implementation and deployment have NOT started.*
