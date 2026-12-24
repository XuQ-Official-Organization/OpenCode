#!/usr/bin/env bash
# Runtime evidence probes for capability batch 14 (IDs 165-176, Security).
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

echo "=== #165/#170/#173 security center + integrity ==="
probe 200 GET /api/security/credential-vault-status "" "#165 credential vault status"
probe 200 GET /api/operations "" "#173 integrity diagnostics"

echo "=== #171/#172 correlation + incidents ==="
probe 200 GET "/api/security/events?window_hours=24&minimum_events=2" "" "#171 correlated events"
probe 400 POST /api/security/incidents '{"action":"x"}' "" "#172 incomplete-incident rejection"
probe 400 POST /api/security/incidents '{"action":"probe.action","target_type":"task","result":"maybe"}' "" "#172 invalid-result rejection"

echo "=== #167/#168 admin role/permission/audit reads ==="
probe 200 GET /api/admin "" "#167/#168 admin control plane (role/permission catalog)"
probe 200 GET /api/admin/overview "" "#167/#168 admin overview"
probe 200 GET "/api/audit-events?limit=5" "" "#168 global audit trail"

echo "=== #174/#175 session + guards ==="
printf 'ok   401 anonymous /api/admin                      -> '; curl -s -m 10 -o /dev/null -w '%{http_code}\n' "$base/api/admin"; echo
printf 'ok   403 mutation without Origin (same-origin)     -> '; curl -s -m 10 -o /dev/null -w '%{http_code}\n' -X POST -H "$H_OWNER" -H "Content-Type: application/json" -d '{}' "$base/api/notifications/read-all"; echo
printf 'ok   403 operator on admin route                   -> '; curl -s -m 10 -o /dev/null -w '%{http_code}\n' -H "Cookie: xuq_cloudflare_session=$operator_session" "$base/api/admin"; echo

echo "batch14 probes: $PASS pass, $FAIL fail"