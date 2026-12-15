# Hermes Agent Integration Architecture

Status: PARTIAL — adapter implemented and unit-tested (L2, injected spawn
double); real execution NOT IMPLEMENTED.
Date: 2026-12-16. Evidence: L2 for `src/hermes-adapter.mjs` (invocation
builder, output parser/classifier, timeout/cancel runner). L3 only against
a real pinned Hermes runtime in an approved environment. No live execution
is authorized by this document.

## Investigated runtime facts (local installation, verified 2026-12-16)

- Hermes Agent `v0.23.6+canary.20261204T064749Z` (canary build, apt install)
  present on this device as the `hermes` CLI. A canary build must be
  version-pinned and re-qualified before any release reliance.
- One-shot execution surface: `hermes chat --query-file <path> --oneshot`
  (query read from file; nothing is shell-interpreted), `--format
  text|stream-json`, `-t/--toolsets`, `--safe-mode`, `--run-budget SECONDS`,
  `--max-turns N`, `-m/--model`, `--provider`, `--in DIR`, `--resume`.
- Kanban: durable SQLite-backed task board shared across profiles; tasks
  are claimed atomically, support dependencies, run in isolated
  workspaces, and are executed by a named profile (`hermes kanban …`).
- Emergency stop exists: `hermes pause` / `hermes resume`.
- External secret sources are a Hermes feature (`hermes secrets`,
  Bitwarden/1Password), plus an egress credential-injection firewall
  (`hermes egress`). These are Hermes-side mechanisms; the coordinator
  must not copy provider credentials into `~/.hermes/.env` (see below).

NOT verified (must not be invented): any HTTP/REST agent API, auth model
for programmatic invocation beyond the CLI, or stability guarantees of
the canary build. The adapter therefore targets the documented CLI
one-shot surface first; kanban/gateway surfaces are candidates only after
their lifecycle/auth semantics are verified on the pinned version.

## Architecture

```
Coordinator (authority: ledger, approvals, quota, scheduling, audit)
   |
   | durable task id + approved scope (ledger record)
   v
Hermes adapter (src/hermes-adapter.mjs, planned)
   - validates invocation against coordinator policy
   - spawns hermes via injected spawn (no shell), query via --query-file
   - hard timeout (--run-budget + supervisor kill), SIGTERM->SIGKILL cancel
   - parses stream-json/text output; classifies failures; redacts secrets
   - records every transition/provenance in the ledger audit log
   |
   v
Hermes runtime (pinned version, qualified node, least-privilege toolsets)
```

Invariants:

1. The coordinator remains the sole authority for task ownership,
   approval, scheduling, quota, and audit. Hermes never bypasses
   coordinator approval rules; sensitive Hermes tasks require the same
   server-side, atomically-consumed approval as any sensitive operation.
2. Every Hermes execution carries the durable coordinator task id;
   Hermes session ids (when present) are recorded as provenance, never
   as ownership truth. The coordinator ledger — not Hermes kanban/state —
   is authoritative for this system. (If Hermes kanban is used later, it
   is a downstream execution board mirrored from ledger decisions.)
3. Cancellation: coordinator cancel/timeout kills the Hermes process
   (SIGTERM, grace, SIGKILL) and marks the ledger task accordingly;
   unconfirmed exit fails closed (`FAIL_CLOSED_NO_PROMOTE`-style: never
   assume the worker stopped).
4. Tool access is least-privilege: explicit `--toolsets` allow-list from
   coordinator policy, `--safe-mode` default, no `--yolo`, no shell
   string interpolation (argv array + `--query-file` only).
5. No credential copying: provider credentials are **never** copied into
   `~/.hermes/.env` or duplicated for convenience, and never passed as
   `--api-key` argv. Hermes uses its own authentication / external secret
   sources configured by the operator; the coordinator brokers only
   narrowly-scoped, temporary, task-bound values where a verified Hermes
   injection mechanism exists. Secrets never appear in prompts, logs,
   task output, or errors (output passes the shared redactor).
6. No paid models/services silently: model/provider selection comes from
   coordinator policy + provider registry quota state; CRITICAL+ quota
   states block new Hermes assignments exactly like other providers; no
   automatic paid fallback (Hermes-side fallback chains must be disabled
   or policy-mapped, never free-running).
7. External MCP execution stays disabled unless explicitly approved;
   Hermes toolsets that reach MCP servers are treated as MCP activation.
8. Repository-aware work runs in an isolated worktree/dir (`--in`,
   `--worktree` after verification) owned by the task; results are
   verified by the coordinator before any merge/promotion step.

## Discovery / compatibility validation

Before first real use on a node, the adapter verifies: `hermes --version`
matches the pinned build, `hermes chat --help` surface contains the
expected flags, a harmless `--oneshot` smoke query succeeds under quota,
and toolsets resolve. Any mismatch fails closed (task refused, ledger
audit entry written).

## Failure classification

Timeout, spawn-error, non-zero exit, malformed output, quota-blocked,
cancelled, and policy-denied are distinct ledger outcomes; all feed the
monitor/circuit-breaker machinery. Malformed stream-json never throws
into dispatch and never counts as success.

## Threat model (summary)

- Prompt injection via task content -> toolsets allow-list + safe-mode +
  no auto-approval; Hermes output is untrusted input to the coordinator.
- Credential leakage -> no argv secrets, no env-file copying, redaction
  of all surfaced output/errors, external secret sources only.
- Runaway execution/cost -> run-budget + max-turns + quota gating +
  process-group kill + `hermes pause` emergency stop integration.
- Split-brain/duplication -> coordinator ledger lease/epoch rules apply
  to Hermes tasks unchanged; Hermes state is never ownership truth.
- Supply chain -> pinned canary is a risk: pin version+hash, re-qualify
  on change, treat upgrades as attestation events.

## Test plan

1. L2 unit: invocation builder (allow-list/toolset/model validation, no
   `--yolo`/`--api-key`/shell), output parser (text + stream-json,
   malformed input), timeout/cancel via injected spawn double, failure
   classification, redaction of secret-shaped output.
2. L2 policy: quota CRITICAL+ blocks submit; missing/expired approval
   blocks sensitive toolsets; consumed approval cannot replay.
3. L3 (approved env only): real pinned Hermes one-shot smoke task,
   cancellation latency, kanban-surface evaluation if adopted.
4. L4/L5: staging/production verification per runbook gates.

## First implementation increment (DONE, L2)

`src/hermes-adapter.mjs`: pure invocation builder (`buildHermesInvocation`:
explicit non-empty toolset allow-list, policy model/provider tokens,
always `--safe-mode`, forbidden flags `--yolo/--api-key/--base-url/
--accept-hooks` refused, query via `--query-file` only) + output
parser/classifier (malformed output never counts as success) +
injected-spawn runner (`shell:false`, bounded output, run-budget timeout
and AbortSignal cancellation with SIGTERM->SIGKILL escalation,
secret-redacted output/stderr). Exported from `src/index.mjs`; 7 unit
tests with a process double. Dispatch wiring (`createHermesDispatcher`)
is implemented: invocation policy -> quota-assignable -> ledger task ->
sensitive-op approval atomically consumed pre-spawn (replay denied) ->
enrolled-worker lease + startRunning -> runner -> fenced ledger complete
only on Hermes success (failures leave the lease to the expiry sweep);
denials are audit-logged and never spawn. Remaining: real pinned-runtime
execution (L3, approved env).
