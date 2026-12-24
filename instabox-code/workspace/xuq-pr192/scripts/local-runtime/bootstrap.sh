#!/usr/bin/env bash
# Bootstrap a pristine local D1 for runtime evidence work (EXECUTION ORDER 004).
# Prereq: `bun run dev --port 8791 --ip 127.0.0.1` already running (migrations auto-apply).
# Creates: canonical org, owner + operator identities/sessions, legacy partition-B
# control-plane rows, then applies the shared-workspace migration through the real API.
# NEVER run against --remote. Local state only (.wrangler/state).
set -euo pipefail
cd "$(dirname "$0")/../.."

PORT="${PORT:-8791}"
BASE="http://127.0.0.1:${PORT}"
ENV_FILE="scripts/local-runtime/.session.env"
PB='cefa0d78-f9f8-55a4-a036-a011064e4502'   # legacy partition B (migration fixture)
OWNER_SUBJECT='local-runtime-owner'
OPERATOR_SUBJECT='local-runtime-operator'

gen_session() { openssl rand -base64 32 | tr '+/' '-_' | tr -d '=' | head -c 43; }
sha() { printf '%s' "$1" | sha256sum | cut -d' ' -f1; }

OWNER_SID=$(gen_session); OPERATOR_SID=$(gen_session)
OWNER_HASH=$(sha "$OWNER_SID"); OPERATOR_HASH=$(sha "$OPERATOR_SID")

SQL=$(mktemp /data/tmp/opencode/xuq-seed-XXXX.sql)
trap 'rm -f "$SQL"' EXIT
cat > "$SQL" <<EOF
INSERT INTO organizations (id, display_name, status, created_by_subject)
VALUES ('xuq-central-command-center', 'XûQ Central Command Center', 'active', '${OWNER_SUBJECT}');
-- owner membership is auto-created by organization_initial_owner_after_insert trigger
INSERT INTO organization_external_identities
  (organization_id, provider, provider_subject_id, subject_id, status, verified_at)
VALUES ('xuq-central-command-center', 'cloudflare_access', '${OWNER_SUBJECT}', '${OWNER_SUBJECT}', 'active', CURRENT_TIMESTAMP);
INSERT INTO organization_memberships
  (organization_id, subject_id, role, status, joined_at)
VALUES ('xuq-central-command-center', '${OPERATOR_SUBJECT}', 'operator', 'active', CURRENT_TIMESTAMP);
INSERT INTO organization_external_identities
  (organization_id, provider, provider_subject_id, subject_id, status, verified_at)
VALUES ('xuq-central-command-center', 'cloudflare_access', '${OPERATOR_SUBJECT}', '${OPERATOR_SUBJECT}', 'active', CURRENT_TIMESTAMP);
INSERT INTO cloudflare_access_sessions
  (session_hash, organization_id, actor_subject, expires_at, authenticated_email)
VALUES ('${OWNER_HASH}', 'xuq-central-command-center', '${OWNER_SUBJECT}', datetime('now', '+30 day'), 'owner@xuq.local');
INSERT INTO cloudflare_access_sessions
  (session_hash, organization_id, actor_subject, expires_at, authenticated_email)
VALUES ('${OPERATOR_HASH}', 'xuq-central-command-center', '${OPERATOR_SUBJECT}', datetime('now', '+30 day'), 'operator@xuq.local');
-- Legacy partition-B control-plane fixture rows (migration "ready" state):
INSERT INTO admin_account_profiles (owner_id) VALUES ('$PB');
INSERT INTO admin_memberships (owner_id, subject_id, role, status, created_by) VALUES ('$PB', '${OWNER_SUBJECT}', 'owner', 'active', '${OWNER_SUBJECT}');
INSERT INTO admin_notification_preferences (owner_id) VALUES ('$PB');
INSERT INTO admin_preferences (owner_id) VALUES ('$PB');
INSERT INTO ai_provider_policy (owner_id) VALUES ('$PB');
INSERT INTO central_agent_profiles (owner_id) VALUES ('$PB');
INSERT INTO mcp_policy (owner_id) VALUES ('$PB');
EOF

npx wrangler d1 execute xuq-central-command-center-db --local --file "$SQL" >/dev/null

cat > "$ENV_FILE" <<EOF
base=$BASE
owner_session=$OWNER_SID
operator_session=$OPERATOR_SID
EOF

bash scripts/local-runtime/touch.sh

# Apply the shared-workspace migration through the authenticated API.
FP=$(curl -sf -m 10 -H "Cookie: xuq_cloudflare_session=$OWNER_SID" "$BASE/api/organization/legacy-data-migration/preview" | python3 -c "import json,sys; print(json.load(sys.stdin)['fingerprint'])")
RESULT=$(curl -s -m 15 -X POST -H "Cookie: xuq_cloudflare_session=$OWNER_SID" -H "Content-Type: application/json" -H "Origin: $BASE" --data-raw "{\"fingerprint\":\"$FP\",\"confirmation\":\"CONSOLIDATE_SHARED_WORKSPACE_DATA\"}" "$BASE/api/organization/legacy-data-migration/apply")
echo "$RESULT" | python3 -c "import json,sys; d=json.load(sys.stdin); print('migration applied:', d.get('applied'), '| status:', d.get('preview',{}).get('status'), '| canonicalRows:', d.get('preview',{}).get('canonicalRows'))"
bash scripts/local-runtime/smoke.sh