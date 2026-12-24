#!/usr/bin/env bash
# Runtime evidence probes for capability batch 13 (IDs 153-164, Monitoring and
# Reliability). #155/#156/#158/#161-164 recorded as genuinely unimplemented
# (inventory); they enter the Phase 3 queue.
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
jsonid() { python3 -c "import json,sys
try: print(json.load(sys.stdin)$1)
except Exception: print('')"; }

echo "=== #153/#154/#157 monitoring center + availability + DB health ==="
probe 200 GET /api/monitoring/overview "" "#153/#154/#157 overview (D1 + provider checks)"
probe 200 GET /api/operations "" "#154/#157 operations diagnostics"
probe 200 GET /api/provider-sync-state "" "#154 sync state"

echo "=== #159/#160 incident lifecycle (evaluation-driven contract) ==="
probe 200 GET /api/monitoring/incidents "" "#159/#160 incident list"
# No manual incident-creation route exists by contract: incidents arise from
# POST /api/monitoring/evaluate health checks or security-event correlation.
# Status-transition logic is covered by tests/monitoring.test.mjs.
probe 404 PATCH /api/monitoring/incidents/00000000-0000-0000-0000-000000000000 '{"status":"acknowledged"}' "" "#160 unknown-incident transition rejection"
probe 404 GET "/api/monitoring/incidents/00000000-0000-0000-0000-000000000000/events" "" "#159 unknown-incident events rejection"

echo "=== #159 evaluate + alert correlation ==="
probe 200 POST /api/monitoring/evaluate '{}' "" "#159 health evaluation"

echo "batch13 probes: $PASS pass, $FAIL fail"