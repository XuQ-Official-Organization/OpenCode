# AûXQént Termux Bridge — Security Review

Review type: internal source-level security review  
Review date: 2026-12-15  
Reviewed branch: `feat/termux-one-time-bridge`  
Scope: bridge source, installer, GitHub task intake, encrypted local storage, OpenCode V2 queue adapter, and Android companion compatibility  
Decision: **not approved for live production use until device gates and independent review pass**

## Assets and trust boundaries

Protected assets:
- GitHub App user/refresh tokens.
- Bridge passphrase and derived encryption keys.
- Persistent X25519 task-decryption private key.
- Decrypted task objectives and prompts.
- Local task/replay state.
- OpenCode workspace and server credentials.

Trust boundaries:
1. GitHub public Issues API and repository metadata.
2. The local Termux bridge process and private home-directory state.
3. The local OpenCode V2 HTTP server.
4. The OpenCode Android companion app connected to that same server.
5. The task-authoring client (ChatGPT/GitHub connector), which is not assumed to be trusted until the actual issue author ID is verified.

## Implemented controls

- GitHub App Device Flow, repository-ID restriction, exact repository identity check, and numeric authenticated-actor allowlist.
- App permissions limited to repository Metadata read and Issues read/write; no Contents, Actions, Administration, Secrets, Deployments, Workflows, or organization-wide permissions.
- Generic task issue titles; task payloads are encrypted before posting to the public repository.
- X25519 ephemeral sender key agreement, HKDF-SHA256 key derivation, and AES-256-GCM authenticated encryption.
- Persistent recipient private key is stored only inside the encrypted task store.
- Encrypted credential/task stores use scrypt-derived keys and AES-256-GCM; no plaintext fallback.
- Owner-only state/config directory and file permissions; bounded credential, task, replay, and API response sizes.
- Symlink/type checks on sensitive state paths; atomic state writes and cleanup on failure.
- Durable task ID/nonce replay journal, staged admission/recovery, idempotent receipt acknowledgements, and bounded retention.
- Strict action allowlist accepts only `task.plan`; `diagnostic` and `task.execute` are rejected.
- Exact workspace GitHub `origin` verification through a fixed, read-only Git subprocess (no shell), repeated before polling/queue handoff.
- Queue-only OpenCode V2 handoff with stable IDs, `delivery: "queue"`, and `resume: false`; no automatic agent resume.
- Polling and queueing are disabled by default and require explicit local consent.
- Hidden passphrase entry, no passphrase persistence, and explicit-confirmation state reset.
- Installer uses an immutable bootstrap commit and downloads a pinned source archive; no package installation or OpenCode settings changes.
- Uninstall removes bridge code only; encrypted state and GitHub authorization are not silently deleted/revoked.

## Residual risks and limitations

- A compromised Android device, Termux process, GitHub account/token, or OpenCode server can expose task plaintext or authorize unintended actions.
- The passphrase and decrypted task material necessarily exist in process memory while the bridge is running.
- Public GitHub issue metadata, timing, task IDs, and ciphertext remain visible even though task content is encrypted.
- GitHub App authorization and local state are separate; resetting local state does not revoke the authorization at GitHub.
- The task-authoring connector must create issues as the same numeric actor configured by Device Flow; this is not verified until a live issue round trip.
- The bridge accepts only same-device loopback OpenCode URLs, reducing the chance of sending server credentials to a remote host. The bridge is a foreground process. Android may suspend or kill Termux; there is no guarantee of always-on polling.
- Only one local runtime is supported; no multi-device claim/lease protocol exists.
- Queueing is not execution. The user must review and manually resume each task in the OpenCode app.
- No automatic backup, in-place passphrase change, or passphrase recovery exists. Lost-passphrase recovery requires a confirmed local state reset and re-enrollment; previously encrypted tasks cannot be recovered.
- Source-level Android v0.9.2 compatibility does not prove the user's installed app is paired to the correct server.
- No independent penetration test or live-device security assessment has been completed.

## Required before merge or live use

1. Verify actual Termux Node.js/Git versions and the existing OpenCode V2 server endpoint.
2. Complete GitHub App installation and Device Flow on the real device.
3. Verify the live task author ID matches the local allowlist.
4. Complete an encrypted task issue → local receipt → OpenCode pending inbox → Android app visibility round trip.
5. Verify manual resume, cancellation, process-death/restart, and state-reset behavior on-device.
6. Complete an independent security review and record any findings.
7. Obtain explicit user approval before merging this PR or enabling any task execution capability.

## Security invariants

- No plaintext task objectives/prompts in public GitHub issues or comments.
- No secrets in repository files, GitHub Actions logs, or source code.
- No arbitrary shell or MCP execution through the bridge.
- No automatic OpenCode agent resume.
- No paid AI, production mutation, merge, or deployment activated by the bridge.
- Fail closed on identity, repository, workspace, encryption, replay, storage, or API validation errors.
