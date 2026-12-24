#!/usr/bin/env bash
# Runtime evidence probes for capability batch 16 (IDs 187-195, Release and
# Deployment Management). #188/#189/#195 confirmed genuinely unimplemented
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

echo "=== #187/#190 release center + build traceability (GitHub gates, no live creds) ==="
probe 404 GET "/api/github/repository-insights?connection_id=00000000-0000-0000-0000-000000000000&repository=x%2Fy&kind=workflow_runs" "" "#187/#190 Actions insight gate"
probe 404 GET "/api/github/repository-insights?connection_id=00000000-0000-0000-0000-000000000000&repository=x%2Fy&kind=artifacts" "" "#190 artifact insight gate"

echo "=== #191/#194 environment + release approvals (policy gates) ==="
probe 200 GET /api/approvals "" "#194 approval lifecycle"
probe 400 POST /api/approvals '{}' "" "#191/#194 invalid-approval rejection"

echo "=== #192/#193 health + rollback readiness ==="
probe 200 GET /api/monitoring/overview "" "#192 health verification source"
probe 400 POST /api/import/preview '{}' "" "#193 restore-preview validation gate"
probe 404 POST /api/import/restore '{}' "" "#193 restore execution owner-flag gate"
probe 200 GET /api/export "" "#193 backup envelope (rollback source)"

echo "batch16 probes: $PASS pass, $FAIL fail"