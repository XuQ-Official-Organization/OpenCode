#!/usr/bin/env bash
# Security-boundary runtime probes (evidence for the shared workspace route
# policy, CSRF boundary and session gate that guard every capability slice):
#   1. CSRF: mutations without/with foreign Origin are rejected.
#   2. Session gate: unauthenticated mutations are rejected.
#   3. Role enforcement: operator sessions pass operator-level mutations but
#      are rejected (403 owner_required) on owner-only operations; owner
#      sessions pass operator-level mutations (hierarchy positive controls).
set -uo pipefail
cd "$(dirname "$0")/../.."
. scripts/local-runtime/.session.env
bash scripts/local-runtime/touch.sh
H_OWNER="Cookie: xuq_cloudflare_session=$owner_session"
H_OPERATOR="Cookie: xuq_cloudflare_session=$operator_session"
TS=$(date +%s)
PASS=0; FAIL=0
probe() { # probe <expect-code> <header-cookie> <method> <path> [origin|NONE] [data] [label]
  local expect="$1" cookie="$2" method="$3" path="$4" origin="${5:-$base}" data="${6:-}" label="${7:-$3 $4}"
  local args=(-s -m 15 -o /tmp/xuq-probe21.json -w '%{http_code}' -X "$method" -H "$cookie")
  if [ -n "$origin" ] && [ "$origin" != "NONE" ]; then args+=(-H "Origin: $origin"); fi
  if [ "$method" != "GET" ]; then args+=(-H "Content-Type: application/json"); fi
  if [ -n "$data" ]; then args+=(-d "$data"); fi
  local code; code=$(curl "${args[@]}" "$base$path")
  if [ "$code" = "$expect" ]; then PASS=$((PASS+1)); printf 'ok   %s %-6s %s\n' "$code" "$method" "$label";
  else FAIL=$((FAIL+1)); printf 'FAIL %s(expected %s) %-6s %s %s\n' "$code" "$expect" "$method" "$label" "$(head -c 130 /tmp/xuq-probe21.json)"; fi
}
probe_code() { # probe_code <expect-code-field> <label>
  local code; code=$(python3 -c "import json; print(json.load(open('/tmp/xuq-probe21.json')).get('code',''))" 2>/dev/null || echo "")
  if [ "$code" = "$1" ]; then PASS=$((PASS+1)); printf 'ok   code=%s %s\n' "$code" "$2";
  else FAIL=$((FAIL+1)); printf 'FAIL code=%s(expected %s) %s\n' "$code" "$1" "$2"; fi
}

echo "=== CSRF boundary (same-origin JSON required for every mutation) ==="
probe 403 "$H_OWNER" POST /api/retention-policies NONE "{\"policy_key\":\"csrf_no_origin_${TS}\",\"data_domain\":\"d\",\"retention_days\":1}" "# CSRF: mutation without Origin header rejected"
probe_code "" "# CSRF: no Origin rejection body"
probe 403 "$H_OWNER" POST /api/retention-policies "http://evil.example" "{\"policy_key\":\"csrf_foreign_${TS}\",\"data_domain\":\"d\",\"retention_days\":1}" "# CSRF: mutation with foreign Origin rejected"

echo "=== Session gate (unauthenticated mutations rejected) ==="
probe 401 "" POST /api/retention-policies "$base" "{\"policy_key\":\"anon_${TS}\",\"data_domain\":\"d\",\"retention_days\":1}" "# Session: unauthenticated mutation rejected"

echo "=== Role enforcement: operator tier ==="
probe 201 "$H_OPERATOR" POST /api/retention-policies "$base" "{\"policy_key\":\"operator_ok_${TS}\",\"data_domain\":\"audit_events\",\"retention_days\":90}" "# Role: operator passes operator-level mutation (positive control)"
probe 403 "$H_OPERATOR" POST /api/import "$base" '{}' "# Role: operator rejected on owner-only /api/import"
probe_code "owner_required" "# Role: owner-only denial carries owner_required code"
probe 403 "$H_OPERATOR" POST /api/approvals/probe-nonexistent/decision "$base" '{"decision":"approve"}' "# Role: operator rejected on owner-only approval decision"
probe_code "owner_required" "# Role: approval-decision denial carries owner_required code"

echo "=== Role enforcement: owner tier positive controls ==="
probe 201 "$H_OWNER" POST /api/retention-policies "$base" "{\"policy_key\":\"owner_ok_${TS}\",\"data_domain\":\"audit_events\",\"retention_days\":180}" "# Role: owner passes operator-level mutation (hierarchy)"
probe 200 "$H_OWNER" GET /api/retention-policies NONE "" "# Role: owner reads the register both sessions contributed to"

echo ""
echo "=== probe-batch21 summary: PASS=$PASS FAIL=$FAIL ==="
[ "$FAIL" -eq 0 ]