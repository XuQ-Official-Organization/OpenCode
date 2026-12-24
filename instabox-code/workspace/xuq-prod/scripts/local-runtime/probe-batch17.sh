#!/usr/bin/env bash
# Runtime evidence probes for capability batch 17 (IDs 196-202, Business
# Continuity). #197/#199/#200/#201 confirmed genuinely unimplemented
# (inventory); they enter the Phase 3 queue.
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

echo "=== #196/#202 backup management + recovery evidence ==="
probe 200 GET /api/export "" "#196 backup v2 envelope"
probe 200 GET "/api/import/restore/status?source_sha256=5e5edca385ddc08a051bf8fdd6b01970dbfca3c290c5cae29bd799e1682eedd2" "" "#202 restore receipt status (unknown fingerprint)"
probe 400 GET /api/import/restore/status "" "#202 fingerprint validation"

echo "=== #198 recovery readiness ==="
probe 400 POST /api/import/preview '{}' "" "#198 restore-preview validation gate"
probe 404 POST /api/import/restore '{}' "" "#198 restore owner-flag gate"
probe 200 GET /api/monitoring/incidents "" "#198 incident lifecycle support"

echo "batch17 probes: $PASS pass, $FAIL fail"