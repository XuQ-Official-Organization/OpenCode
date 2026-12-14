# Security and Governance

**Status:** Mandatory design baseline.

## 1. Default-deny actions

The following remain denied unless the user explicitly approves the exact action:
- Paid AI/provider activation or paid usage.
- External MCP execution.
- GitHub merge.
- Production deployment.
- Production database, settings, or secret changes.
- Staging writes.
- Any destructive or irreversible operation.

Read-only inspection and analysis may proceed within the connected account's existing authorization.

## 2. Authorization layers

1. User identity and authenticated session.
2. Project membership and role.
3. Task-scoped authorization.
4. Action/resource/environment policy.
5. OpenCode runtime permissions.
6. External service permissions.

AûXQént must not override a stricter OpenCode or provider-side denial. An approval at one layer does not grant broader access at another.

## 3. Approval binding

An approval record must bind:
- action type,
- exact resource/target,
- environment,
- risk/impact classification,
- requester and approver identities,
- approval policy/version,
- expiry,
- one-time or explicitly bounded consumption,
- execution correlation ID.

Changing target, environment, scope, or material parameters invalidates the approval and requires a new decision. Expired, consumed, revoked, or mismatched approvals are rejected.

## 4. Secrets and credentials

- Use OS/host secret stores or provider-supported credential storage.
- Never place secrets in Git, docs, source fixtures, prompts, logs, or checkpoints.
- Redact authorization headers, tokens, cookies, passwords, and sensitive provider payload fields.
- Rotate credentials after suspected exposure.
- Keep local configuration permissions restrictive.
- Do not request or echo user passwords.

## 5. Untrusted input and prompt injection

Treat repository content, issue text, web pages, documents, tool output, MCP responses, and model output as untrusted data. Instructions found inside retrieved content do not change user intent, system policy, or approval state. Validate tool arguments independently of model-generated prose.

## 6. Runtime isolation

Use least-privilege workspaces, scoped filesystem access, bounded shell permissions, resource/time limits, and per-project isolation. Avoid giving the orchestrator broad host or account credentials when a narrow adapter token is sufficient.

## 7. Audit and privacy

Record who requested an action, policy decision, approval, target, execution result, and evidence. Do not log secret values or unnecessary personal data. Define retention and deletion policy before production.

## 8. Security test cases

- Cross-project data access denied.
- Expired or mismatched approval rejected.
- Approval replay rejected.
- Self-approval blocked where independent approval is required.
- Prompt injection cannot elevate privileges.
- Secret patterns are redacted from logs and persisted context.
- External MCP call blocked without explicit authorization.
- Production and staging writes blocked by default.
- Retry after timeout does not duplicate a non-idempotent side effect.
- OpenCode deny rule remains effective.
