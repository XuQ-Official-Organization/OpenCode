#!/usr/bin/env bash
# Runtime evidence probes for capability batch 1 (IDs 1-24, Command and Control +
# Ecosystem Management) against the local dev server. Read probes first, then
# scoped writes on the scratch DB (canonical owner only). Never run --remote.
set -uo pipefail
cd "$(dirname "$0")/../.."
. scripts/local-runtime/.session.env
bash scripts/local-runtime/touch.sh
H_OWNER="Cookie: xuq_cloudflare_session=$owner_session"
PASS=0; FAIL=0
probe() { # probe <expect-code> <method> <path> [data] [label]
  local expect="$1" method="$2" path="$3" data="${4:-}" label="${5:-$2 $3}"
  local args=(-s -m 10 -o /tmp/xuq-probe.json -w '%{http_code}' -X "$method" -H "$H_OWNER")
  if [ "$method" != "GET" ]; then args+=(-H "Content-Type: application/json" -H "Origin: $base"); fi
  if [ -n "$data" ]; then args+=(-d "$data"); fi
  local code; code=$(curl "${args[@]}" "$base$path")
  if [ "$code" = "$expect" ]; then PASS=$((PASS+1)); printf 'ok   %s %-6s %s\n' "$code" "$method" "$label";
  else FAIL=$((FAIL+1)); printf 'FAIL %s(expected %s) %-6s %s %s\n' "$code" "$expect" "$method" "$label" "$(head -c 120 /tmp/xuq-probe.json)"; fi
}

echo "=== Read probes ==="
probe 200 GET /api/operations "" "#4/#22/#23 operations diagnostics"
probe 200 GET /api/monitoring/incidents "" "#4/#9/#12 incidents"
probe 200 GET /api/provider-sync-state "" "#21/#22 sync state"
probe 200 GET /api/approval-events "" "#8/#10 approval events"
probe 200 GET /api/agent-events "" "#10/#12 agent events"
probe 200 GET /api/central-agent/overview "" "#1/#5 central agent overview"
probe 200 GET "/api/resources?limit=5" "" "#15 resource registry"
probe 200 GET "/api/resources?provider=cloudflare&type=worker" "" "#15 filtered registry"
probe 200 GET /api/organization-memberships "" "#13 memberships"
probe 200 GET /api/organization-context "" "#13 org context"
probe 200 GET /api/organizations/xuq-central-command-center/members "" "#13 org members"
probe 200 GET /api/notifications "" "#11 inbox"

echo "=== Write probes (scratch DB, canonical owner) ==="
PROJ_A=$(curl -s -m 10 -X POST -H "$H_OWNER" -H "Content-Type: application/json" -H "Origin: $base" -d '{"name":"Batch1 Probe Alpha","kind":"project"}' "$base/api/projects" | python3 -c "import json,sys; print(json.load(sys.stdin).get('id',''))")
PROJ_B=$(curl -s -m 10 -X POST -H "$H_OWNER" -H "Content-Type: application/json" -H "Origin: $base" -d '{"name":"Batch1 Probe Beta","kind":"project","parent_id":"'"$PROJ_A"'"}' "$base/api/projects" | python3 -c "import json,sys; print(json.load(sys.stdin).get('id',''))")
[ -n "$PROJ_A" ] && [ -n "$PROJ_B" ] && { PASS=$((PASS+1)); echo "ok   201 POST   /api/projects (hierarchy: child of alpha)"; } || { FAIL=$((FAIL+1)); echo "FAIL project creation"; }
probe 200 PUT "/api/projects/$PROJ_B/dependencies" "{\"dependency_ids\":[\"$PROJ_A\"]}" "#18/#19 dependency edge"
probe 409 PUT "/api/projects/$PROJ_A/dependencies" "{\"dependency_ids\":[\"$PROJ_B\"]}" "#19 cycle rejection"
probe 200 GET "/api/projects/$PROJ_B/impact" "" "#20 impact analysis"
probe 200 GET "/api/projects/$PROJ_B/dependencies" "" "#18/#19 dependency read"
TASK_ID=$(curl -s -H "$H_OWNER" "$base/api/tasks" | python3 -c "import json,sys; print(json.load(sys.stdin)['tasks'][0]['id'])" 2>/dev/null)
if [ -z "$TASK_ID" ]; then
  TASK_ID=$(curl -s -m 10 -X POST -H "$H_OWNER" -H "Content-Type: application/json" -H "Origin: $base" -d '{"title":"Batch1 orchestration probe task","priority":"normal"}' "$base/api/tasks" | python3 -c "import json,sys; print(json.load(sys.stdin).get('task',{}).get('id',''))")
fi
PLAN=$(curl -s -m 10 -X POST -H "$H_OWNER" -H "Content-Type: application/json" -H "Origin: $base" -d "{\"title\":\"Batch1 Probe Plan\",\"task_ids\":[\"$TASK_ID\"]}" "$base/api/orchestration-plans" | python3 -c "import json,sys; print(json.load(sys.stdin).get('plan',{}).get('id',''))")
[ -n "$PLAN" ] && { PASS=$((PASS+1)); echo "ok   201 POST   /api/orchestration-plans"; } || { FAIL=$((FAIL+1)); echo "FAIL plan creation"; }
probe 200 GET "/api/orchestration-plans/$PLAN/simulation" "" "#7 simulation dry-run"
probe 200 POST /api/notifications/read-all "" "#11 mark-all-read"
probe 200 PATCH /api/admin/notifications '{"tasks":true,"approvals":true,"security":true,"automation":true,"announcements":true}' "" "#11 notification prefs"
probe 200 PATCH "/api/projects/$PROJ_B" '{"status":"paused"}' "#14 project lifecycle patch"
# Project deletion is approval-gated: the acting Owner cannot delete without a
# separate active Owner approving the exact target. Expect the fail-closed 403.
probe 403 DELETE "/api/projects/$PROJ_B" "" "#14 delete gate (independent-owner approval required)"
probe 403 DELETE "/api/projects/$PROJ_A" "" "#14 delete gate (parent)"

echo "batch1 probes: $PASS pass, $FAIL fail"