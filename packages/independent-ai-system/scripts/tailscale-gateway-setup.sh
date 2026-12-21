#!/usr/bin/env bash
# Tailscale gateway exposure (Track B, owner picked Tailscale 2026-12-21).
#
# One-time owner step FIRST (interactive login in your own browser — the
# agent cannot do this for you):
#   sudo tailscale up --hostname=aetherx-gateway
#   → open the printed https://login.tailscale.com/a/... URL and sign in.
#
# Then run this script (idempotent-ish): it exposes the loopback-only
# gateway to YOUR TAILNET ONLY via `tailscale serve` (MagicDNS HTTPS →
# 127.0.0.1:8790). NEVER `tailscale funnel` (that = public internet).
# Rollback: sudo tailscale serve --https=443 off   (or: tailscale down)
set -euo pipefail

if ! tailscale status >/dev/null 2>&1; then
  echo "Tailscale daemon not reachable — is tailscaled running? sudo systemctl enable --now tailscaled" >&2
  exit 1
fi
state="$(tailscale status --json 2>/dev/null | grep -o '"BackendState": *"[^"]*"' | head -1 || true)"
if [[ "$state" != *"Running"* ]]; then
  echo "Not logged in yet ($state). Run: sudo tailscale up --hostname=aetherx-gateway" >&2
  echo "then open the printed login URL in your browser, then re-run this script." >&2
  exit 1
fi

# Serve the gateway HTTPS name → loopback facade. Path /v1/... is preserved.
# </dev/null: non-interactive shells otherwise hang at the serve prompt
# (observed live 2026-12-21 when run from the agent shell).
sudo tailscale serve --bg --https=443 http://127.0.0.1:8790 </dev/null

host="$(tailscale status --json | grep -o '"DNSName": *"[^"]*"' | head -1 | cut -d'"' -f4)"
echo "Gateway is now reachable on your tailnet at: https://${host}v1"
echo "Use that as the OpenCode provider baseURL (same API key still required)."
echo "Teardown: sudo tailscale serve --https=443 off"
