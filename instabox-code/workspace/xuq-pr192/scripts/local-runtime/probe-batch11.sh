#!/usr/bin/env bash
# Runtime evidence probes for capability batch 11 (IDs 131-140, MCP and External
# Integrations). #138/#139 recorded as genuinely unimplemented (inventory).
set -uo pipefail
cd "$(dirname "$0")/../.."
. scripts/local-runtime/.session.env
bash scripts/local-runtime/touch.sh
H_OWNER="Cookie: xuq_cloudflare_session=$owner_session"
PASS=0; FAIL=0
probe() { # probe <expect-code> <method> <path> [data] [label]
  local expect="$1" method="$2" path="$3" data="${4:-}" label="${5:-$2 $3}"
  local args=(-s -m 15 -o /tmp/xuq-probe.json -w '%{http_code}' -X "$method" -H "$H_OWNER")
  if [ "$method" != "GET" ]; then args+=(-H "Content-Type: application/json" -H "Origin: $base"); fi
  if [ -n "$data" ]; then args+=(-d "$data"); fi
  local code; code=$(curl "${args[@]}" "$base$path")
  if [ "$code" = "$expect" ]; then PASS=$((PASS+1)); printf 'ok   %s %-6s %s\n' "$code" "$method" "$label";
  else FAIL=$((FAIL+1)); printf 'FAIL %s(expected %s) %-6s %s %s\n' "$code" "$expect" "$method" "$label" "$(head -c 130 /tmp/xuq-probe.json)"; fi
}
UNKNOWN=00000000-0000-0000-0000-000000000000

echo "=== #131/#132/#133/#140 registry, directory, health, audit ==="
probe 200 GET /api/mcp "" "#131/#133/#140 MCP overview (servers included)"
# Server list surfaces through the /api/mcp overview; dedicated GET list routes do not exist.
probe 404 GET /api/mcp/servers "" "#131 no dedicated GET list route (overview contract)"

echo "=== #134/#135/#136 registration, permissions, tools (approval-gated) ==="
# MCP server registration and tool writes require an exact-target approval even for the Owner.
probe 403 POST /api/mcp/servers '{}' "" "#131/#134 approval gate on server registration"
probe 403 POST /api/mcp-servers '{}' "" "#134 approval gate (alias route)"
# Credential PUT validates payload before connection lookup (validation-first contract).
probe 400 PUT /api/mcp/servers/$UNKNOWN/credential '{"api_key":"probe"}' "" "#135 credential payload validation"
probe 403 POST /api/mcp/servers/$UNKNOWN/tools '{}' "" "#136 approval gate on tool registration"
probe 404 GET /api/mcp/tools/$UNKNOWN/preview "" "#136 unknown-tool preview rejection"

echo "=== #137 revocation + external action approval boundary ==="
probe 404 POST /api/mcp/servers/$UNKNOWN/revoke '{}' "" "#135/#137 unknown-server revoke rejection"
# No MCP executor/dispatch route exists; external execution stays disabled by design.

echo "=== operator boundary (MCP mutations owner-only per route policy) ==="
H_OP="Cookie: xuq_cloudflare_session=$operator_session"
printf 'expect403 POST /api/mcp/servers (operator) -> '; curl -s -m 10 -o /dev/null -w '%{http_code}\n' -X POST -H "$H_OP" -H "Content-Type: application/json" -H "Origin: $base" -d '{}' "$base/api/mcp/servers"

echo "batch11 probes: $PASS pass, $FAIL fail"