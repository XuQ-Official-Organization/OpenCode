# AI Workforce and Orchestration (Modules 04–06)

20 named roles (Chief Intelligence Orchestrator … Documentation Specialist,
incl. Reasoning Specialist + AI Research Scientist); dynamic expansion via
the single authoritative role→capability registry — never hardcoded counts,
never duplicated auth rules. Every role: responsibility, capabilities, tool/
context permissions, input/output contracts, verification requirement,
failure behavior, audit identity. Chief = synthesizer, `verifies:false`.

Reasoning/planning pipeline: intent → constraints → assumptions → decompose
→ dependency DAG → ≥2 candidate approaches on hard tasks → compare → risks →
select plan → bounded execute → evidence → independent critique → verify →
bounded repair → escalate → preserve validated knowledge. Depth-adaptive:
trivial tasks stay single-agent. Structured artifacts only; no hidden
chain-of-thought claims. Known prototype defect to fix in Phase 5:
`workforce.mjs` chief `verifies:true` (must be false).
