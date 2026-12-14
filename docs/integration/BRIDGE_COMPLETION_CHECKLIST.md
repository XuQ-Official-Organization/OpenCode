# Bridge Completion Checklist

Status values: Not started / In progress / Verified / Blocked. A feature is Verified only with reproducible evidence and tests on the supported Android/Termux/OpenCode combination.

## A. Discovery and compatibility
- [x] Read-only OpenCode /api/info diagnostic implemented.
- [x] V2 / non-V2 / unknown version classification.
- [x] Loopback HTTP and remote HTTPS policy.
- [x] Basic-auth probe support without credential mutation.
- [ ] Verify actual Android app-to-server pairing compatibility.
- [ ] Verify real Termux Node/npm versions and architecture.
- [ ] Verify exact OpenCode server version and API family on device.

## B. Secure bootstrap and identity
- [x] Read-only Termux preflight script; full one-time installer remains pending.
- [ ] Pinned release download and integrity verification.
- [ ] Local bridge identity generation and rotation.
- [x] GitHub App Device Flow client implementation with repository ID restriction and expiring token refresh.\n- [x] Encrypted local credential store and auth manager/token rotation.\n- [ ] Register the GitHub App, enable Device Flow, install it on this repository, and authorize the device.
- [x] Protected encrypted credential storage; no plaintext fallback.
- [ ] Pairing/revocation lifecycle and recovery codes.

## C. GitHub task transport
- [x] Signed task envelope schema and Ed25519 verification.
- [x] Repository allowlist validation.
- [x] Expiry, maximum TTL, and timestamp checks.
- [x] Explicit action allowlist; arbitrary shell action rejected.
- [x] Nonce replay protection backed by durable storage.
- [x] Bounded issue polling, page iteration, exponential backoff, rate-limit retry timing, and cancellation code.
- [x] Idempotent durable task admission and acknowledgement comments.\n- [ ] Multi-device lease/claim protocol.
- [x] Redacted receipt acknowledgements; no task prompt or credential content is echoed.

## D. OpenCode integration
- [x] Document official OpenCode V2 routes and implement mocked V2 adapter contract.\n- [ ] Verify actual Termux server version and route behavior on-device.
- [x] Session creation and queue-only prompt behind default-off capability, per-task approval signal, V2 check, repository and workspace allowlists.\n- [ ] Connect the approval signal to an actual local approval UI; do not enable queueing before this.
- [x] Exact workspace and repository boundary enforcement in the adapter.
- [x] Prompt queueing, inbox and message retrieval API methods.\n- [ ] End-to-end result capture and recovery against the actual server.
- [x] Cancellation of pending inbox items and bounded response bodies.\n- [ ] Running-task cancellation, execution timeout, and resumable checkpoints.
- [ ] No unsupported app-private API assumptions.

## E. Runtime and operations
- [ ] Foreground lifecycle with status/pause/resume/stop.
- [ ] Optional boot start as separate opt-in.
- [ ] Process-death and reboot recovery.
- [ ] Structured redacted audit log.
- [ ] Diagnostics and support bundle with secrets/paths excluded.
- [ ] Safe update, rollback, backup, and uninstall.

## F. Security and verification
- [x] Initial doctor unit tests.
- [x] Signed-envelope, action-policy, durable journal, and task-admission unit tests.
- [x] CI workflow for bridge package.
- [x] CI green on the latest verified bridge commit (27 tests at the last verified head; 31-test admission suite pending latest CI).
- [ ] Static analysis, dependency and secret scans.
- [ ] Adversarial tests: replay, signature tamper, malformed payload, path escape, oversized body, rate limits.
- [ ] Android/Termux integration test matrix.
- [ ] Independent security review and documented residual risks.

## G. Release gates
- [ ] Read-only bridge release verified on device.
- [ ] User explicitly approves GitHub enrollment.
- [ ] User explicitly enables task planning.
- [ ] User explicitly enables task execution, only after all security gates.
- [ ] Production-impacting actions remain individually gated.
- [ ] Final evidence report and rollback instructions.

## Current release decision

NOT READY for actual project execution. The bridge is in active development. Current verified scope is source-level diagnostics and signed-envelope validation tests; device compatibility, enrollment, task transport, and execution are not yet verified.
