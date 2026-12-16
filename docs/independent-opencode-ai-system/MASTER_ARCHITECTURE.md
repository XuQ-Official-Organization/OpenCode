# Master Architecture (canonical entry point)

Status: TESTED (core, local profile). Substantive architecture lives in
[`FINAL_ARCHITECTURE.md`](FINAL_ARCHITECTURE.md); audited baseline in
[`audit/PHASE0_BASELINE.md`](audit/PHASE0_BASELINE.md). This file exists so
the Master Prompt §12 required name resolves without duplicating content.

Key invariants (see FINAL_ARCHITECTURE for detail): deterministic control
plane owns state; workers propose, separate-lease verifier judges; only the
control plane atomically authorizes COMPLETED; chief synthesizer
`verifies:false`; SQLite-first `ioais_*`; $0 fail-closed routing; U6 egress
classification; independent deletion ledger.
