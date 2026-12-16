# Deployment and Operations

Profiles: Termux local (primary, zero Cloudflare dependency), External
(Session 1 adapter, Phase 10 BLOCKED). Owner operates Android-first via
repo-connected/browser workflows; local CLI never mandatory for participation.

Gates: staging conformance (Phase 10), production approval (Phase 12) —
separate explicit Owner approvals; PR merges never inferred. Rollback:
feature-flag/dispatch disable (Ph.3), provider kill-switch (Ph.4), hold
completions (Ph.7), reject experiment (Ph.8), prior build (Ph.9), Termux
profile fallback (Ph.10), prior release (Ph.11/12). Migrations: forward-repair
only; production DB changes need explicit approval. Runbooks + backup/restore
+ rollback rehearsals are Phase 11 exit evidence.
