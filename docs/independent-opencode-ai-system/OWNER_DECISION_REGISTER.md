# Owner Decision Register — O1–O5 (defaults implemented, NOT ratified)

These defaults are running in code today. Listing them here does **not**
convert any default into Owner approval. Each needs an explicit Owner
decision when Phase 12 production approval is considered.

## O1 — Memory retention windows
- Current default (implemented): `episodic`=90d, `audit`=180d, `project`=never expire (`src/memory.mjs`).
- Security impact: shorter episodic/audit retention reduces exposure; never-expire project memories accumulate sensitive context over time.
- Cost impact: none ($0 local). Operational: purge is ledger-first + approval-gated, so expiry is safe either way.
- Recommended safe default: keep 90d/180d; revisit project=never at production (consider 365d).
- If undecided: implementation proceeds safely; production approval should record the choice.

## O2 — Verification-class defaults
- Current default: unseen tasks default to `standard` (≥PARTIALLY_INDEPENDENT); `critical` requires INDEPENDENT.
- Security impact: defaulting lower would weaken completion guarantees; current default is fail-safer.
- Cost impact: INDEPENDENT verdicts may need a second provider domain (quota).
- Recommended: keep `standard` default; require explicit `critical` marking for sensitive tasks.
- If undecided: safe to proceed; quota planning is the only coupling.

## O3 — Per-batch purge approval
- Current default: every purge requires explicit `approvedBy` (now the token principal) + tombstone first (ledger written before scrub).
- Security impact: strongest option; prevents silent deletion.
- Operational impact: manual step per batch.
- Recommended: keep per-batch approval permanently.
- If undecided: safe; do not relax without a recorded decision.

## O4 — Provider-qualification order
- Current default: seeded dated snapshots only (OpenRouter `:free`, Groq, Workers AI); Zen/Kilo UNVERIFIED; live probes not run (no keys).
- Cost impact: none while $0 fail-closed; qualifying a provider needs free-tier keys supplied by Owner via secret store.
- Recommended order: OpenRouter free → Groq → Workers AI (already seeded), each probed with non-sensitive requests only.
- If undecided: system stays in mock/local profile safely; no live inference claims.

## O5 — Retire prototype lock
- Current default: prototype in `work/session2-acceleration` preserved byte-for-byte, including the chief `verifies:true` defect line; new system keeps `verifies:false`.
- Impact: none on new system; prototype lock file may block parallel sessions.
- Recommended: retire the prototype lock only when the new system is pushed/CI-verified (now true for `565d813`) — but this is the prototype owner's call, not Session 2's.
- If undecided: harmless; preserve as-is.

## Cross-cutting
None of O1–O5 blocks continued local implementation. Production deployment
(Phase 12) and Phase 10 live integration remain separately gated regardless.
