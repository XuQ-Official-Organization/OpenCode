# Implementation Roadmap (Phases 1–12)

No phase is skipped; no phase is complete without tests, evidence, acceptance
criteria, and a rollback/recovery procedure. Paid Tier-B remains BLOCKED (U5).
Phase 10 (external) remains BLOCKED on Session 1 gates + separate approval.

| Phase | Scope | Exit gate |
|---|---|---|
| 1 Architecture | This doc set, contracts, checklist, ADRs | Owner approval (granted via v1.1 directive) |
| 2 Identity + DB foundation | RBAC, SQLite StorageAdapter, `ioais_*` migrations, deletion ledger, hash-chain audit, Ed25519 checkpoints, backup/restore | Migration/integrity/restore-replay suites green; checksum mismatch halts boot |
| 3 Task engine + Termux adapter | State machine, DAG, queue, leases/fencing, idempotency, Termux + mock adapters, recovery, replay | Kill-recovery, stale-worker, fencing-race, conformance suites green on device |
| 4 Providers + routing | Registries, quota ledger, free-tier enforcement, independence research, egress, cost intelligence | No paid fallback; quota/egress suites green; probes recorded |
| 5 Workforce + orchestration | Agent registry/lifecycle, planner/reasoning, decomposition, dynamic orchestrator, synthesis | Role-contract tests; chief cannot self-verify; planning tests pass |
| 6 Memory + knowledge | Full lifecycle, ingestion/index/retrieval, provenance, correction | Lifecycle + restore-tombstone suites green |
| 7 Evidence + verification | Evidence, independent verifier, verification leases, approvals, atomic completion, security veto | False-completion suite green |
| 8 CIE + benchmarks | Gap registry, experiments, Tier-A suite, regressions, Module 23 registry | Tier-A report with CIs; security veto enforced |
| 9 UI + monitoring | Android/desktop, all functional areas wired to real backend | On-device journeys; no dead buttons |
| 10 External integration | Session 1 via adapter only | BLOCKED until Session 1 gates + approval |
| 11 Release readiness | Full test/security/perf/a11y review, drills | Signed evidence pack |
| 12 Production + CI loop | Approved deployment, verification, monitoring, controlled improvement | Separate production approval |

Effort (PROPOSED, unverified): ~21–37 engineering weeks to Phase 9 for a
single-operator, quota-constrained program; calendar time may exceed effort.
