#!/usr/bin/env bash
# Runtime evidence probes for capability batch 19 (IDs 214-224, Platform
# Extensibility). #219 (Webhook Management) and #223 (Platform Version
# Management) confirmed genuinely unimplemented (zero source hits); Phase 3 queue.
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

echo "=== #214/#215/#222 registries + capability discovery ==="
probe 200 GET /api/mcp "" "#214/#215 provider/MCP registry catalog"
probe 200 GET /api/ai-providers "" "#215 adapter catalog definitions"
probe 200 GET "/api/resources?limit=5" "" "#216/#222 resource registry + search surface"

echo "=== #217 custom workflows ==="
probe 200 GET /api/automations "" "#217 workflow registry"

echo "=== #218/#221 API + configuration management ==="
# Preferences are PATCH-only; the current values surface through /api/admin.
probe 404 GET /api/admin/preferences "" "#221 preferences are PATCH-only (no GET route)"
probe 404 PATCH /api/admin '{"x":1}' "" "#218 admin root has no mutation route (GET-only surface)"
probe 200 PATCH /api/admin/notifications '{"tasks":true,"approvals":true,"security":true,"automation":true,"announcements":true}' "" "#221 notification preference update"
# Rate-limit guard behavior is covered by tests/rate-limit.test.mjs and the
# same-origin/operator gates verified in batches 9/14; not re-triggered here
# to avoid exhausting the scratch workspace's rate buckets.

echo "=== #224 upgrade compatibility ==="
probe 200 GET /api/operations "" "#224 integrity diagnostics (schema source)"

echo "batch19 probes: $PASS pass, $FAIL fail"