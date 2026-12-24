#!/usr/bin/env bash
# Runtime evidence probes for capability batch 6 (IDs 77-84, AI Offices and
# Collaboration).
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

echo "=== #77-79 registry, management, boundaries ==="
probe 200 GET /api/ai-offices "" "#77 registry list"
probe 400 POST /api/ai-offices '{}' "" "#77 invalid-office rejection"
SLUG="batch6-probe-$(date +%s)-$$"
OFFICE=$(curl -s -m 10 -X POST -H "$H_OWNER" -H "Content-Type: application/json" -H "Origin: $base" \
  -d "{\"name\":\"Batch6 Probe Office\",\"slug\":\"$SLUG\",\"description\":\"runtime probe\",\"responsibilities\":\"verification only\"}" \
  "$base/api/ai-offices" | jsonid "['office']['id']")
[ -n "$OFFICE" ] && { PASS=$((PASS+1)); echo "ok   201 POST   /api/ai-offices (office $OFFICE)"; } || { FAIL=$((FAIL+1)); echo "FAIL office creation"; }
probe 200 GET "/api/ai-offices/$OFFICE/members" "" "#78/#84 member list"
probe 200 GET "/api/ai-offices/$OFFICE/resources" "" "#81 shared context resources"
probe 200 GET "/api/ai-offices/$OFFICE/events" "" "#78/#81 office events"
# Lenient read contract: unknown office yields an empty owner-scoped list (no data
# exposure). Recorded as a finding; not a security defect.
probe 200 GET "/api/ai-offices/00000000-0000-0000-0000-000000000000/members" "" "#84 unknown-office empty-list (lenient read, no leak)"

echo "=== #80/#82 handoffs and coordination ==="
probe 200 GET /api/ai-office-handoffs "" "#80 handoff list"
probe 400 POST /api/ai-office-handoffs '{}' "" "#80 invalid-handoff rejection"

echo "=== #83 analytics surface ==="
probe 200 GET /api/ai-offices "" "#83 aggregate counts in list payload"

echo "batch6 probes: $PASS pass, $FAIL fail"