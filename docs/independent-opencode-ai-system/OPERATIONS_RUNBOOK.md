# Operations Runbook (canonical entry point)

Status: PARTIAL (local profile). Operations content lives in
[`DEPLOYMENT_AND_OPERATIONS.md`](DEPLOYMENT_AND_OPERATIONS.md). Local ops
surfaces: `GET /api/health`, `GET /api/metrics`, `POST /api/recover`,
`POST /api/admin/degraded` (owner/admin-gated; refuses dispatch while
reads/enqueue continue — fail-closed degraded mode). 24/7 claims are NOT
made: current profile is best-effort local (Termux process). Health checks,
restart, quota monitoring, and alerting exist as code/core behaviors;
always-on guarantees require monitoring evidence + deployment approval.
