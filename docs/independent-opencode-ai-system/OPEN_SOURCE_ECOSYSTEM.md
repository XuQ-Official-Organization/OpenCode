# Open Source Ecosystem (canonical entry point)

Status: TESTED (core gates/ingestion); continuous live discovery PARTIAL.
Substantive doc: [`OPEN_SOURCE_ECOSYSTEM_INTELLIGENCE.md`](OPEN_SOURCE_ECOSYSTEM_INTELLIGENCE.md).
Implementation: `src/ecosystem.mjs` (Module 23 lifecycle
DISCOVERED→…→DEPRECATED, license/copyleft review gates; unknown repos are
never executed) + CIE adoption gate in `src/cie.mjs`. The live fetcher
(GitHub API etc.) is an external boundary — ingestion records candidates
read-only; no candidate is auto-integrated.
