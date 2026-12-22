# Sponsorship Application — DRAFT (not submitted)

Status: prepared for user review. Submission in the user's identity requires
explicit approval (Phase 2 §5 item 19). No program has been applied to.

## Project
OpenCode Remote Server Infrastructure — a provider-neutral, strict-zero-cost
hosting design for the official OpenCode Android App (client) + remote OpenCode
V2 server, coordinated by a multi-provider registry/scheduler/ledger with
layered fencing, encrypted backups, and fail-closed quota enforcement.
Architecture: PR #5 (16 documents, draft/unmerged).

## Technical requirements for a sponsored node
- Linux arm64 or x86_64 with SSE4.2/popcnt/AVX/AVX2 (pinned OpenCode build).
- Persistent disk ≥ 20 GB (session DB, workspaces, snapshots).
- Long-lived daemon permitted (no idle sleep/spin-down); loopback bind +
  tunnel ingress; snapshot/export of the data directory.
- No payment method, no paid fallback, no auto-upgrade — hard constraints.

## Intended use
Primary or standby OpenCode server node (single-writer; fencing-guarded),
encrypted-snapshot backup source. Non-commercial open-source infrastructure.

## Provider conditions sought
Written confirmation of: free-tier/no-card terms, daemon policy, persistent
storage, termination/reclamation notice, data-export rights.

## Next step (user-gated)
Choose target program(s) → approve submission text → submit in user's identity.
