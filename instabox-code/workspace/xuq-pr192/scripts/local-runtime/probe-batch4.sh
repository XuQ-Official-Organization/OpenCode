#!/usr/bin/env bash
# Runtime evidence probes for capability batch 4 (IDs 53-64, AI Workforce).
# Agent lifecycle writes happen on the scratch DB under the canonical owner.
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

echo "=== #53-55 agent registry lifecycle ==="
probe 200 GET /api/agents "" "#53 registry list"
probe 400 POST /api/agents '{}' "" "#53 invalid-profile rejection"
AGENT=$(curl -s -m 10 -X POST -H "$H_OWNER" -H "Content-Type: application/json" -H "Origin: $base" \
  -d '{"display_name":"Batch4 Probe Agent","role":"analyst","description":"runtime probe","capabilities":"search,analysis"}' \
  "$base/api/agents" | jsonid "['agent']['id']")
[ -n "$AGENT" ] && { PASS=$((PASS+1)); echo "ok   201 POST   /api/agents (agent $AGENT)"; } || { FAIL=$((FAIL+1)); echo "FAIL agent creation"; }
probe 200 PATCH "/api/agents/$AGENT" '{"status":"available"}' "#53/#55 status update (available)"
probe 400 PATCH "/api/agents/$AGENT" '{"status":"bogus"}' "#55 invalid-status rejection"
probe 404 PATCH "/api/agents/00000000-0000-0000-0000-0000-0000-000000000000" '{"status":"available"}' "#55 unknown-agent rejection"

echo "=== #56-59 performance, collaboration, delegation, workload ==="
probe 200 GET /api/agent-performance "" "#56 performance overview"
probe 200 GET /api/agent-assignments "" "#57/#59 assignment list"
TASK_ID=$(curl -s -H "$H_OWNER" "$base/api/tasks" | jsonid "['tasks'][0]['id']")
if [ -z "$TASK_ID" ]; then
  TASK_ID=$(curl -s -m 10 -X POST -H "$H_OWNER" -H "Content-Type: application/json" -H "Origin: $base" -d '{"title":"Batch4 assignment probe task","priority":"normal"}' "$base/api/tasks" | jsonid "['task']['id']")
fi
probe 201 POST "/api/tasks/$TASK_ID/assignment" "{\"agent_id\":\"$AGENT\"}" "#58 delegation assignment"
probe 400 POST "/api/tasks/$TASK_ID/assignment" '{"agent_id":"missing"}' "#58 unknown-agent rejection"

echo "=== #60-64 governance: recovery, versions, permissions, trust, history ==="
probe 200 GET /api/agent-governance "" "#60-63 governance overview"
probe 201 POST "/api/agents/$AGENT/recovery-cases" '{"failure_category":"availability","summary":"runtime probe recovery case"}' "#60 recovery case"
probe 201 POST "/api/agents/$AGENT/versions" '{"change_note":"probe version"}' "#61 version snapshot"
probe 201 POST "/api/agents/$AGENT/permissions" '{"permission_key":"knowledge.read","justification":"runtime probe justification"}' "#62 permission request"
probe 201 POST "/api/agents/$AGENT/trust-assessments" '{"identity_verified":true,"profile_reviewed":true,"capabilities_reviewed":true,"permissions_reviewed":true,"history_reviewed":true,"risk_level":"low","rationale":"runtime probe assessment"}' "#63 trust assessment"
probe 200 GET "/api/agent-events?limit=10&offset=0" "" "#64 activity history"

echo "batch4 probes: $PASS pass, $FAIL fail"