#!/usr/bin/env bash
# Runtime evidence probes for capability #44 Infrastructure Dependency Mapping.
# Seeds two canonical-owner inventory rows (migration-state safe: canonical
# owner only), then exercises the edge lifecycle and cycle/duplicate guards.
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

echo "=== seed canonical-owner fixture resources ==="
npx wrangler d1 execute xuq-central-command-center-db --local --command "
INSERT OR IGNORE INTO resource_inventory (id, owner_id, provider_key, resource_type, external_resource_id, display_name, status) VALUES
 ('probe-res-worker-1', 'xuq-central-command-center', 'cloudflare', 'worker', 'probe-worker-1', 'Probe Worker', 'healthy'),
 ('probe-res-d1-1', 'xuq-central-command-center', 'cloudflare', 'd1_database', 'probe-d1-1', 'Probe D1', 'healthy'),
 ('probe-res-kv-1', 'xuq-central-command-center', 'cloudflare', 'kv_namespace', 'probe-kv-1', 'Probe KV', 'healthy');
" >/dev/null 2>&1 && { PASS=$((PASS+1)); echo "ok   fixture resources seeded"; } || { FAIL=$((FAIL+1)); echo "FAIL fixture seeding"; }

echo "=== graph + edge lifecycle ==="
probe 200 GET /api/infrastructure/dependencies "" "#44 graph read"
probe 400 POST /api/infrastructure/dependencies '{}' "" "#44 invalid-edge rejection"
probe 400 POST /api/infrastructure/dependencies '{"source_resource_id":"probe-res-worker-1","target_resource_id":"probe-res-worker-1"}' "" "#44 self-reference rejection"
probe 400 POST /api/infrastructure/dependencies '{"source_resource_id":"probe-res-worker-1","target_resource_id":"foreign-res"}' "" "#44 unknown-endpoint rejection"
EDGE=$(curl -s -m 10 -X POST -H "$H_OWNER" -H "Content-Type: application/json" -H "Origin: $base" \
  -d '{"source_resource_id":"probe-res-worker-1","target_resource_id":"probe-res-d1-1","dependency_type":"binds","note":"Worker binds D1."}' \
  "$base/api/infrastructure/dependencies" | jsonid "['dependency']['id']")
[ -n "$EDGE" ] && { PASS=$((PASS+1)); echo "ok   201 POST   edge worker→d1 ($EDGE)"; } || { FAIL=$((FAIL+1)); echo "FAIL edge create: $(head -c 120 /tmp/xuq-probe.json)"; }
probe 409 POST /api/infrastructure/dependencies '{"source_resource_id":"probe-res-worker-1","target_resource_id":"probe-res-d1-1","dependency_type":"binds"}' "" "#44 duplicate rejection"
probe 201 POST /api/infrastructure/dependencies '{"source_resource_id":"probe-res-d1-1","target_resource_id":"probe-res-kv-1","dependency_type":"depends_on"}' "" "#44 second edge"
probe 400 POST /api/infrastructure/dependencies '{"source_resource_id":"probe-res-kv-1","target_resource_id":"probe-res-worker-1","dependency_type":"depends_on"}' "" "#44 transitive cycle rejection"
probe 200 GET "/api/infrastructure/dependencies/$EDGE/events" "" "#44 edge event history"
probe 404 DELETE /api/infrastructure/dependencies/00000000-0000-0000-0000-000000000000 "" "#44 unknown-edge deletion rejection"
probe 200 DELETE "/api/infrastructure/dependencies/$EDGE" "" "#44 edge deletion"

echo "=== operator mutation boundary ==="
H_OP="Cookie: xuq_cloudflare_session=$operator_session"
printf 'expect201 POST edge (operator) -> '; curl -s -m 10 -o /dev/null -w '%{http_code}\n' -X POST -H "$H_OP" -H "Content-Type: application/json" -H "Origin: $base" -d '{"source_resource_id":"probe-res-kv-1","target_resource_id":"probe-res-d1-1","dependency_type":"serves"}' "$base/api/infrastructure/dependencies"

echo "probe-infra-deps: $PASS pass, $FAIL fail"