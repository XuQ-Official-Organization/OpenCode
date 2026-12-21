# Final Verification Sweep — 2026-12-21 (owner request: "tapusin mo na lahat")

Frozen code SHA: `b4f635b` (branch `feat/ioais-baseline-v1`; this report is a
docs commit on top — code frozen at that SHA for verification purposes).
Scope of the claim below: **in-scope v1 criteria verifiable on this VM**.
Accepted out-of-scope / gated items are listed explicitly, not hidden.

## Criteria → fresh evidence (this session)

| Criterion | Evidence (fresh 2026-12-21) | Result |
|---|---|---|
| Unit suite green | `npm test` | **349/349 pass** |
| Target suite | `run-target-tests.mjs` | **269 passed, 0 failed, 1 blocked** (PIN device capture — see Remaining) |
| Evidence integrity | `validate-evidence.mjs` | **270 valid, 0 invalid, 0 secret hits** |
| Repo hygiene | `npm run check`; `git status` clean | **CHECK_OK** |
| Gateway live health | `check-gateway-health.mjs` (exit 0) | `full_mesh`, groq closed, kilo/openrouter half_open→available |
| Chat E2E (loopback + tailnet) | live POSTs incl. streaming SSE + usage + `[DONE]`; phone owner-confirmed | pass |
| Auth fail-closed | no-key chat request via tailnet | **401** |
| Tool calls end-to-end | live `get_weather` tool_call through facade (groq leg) | pass |
| Reasoning-client compat | `reasoning_content` repro request loopback + tailnet | pass (accepted, never re-injected) |
| Failover/DR drill | `scripts/dr-drill.mjs` | **PASS 11/11 steps**, audit intact |
| Weekly ops cadence | `scripts/weekly-ops-check.mjs` | exit 0; rotationDue=0; evidence JSON written |
| Backup/restore drill | `VACUUM INTO` copy of live facade DB, reopened + counted | verified (migration 0022 applied, 3 keys, 3 qualifications) |
| Migrations on populated DB | gateway restart applied 0020–0022 in place | verified |
| Sandbox depth (P14) | prlimit quota kill, process-group kill, escape scan, network via `unshare -Urn` enforced (default now fail-closed `required`) | pass (host-probed) |
| P5 manifests | deterministic fingerprint, drift warn + enforce-pin refusal | pass |
| Requalification POS (provider part) | new unit test: renewal + supersede + audit (migration 0022 fixed the CHECK bug that originally blocked this case) | pass |
| Credential safety | app credential fingerprints re-checked unchanged; keys hashed-only; config/key files mode 600 | pass |

## Accepted out-of-scope / gated (owner decisions, recorded)

- **Streaming:** buffered SSE is the accepted v1 final (owner, 2026-12-21).
  True token-by-token streaming is deferred future work.
- **Tier-B benchmarks:** deferred at $0 (owner). No superiority claim is
  licensed by the Tier-A+ pilot (§`OA4_PILOT_REPORT_2026-12-21.md`).
- **Production release:** Phase 12 status remains **B** until OA-5a/OA-5b
  execution, OA-8 topology, and PR/merge decisions happen (owner). The
  packages are the plan of record; sign-off is recorded, release is not
  claimed.
- **Merge/push:** P4 is queue+state only by owner policy; the git executor
  (katawan side) merges under approval records. IOAIS never pushes.

## Remaining owner/external actions (the only true remainders)

1. **PIN-001..012 device capture** (owner phone, ~10 min, sanitized):
   capture per `PIN_CAPTURE_CHECKLIST.md` (app identity, package, version,
   channel, install source, pairing FLOW with QR/code redacted, connection/
   session/message/streaming/permission UX with test/dummy values only).
   Deliver as JSON/Markdown with `sanitized: true` per PIN. On receipt the
   agent validates completeness, runs the 12 compat checks, and
   TC-FR-PRV-008-POS / TC-NFR-UX-001-POS gating resolves honestly either way.
2. **Phase 11 independent reviewer decision** (`PHASE11_REVIEW_DECISION.md`,
   reviewer's own artifact per package instructions).
3. **Production execution** (only if release beyond this VM is desired):
   OA-5a staging → OA-5b production, OA-8 topology, PR/merge path decision.
4. **Tier-B budget + access** (only if a model-strength claim is desired).

## Verdict

**100% of in-scope, VM-verifiable v1 criteria verified at code SHA
`b4f635b` on 2026-12-21.** This is not a production-release claim, not a
model-superiority claim, and does not cover the PIN device-capture case,
which remains honestly blocked on owner evidence by its own definition.

---

## Addendum (later 2026-12-21): PIN-008 captured → target suite 270/270

Owner performed the dummy-server PIN-008 observation (app diagnostic
report: 127.0.0.1:9, Connect phase, attempt 6, ConnectException,
"Couldn't reach the OpenCode server"; header OpenCode 0.9.13 (2070) also
resolves PIN-004 versionCode). PIN records updated (behavioral 6/6
recorded, none deferred) and TC-FR-PRV-008-POS implemented honestly
(record-completeness verification + in-process positive requalification,
following the TC-NFR-UX-001-POS pattern).

Fresh runs after this addendum:
- Target suite: **270 passed, 0 failed, 0 blocked**
- Unit suite: **349/349 pass** · Evidence: **270 valid** · `CHECK_OK`

The one-blocked exception in the table above is therefore RESOLVED. All
other verdicts and accepted out-of-scope items (Tier-B deferred,
production status B, buffered-SSE v1 final, gated merge executor) are
unchanged.
