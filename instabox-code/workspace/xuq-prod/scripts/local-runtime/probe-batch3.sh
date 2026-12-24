#!/usr/bin/env bash
# Runtime evidence probes for capability batch 3 (IDs 39-52, Cloud and
# Infrastructure). Provider routes are probed fail-closed without live
# Cloudflare credentials; no external Cloudflare API calls are made.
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

echo "=== #39-43 provider connection + discovery gates (no live creds) ==="
probe 200 GET /api/provider-connections "" "#39 connection list (owner-scoped)"
probe 400 POST /api/provider-connections/verify '{}' "" "#39 verify invalid-payload rejection"
probe 400 POST /api/provider-connections '{}' "" "#39 create invalid-payload rejection"
probe 400 POST /api/provider-connections/00000000-0000-0000-0000-000000000000/discover '{}' "" "#40-43 discover invalid-resource-type rejection"
probe 404 POST /api/provider-connections/00000000-0000-0000-0000-000000000000/discover '{"resource_type":"worker"}' "" "#40-43 discover no-connection 404 gate"
probe 200 GET "/api/resources?provider=cloudflare" "" "#40-43 cloudflare resource inventory (empty)"

echo "=== #51/#52 backup verification + DR readiness ==="
probe 200 GET /api/export "" "#51 backup v2 envelope export"
probe 400 GET "/api/import/restore/status" "" "#52 restore status requires fingerprint"
probe 200 GET "/api/import/restore/status?source_sha256=5e5edca385ddc08a051bf8fdd6b01970dbfca3c290c5cae29bd799e1682eedd2" "" "#52 restore status (unknown fingerprint)"
probe 400 POST /api/import/preview '{}' "" "#51 restore-preview invalid-envelope rejection"
probe 404 POST /api/import/restore '{}' "" "#52 restore execution disabled by owner flag"

echo "=== operator boundaries on provider mutations (owner-only per route policy) ==="
H_OP="Cookie: xuq_cloudflare_session=$operator_session"
oprobe() { # oprobe <expect> <method> <path> [data] [label]
  local expect="$1" method="$2" path="$3" data="${4:-}" label="$5"
  local args=(-s -m 10 -o /dev/null -w '%{http_code}' -X "$method" -H "$H_OP")
  if [ "$method" != "GET" ]; then args+=(-H "Content-Type: application/json" -H "Origin: $base"); fi
  if [ -n "$data" ]; then args+=(-d "$data"); fi
  local code; code=$(curl "${args[@]}" "$base$path")
  if [ "$code" = "$expect" ]; then PASS=$((PASS+1)); printf 'ok   %s %-6s %s\n' "$code" "$method" "$label";
  else FAIL=$((FAIL+1)); printf 'FAIL %s(expected %s) %-6s %s\n' "$code" "$expect" "$method" "$label"; fi
}
oprobe 403 POST /api/provider-connections '{}' "#39 provider mutation owner-gated (operator 403)"
oprobe 200 GET /api/provider-connections "" "#39 provider list readable (operator 200)"

echo "batch3 probes: $PASS pass, $FAIL fail"