#!/usr/bin/env bash
# Consolidated runtime evidence sweep for the Phase 3 capability families
# (#72, #149-152, #155-158, #161-164, #183, #188-189, #195, #197,
# #199-201, #205, #213, #219, #223). One pass over every Phase 3 endpoint
# family: read-only analytics, register creation with run-unique keys,
# validation rejections, lifecycle transitions, duplicate handling and
# event history. Keys carry a run-unique suffix because the scratch D1
# persists across runs; duplicate probes re-POST the key created in-run.
set -uo pipefail
cd "$(dirname "$0")/../.."
refresh_session() {
  . scripts/local-runtime/.session.env
  bash scripts/local-runtime/touch.sh
  H_OWNER="Cookie: xuq_cloudflare_session=$owner_session"
}
refresh_session
TS=$(date +%s)
PASS=0; FAIL=0
probe() { # probe <expect-code> <method> <path> [data] [label]
  local expect="$1" method="$2" path="$3" data="${4:-}" label="${5:-$2 $3}"
  local args=(-s -m 15 -o /tmp/xuq-probe20.json -w '%{http_code}' -X "$method" -H "$H_OWNER")
  if [ "$method" != "GET" ]; then args+=(-H "Content-Type: application/json" -H "Origin: $base"); fi
  if [ -n "$data" ]; then args+=(-d "$data"); fi
  local code; code=$(curl "${args[@]}" "$base$path")
  if [ "$code" = "$expect" ]; then PASS=$((PASS+1)); printf 'ok   %s %-6s %s\n' "$code" "$method" "$label";
  else FAIL=$((FAIL+1)); printf 'FAIL %s(expected %s) %-6s %s %s\n' "$code" "$expect" "$method" "$label" "$(head -c 130 /tmp/xuq-probe20.json)"; fi
}
field() { python3 -c "import json,sys; print(json.load(open('/tmp/xuq-probe20.json'))$1)" 2>/dev/null || echo ""; }

echo "=== Phase 3 read-only analytics (#149, #151) ==="
probe 200 GET /api/analytics/risk-indicators "" "#149 deterministic risk indicators"
probe 200 GET /api/analytics/resource-utilization "" "#151 resource utilization aggregation"

echo "=== #150 performance benchmarks ==="
probe 201 POST /api/performance-benchmarks "{\"benchmark_key\":\"probe_latency_${TS}\",\"baseline_value\":250,\"observed_value\":180,\"higher_is_better\":\"0\",\"unit\":\"ms\",\"benchmark_period\":\"2026-12\"}" "#150 record benchmark (improved verdict)"
probe 400 POST /api/performance-benchmarks '{"benchmark_key":"x","observed_value":1,"benchmark_period":"2026-12"}' "#150 missing baseline rejected"
probe 200 GET /api/performance-benchmarks "" "#150 benchmark register"

echo "=== #152 custom reports ==="
probe 201 POST /api/custom-reports "{\"name\":\"Probe weekly summary ${TS}\",\"report_key\":\"weekly_probe_${TS}\",\"schedule_hint\":\"weekly\"}" "#152 define report"
R=$(field "['definition']['id']"); probe 200 PATCH "/api/custom-reports/$R" '{"status":"paused"}' "#152 pause report"
probe 409 POST /api/custom-reports "{\"name\":\"Probe weekly summary ${TS}\",\"report_key\":\"k\"}" "#152 duplicate name rejected"
probe 200 GET "/api/custom-reports/$R/events" "" "#152 report event history"

echo "=== #155 application performance ==="
probe 201 POST /api/application-performance "{\"service_name\":\"probe-api\",\"endpoint\":\"/api/x\",\"metric\":\"latency\",\"value\":120,\"unit\":\"ms\",\"observation_period\":\"2026-12\"}" "#155 record observation"
probe 400 POST /api/application-performance '{"service_name":"svc","value":-1,"observation_period":"2026-12"}' "#155 negative value rejected"
probe 200 GET /api/application-performance "" "#155 performance register"

echo "=== #156 infrastructure watches ==="
probe 201 POST /api/infrastructure/watches "{\"watch_label\":\"Probe saturation ${TS}\",\"expected_severity\":\"critical\",\"watch_reason\":\"sweep\"}" "#156 add watch"
W=$(field "['entry']['id']"); probe 200 PATCH "/api/infrastructure/watches/$W" '{"status":"paused"}' "#156 pause watch"
probe 409 POST /api/infrastructure/watches "{\"watch_label\":\"Probe saturation ${TS}\"}" "#156 duplicate label rejected"
probe 200 GET "/api/infrastructure/watches/$W/events" "" "#156 watch event history"

echo "=== #158 error tracking ==="
probe 201 POST /api/error-tracking '{"source":"probe-sweep","error_type":"ProbeTimeout","severity":"high","message":"batch20"}' "#158 record error"
E=$(field "['record']['id']"); probe 200 POST "/api/error-tracking/$E/recurrence" "" "#158 recurrence bump"
probe 200 PATCH "/api/error-tracking/$E" '{"status":"acknowledged"}' "#158 acknowledge error"
probe 400 PATCH "/api/error-tracking/$E" '{"status":"deleted"}' "#158 invalid status rejected"
probe 200 GET "/api/error-tracking/$E/events" "" "#158 error event history"

echo "=== #161 root cause investigations ==="
probe 201 POST /api/root-cause-investigations "{\"title\":\"Probe investigation ${TS}\",\"summary\":\"sweep case\"}" "#161 open investigation"
C=$(field "['investigation']['id']"); probe 200 PATCH "/api/root-cause-investigations/$C" '{"status":"identified","corrective_action":"Raise budget"}' "#161 mark identified"
probe 400 PATCH "/api/root-cause-investigations/$C" '{"status":"ignored"}' "#161 invalid status rejected"
probe 200 GET "/api/root-cause-investigations/$C/events" "" "#161 investigation event history"

echo "=== #162 reliability objectives ==="
probe 201 POST /api/reliability-objectives "{\"objective_key\":\"probe_slo_${TS}\",\"title\":\"Probe availability\",\"target_metric\":\"availability_percent\",\"target_value\":99.9,\"comparison\":\"at_least\",\"unit\":\"%\"}" "#162 register objective"
probe 409 POST /api/reliability-objectives "{\"objective_key\":\"probe_slo_${TS}\",\"title\":\"Dup\",\"target_metric\":\"availability_percent\",\"target_value\":1}" "#162 duplicate key rejected"
probe 200 GET /api/reliability-objectives "" "#162 objective register"

echo "=== #163 regression alerts ==="
probe 201 POST /api/regression-alerts "{\"benchmark_key\":\"probe_latency_${TS}\",\"alert_title\":\"Probe regression\",\"observed_delta\":70,\"baseline_ref\":\"2026-11\"}" "#163 raise alert"
A=$(field "['alert']['id']"); probe 200 PATCH "/api/regression-alerts/$A" '{"status":"confirmed"}' "#163 confirm alert"
probe 200 GET "/api/regression-alerts?benchmark_key=probe_latency_${TS}" "" "#163 benchmark-key filter"

echo "=== #164 post-release verification ==="
probe 201 POST /api/post-release-verifications "{\"release_ref\":\"probe release ${TS}\",\"check_item\":\"Probe health endpoint\",\"expected_result\":\"200 OK\"}" "#164 add check"
V=$(field "['verification']['id']"); probe 200 PATCH "/api/post-release-verifications/$V" '{"status":"passed","notes":"Sweep"}' "#164 pass check"
probe 400 PATCH "/api/post-release-verifications/$V" '{"status":"ignored"}' "#164 invalid status rejected"

echo "=== #183 retention policies ==="
probe 201 POST /api/retention-policies "{\"policy_key\":\"probe_retention_${TS}\",\"data_domain\":\"audit_events\",\"retention_days\":365,\"retention_action\":\"archive\"}" "#183 register policy"
probe 409 POST /api/retention-policies "{\"policy_key\":\"probe_retention_${TS}\",\"data_domain\":\"d\",\"retention_days\":1}" "#183 duplicate key rejected"
probe 400 POST /api/retention-policies '{"policy_key":"x","data_domain":"d","retention_days":0}' "#183 zero-day retention rejected"

echo "=== #188 release readiness ==="
probe 201 POST /api/release-readiness "{\"release_ref\":\"probe release ${TS}\",\"criterion_key\":\"rollback_plan\",\"criterion_label\":\"Rollback plan documented\",\"category\":\"operations\",\"required\":\"1\"}" "#188 add criterion"
K=$(field "['criterion']['id']"); probe 200 PATCH "/api/release-readiness/$K" '{"status":"met"}' "#188 mark criterion met"
probe 200 GET "/api/release-readiness?release_ref=probe%20release%20${TS}" "" "#188 verdict derivation"
probe 409 POST /api/release-readiness "{\"release_ref\":\"probe release ${TS}\",\"criterion_key\":\"rollback_plan\"}" "#188 duplicate criterion rejected"

echo "=== #189 deployment history ==="
probe 201 POST /api/release-deployments "{\"release_ref\":\"probe release ${TS}\",\"environment\":\"staging\",\"outcome\":\"success\",\"notes\":\"sweep\"}" "#189 record staging entry"
probe 201 POST /api/release-deployments "{\"release_ref\":\"probe release ${TS}\",\"environment\":\"production\",\"outcome\":\"failed\",\"notes\":\"sweep\"}" "#189 record production entry"
probe 400 POST /api/release-deployments '{"release_ref":"r","environment":"staging","outcome":"exploded"}' "#189 invalid outcome rejected"
probe 200 GET "/api/release-deployments?release_ref=probe%20release%20${TS}" "" "#189 latest-per-release derivation"

echo "=== #195 post-deployment assessments ==="
probe 201 POST /api/post-deployment-assessments "{\"release_ref\":\"probe release ${TS}\",\"environment\":\"production\",\"findings\":\"Sweep\",\"follow_up_required\":\"1\"}" "#195 record assessment"
D=$(field "['assessment']['id']"); probe 200 PATCH "/api/post-deployment-assessments/$D" '{"status":"incident"}' "#195 mark incident"
probe 200 GET /api/post-deployment-assessments "" "#195 assessment register"

# The app's mutation rate limiter allows 60 changes per owner per 60-second
# window (src/security/rate-limit.ts); this sweep fires ~61 mutations, so
# pause across one window boundary to keep the evidence deterministic. The
# 429 observed on an earlier unpaused run is itself rate-limiter evidence.
# The 60s membership-recheck window also ages during the pause, so refresh
# the session afterwards (stale verified_at -> 401 otherwise).
sleep 62
refresh_session

echo "=== #197 recovery plans ==="
probe 201 POST /api/recovery-plans "{\"plan_key\":\"probe_restore_${TS}\",\"title\":\"Probe restore plan\",\"target_recovery_time\":\"< 4 hours\"}" "#197 register plan"
P=$(field "['plan']['id']")
probe 409 POST /api/recovery-plans "{\"plan_key\":\"probe_restore_${TS}\",\"title\":\"Dup\"}" "#197 duplicate key rejected"
probe 200 PATCH "/api/recovery-plans/$P" '{"status":"active"}' "#197 activate plan"

echo "=== #199 business continuity plans ==="
probe 201 POST /api/business-continuity-plans "{\"plan_key\":\"probe_continuity_${TS}\",\"title\":\"Probe continuity plan\",\"coverage_period\":\"2027\"}" "#199 register plan"
B=$(field "['plan']['id']"); probe 200 PATCH "/api/business-continuity-plans/$B" '{"status":"approved"}' "#199 approve plan"
probe 409 POST /api/business-continuity-plans "{\"plan_key\":\"probe_continuity_${TS}\",\"title\":\"Dup\"}" "#199 duplicate key rejected"

echo "=== #200 critical resource priorities ==="
probe 201 POST /api/critical-resource-priorities "{\"resource_label\":\"Probe scratch D1 ${TS}\",\"priority_tier\":1,\"criticality_rationale\":\"sweep\"}" "#200 add priority"
probe 400 POST /api/critical-resource-priorities '{"resource_label":"x","priority_tier":9}' "#200 tier out of range rejected"
probe 200 GET /api/critical-resource-priorities "" "#200 tier-ordered register"

echo "=== #201 incident recovery coordination ==="
probe 201 POST /api/incident-recovery-coordination "{\"incident_ref\":\"INC-PROBE-${TS}\",\"coordination_title\":\"Probe coordination\",\"assigned_to\":\"on-call\"}" "#201 open coordination"
I=$(field "['record']['id']"); probe 200 PATCH "/api/incident-recovery-coordination/$I" '{"phase":"stabilization"}' "#201 stabilize phase"
probe 400 PATCH "/api/incident-recovery-coordination/$I" '{"phase":"ignored"}' "#201 invalid phase rejected"

echo "=== #72 execution budgets ==="
probe 201 POST /api/execution-budgets "{\"budget_key\":\"probe_budget_${TS}\",\"scope_label\":\"Probe orchestration\",\"budget_limit\":500,\"period\":\"per_day\",\"unit\":\"units\"}" "#72 register budget"
probe 400 POST /api/execution-budgets '{"budget_key":"x","budget_limit":0}' "#72 zero limit rejected"
probe 409 POST /api/execution-budgets "{\"budget_key\":\"probe_budget_${TS}\",\"budget_limit\":1}" "#72 duplicate key rejected"

echo "=== #205 dashboard widgets ==="
probe 201 POST /api/dashboard-widgets "{\"widget_key\":\"probe_widget_${TS}\",\"widget_title\":\"Probe overview\",\"source_module\":\"task_engine\",\"position\":1,\"config_json\":\"{\\\"limit\\\": 10}\"}" "#205 add widget"
G=$(field "['widget']['id']"); probe 200 PATCH "/api/dashboard-widgets/$G" '{"status":"hidden"}' "#205 hide widget"
probe 400 POST /api/dashboard-widgets '{"widget_key":"x","widget_title":"T","source_module":"m","config_json":"{bad"}' "#205 invalid config JSON rejected"

echo "=== #213 contextual help ==="
probe 201 POST /api/contextual-help "{\"entry_key\":\"probe_help_${TS}\",\"view_scope\":\"tasks\",\"title\":\"Probe getting started\",\"body\":\"Sweep entry.\"}" "#213 write entry"
H=$(field "['entry']['id']")
probe 409 POST /api/contextual-help "{\"entry_key\":\"probe_help_${TS}\",\"view_scope\":\"tasks\",\"title\":\"Dup\"}" "#213 duplicate key rejected"
probe 200 PATCH "/api/contextual-help/$H" '{"status":"published"}' "#213 publish entry"

echo "=== #219 webhook endpoints ==="
probe 201 POST /api/webhook-endpoints "{\"webhook_key\":\"probe_webhook_${TS}\",\"webhook_name\":\"Probe alerts\",\"target_url\":\"https://example.com/hooks/probe\",\"event_types\":\"task.created\"}" "#219 register endpoint"
probe 400 POST /api/webhook-endpoints '{"webhook_key":"x","webhook_name":"X","target_url":"http://example.com/h"}' "#219 http URL rejected"
probe 409 POST /api/webhook-endpoints "{\"webhook_key\":\"probe_webhook_${TS}\",\"webhook_name\":\"Dup\",\"target_url\":\"https://x.test/h\"}" "#219 duplicate key rejected"

echo "=== #223 platform versions (demotion behavior) ==="
probe 201 POST /api/platform-versions "{\"component_key\":\"probe_worker_${TS}\",\"version_ref\":\"0.0.0-probe-a\",\"status\":\"current\"}" "#223 record v1 current"
probe 201 POST /api/platform-versions "{\"component_key\":\"probe_worker_${TS}\",\"version_ref\":\"0.0.0-probe-b\",\"status\":\"current\"}" "#223 record v2 current (demotes v1)"
probe 400 POST /api/platform-versions '{"component_key":"k","version_ref":"v","status":"retired"}' "#223 invalid status rejected"
probe 200 GET "/api/platform-versions?component_key=probe_worker_${TS}" "" "#223 register after demotion"
if python3 -c "
import json, sys
d = json.load(open('/tmp/xuq-probe20.json'))
statuses = {r['version_ref']: r['status'] for r in d['records']}
ok = statuses.get('0.0.0-probe-a') == 'previous' and statuses.get('0.0.0-probe-b') == 'current'
print('ok   demotion verified: v1 =', statuses.get('0.0.0-probe-a'), ', v2 =', statuses.get('0.0.0-probe-b')) if ok else print('FAIL demotion not applied:', statuses)
sys.exit(0 if ok else 1)
"; then PASS=$((PASS+1)); else FAIL=$((FAIL+1)); fi

echo ""
echo "=== probe-batch20 summary: PASS=$PASS FAIL=$FAIL ==="
[ "$FAIL" -eq 0 ]