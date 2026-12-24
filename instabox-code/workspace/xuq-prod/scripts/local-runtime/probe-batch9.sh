#!/usr/bin/env bash
# Runtime evidence probes for capability batch 9 (IDs 109-118, Communications).
# #115 was filled in deep-check round 1.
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

echo "=== #109/#111/#112/#116/#118 conversations ==="
probe 200 GET /api/conversations "" "#109 conversation list"
probe 400 POST /api/conversations '{}' "" "#109 invalid-conversation rejection"
# Conversations bind to a canonical context: task | ai_office | orchestration_plan.
CTX_TASK=$(curl -s -H "$H_OWNER" "$base/api/tasks" | jsonid "['tasks'][0]['id']")
if [ -z "$CTX_TASK" ]; then
  CTX_TASK=$(curl -s -m 10 -X POST -H "$H_OWNER" -H "Content-Type: application/json" -H "Origin: $base" -d '{"title":"Batch9 context task","priority":"normal"}' "$base/api/tasks" | jsonid "['task']['id']")
fi
CONV=$(curl -s -m 10 -X POST -H "$H_OWNER" -H "Content-Type: application/json" -H "Origin: $base" \
  -d "{\"title\":\"Batch9 Probe Conversation\",\"context_type\":\"task\",\"context_id\":\"$CTX_TASK\",\"agent_ids\":[]}" "$base/api/conversations" | jsonid "['conversation']['id']")
[ -n "$CONV" ] && { PASS=$((PASS+1)); echo "ok   201 POST   /api/conversations ($CONV)"; } || { FAIL=$((FAIL+1)); echo "FAIL conversation creation: $(head -c 100 /tmp/xuq-probe.json)"; }
probe 200 GET "/api/conversations/$CONV/messages" "" "#116 message history"
probe 200 GET "/api/conversations/$CONV/events" "" "#116 event history"
probe 404 GET "/api/conversations/00000000-0000-0000-0000-000000000000/messages" "" "#118 unknown-conversation rejection"
# Context validation against canonical records (task context).
probe 201 POST /api/conversations "{\"title\":\"Batch9 Task Comms 2\",\"context_type\":\"task\",\"context_id\":\"$CTX_TASK\",\"agent_ids\":[]}" "" "#112 task-context validation"
probe 400 POST /api/conversations '{"title":"Bad context","context_type":"task","context_id":"00000000-0000-0000-0000-000000000000"}' "" "#112 unknown-context rejection"

echo "=== #110/#114/#117 notifications, alerts, preferences ==="
probe 200 GET /api/notifications "" "#110 inbox"
probe 200 POST /api/monitoring/evaluate '{}' "" "#114 health evaluation + alerts"
probe 200 GET /api/admin "" "#117 preferences source"
probe 400 PATCH /api/admin/notifications '{"tasks":true}' "" "#117 partial-preference rejection"

echo "batch9 probes: $PASS pass, $FAIL fail"