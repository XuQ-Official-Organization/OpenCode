ALTER TABLE cloudflare_access_sessions
  ADD COLUMN authenticated_email TEXT
  CHECK(authenticated_email IS NULL OR length(authenticated_email) BETWEEN 3 AND 254);
