# Termux Bridge Security Model

## Security posture

The bridge is a local, user-controlled process in the user's existing Termux environment. It receives encrypted GitHub task payloads, validates and persists them locally, and can optionally add plan-only prompts to the existing OpenCode V2 session inbox. It does not execute agents, shell commands, MCP tools, or production operations.

The target GitHub repository is public. Plaintext task objectives, acceptance criteria, source excerpts, credentials, and other sensitive context must never be placed in issue titles, issue bodies, or comments.

## Trust boundaries

1. **Android OpenCode app:** user interface. The bridge does not assume private app APIs or access app-private storage.
2. **Termux bridge process:** local trust boundary. The process holds in-memory GitHub tokens, the local passphrase, and decrypted task data only while running.
3. **GitHub public repository:** issue metadata and ciphertext are public. Task payload confidentiality depends on the X25519 recipient key remaining private.
4. **GitHub App Device Flow:** establishes the authenticated human actor and repository-scoped authorization. The bridge checks the numeric actor ID and exact repository ID.
5. **OpenCode V2 server:** accessed through the documented HTTP API. Plain HTTP is permitted only for loopback; remote endpoints require HTTPS.
6. **Workspace and agent runtime:** a queued prompt remains pending. The user must review and manually resume it in the OpenCode app.

## Cryptographic controls

- GitHub access and refresh tokens are stored in an encrypted local credential file.
- Task payloads are encrypted by the sender to a persistent X25519 public key using X25519, HKDF-SHA256, and AES-256-GCM.
- The matching X25519 private key is stored only inside the encrypted local task store.
- The local task store uses AES-256-GCM with a scrypt-derived key and private filesystem permissions.
- The public key may be published only after explicit user confirmation. The private key is never published or transmitted.
- A Python-to-Node interoperability vector is included in automated tests.
- Decrypted task envelopes receive a local Ed25519 admission attestation. This is an internal validation step, not a claim that the remote GitHub author signed the original payload.

## Authorization and policy controls

- GitHub App installed only on `XuQ-Official-Organization/OpenCode`.
- Required GitHub App permissions: Metadata read-only and Issues read/write.
- Numeric GitHub actor allowlist derived from the authenticated Device Flow account.
- Exact repository identity check (repository ID 1496304845).
- Task schema, action allowlist, expiry, nonce, payload-size, and repository checks.
- Durable replay journal and encrypted staged-to-received task persistence.
- Polling is disabled by default.
- Queueing is disabled by default and requires explicit local opt-in.
- Only `task.plan` can be automatically handed off.
- OpenCode prompt submission uses `delivery: "queue"` and `resume: false`; it does not start the agent.
- `task.execute`, arbitrary shell, arbitrary tool calls, MCP invocation, deployment, merge, and production mutation are not implemented in the bridge.

## Logging and data minimization

- Do not log access/refresh tokens, passphrases, private keys, decrypted task payloads, authorization headers, or environment variables.
- Acknowledgement comments contain only the task ID and receipt state.
- Public issue titles must be generic and must not reveal task objectives.
- The bridge currently emits redacted poll error codes and task counts. A structured audit-log export remains a release gap.

## Incident and recovery behavior

- Invalid actor, ciphertext, metadata, repository, action, expiry, or replay: reject the task.
- Network loss: retain durable state and retry only idempotent intake/queue operations.
- Process restart: recover staged tasks from the encrypted task store and replay journal; polling must be restarted by the user.
- Credential revocation or refresh failure: stop polling and require reauthorization.
- Suspected compromise: disable polling and queueing, revoke GitHub App authorization, and replace the local keypair only after pending tasks are drained or explicitly discarded.

## Release gate

Automated tests and mocked API contracts are not a substitute for a device test. Before the bridge can be used for actual project work, verify the live Termux environment, GitHub App permissions and actor identity, public-key publication, encrypted task issue round trip, OpenCode session visibility in the Android app, and manual resume behavior. Complete an independent security review and document residual risks.
