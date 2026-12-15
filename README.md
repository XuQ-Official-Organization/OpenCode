# OpenCode

## AûXQént Intelligence System

This repository is the source of truth for the AûXQént Intelligence System: a model-independent intelligence and execution control plane built around OpenCode as its initial execution runtime.

The goal is not to clone OpenCode's existing features. AûXQént adds durable cross-session task orchestration, project memory, evidence-based verification, recovery, governance, observability, and measurable harness improvements while reusing OpenCode's model, agent, tool, MCP, permission, plugin, session, and server capabilities.

### Current status

**Foundation documentation and the Termux bridge are in active implementation.** The bridge now has a guided CLI, GitHub App Device Flow, encrypted credential and task stores, replay-safe GitHub task intake, a foreground poller, and a guarded OpenCode V2 queue-only adapter. Automated tests cover the core modules using mocked GitHub/OpenCode APIs.

The bridge source passes 167/167 automated tests on Node.js 20 and 22, but it has not yet been enrolled against the live GitHub App, paired with the user's actual Termux server, or verified in the Android OpenCode companion app. No actual project task has been started.

No capability should be treated as implemented, tested, deployed, or production-ready unless an implementation record and verification evidence explicitly say so.

### Start here

- [Master strategy and complete execution plan](docs/MASTER-STRATEGY-AND-EXECUTION-PLAN.md)
- [Competitive performance plan: Fable 5.2 and Astra 6.3](docs/COMPETITIVE-PERFORMANCE-PLAN.md)
- [Pre-coding research and decision gates](docs/PRE-CODING-RESEARCH-AND-DECISION-GATES.md)
- [Termux one-time connection bridge](docs/integration/TERMUX_ONE_TIME_BRIDGE.md)
- [Android-first Termux bridge quick start](docs/integration/BRIDGE_ANDROID_QUICK_START.md)
- [One-time Termux bootstrap specification](docs/integration/TERMUX_BOOTSTRAP_SPEC.md)
- [Bridge package, CLI, and installation guide](bridge/README.md)
- [GitHub App least-privilege setup](docs/integration/GITHUB_APP_SETUP.md)
- [GitHub task inbox protocol and encrypted receipt](docs/integration/GITHUB_TASK_INBOX_PROTOCOL.md)
- [Python sender contract for encrypted tasks](docs/integration/TASK_ENCRYPTION_INTEROP.md)
- [OpenCode V2 adapter contract](docs/integration/OPENCODE_V2_ADAPTER.md)
- [Bridge security model](docs/security/BRIDGE_SECURITY_MODEL.md)
- [Bridge completion checklist](docs/integration/BRIDGE_COMPLETION_CHECKLIST.md)
- [Bridge security review and residual risks](docs/integration/BRIDGE_SECURITY_REVIEW.md)

### Product and architecture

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
