# Test Strategy (canonical entry point)

Status: TESTED (local suite). Substantive doc:
[`TESTING_AND_ACCEPTANCE.md`](TESTING_AND_ACCEPTANCE.md). Command:
`npm test` in `packages/independent-ai-system` (`node --test test/*.test.mjs`),
plus `npm run check` (syntax gate, run in CI). Phase 0 reproduced 63/63,
then 69/69 after contract fixes; evidence pack embeds the executed summary
(never hand-typed) and exits 1 on test failure. Real temp SQLite DBs and a
real loopback HTTP server; no network. CI workflow (content-verified,
unexecuted remotely): `.github/workflows/ioais-core-tests.yml`. One
contention flake (62/63) was observed once during a background loop —
recorded in `audit/PHASE0_BASELINE.md`, UNVERIFIED root cause.
