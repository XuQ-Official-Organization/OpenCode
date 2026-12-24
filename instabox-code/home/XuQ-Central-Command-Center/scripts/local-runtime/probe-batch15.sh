#!/usr/bin/env bash
# Runtime evidence probes for capability batch 15 (IDs 177-186, Administration
# and Governance). #182 (Access Reviews) verified earlier; #183 (Data Retention
# Policies) confirmed genuinely unimplemented (zero source hits).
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

echo "=== #177/#186 user + configuration governance ==="
probe 200 GET /api/admin "" "#177/#186 admin control plane"
probe 400 PATCH /api/admin/profile '{}' "" "#177 invalid-profile rejection"
probe 400 PATCH /api/admin/preferences '{}' "" "#186 invalid-preference rejection"
probe 200 GET /api/admin/overview "" "#177/#186 admin overview"

echo "=== #178/#179 org membership + roles (governance verified in batches 2/9) ==="
probe 200 GET /api/organization-memberships "" "#178 membership discovery"
probe 200 GET /api/organization-context "" "#178 org context"

echo "=== #181/#185 approval rules + audit logs ==="
probe 200 GET /api/approvals "" "#181 approval lifecycle"
probe 200 GET "/api/audit-events?limit=5" "" "#185 audit trail"
probe 200 GET /api/audit-events/export "" "#184/#185 audit export"

echo "=== #184 compliance evidence (backup export verified batch 3) ==="
probe 200 GET /api/export "" "#184 backup envelope export"

echo "=== operator boundary on admin mutations ==="
H_OP="Cookie: xuq_cloudflare_session=$operator_session"
printf 'expect403 PATCH admin/profile (operator) -> '; curl -s -m 10 -o /dev/null -w '%{http_code}\n' -X PATCH -H "$H_OP" -H "Content-Type: application/json" -H "Origin: $base" -d '{}' "$base/api/admin/profile"; echo

echo "batch15 probes: $PASS pass, $FAIL fail"