# GitHub Task Inbox Protocol

## Transport

The bridge uses one GitHub Issue per task in the allowlisted repository. Tasks are discovered through the existing GitHub REST Issues API using the label auxqent-task. Pull requests are filtered out.

A repository administrator must create the auxqent-task label before task submission. The GitHub App is installed only on the OpenCode repository and initially receives repository metadata read plus Issues read/write.

## Task issue body

The issue body must be a single JSON object. Markdown wrappers and extra fields are rejected.

Example shape (values are illustrative):

```json
{
  "schema": "auxqent.task.v1",
  "id": "task_1234567890",
  "issuedAt": 1800000000000,
  "expiresAt": 1800000600000,
  "nonce": "nonce_1234567890123456",
  "action": "task.plan",
  "repository": "XuQ-Official-Organization/OpenCode",
  "payload": {
    "objective": "Describe the requested work and acceptance criteria"
  }
}
```

The task ID and nonce must be unique. Tasks expire no later than 15 minutes after issuance by default. Only the action values diagnostic, task.plan, and task.execute are recognized. Arbitrary shell commands, arbitrary tool calls, MCP invocation strings, and free-form executable instructions are not protocol actions.

## Origin and attestation

The GitHub API response is the source of task-author identity. The bridge checks the numeric GitHub user ID against a local actor allowlist and checks the exact repository allowlist before it parses/adopts a task.

After those checks, the bridge creates an ephemeral Ed25519 attestation over the normalized task envelope. This signature binds the task to the local admission step; it is not a claim that the remote issue author signed the original issue body. GitHub's authenticated issue metadata and HTTPS are the origin trust mechanism. The private attestation key exists only in bridge process memory and is regenerated after restart.

The bridge then verifies that local attestation and writes the task ID and nonce hash to the durable replay journal before acknowledging receipt. Duplicate task IDs or nonces are rejected. If the journal write fails, the task is not acknowledged.

## Acknowledgement

After durable receipt, the bridge checks issue comments for a stable task marker and creates one acknowledgement comment if missing. If the network fails after journaling but before comment creation, the next poll detects the durable receipt and retries the acknowledgement without re-admitting or executing the task.

The acknowledgement explicitly states that execution remains disabled unless separately authorized on the device.

## Execution boundary

Task admission and task execution are separate capabilities. The current inbox only receives, validates, records, and acknowledges tasks. It does not create OpenCode sessions, send prompts, access workspaces, run shell commands, invoke tools, or execute MCP actions.

The default policy denies diagnostic, planning, and execution capabilities until locally enabled. Even when a capability is enabled, this inbox does not execute it; a separately reviewed worker must enforce task-specific approvals and action scoping.

## Operator configuration still required

- Register the GitHub App and enable Device Flow.
- Install it only on the OpenCode repository.
- Configure the public Client ID locally.
- Create the auxqent-task issue label.
- Configure the numeric GitHub actor ID allowlist locally.
- Complete device authorization and unlock the encrypted credential store.

No task polling or execution is activated by merely adding this code to the repository.

## Encrypted durable task store

The bridge persists the validated task payload in a separate AES-256-GCM encrypted task store before committing the replay-journal receipt. New tasks begin in a staged state and become visible to the pending-task worker only after the replay receipt is durable. If the process stops between those writes, the next poll can safely finalize the staged task without accepting a duplicate.

Task state transitions are constrained: staged -> received -> queued -> completed/failed/cancelled. The store is local, private, bounded, and encrypted with the same user-supplied bridge passphrase. Task payloads are never echoed into acknowledgement comments or diagnostic logs.
