# Research Sources and Evidence Register

**Status:** Initial source register. Links are references, not proof that every feature has been tested in the installed Termux build.

## OpenCode primary documentation

1. [OpenCode configuration](https://opencode.ai/docs/config/) — providers/models, agents, MCP, permissions, and policy configuration. Consult the installed version before relying on a field or behavior.
2. [OpenCode server plugin API](https://opencode.ai/docs/build/plugins/server) — documented server-side plugin capabilities, session operations, hooks, permissions, tools, and integrations.
3. [OpenCode documentation home](https://opencode.ai/docs/) — authoritative index for current product and integration documentation.
4. [OpenCode GitHub repository](https://github.com/anomalyco/opencode) — source code and release history; inspect the exact tag/version matching the user's installation.

## Research conclusions recorded so far

- OpenCode already provides model/provider selection, agents/subagents, instructions, MCP, tools, plugins/hooks, permissions, sessions, and server/SDK integration. AûXQént should reuse these.
- The differentiating layer is durable cross-session orchestration, project knowledge with provenance, checkpoints/recovery, independent verification, approval governance, event/evidence tracking, and controlled benchmarking.
- More agents do not automatically mean better outcomes; collaboration must be adaptive and benchmarked.
- A harness may improve completion reliability and workflow performance, but cannot guarantee superior raw reasoning to a stronger base model.
- Any claim of outperforming Claude Fable 5.2 requires controlled access and a fair, repeatable benchmark. No such result is claimed here.

## Evidence classification

- **Primary source:** official product documentation or source code for a pinned version.
- **Observed:** behavior reproduced in the user's actual OpenCode environment.
- **Proposed:** architecture or design recommendation not yet implemented.
- **Verified:** passed a documented test with retained evidence.
- **Unverified:** not reproduced or not enough evidence.

## Research maintenance

For each material design choice, record source URL, access date, relevant version, extracted claim, applicability, limitations, and whether behavior was reproduced locally. Re-check documentation when OpenCode updates. Do not copy secrets, personal data, or unlicensed proprietary material into this repository.
