#!/usr/bin/env bash
# Runtime evidence probes for capability batch 10 (IDs 119-130, AI Providers).
# #124/#125/#126/#128/#129 are recorded as genuinely unimplemented (inventory).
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

echo "=== #119/#120/#122/#130 registry, discovery, health, audit ==="
probe 200 GET /api/ai-providers "" "#119/#120/#122/#130 provider definitions + profiles + events"

echo "=== #119/#127 connection + credential governance ==="
probe 400 POST /api/ai-provider-connections '{}' "" "#119 invalid-connection rejection"
# Credential PUT validates payload before connection lookup (validation-first contract).
probe 400 PUT /api/ai-provider-connections/00000000-0000-0000-0000-000000000000/credential '{"api_key":"probe"}' "" "#127 credential payload validation"
probe 404 DELETE /api/ai-provider-connections/00000000-0000-0000-0000-000000000000/credential "" "#127 unknown-connection credential delete rejection"
probe 404 POST /api/ai-provider-connections/00000000-0000-0000-0000-000000000000/verify '{}' "" "#122 unknown-connection verify rejection"

echo "=== #121/#123 model profiles + routing (approval-gated even for owner) ==="
# AI configuration writes require an exact-target approval (Action Policy/Execution Gate).
probe 403 POST /api/ai-model-profiles '{}' "" "#121 approval gate on model-profile writes"
probe 403 POST /api/ai-routing-profiles '{}' "" "#123 approval gate on routing-profile writes"
probe 404 GET /api/ai-routing-profiles/00000000-0000-0000-0000-000000000000/preview "" "#123 unknown-routing-preview rejection"

echo "=== operator boundary (owner-only AI config per route policy) ==="
H_OP="Cookie: xuq_cloudflare_session=$operator_session"
printf 'expect403 POST ai-provider-connections (operator) -> '; curl -s -m 10 -o /dev/null -w '%{http_code}\n' -X POST -H "$H_OP" -H "Content-Type: application/json" -H "Origin: $base" -d '{}' "$base/api/ai-provider-connections"

echo "batch10 probes: $PASS pass, $FAIL fail"