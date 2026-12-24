#!/usr/bin/env bash
# Runtime evidence probes for capability batch 2 (IDs 25-38, Engineering and
# GitHub). GitHub provider routes are probed for their fail-closed gate chain
# without live credentials; no external GitHub API calls are made.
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
  else FAIL=$((FAIL+1)); printf 'FAIL %s(expected %s) %-6s %s %s\n' "$code" "$expect" "$method" "$label" "$(head -c 130 /tmp/xuq-probe.json)"; fi
}
ORG='xuq-central-command-center'

echo "=== #25 Organization governance ==="
probe 200 GET "/api/organizations/$ORG/invitations" "" "#25 invitation list"
probe 200 GET "/api/organizations/$ORG/audit-events" "" "#25 org audit events"
# Invitation creation shape: administrator/owner gated; invalid payload must fail closed.
probe 400 POST "/api/organizations/$ORG/invitations" '{}' "#25 invitation invalid-payload rejection"
# Validation precedes permission checks; unknown subject fails closed with 400.
probe 400 PATCH "/api/organizations/$ORG/members" '{"subject_id":"nobody","role":"owner"}' "#25 member role update fail-closed (unknown subject)"

echo "=== GitHub provider gates (no live installation; expect fail-closed) ==="
probe 400 GET "/api/github/repository-insights" "" "#26-34 missing-params rejection"
probe 400 GET "/api/github/repository-insights?connection_id=x&repository=a/b&kind=bogus" "" "#26-34 invalid-kind rejection"
probe 404 GET "/api/github/repository-insights?connection_id=00000000-0000-0000-0000-000000000000&repository=x/y&kind=branches" "" "#26-31 no-connection 404 gate"
probe 404 GET "/api/github/pull-requests?connection_id=00000000-0000-0000-0000-000000000000&repository=x%2Fy" "" "#27 PR list no-connection gate"
probe 200 GET "/api/resources?provider=github&type=repository" "" "#26 repository inventory (empty, owner-scoped)"
probe 404 GET "/api/github/installations/start" "" "#25 installation start is POST-only"

echo "=== Operator role boundaries on org governance ==="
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
# Org member listing and invitation governance are administrator-gated (fail closed).
oprobe 403 GET "/api/organizations/$ORG/invitations" "" "#25 invitations admin-gated (operator 403)"
oprobe 403 GET "/api/organizations/$ORG/members" "" "#25 members admin-gated (operator 403)"
oprobe 403 PATCH "/api/organizations/$ORG/members" '{"subject_id":"local-runtime-operator","role":"administrator","status":"active"}' "#25 member escalation blocked (operator 403)"

echo "batch2 probes: $PASS pass, $FAIL fail"