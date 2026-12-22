# Architecture Decisions (ADR log)

- ADR-001 (fixed): Hybrid deterministic control plane + interchangeable
  workers; models propose, control plane owns state/disposition. U2.
- ADR-002 (fixed): Termux-first; versioned ExecutionAdapter v1.0.0,
  Promise<T>, idempotency keys, lease fencing epochs. U3.
- ADR-003 (fixed): Strict $0 routing; fail-closed NO_FREE_PROVIDER_AVAILABLE;
  no OpenRouter credit purchase; no account multiplication. U5b.
- ADR-004 (fixed): Egress gate at single prompt-assembly choke-point;
  classification PUBLIC/INTERNAL/CONFIDENTIAL/SENSITIVE/SECRET, uncertain ⇒
  CONFIDENTIAL; SECRET never to any model. U6.
- ADR-005 (fixed): SQLite-first `ioais_*`; D1 deferred profile behind
  StorageAdapter with divergence matrix. Ledger in separate DB file.
- ADR-006 (fixed): Evidence + independent verification precede completion;
  control-plane-only atomic authorizeCompletion; separate verifier fencing
  domain (execution artifact frozen at submitResult).
- ADR-007 (fixed): Hash-chain = tamper-evident between checkpoints, explicitly
  NOT immutable after authorized purge; no external anchoring locally.
- ADR-C1 (PROPOSED→Phase 3): v1.1 `initialize`/`heartbeat` map onto v1.0.0
  compositions; no contract break without a new ADR.
- ADR-C2 (PROPOSED→Phase 2, implemented day one): add `ioais_identities`,
  `ioais_memberships`; lease columns remain fencing projection (optional
  lease history table deferred until a requirement demands it).
- ADR-C3 (fixed): CIE governs all capability changes; security veto absolute;
  adoption only on measured evidence with rollback.
