# Bridge Completion Checklist

Status rule: source code and mocked tests are not device verification. A capability is marked Verified only after reproducible tests on the supported Android, Termux, OpenCode server, and companion-app combination.

## A. Discovery and compatibility

- [x] Read-only OpenCode `GET /api/info` diagnostic.
- [x] V2 / non-V2 / unknown version classification.
- [x] Same-device loopback-only HTTP/HTTPS endpoint policy.
- [x] Optional OpenCode Basic-auth probe without credential mutation.
- [x] Read-only Termux preflight for platform, architecture, Node.js, npm, Git, OpenCode CLI, and server.
- [x] Inspect official Android companion v0.9.2 source for V2 session, pending-input queue, and cancellation compatibility.
- [x] Confirm source supports manual loopback URL + Basic auth; loopback pairing QR links are intentionally rejected.
- [ ] Verify the installed Android app is actually connected to the same Termux server.
- [ ] Verify actual Termux Node/npm versions and architecture on the user's device.
- [ ] Verify the exact OpenCode server version and API behavior on-device.
- [ ] Verify Git is available and the selected workspace origin matches on the actual Termux device.

## B. Secure bootstrap, configuration, and identity

- [x] One-time Termux installer and confirmation-gated uninstall script; uninstall refuses while the poller lock is active and preserves encrypted state.
- [x] Pinned source archive, package tests, and preflight in the installer.
- [x] Private config path and owner-only permissions; all capabilities default off.
- [x] Guided CLI for init, configure, status, doctor, enrollment, policy enable/disable, polling, queueing, cancellation, hidden passphrase input, and exact-confirmation encrypted-state reset.
- [x] GitHub App Device Flow implementation with repository ID restriction and refresh-token rotation.
- [x] Exact GitHub repository identity verification (repository ID 1496304845).
- [x] Verify the selected workspace GitHub `origin` matches the configured repository using a bounded read-only Git subprocess (no shell); re-check before polling/queue handoff.
- [x] Numeric GitHub actor ID discovery and local allowlisting.
- [x] Encrypted local credential store; no plaintext fallback.
- [x] Encrypted task payload store using AES-256-GCM and scrypt-derived key.
- [x] Persistent X25519 private key stored inside the encrypted task store.
- [x] User-approved public-key issue publishing or manual public-key copy.
- [ ] Register the GitHub App, enable Device Flow, install it only on this repository, and authorize the device.
- [ ] Verify the GitHub App's Issues read/write permission on the real installation.
- [x] Implement and test exact-confirmation lost-passphrase reset/re-enrollment path; the passphrase itself is intentionally unrecoverable and in-place passphrase change is not supported.
- [ ] Verify pairing/revocation lifecycle and recovery behavior.

## C. GitHub task transport and durable intake

- [x] Strict encrypted task envelope schema and local Ed25519 admission attestation.
- [x] End-to-end task payload encryption to the bridge public key (X25519 + HKDF-SHA256 + AES-256-GCM).
- [x] Plaintext legacy task issue bodies rejected.
- [x] Exact generic issue title enforced so plaintext task objectives cannot leak through public titles.
- [x] Public task payload confidentiality verified by Node unit tests; Python-to-Node interoperability vector included.
- [x] Exact repository allowlist and numeric actor allowlist.
- [x] Expiry, maximum TTL, and timestamp validation.
- [x] Strict inbox action allowlist accepts only `task.plan`; `diagnostic` and `task.execute` are rejected.
- [x] Arbitrary shell/MCP/tool actions are rejected.
- [x] Durable task ID/nonce replay protection.
- [x] Encrypted task payload persisted before replay receipt and acknowledgement.
- [x] Staged-to-received recovery if the process stops during admission.
- [x] Bounded issue polling, page iteration, exponential backoff, rate-limit retry timing, and cancellation.
- [x] Idempotent receipt acknowledgement comments.
- [x] Task issue body size limits and bounded API response sizes.
- [x] Implement exact task-label lookup and explicit-confirmation label creation.
- [ ] Verify label lookup/creation against the live GitHub App installation.
- [ ] Publish the live device public key or supply it directly to ChatGPT; verify the public-key issue is visible.
- [ ] Verify issue polling and acknowledgement comment writes against the live GitHub App installation.
- [ ] Verify ChatGPT-created encrypted task issues decrypt successfully on the actual device.
- [ ] Multi-device lease/claim protocol (single local runtime is the current design).

## D. OpenCode V2 integration

- [x] Document official OpenCode V2 API routes and implement the HTTP adapter.
- [x] Require server V2 identity before task queue writes.
- [x] Require exact repository and absolute workspace allowlists.
- [x] Stable task-derived session and message IDs.
- [x] Idempotent retry behavior for session creation and inbox prompt queueing.
- [x] Queue-only prompt submission using `delivery: "queue"` and `resume: false`.
- [x] Default-off queueing capability and explicit global queueing opt-in.
- [x] Automatic handoff limited to `task.plan`; execution actions remain disabled.
- [x] Read session, inbox, and message APIs; cancel pending inbox item.
- [x] Cross-check the bridge's prompt/inbox/cancel routes against the Android v0.9.2 client source.
- [ ] Verify actual Termux server route behavior and session visibility in the connected Android companion app.
- [ ] End-to-end result capture, recovery, and status synchronization against the real server.
- [ ] Verify cancellation semantics on the real OpenCode server.
- [ ] No unsupported app-private API assumptions.

## E. Runtime and operations

- [x] Foreground poller with Ctrl+C/SIGTERM stop behavior.
- [x] Polling pause by stopping the foreground process; restart resumes from durable local state.
- [x] Status and read-only doctor commands.
- [x] Process-restart-safe task receipt and idempotent queue handoff in mocked tests.
- [ ] Android process-death and reboot recovery test.
- [ ] Optional boot start as a separate opt-in (not currently implemented).
- [ ] Structured redacted audit log and diagnostics support bundle.
- [ ] Safe update, rollback, backup, and uninstall verified on-device.
- [ ] Confirm Android battery/background behavior and whether Termux remains alive during normal app switching.

## F. Security and verification

- [x] Unit tests for doctor, authentication, credential encryption, hidden terminal input, workspace-origin verification, state reset, task envelopes, action policy, replay journal, task admission, encrypted task store, GitHub API, task inbox, poller, OpenCode adapter, config, and runtime.
- [x] CI workflow for Node.js 20 and 22 package tests and syntax checks.
- [x] Adversarial tests for replay, signature tampering, malformed payloads, path escape, oversized responses, rate limits, file permissions, uninstall lock safety, and default-deny behavior.
- [x] Internal source-level threat model, security controls, and residual-risk review documented in `BRIDGE_SECURITY_REVIEW.md`.
- [x] Dependency review confirms the bridge runtime uses Node.js built-ins only; no third-party runtime dependencies.
- [ ] Independent security review and automated secret scanning.
- [ ] Android/Termux integration test matrix.

## G. Release gates

- [x] Installer bootstrap commit `d9b7220b6e60a56a8e1a826432e3a9b5d4e1c96f` and its pinned source snapshot `3e3ddf735e2750abc653e0fe6bc67a5ba8521049` both pass Bridge CI on Node.js 20 and 22 (167/167 tests per runtime, 0 failures; source run 49361866391, bootstrap run 49361988106).
- [ ] Real-device read-only doctor and preflight verified.
- [ ] User explicitly completes GitHub App enrollment.
- [ ] User explicitly enables polling.
- [ ] User explicitly enables queue-only OpenCode handoff.
- [ ] Actual task appears in the Android OpenCode app and remains pending until the user resumes it.
- [ ] No task execution, shell, external MCP, merge, deployment, or production mutation is activated by the bridge.
- [ ] Final evidence report and rollback instructions.

## Current release decision

**NOT READY for actual project work.** The bridge has substantial source implementation and automated mocked tests, but no GitHub App enrollment, no real Termux server handshake, no Android companion-app pairing verification, and no live end-to-end task round trip yet. The bridge is designed to queue plan prompts only; it does not execute tasks or activate MCP.
