#!/usr/bin/env bash
# Runtime evidence probes for capability batch 12 (IDs 141-152, Analytics and
# Intelligence). #146 verified in deep-check round 1; #149-152 recorded as
# genuinely unimplemented (inventory).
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

echo "=== #141-#148 analytics surfaces ==="
probe 200 GET /api/analytics/overview "" "#141/#142/#144/#145/#147 overview"
probe 200 GET /api/analytics/projects "" "#143/#144 project analytics"
probe 200 GET /api/analytics/snapshots "" "#141/#148 snapshot list"
probe 201 POST /api/analytics/snapshots '{}' "" "#148 manual snapshot capture"
# Capture tolerates unknown body fields by contract (no strict rejection);
# a second capture proves repeatable snapshot creation.
probe 201 POST /api/analytics/snapshots '{"note":"second capture"}' "" "#148 repeatable capture"

echo "=== operator reads allowed ==="
H_OP="Cookie: xuq_cloudflare_session=$operator_session"
printf 'expect200 GET analytics/overview (operator) -> '; curl -s -m 10 -o /dev/null -w '%{http_code}\n' -H "$H_OP" "$base/api/analytics/overview"

echo "batch12 probes: $PASS pass, $FAIL fail"