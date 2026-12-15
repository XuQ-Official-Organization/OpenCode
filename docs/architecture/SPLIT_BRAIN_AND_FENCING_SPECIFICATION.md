# Split-Brain and Fencing Specification

**Document:** `docs/architecture/SPLIT_BRAIN_AND_FENCING_SPECIFICATION.md` (Supporting Document 10)
**Date:** 2026-12-15 · **Branch:** `docs/final-multi-provider-architecture` (PR #5 draft)
**Status:** Design completed · **This document CORRECTS an insufficiency in the previous set:** earlier text (Doc 1 §7, Doc 4 F1) implied a D1 fencing token plus ingress repointing prevents a stale primary from writing. **That is false for the session database:** a partitioned old primary keeps writing its *own local SQLite file* regardless of ledger state. A token organizes the ledger; it does not, by itself, stop a node-local daemon. This specification replaces that claim with layered, demonstrable fencing — and fails closed where layering cannot be demonstrated.

---

## 1. Threat model (what must be prevented)

Two nodes both believing they own the authoritative session DB ⇒ divergent session histories ⇒ silent corruption on any later "merge" (which this design forbids). Partitions, delayed renewals, zombie processes after host rescue, and control-plane outages are all in scope. Availability is explicitly subordinate: **when ownership cannot be proven single, the system stops serving writes rather than promoting.**

## 2. Layered fencing (all applicable layers required; missing layer ⇒ fail closed)

- **L1 — Ledger epoch (coordination truth).** `writer_epoch` singleton (Ledger Spec §2): monotonically increasing `epoch`, current writer, lease expiry. Increments are CAS-guarded and audited. L1 alone fences *ledger-mediated* effects (task completions, token mints, checkpoint acceptance).
- **L2 — Node-local fencing guard (session-DB enforcement).** On each server node, a small guard process sits *in front of* the OpenCode daemon: the daemon binds loopback only; all app/ingress traffic passes through the guard. The guard holds the node's claimed `(epoch, writer_id, lease_id)` and revalidates it against the ledger on a heartbeat cadence (≤ lease/3). On validation failure (epoch advanced, lease expired, ledger unreachable beyond grace, node revoked): the guard **refuses new app traffic and stops the daemon** (SIGTERM→SIGKILL ladder), then marks the node FENCED-OFF. Because the daemon is unreachable and stopped, the old primary cannot accept authoritative writes. *Residual risk:* a compromised/hostile node can bypass its own guard — accepted only for trusted sponsored/owned nodes; L3/L4 bound the blast radius (below).
- **L3 — Host-level termination (provider adapter).** Where the provider allows it (owned hardware: power/IPMI/PDU; VPS: provider API power-off; SSH shell: kill process tree + network namespace teardown), the coordinator's adapter must *demonstrate* the old daemon stopped (process query / port-closed probe / host state) before promotion. Where the provider offers no such control (some sponsored grants), L3 is **UNAVAILABLE** and promotion depends entirely on L2+L4 proof — if L2 cannot be proven either, see §4 fail-closed rule.
- **L4 — Ingress + credential isolation.** Promotion sequence revokes the old node's ingress route (tunnel route/DNS target) and rotates/revokes its credentials: mesh enrolment revoked, broker stops minting for it, node agent credentials revoked, guard receives epoch-revocation. Even a bypassed guard on the old node then has no route to clients and no valid task/broker authority; its DB becomes a quarantined fork, never authoritative.
- **L5 — Snapshot lineage.** Only snapshots carrying the *current* epoch lineage and `restore_verified=1` may seed a promoted writer. A stale node's newer-but-unauthoritative writes are preserved for forensics/divergence review, never auto-merged.

## 3. Promotion precondition (normative)

Standby promotion requires **demonstrable inability** of the former primary to serve or write authoritatively, evidenced by at least: (a) L2 guard reports FENCED-OFF (daemon stopped, port closed) **or** L3 host-termination proof; **and** (b) L4 ingress route revoked/repointed; **and** (c) ledger epoch incremented via CAS (Op-5) after lease expiry or recorded human revocation. Absent (a)+(b), promotion is **prohibited** — the correct action is `FAIL_CLOSED_NO_PROMOTE` + page the human (Doc 4 F1/F13). "Lease expired, therefore safe" is **not** sufficient on its own.

## 4. Exact event sequences

1. **Normal operation:** primary guard heartbeats epoch `F` in ledger; daemon serves via guard; snapshots stamped `F`; workers under task leases referencing epoch `F`.
2. **Primary crash:** probes fail; lease expires; coordinator verifies L3 (host down / process dead) or L2 unreachable-state; increments to `F+1` (CAS); restores latest verified snapshot (`F`-lineage) on standby; standby guard claims `F+1`; ingress repointed; tasks re-leased under `F+1`.
3. **Primary network partition:** primary cannot validate epoch ⇒ after grace it self-fences via L2 (refuses traffic, stops daemon) — partition causes *primary outage*, not split-brain. Standby promotion proceeds only per §3 proofs (L3 host check via independent path, or guard's own FENCED-OFF attestation relayed when partition heals; if unprovable, wait/page human).
4. **Delayed lease renewal (slow primary, still valid):** renewal CAS fails once epoch moved or expiry passed; guard treats as fence signal, stops; no promotion has occurred yet ⇒ standby stays cold; human/coordinator restarts primary under a *new* CAS increment if it is to resume.
5. **Standby promotion:** §3 sequence, audit-logged at each step (`fencing.precheck`, `fencing.increment`, `promotion.restore`, `promotion.ingress-cutover`).
6. **Old primary returning:** guard boots, presents epoch `F`; ledger says `F+1` ⇒ node refuses writer role, marks itself standby-candidate, divergent DB quarantined (preserved read-only for review); re-enrolment requires fresh snapshot restore — never "resume where it left off".
7. **Simultaneous control-plane (ledger) failure:** no epoch reads/writes possible ⇒ guards stop renewing; after grace, **all** writer guards fence themselves off (fail closed); no promotions; recovery order per Doc 4 F13 (ledger authority first, then data, then compute, then ingress). A ledger outage therefore causes a *safe outage*, never a split-brain.

## 5. Reconciliation after a fence/promotion

Ledger is authoritative for task/approval facts; promoted writer's DB is authoritative for sessions *from the restored snapshot forward*; old writer's post-snapshot divergence is quarantined evidence. Checklist: diff task states ledger-vs-node; requeue ledger-SUCCEEDED tasks whose artifacts are missing (idempotency key prevents double-apply); never auto-merge worktrees; human reviews quarantined divergence before any reuse.

## 6. Concurrency & fault-injection acceptance tests (specified, NOT RUN — suite FZ-*)

FZ-01 Partition primary mid-write ⇒ self-fence within grace; zero app traffic after fence. FZ-02 Kill guard heartbeat ⇒ daemon stopped by watchdog. FZ-03 Race two promotions ⇒ single CAS winner. FZ-04 Revive old primary post-promotion ⇒ refuses writer role; DB quarantined. FZ-05 Ledger outage during promotion ⇒ `FAIL_CLOSED_NO_PROMOTE`, no epoch change. FZ-06 Delayed renewal storm ⇒ at most one writer ever. FZ-07 Ingress-revocation failure injected ⇒ promotion blocked. FZ-08 Host-termination unavailable (simulate sponsored host) ⇒ promotion requires L2+L4 proof; without L2 proof, blocked. Evidence: guard logs, ledger audit rows, port probes, DB hash divergence report.

*Do not confuse a fencing token with actual stale-node isolation. Implementation has NOT started; no promotion automation may ship before FZ-01…08 pass in staging.*
