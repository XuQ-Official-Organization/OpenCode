# Security and Governance

Data classes PUBLIC/INTERNAL/CONFIDENTIAL/SENSITIVE/SECRET; unknown/mixed ⇒
CONFIDENTIAL; SECRET never in model context, prompts, logs, checkpoints, or
memory. Free/unverified providers receive only PUBLIC/INTERNAL under verified
policy, enforced by the egress gate at the single prompt-assembly choke-point
(uncertain ⇒ treated CONFIDENTIAL, blocked).

Invariants: no self-approval; no authorization bypass via another module; no
arbitrary command execution; no unrestricted egress; no untrusted code in
privileged environments; no secrets in logs/source; no automatic paid
activation; no external MCP by default; no CIE security-policy self-modification
(security veto); no destructive deletion without approval; no silent export.

Hash-chain = tamper-evidence + continuity between checkpoints, NOT absolute
immutability (authorized purge/compaction by design). Checkpoints Ed25519;
no external anchoring in local profile (documented limitation).

Owner gates: production deployment/DB/settings/secrets, paid activation,
external MCP, destructive ops, Session 1 changes, staging writes, PR merges.
Routine isolated dev/tests/docs proceed without repeated approval.
