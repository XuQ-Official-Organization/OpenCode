-- Session 2 v1.2 utak sync (forward migration; 0001-0017 immutable).
-- Owner free-tier attestations gating provider auto-sync ("free tier only" policy).
-- Sync registers/refreshes ONLY allowlisted candidates WITH an active attestation;
-- unknown or unattested providers are never auto-registered (fail-closed).
CREATE TABLE IF NOT EXISTS ioais_v1_free_tier_attestations(
  provider_id TEXT PRIMARY KEY,
  attested_by TEXT NOT NULL,
  evidence_ref TEXT NOT NULL,
  terms_digest TEXT NOT NULL,
  attested_at INTEGER NOT NULL,
  revoked_at INTEGER
);
