# Deployment Guide (canonical entry point)

Status: local loopback deployment TESTED; production BLOCKED. Substantive
doc: [`DEPLOYMENT_AND_OPERATIONS.md`](DEPLOYMENT_AND_OPERATIONS.md). Run
locally: `node scripts/ui.mjs [port]` (binds 127.0.0.1 only). CI:
`.github/workflows/ioais-core-tests.yml` (tests only — intentionally no
deploy step). Production deployment, external MCP, and any non-loopback
exposure require separate explicit Owner approval and authenticated
identities (see `SECURITY_ARCHITECTURE.md` residual risk S3). Nothing has
been deployed; the Session 2 branch is not pushed.
