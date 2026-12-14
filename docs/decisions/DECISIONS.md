# Architecture Decision Records

This file records decisions and their status. Proposed decisions are not implementation evidence.

## ADR-001 — Reuse OpenCode as the initial execution runtime
**Status:** Accepted for initial architecture  
**Decision:** Use OpenCode Server API and/or SDK as the execution boundary. Do not fork or duplicate its native model, agent, MCP, tool, plugin, permission, or session systems without demonstrated need.  
**Reason:** Reduce duplication and preserve compatibility with the user's selected OpenCode model.  
**Revisit when:** Documented API gaps or measured constraints block required workflows.

## ADR-002 — Build a durable control plane, not a second model picker
**Status:** Accepted for initial architecture  
**Decision:** AûXQént focuses on durable task orchestration, context, recovery, governance, verification, evidence, and benchmarking.  
**Reason:** These are the differentiating capabilities beyond ordinary model selection.

## ADR-003 — No foundation-model training in the initial delivery
**Status:** Accepted for initial architecture  
**Decision:** Defer custom foundation-model training/research. Use accessible models through OpenCode and evaluate harness performance first.  
**Reason:** Training a model is a separate, high-cost research program and is not required to establish harness value.

## ADR-004 — Default-deny sensitive execution
**Status:** Accepted  
**Decision:** Paid AI activation, external MCP execution, staging writes, production changes, merges, and deployment require explicit user approval.  
**Reason:** Preserve user control and prevent unauthorized side effects.

## ADR-005 — Benchmark same model against baseline OpenCode
**Status:** Accepted  
**Decision:** Evaluate plain OpenCode and OpenCode plus AûXQént using the same model and controlled conditions.  
**Reason:** Isolate harness value from model capability differences.

## ADR-006 — Initial persistence engine remains undecided
**Status:** Open  
**Options under evaluation:** SQLite for single-user/local deployment; PostgreSQL if multi-worker/remote requirements justify it.  
**Required evidence:** concurrency profile, durability/backup needs, Android constraints, deployment topology.

## ADR-007 — Product naming
**Status:** Open for confirmation  
**Working label:** AûXQént Intelligence System.  
**Reserved/deferred label:** AétherX for possible future model research.  
**Required action:** Confirm naming before public branding or irreversible repository/package naming.
