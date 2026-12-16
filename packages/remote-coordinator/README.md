# @xuqr/remote-coordinator

Provider-neutral coordination core for the remote OpenCode Server
architecture (PR #5 design, PR #6 implementation). Zero dependencies;
Node `>= 24` (`node:sqlite`, built-in fetch/crypto/http).

## Modules
| Module | Purpose |
|---|---|
| `src/ledger.mjs` | SQLite durable task ledger (CAS leases, approvals, fencing epoch, audit) |
| `src/adapters/d1-ledger.mjs` | Same semantics over Cloudflare D1 (`meta.changes`-checked) |
| `src/quota.mjs` / `src/registry.mjs` / `src/scheduler.mjs` | $0 quota states, provider registry/independence, capability placement |
| `src/fencing.mjs` | Layered promotion evaluator (`FAIL_CLOSED_NO_PROMOTE`) |
| `src/providers.mjs` | Multi-provider catalog (10 card-free providers, L1), discovery, records |
| `src/federation.mjs` | Multi-provider federation coordinator (roles, failover, placement, single-writer) |
| `src/adapters/free-compute.mjs` | Free compute adapter contract (`createComputeAdapter`, `defaultHealthProbe`, `defaultQuotaSample`) |
| `src/adapters/free-storage.mjs` | Free storage adapter contract (`createStorageAdapter`, `defaultStorageHealthProbe`) |
| `src/supervisor.mjs` | Pinned-runtime launch plan, preflight, lifecycle, snapshot restore |
| `src/backup.mjs` / `src/adapters/backup-remote.mjs` | VACUUM-INTO snapshots, AES-256-GCM, retention, independent-peer ciphertext contract/read-back/restore verification; optional legacy R2 path |
| `src/ingress.mjs` / `src/ingress-server.mjs` | Endpoint validation; authenticated (optional TLS) loopback proxy |
| `src/broker.mjs` / `src/adapters/github-app-broker.mjs` | Approval-bound scoping; RS256 GitHub App token exchange |
| `src/compute.mjs` | Node qualification (linux-only, measured flags) + safe drain |
| `src/monitor.mjs` / `src/tunnel-config.mjs` | Fail-closed health derivation; cloudflared/OpenTunnel config generation |
| `src/adapters/cloudflare-d1.mjs` / `cloudflare-r2.mjs` | Real REST/SigV4 provider clients (credentials injected at G3) |

## Quick start (local)
```
npm test                                # 371 tests (canonical count: gap matrix)
node bin/staging-rehearsal.mjs          # full suite + CLI scenarios -> PASS/FAIL
node bin/remote-coordinator.mjs --help
```

## Evidence honesty
Modules are L1–L3(local). Peer backup currently has L2 contract/in-memory tests only; a concrete authenticated network transport and qualified independent G2 peer are still required. Real-provider (D1/Worker/GitHub) verification requires user-owned credentials at G3; compute nodes require G2. See
`docs/implementation/IMPLEMENTATION_GAP_MATRIX.md` and `OPERATIONS_RUNBOOK.md`.
Never merge/deploy without explicit approval; strict $0, no paid fallback.