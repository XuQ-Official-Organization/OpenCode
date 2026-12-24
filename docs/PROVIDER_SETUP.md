# Provider Setup & 24/7 Availability Guide

## Overview
This document captures the complete setup for achieving 24/7 availability with large storage by adding all providers and servers. It covers server providers, storage providers, content sync, and troubleshooting.

---

## Server Providers (Compute)

| Provider | Tier | Role | Status |
|---|---|---|---|
| **render.com** | MAIN | Active writer, serves all client traffic | Active (spins down after inactivity) |
| **railway.app** | BACKUP | Standby, 500 MB persistent volume | Active deployment, content ready |
| **instabox** | TEMPORARY | Local sandbox, no public HTTPS endpoint | Not in failover path |
| **redu.cloud** | BACKUP | Always-on free tier, block storage | Registered, UNVERIFIED |
| **wispbyte.com** | TEMPORARY | Free 24/7 hosting, no persistent volume | Registered, UNVERIFIED |

### Failover Path
```
User → Cloudflare Worker (Ingress Proxy)
         ├──► Render (MAIN) ──► serves traffic
         ├──► Railway (BACKUP) ──► failover when Render down
         ├──► redu.cloud (BACKUP) ──► extra failover
         └──► wispbyte (TEMPORARY) ──► last resort
```

---

## Storage Providers (Content Sync)

| Provider | Env Vars | rclone.conf Section | Status |
|---|---|---|---|
| **Backblaze B2** | `CONTENT_B2_REMOTE`, `CONTENT_B2_KEY_ID`, `CONTENT_B2_APP_KEY` | `[b2]` | Primary, download cap exceeded (1 GB/day free tier) |
| **Mega** | `CONTENT_SECONDARY_REMOTES`, `CONTENT_SECONDARY_USER/PASS` | `[mega]` | Fallback 1, synced successfully (test data) |
| **Dropbox** | `CONTENT_DROPBOX_TOKEN` | `[dropbox]` | Configured, not populated |
| **Proton Drive** | `CONTENT_PROTON_USER`, `CONTENT_PROTON_PASS`, `CONTENT_PROTON_REMOTE` | `[protondrive]` | Configured, not populated |
| **pCloud** | `CONTENT_PCLOUD_USER`, `CONTENT_PCLOUD_PASS` | `[pcloud]` | Configured, not populated |

---

## Content Sync Flow

```
1. Server boots
2. railway-start.sh runs
   ├── Install rclone (via Dockerfile or best-effort download)
   ├── Generate rclone.conf (from env vars)
   └── Run bootstrap_sync()
       ├── Try B2 (primary) → if fail, try Mega → if fail, try Dropbox → ...
       └── If any succeeds → content ready → /readyz = "ok"
3. Start watcher (periodic sync)
4. Start OpenCode server (port 4096)
```

### Key Flag: `--skip-if-ready`
- If content already exists on the volume → skip download → no cap usage
- Only downloads on first boot or after volume wipe

---

## Issues Encountered & Fixes

### 1. rclone Missing in Container
- **Problem**: `spawnSync rclone ENOENT` — rclone not installed in Railway container
- **Fix**: Added Dockerfile with `node:22-slim` + apt-get rclone installation
- **File**: `packages/remote-coordinator/Dockerfile`

### 2. `RCLONE_DIR: unbound variable`
- **Problem**: `set -u` caused script to crash when rclone was already installed (RCLONE_DIR only defined inside `if` block)
- **Fix**: Changed `export PATH="$HOME:$RCLONE_DIR:$PATH"` to `export PATH="$HOME:${RCLONE_DIR:-}:$PATH"`
- **File**: `packages/remote-coordinator/railway-start.sh`

### 3. `ERR_UNKNOWN_BUILTIN_MODULE: node:sqlite`
- **Problem**: Dockerfile used `node:20-slim` but `node:sqlite` requires Node.js 22+
- **Fix**: Upgraded to `node:22-slim`
- **File**: `packages/remote-coordinator/Dockerfile`

### 4. Bootstrap Line Continuation Bug
- **Problem**: `--no-git` was on a separate line, causing it to execute as a separate command
- **Fix**: Fixed line continuation in `bootstrap_sync()` and `watch()` functions
- **File**: `packages/remote-coordinator/railway-start.sh`

### 5. B2 Download Cap Exceeded
- **Problem**: B2 free tier download cap is 1 GB/day, exceeded by previous sync operations
- **Impact**: Bootstrap from B2 returns 403, content not downloadable
- **Workaround**: Wait for daily reset (midnight UTC), then 1st boot will succeed
- **Note**: After 1st successful boot, `--skip-if-ready` prevents re-downloading

---

## Authentication Chain

```
OpenCode App → Ingress Proxy (Cloudflare Worker)
                  ↓ (x-origin-auth header with COORD_INGRESS_TOKEN)
              Railway Backend (OpenCode server)
                  ↓ (OPENCODE_SERVER_PASSWORD)
              OpenCode binary (port 4096)
```

### Required Env Vars
- `OPENCODE_SERVER_PASSWORD` — password for OpenCode client connection
- `COORD_INGRESS_TOKEN` — token between Worker and Railway
- `CONTENT_KEY_B64` — 32-byte base64 encryption key for content sync
- `CONTENT_B2_REMOTE` — B2 bucket name (e.g., `b2:OpenCode-App-Backup`)
- `CONTENT_B2_KEY_ID` — B2 application key ID
- `CONTENT_B2_APP_KEY` — B2 application key

---

## File Structure on Server

```
/data/
├── .content-sync/
│   ├── store/              ← Synced content (encrypted)
│   │   ├── current.json    ← Manifest (file list + hashes)
│   │   ├── manifests/      ← Version history
│   │   └── objects/        ← Encrypted file blobs
│   └── rclone.conf         ← Cloud storage credentials
├── .content-sync-store/    ← Local content (source of truth)
├── opencode/               ← OpenCode data
├── config/opencode/        ← OpenCode config
├── logs/                   ← Startup logs
└── home/                   ← User home (content roots)
```

---

## Current Status (as of 2026-12-24)

| Component | Status |
|---|---|
| Deployment | SUCCESS |
| `/readyz` (Railway) | `"content ready"` ✅ |
| `/readyz` (Ingress) | `"ready": true` ✅ |
| rclone | Installed (`v1.76.1`) ✅ |
| Content sync | B2 failed (cap), Mega synced (test data) |
| Server providers | 5 registered, 2 active (Render + Railway) |
| Storage providers | 5 configured, 2 active (B2 + Mega) |

### Remaining (Non-Blocking)
- B2 download cap exceeded — wait for daily reset (midnight UTC)
- Mega only has test data — needs real content sync
- Dropbox/Proton/pCloud configured but not populated
- `OPENCODE_SERVER_PASSWORD` needed for client connection

---

## Troubleshooting

### 401 Connection Error
- Check `OPENCODE_SERVER_PASSWORD` in Railway dashboard
- Use that password in OpenCode client when connecting

### Empty Content After Server Switch
- B2 download cap may be exceeded → wait for daily reset
- After reset, 1st boot will download content from B2
- `--skip-if-ready` ensures content persists across restarts

### rclone Not Found
- Check Dockerfile is being used (Railway should detect it)
- Verify `/usr/local/bin/rclone` exists in container
- Check `rclone-install.log` in `/data/logs/`

---

## Key Files

| File | Purpose |
|---|---|
| `packages/remote-coordinator/Dockerfile` | Pre-installs rclone + Node.js 22 |
| `packages/remote-coordinator/railway-start.sh` | Startup script (rclone install, config gen, bootstrap, serve) |
| `packages/remote-coordinator/render-start.sh` | Same as railway-start.sh for Render |
| `packages/remote-coordinator/src/provider-registry.mjs` | Server provider records (5 providers) |
| `packages/remote-coordinator/src/content-sync/orchestrator.mjs` | Content sync logic (bootstrap, sync, watch) |
| `packages/remote-coordinator/bin/content-sync.mjs` | CLI for content sync |
| `packages/remote-coordinator/worker-failover.js` | Cloudflare Worker failover logic |
| `render.yaml` | Render deployment config |

---

*Last updated: 2026-12-24*
*Branch: feat/remote-coordinator*
*Latest commit: 7c52f08*