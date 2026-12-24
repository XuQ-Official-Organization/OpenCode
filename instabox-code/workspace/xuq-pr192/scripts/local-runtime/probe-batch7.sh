#!/usr/bin/env bash
# Runtime evidence probes for capability batch 7 (IDs 85-96, Knowledge and
# Intelligence). #87/#91/#95/#96 were filled in the inventory/deep-check rounds;
# #93 is recorded as genuinely unimplemented.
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

echo "=== #85/#88/#89/#92 repository, provenance, lifecycle ==="
probe 200 GET /api/knowledge "" "#85 list"
probe 400 POST /api/knowledge '{}' "" "#85 invalid-document rejection"
DOC=$(curl -s -m 10 -X POST -H "$H_OWNER" -H "Content-Type: application/json" -H "Origin: $base" \
  -d '{"title":"Batch7 Probe Document","description":"runtime probe","content":"Verification content for batch 7.","source_type":"note","tags":["probe"]}' \
  "$base/api/knowledge" | jsonid "['document']['id']")
[ -n "$DOC" ] && { PASS=$((PASS+1)); echo "ok   201 POST   /api/knowledge (doc $DOC)"; } || { FAIL=$((FAIL+1)); echo "FAIL document creation"; }
probe 200 GET "/api/knowledge/$DOC/versions" "" "#88 version list"
probe 404 GET "/api/knowledge/00000000-0000-0000-0000-000000000000/versions" "" "#88 unknown-document version rejection"

echo "=== #86/#94 search + index ==="
probe 200 GET "/api/knowledge?query=verification" "" "#86 search query"
probe 200 GET /api/knowledge/index/status "" "#86 index status"

echo "=== #90 freshness ==="
probe 200 GET /api/knowledge/freshness "" "#90 freshness aggregate"

echo "=== #87/#95 graph + history (re-verify post-merge) ==="
probe 200 GET /api/knowledge/graph "" "#87 relationship graph"
probe 200 GET "/api/knowledge/history-analysis?days=30" "" "#95 history analysis"

echo "batch7 probes: $PASS pass, $FAIL fail"