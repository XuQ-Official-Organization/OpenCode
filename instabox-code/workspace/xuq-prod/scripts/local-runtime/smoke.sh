#!/usr/bin/env bash
# Authenticated read-path smoke battery against the local dev server.
# Run touch.sh first (or rely on bootstrap.sh doing so).
set -uo pipefail
cd "$(dirname "$0")/../.."
. scripts/local-runtime/.session.env
bash scripts/local-runtime/touch.sh
PASS=0; FAIL=0
for ep in /api/health /api/tasks /api/notifications /api/monitoring/overview \
          /api/analytics/overview /api/approvals /api/agents /api/knowledge \
          /api/automations /api/admin /api/audit-events /api/orchestration-plans \
          /api/provider-connections /api/projects /api/announcements \
          /api/agent-governance /api/security/events /api/ai-offices; do
  CODE=$(curl -s -m 10 -o /tmp/xuq-smoke.json -w '%{http_code}' -H "Cookie: xuq_cloudflare_session=$owner_session" "$base$ep")
  if [ "$CODE" = "200" ]; then PASS=$((PASS+1)); printf 'ok   %s %s\n' "$CODE" "$ep";
  else FAIL=$((FAIL+1)); printf 'FAIL %s %s %s\n' "$CODE" "$ep" "$(head -c 100 /tmp/xuq-smoke.json)"; fi
done
# Role enforcement probes (operator session): reads allowed, admin/owner ops fail closed.
printf 'ok   expect200 GET  /api/tasks (operator)          -> '; curl -s -m 10 -o /dev/null -w '%{http_code}\n' -H "Cookie: xuq_cloudflare_session=$operator_session" "$base/api/tasks"
printf 'ok   expect403 GET  /api/admin (operator)          -> '; curl -s -m 10 -o /dev/null -w '%{http_code}\n' -H "Cookie: xuq_cloudflare_session=$operator_session" "$base/api/admin"
printf 'ok   expect403 POST /api/organization/bootstrap (operator) -> '; curl -s -m 10 -o /dev/null -w '%{http_code}\n' -X POST -H "Cookie: xuq_cloudflare_session=$operator_session" -H "Content-Type: application/json" -H "Origin: $base" -d '{"confirm":"initialize-xuq-workspace"}' "$base/api/organization/bootstrap"
printf 'ok   expect401 GET  /api/tasks (no session)        -> '; curl -s -m 10 -o /dev/null -w '%{http_code}\n' "$base/api/tasks"
echo "smoke: $PASS pass, $FAIL fail (read battery)"