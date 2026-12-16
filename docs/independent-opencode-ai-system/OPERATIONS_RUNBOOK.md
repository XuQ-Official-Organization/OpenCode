# Operations Runbook (canonical entry point)

Status: PARTIAL (local profile). Operations content lives in
[`DEPLOYMENT_AND_OPERATIONS.md`](DEPLOYMENT_AND_OPERATIONS.md). Local ops
surfaces: `GET /api/health`, `GET /api/metrics`, `POST /api/recover`,
`POST /api/admin/degraded` (owner/admin-gated; refuses dispatch while
reads/enqueue continue — fail-closed degraded mode). Process supervision:
`node scripts/supervise.mjs [port] [dbPath]` spawns the console, health-polls
`/api/health`, restarts on exit with deterministic exponential backoff
(1s→30s cap, `scripts/supervise.mjs:backoffMs`, unit-tested); smoke-verified
2026-12-16. Provider probes: `node scripts/probe-providers.mjs [out.json]`
(one models-list request per credentialed provider, no inference calls,
keys never printed; without credentials every provider reports
`UNVERIFIED_NO_CREDENTIALS`). 24/7 claims are NOT
made: current profile is best-effort local (Termux process). Health checks,
restart, quota monitoring, and alerting exist as code/core behaviors;
always-on guarantees require monitoring evidence + deployment approval.
