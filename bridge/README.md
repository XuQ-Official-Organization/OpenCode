# AûXQént Termux Bridge — Phase 0 Doctor

This first code slice is deliberately read-only. It does not start, stop, restart, configure, or send prompts to OpenCode. It only requests the documented `GET /api/info` endpoint and reports a small, redacted health summary.

## Requirements

- Node.js 20 or newer.
- Existing OpenCode server already running.
- Default endpoint: `http://127.0.0.1:4096`.

## Run diagnostics

From this directory:

```sh
npm run doctor
```

If the server uses a different local address:

```sh
OPENCODE_URL=http://127.0.0.1:4096 npm run doctor
```

If the server requires HTTP Basic authentication, set the password through the environment without putting it in a command argument or repository file:

```sh
read -s OPENCODE_PASSWORD
export OPENCODE_PASSWORD
npm run doctor
unset OPENCODE_PASSWORD
```

OpenCode V2 uses the username `opencode`; `OPENCODE_PASSWORD` is the documented password variable. The doctor never prints the password or authorization header.

## Exit codes

- `0`: healthy V2 server.
- `1`: server unavailable, authentication required, or non-success response.
- `2`: invalid or unsafe URL.
- `3`: reachable server, but V2 compatibility was not established.

## Safety

- Only HTTP GET to `/api/info`.
- No session creation, prompt submission, workspace access, provider inspection, or tool execution.
- Non-loopback HTTP is rejected.
- No credentials are written to disk.
- Output intentionally excludes server paths, environment variables, provider data, and secrets.

This is not yet the background task bridge or one-time installer. Those depend on confirming the actual Termux Node version, OpenCode server version, authentication mode, and Android process constraints. Do not treat a successful doctor check as authorization for task execution.
