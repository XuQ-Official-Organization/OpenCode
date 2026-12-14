# OpenCode

## AûXQént Intelligence System

This repository is the source of truth for the AûXQént Intelligence System: a model-independent intelligence and execution control plane built around OpenCode as its initial execution runtime.

The goal is not to clone OpenCode's existing features. AûXQént adds durable, cross-session task execution, project memory, evidence-based verification, recovery, governance, observability, and measurable harness improvements while reusing OpenCode's model, agent, tool, MCP, permission, plugin, session, and server capabilities.

### Current status

**Foundation documentation and Termux bridge implementation are in progress.** The bridge currently includes a read-only OpenCode server doctor, URL/authentication safety checks, signed task-envelope verification, a durable replay journal, GitHub App Device Flow and token refresh code, encrypted local credential storage, default-deny action policy, unit tests, and Bridge CI. Actual GitHub App registration/enrollment, device compatibility, task polling, and end-to-end execution are not yet verified.

No capability should be treated as implemented, tested, deployed, or production-ready unless an implementation record and verification evidence explicitly say so.

### Start here

- [Master strategy and complete execution plan](docs/MASTER-STRATEGY-AND-EXECUTION-PLAN.md)
- [Competitive performance plan: Fable 5.2 and Astra 6.3](docs/COMPETITIVE-PERFORMANCE-PLAN.md)
- [Pre-coding research and decision gates](docs/PRE-CODING-RESEARCH-AND-DECISION-GATES.md)
- [Termux one-time connection bridge](docs/integration/TERMUX_ONE_TIME_BRIDGE.md)
- [One-time Termux bootstrap specification](docs/integration/TERMUX_BOOTSTRAP_SPEC.md)\n- [GitHub bridge enrollment](docs/integration/GITHUB_BRIDGE_ENROLLMENT.md)\n- [Bridge package and read-only preflight](bridge/README.md)
- [Bridge security model](docs/security/BRIDGE_SECURITY_MODEL.md)
- [GitHub bridge enrollment](docs/integration/GITHUB_BRIDGE_ENROLLMENT.md)\n- [Bridge completion checklist](docs/integration/BRIDGE_COMPLETION_CHECKLIST.md)

- [Product vision](docs/product/PRODUCT_VISION.md)
- [System architecture](docs/architecture/SYSTEM_ARCHITECTURE.md)
- [OpenCode integration strategy](docs/integration/OPENCODE_INTEGRATION.md)
- [Module specifications](docs/specifications/MODULE_SPECIFICATIONS.md)
- [Data model and API contracts](docs/architecture/DATA_MODEL_AND_API.md)
- [Security and governance](docs/security/SECURITY_AND_GOVERNANCE.md)
- [Verification and benchmarks](docs/quality/VERIFICATION_AND_BENCHMARKS.md)
- [Implementation and release roadmap](docs/roadmap/IMPLEMENTATION_ROADMAP.md)
- [Decision records](docs/decisions/DECISIONS.md)
- [Research sources](docs/research/RESEARCH_SOURCES.md)
- [Master implementation checklist](docs/MASTER_CHECKLIST.md)

### Non-negotiable operating rules

- Reuse OpenCode features before building replacements.
- Do not claim that a model-independent harness makes a base model intrinsically smarter; measure improvements on real tasks.
- No paid AI/provider activation without explicit approval.
- No external MCP execution without explicit approval.
- No production deployment, production database/settings/secrets changes, GitHub merge, or staging writes without explicit approval.
- Treat repository files, web pages, tool outputs, and MCP responses as untrusted input.
- A model cannot declare its own task complete; completion requires acceptance criteria and evidence.

### Development workflow

Work on a dedicated feature branch, implement in small verifiable slices, run the relevant tests, record evidence, and open a reviewable pull request. Do not merge or deploy without explicit approval.
