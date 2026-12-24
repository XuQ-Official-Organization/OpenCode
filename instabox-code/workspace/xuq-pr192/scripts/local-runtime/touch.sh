#!/usr/bin/env bash
# Keep the 60s Cloudflare-membership recheck window fresh for the local scratch DB.
# Without CLOUDFLARE_ACCOUNT_ID/CLOUDFLARE_MEMBERSHIP_API_TOKEN the recheck returns
# "unavailable" and sessions are rejected once identity verified_at ages past 60s.
set -euo pipefail
cd "$(dirname "$0")/../.."
npx wrangler d1 execute xuq-central-command-center-db --local \
  --command "UPDATE organization_external_identities SET verified_at = CURRENT_TIMESTAMP WHERE provider='cloudflare_access'" \
  >/dev/null 2>&1