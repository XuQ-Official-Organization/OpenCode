#!/usr/bin/env bash
# Runtime evidence probes for capability batch 5 (IDs 65-76, Central Agent and
# Orchestration). #71/#72 are covered by the retry-chain and deep-check records.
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

echo "=== #65 Central Agent ==="
probe 200 GET /api/central-agent/overview "" "#65 overview"
probe 400 POST /api/central-agent/intakes '{}' "" "#65 invalid-intake rejection"
probe 201 POST /api/central-agent/intakes '{"title":"Batch5 probe intake","request_text":"Runtime probe intake for verification.","priority":"normal","idempotency_key":"batch5-probe-intake-1"}' "#65 intake creation"

echo "=== #67 Intelligent Task Routing ==="
TASK_ID=$(curl -s -H "$H_OWNER" "$base/api/tasks" | jsonid "['tasks'][0]['id']")
probe 200 GET "/api/tasks/$TASK_ID/routing-preview" "" "#67 routing preview"
probe 404 GET "/api/tasks/00000000-0000-0000-0000-000000000000/routing-preview" "" "#67 unknown-task rejection"

echo "=== #68 Task Dependency Resolution ==="
TASK_B=$(curl -s -m 10 -X POST -H "$H_OWNER" -H "Content-Type: application/json" -H "Origin: $base" -d '{"title":"Batch5 dependency target","priority":"normal"}' "$base/api/tasks" | jsonid "['task']['id']")
probe 200 GET "/api/tasks/$TASK_B/dependencies" "" "#68 dependency list"
probe 201 POST "/api/tasks/$TASK_B/dependencies" "{\"depends_on_task_id\":\"$TASK_ID\"}" "#68 dependency add"
# Cycle: make TASK_ID depend on TASK_B (which now depends on TASK_ID) -> must fail closed.
probe 400 POST "/api/tasks/$TASK_ID/dependencies" "{\"depends_on_task_id\":\"$TASK_B\"}" "#68 cycle rejection (fail closed)"

echo "=== #69 Task Prioritization ==="
probe 400 POST /api/tasks '{"title":"Priority probe","priority":"bogus"}' "" "#69 invalid-priority rejection"
probe 201 POST /api/tasks '{"title":"Priority probe","priority":"urgent"}' "" "#69 valid-priority creation"

echo "=== #70/#74/#76 execution, conflicts, audit ==="
probe 404 GET "/api/task-runs/00000000-0000-0000-0000-000000000000/events" "" "#70 unknown-run events rejection"
probe 404 PATCH /api/task-runs/00000000-0000-0000-0000-000000000000 '{"status":"running"}' "#74 unknown-run conflict gate"
probe 200 GET "/api/audit-events?limit=5" "" "#76 audit trail"
PROBE_PLAN=$(curl -s -H "$H_OWNER" "$base/api/orchestration-plans" | jsonid "['plans'][0]['id']")
if [ -n "$PROBE_PLAN" ]; then probe 200 GET "/api/orchestration-plans/$PROBE_PLAN/events" "" "#76 plan event history"; fi

echo "=== #73 approval gate policy (fail-closed) ==="
probe 400 POST /api/approvals '{}' "" "#73 invalid-approval rejection"
probe 200 GET /api/approvals "" "#73 approval list"

echo "batch5 probes: $PASS pass, $FAIL fail"