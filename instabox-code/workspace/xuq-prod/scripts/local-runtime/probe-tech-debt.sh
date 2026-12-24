#!/usr/bin/env bash
# Runtime evidence probes for capability #35 Technical Debt Management
# (migration 0044 vertical slice).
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

echo "=== register reads + validation gates ==="
probe 200 GET /api/tech-debt "" "#35 register + counts"
probe 400 POST /api/tech-debt '{}' "" "#35 invalid-item rejection"
probe 400 POST /api/tech-debt '{"title":"x","severity":"apocalyptic"}' "" "#35 invalid-severity rejection"

echo "=== lifecycle ==="
ITEM=$(curl -s -m 10 -X POST -H "$H_OWNER" -H "Content-Type: application/json" -H "Origin: $base" \
  -d '{"title":"Replace legacy route shim","area":"API","severity":"high","description":"Deprecated during v2 consolidation.","source_ref":"probe/ref-1"}' \
  "$base/api/tech-debt" | jsonid "['item']['id']")
[ -n "$ITEM" ] && { PASS=$((PASS+1)); echo "ok   201 POST   /api/tech-debt ($ITEM)"; } || { FAIL=$((FAIL+1)); echo "FAIL create: $(head -c 120 /tmp/xuq-probe.json)"; }
probe 200 GET "/api/tech-debt?severity=high&status=open" "" "#35 filtered read"
probe 200 GET "/api/tech-debt/$ITEM/events" "" "#35 event history (created)"
probe 200 PATCH "/api/tech-debt/$ITEM" '{"status":"mitigated","note":"Shim removed in v2.3."}' "#35 status transition"
probe 200 GET "/api/tech-debt/$ITEM/events" "" "#35 event history (status_changed)"
probe 400 PATCH "/api/tech-debt/$ITEM" '{"status":"bogus"}' "" "#35 invalid-status rejection"
probe 404 PATCH /api/tech-debt/00000000-0000-0000-0000-000000000000 '{"status":"open"}' "" "#35 unknown-item rejection"

echo "=== counts reflect lifecycle ==="
curl -s -H "$H_OWNER" "$base/api/tech-debt" | python3 -c "
import json,sys
d=json.load(sys.stdin); c=d['counts']
assert c['total']>=1 and c['by_status']['mitigated']>=1, c
print('ok   counts:', c['total'], 'total,', c['by_status']['mitigated'], 'mitigated')" && PASS=$((PASS+1)) || { FAIL=$((FAIL+1)); echo "FAIL counts"; }

echo "=== operator mutation boundary (operator allowed per policy) ==="
H_OP="Cookie: xuq_cloudflare_session=$operator_session"
printf 'expect201 POST tech-debt (operator) -> '; curl -s -m 10 -o /dev/null -w '%{http_code}\n' -X POST -H "$H_OP" -H "Content-Type: application/json" -H "Origin: $base" -d '{"title":"Operator probe debt","severity":"low"}' "$base/api/tech-debt"

echo "=== viewer read-only boundary ==="
echo "(viewer session not seeded; policy unit tests cover the viewer denial)"

echo "probe-tech-debt: $PASS pass, $FAIL fail"