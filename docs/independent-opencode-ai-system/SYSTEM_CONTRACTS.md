# System Contracts (canonical entry point)

Status: TESTED (core). Contracts are specified in
[`EXECUTION_ADAPTER_SPEC.md`](EXECUTION_ADAPTER_SPEC.md) (ExecutionAdapter
v1.0.0) and [`TASK_STATE_MACHINE.md`](TASK_STATE_MACHINE.md); implementation
in `packages/independent-ai-system/src/adapter.mjs` + `state-machine.mjs`.

Phase 0 audit closed the unused contract codes: `EVENT_GAP` (replay beyond
head), `ADAPTER_UNSUPPORTED` (`negotiate()`), `APPROVAL_DENIED` (explicit
deny is distinct from missing approval), `CHECKPOINT_CORRUPT`
(`assertCheckpoint`). Tests: `test/phase0-contract.test.mjs` (69/69 suite).
ADR-C1 (v1.1 `initialize` ≡ capabilities+health+recover) remains proposed —
no contract break without a new ADR.
