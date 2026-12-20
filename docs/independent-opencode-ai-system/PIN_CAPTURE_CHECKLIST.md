# PIN-001..012 Device Capture Checklist (Master Prompt §9)

**Target:** OpenCode for Android — package `ai.opencode.mobilecode`,
Anomaly Innovations, Inc., updated Dec 11 2026 (per verified listing research;
re-confirm on-device). **Sanitized evidence only** — never include live
pairing codes, tokens, credentials, account emails, or private keys in any
capture. Redact secrets before handing evidence over.

| PIN | Field | Capture instruction | Sanitization rule |
|---|---|---|---|
| PIN-001 | Application identity | App title as shown on device home screen/listing | none needed |
| PIN-002 | Package identifier | Settings → Apps → OpenCode → package id (or `adb shell dumpsys package ai.opencode.mobilecode \| grep versionName`) | none needed |
| PIN-003 | Version + build | Version string shown in app "About" or app info | none needed |
| PIN-004 | VersionCode | `adb shell dumpsys package ai.opencode.mobilecode \| grep versionCode` (if accessible; else record "not exposed") | none needed |
| PIN-005 | Release channel | Channel shown in app/about (stable/beta) or listing | none needed |
| PIN-006 | Installation source | Google Play (confirm); note region/account-free install | redact account identity |
| PIN-007 | Pairing-code flow | Screenshot/notes of the pairing screen FLOW ONLY — QR/code CONTENT MUST BE REDACTED to black bars; record screen sequence + field labels | REDACT code/QR entirely |
| PIN-008 | Server connection behavior | Notes on connection step UX: manual URL entry? tunnel hints? error shown for unreachable server (use a deliberately unreachable dummy URL, e.g. `http://127.0.0.1:9/`) | use dummy host only; no real server URLs |
| PIN-009 | Session behavior | With a TEST/local server (or the dummy-unreachable case): how sessions list/render; empty-state text | no real session content |
| PIN-010 | Message behavior | Message send/receive UX shape (bubbles, roles, timestamps) using test text only | test text only |
| PIN-011 | Streaming + reconnection | Observed streaming behavior (typing indicator, incremental render) + what happens on network toggle mid-stream (resume/reconnect prompt) | none needed |
| PIN-012 | Permission + error behavior | Agent-permission prompt UX (approve/deny screens) + error presentation for denied/unauthorized server | no real credentials |

## Evidence format

- Per-PIN: { pin_id, observed_value_or_description, sanitized (bool), capture_date, device_model_optional }
- Optional: screenshots with PIN-007 QR/code areas blacked out.
- Deliver as JSON or markdown; Session 2 validates completeness (all 12 PINs
  present, sanitized flags true) before updating pin records.

## On receipt (exact sequence, §9)

1. Validate completeness (12/12 PINs, sanitized) → reject/return if any missing
2. Reconcile with official listing (package/developer/version consistency)
3. Update the 12 pin records (replace synthetic manifest values; keep
   `synthetic: false` only after real capture; pin_id becomes real)
4. Execute the 12 compatibility checks (handshake, routes, snapshot, messages,
   permissions, attachments, streaming, reconnect, health, error contracts,
   version-gating, schema-digest drift detection)
5. Run the required target tests (TC-FR-PRV-008-POS, TC-NFR-UX-001-POS +
   full harness regression)
6. Resolve the two owner-gated cases ONLY if gating conditions are satisfied
7. Verify whether the suite reaches 270/270; report honestly either way

**Never claim full client compatibility before evidence + checks pass.**