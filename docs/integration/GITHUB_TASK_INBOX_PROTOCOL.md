# GitHub Task Inbox Protocol

## Public repository privacy boundary

The repository `XuQ-Official-Organization/OpenCode` is public. Task descriptions, acceptance criteria, source snippets, credentials, and other sensitive context must never be placed in plaintext GitHub issue bodies, titles, or comments.

The bridge therefore accepts only encrypted task payloads. Issue metadata remains public (task ID, action, repository, timestamps, and nonce), but the task payload is encrypted to the bridge's X25519 public key. Use the exact generic issue title `AûXQént Task <task-id>`; the bridge rejects other titles to prevent accidental plaintext leakage.

Sender-side Python encryption instructions and the exact JSON contract are in [Task Encryption Interoperability](TASK_ENCRYPTION_INTEROP.md).

## Transport

The bridge uses one GitHub Issue per task in the allowlisted repository. Tasks are discovered through the GitHub REST Issues API using the label `auxqent-task`. Pull requests are filtered out.

The bridge discovers open Issues using the label `auxqent-task`. During guided setup, it checks for this label and can create it through the GitHub Issues API only after the user explicitly types `CREATE TASK LABEL`. The GitHub App is installed only on this repository and receives repository metadata read plus Issues read/write.

## Encryption key publication

The bridge generates a persistent X25519 keypair inside its encrypted local task store. The private key never leaves Termux and is encrypted at rest with AES-256-GCM using the user-supplied passphrase.

The public key can be:
- published as a public GitHub issue only after the user types `PUBLISH KEY` during guided setup; or
- copied from the CLI output and supplied directly to ChatGPT.

The public-key issue contains only the public key and its SHA-256 fingerprint. It is safe to publish. ChatGPT must use this key to encrypt each task payload. Do not submit plaintext tasks if the key is unavailable.

## Encrypted issue body

The issue body must be a single JSON object with schema `auxqent.task.enc.v1`. Extra fields and plaintext legacy task bodies are rejected.

Example shape (ciphertext and key values are illustrative):

```json
{
  "schema": "auxqent.task.enc.v1",
  "id": "task_1234567890",
  "issuedAt": 1800000000000,
  "expiresAt": 1800000600000,
  "nonce": "nonce_1234567890123456",
  "action": "task.plan",
  "repository": "XuQ-Official-Organization/OpenCode",
  "encryption": {
    "algorithm": "x25519-hkdf-sha256-aes-256-gcm",
    "ephemeralPublicKey": "-----BEGIN PUBLIC KEY----- ...",
    "salt": "base64...",
    "iv": "base64...",
    "tag": "base64...",
    "ciphertext": "base64..."
  }
}
```

Encryption uses a fresh ephemeral X25519 keypair per task, X25519 Diffie-Hellman, HKDF-SHA256 with info `auxqent-task-payload-v1`, and AES-256-GCM. The canonical task metadata plus algorithm, ephemeral public key, salt, and IV are authenticated as additional data. Any metadata or ciphertext tampering causes decryption failure.

The decrypted payload is a JSON object, bounded to 32 KiB. It is persisted in the local encrypted task store before the replay-journal receipt is committed.

## Origin and attestation

The GitHub API response is the source of task-author identity. The bridge checks the numeric GitHub user ID against a local actor allowlist and checks the exact repository allowlist before decrypting/adopting a task. The GitHub connector used to create task issues must act as one of these allowlisted user IDs; issues authored by another account are rejected.

After decryption, the bridge creates an ephemeral Ed25519 attestation over the normalized task envelope and verifies it through the admission validator. This signature binds the task to the local admission step; it is not a claim that the remote issue author signed the original issue body. GitHub's authenticated issue metadata and HTTPS are the origin trust mechanism.

## Replay safety and durable receipt

The bridge persists the encrypted task payload in a separate AES-256-GCM encrypted task store before committing the replay-journal receipt. New tasks begin in a staged state and become visible to the pending-task worker only after the replay receipt is durable. If the process stops between those writes, the next poll can safely finalize the staged task without accepting a duplicate.

Task ID and nonce replay are rejected. If the journal write fails, the task remains staged and is not acknowledged or queued.

## Acknowledgement

After durable receipt, the bridge checks issue comments for a stable task marker and creates one acknowledgement comment if missing. If the network fails after journaling but before comment creation, the next poll detects the durable receipt and retries the acknowledgement without re-admitting or executing the task.

Acknowledgement comments contain only the task ID and receipt state. They never echo task prompts, acceptance criteria, or credentials.

## Execution boundary

Task admission and task handoff are separate capabilities. The bridge only receives, decrypts, validates, stores, and acknowledges tasks. When the user explicitly enables queue-only handoff, only `task.plan` items are added to an OpenCode session inbox with `resume:false`. The agent is not started; the user must review and manually resume it in the OpenCode app.

`task.execute`, arbitrary shell commands, arbitrary tool calls, MCP invocation strings, and free-form executable instructions are not enabled.

## Operator setup still required

- Register the GitHub App, enable Device Flow, and install it only on this repository.
- Grant Metadata read-only and Issues read/write; do not grant Contents, Actions, Administration, Secrets, Workflows, or Deployments.
- Complete Device Flow authorization.
- Create the `auxqent-task` label.
- Publish or manually share the task encryption public key.
- Ensure ChatGPT encrypts every task payload to the current public key.
- Explicitly enable polling and queue-only handoff on the device.

No task polling or handoff is activated by merely adding this code to the repository.
