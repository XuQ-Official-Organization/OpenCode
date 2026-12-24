#!/usr/bin/env bash
# Runtime evidence probes for capability batch 8 (IDs 97-108, Automation).
# #106/#107 verified in deep-check round 1; #105 recorded as configuration-only.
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

echo "=== #97/#98 registry + builder ==="
probe 200 GET /api/automations "" "#97 workflow list"
probe 400 POST /api/automations '{"name":"No steps"}' "" "#98 zero-step rejection"
# Workflow names are unique per owner; use a run-unique name.
WF=$(curl -s -m 10 -X POST -H "$H_OWNER" -H "Content-Type: application/json" -H "Origin: $base" \
  -d "{\"name\":\"Batch8 Probe Workflow $(date +%s) $$\",\"description\":\"probe\",\"steps\":[{\"action_type\":\"knowledge.read\"},{\"action_type\":\"provider.read\"}]}" \
  "$base/api/automations" | jsonid "['workflow']['id']")
[ -n "$WF" ] && { PASS=$((PASS+1)); echo "ok   201 POST   /api/automations (wf $WF)"; } || { FAIL=$((FAIL+1)); echo "FAIL workflow creation"; }

echo "=== #99/#100 triggers ==="
# Trigger collection has no GET route by contract (404); triggers are created via POST.
probe 404 GET "/api/automations/$WF/triggers" "" "#99/#100 trigger list (no GET route by contract)"
probe 400 POST "/api/automations/$WF/triggers" '{}' "" "#99 invalid-trigger rejection"
probe 201 POST "/api/automations/$WF/triggers" '{"trigger_type":"manual","config":{}}' "#99/#100 disabled trigger creation"

echo "=== #101/#102 dependency analysis + dry-run ==="
probe 200 GET "/api/automations/$WF/dependency-analysis" "" "#101 dependency analysis"
probe 200 GET "/api/automations/$WF/schedule-conflicts" "" "#102/#106 schedule conflicts"
probe 400 POST "/api/automations/$WF/runs" '{}' "" "#102 dry-run missing idempotency key"
# Lifecycle gate: draft workflows cannot be planned (400 automation_workflow_not_ready).
probe 400 POST "/api/automations/$WF/runs" "{\"idempotency_key\":\"batch8-draft-$(date +%s)-$$\"}" "" "#102 draft-workflow planning gate"
probe 200 PATCH "/api/automations/$WF" '{"status":"ready"}' "#98 lifecycle draft->ready"
RUN_OUT=/tmp/xuq-run.json
RUN=$(curl -s -m 10 -o "$RUN_OUT" -w '%{http_code}' -X POST -H "$H_OWNER" -H "Content-Type: application/json" -H "Origin: $base" \
  -d "{\"idempotency_key\":\"batch8-probe-run-$(date +%s)-$$\"}" "$base/api/automations/$WF/runs")
RUN_ID=$(jsonid "['run']['id']" < "$RUN_OUT")
if [ "$RUN" = "201" ] && [ -n "$RUN_ID" ]; then PASS=$((PASS+1)); echo "ok   201 POST   dry-run plan ($RUN_ID)";
else FAIL=$((FAIL+1)); echo "FAIL dry-run ($RUN): $(head -c 120 "$RUN_OUT")"; fi

echo "=== #103/#108 versions + audit ==="
probe 200 GET "/api/automations/$WF/versions" "" "#103 version list"
probe 200 GET "/api/automations/$WF/events" "" "#108 event history"
probe 200 GET "/api/automations/$WF/runs" "" "#102 run list"

echo "batch8 probes: $PASS pass, $FAIL fail"