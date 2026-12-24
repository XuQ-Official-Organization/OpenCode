# AI provider credential verification

## Purpose

Provider credential verification is a separate, explicitly approved connectivity check. It does not enable provider inference, model execution, routing, fallback, or paid AI.

## Supported metadata checks

The verification API currently supports these fixed official endpoints:

- OpenAI: `GET https://api.openai.com/v1/models`
- Anthropic: `GET https://api.anthropic.com/v1/models?limit=1`
- Google: `GET https://generativelanguage.googleapis.com/v1beta/models?pageSize=1`

Cloudflare Workers AI uses the host Worker's binding rather than a user credential and is not checked by this endpoint. Custom provider URLs are deliberately rejected so the credential cannot be sent to an arbitrary or private destination.

## Approval and execution boundary

An active workspace Owner requests verification for one exact provider connection. The workspace creates or reuses a pending sensitive approval. A different active Owner must approve the exact action, target, workspace owner, requester, risk, environment, and expiry. The approval is consumed by the control-plane authorization gate before the outbound request.

The UI makes this distinction explicit: a pending request does not contact the provider. Only a successful, independently approved request proceeds to the metadata endpoint.

## Request safeguards

- Fixed provider hostnames and paths; custom endpoints are not accepted.
- HTTPS only; redirects are rejected.
- Five-second request timeout.
- Response streaming is bounded to 16 KiB; oversized bodies are cancelled.
- Only HTTP status, bounded catalog count, and a safe outcome code are retained.
- Credentials and provider response bodies are never returned to the browser or written to the audit event.
- Verification requests use the credential route rate limit.
- Credential rotation resets connection state to `unverified`; revocation disconnects it.
- Success sets connection state to `connected`, but the database policy still enforces `execution_enabled = 0`, paid AI disabled, and a zero budget.

## API

`POST /api/ai-provider-connections/:connectionId/verify`

The request must be same-origin JSON and include `X-Action-Approval-Id` for a valid, unused independent Owner approval. The response contains only the verification outcome, provider HTTP status, catalog item count, and safe reason code.

## Verification and release boundary

Automated tests validate route authorization, approval UX, fixed endpoints, redirect rejection, timeouts, response-size limits, rate limiting, audit events, and execution-disabled invariants. They do not call real providers. A live provider check is an explicit workspace operation and must only occur after an Owner approves it with a valid credential configured.

This feature does not change production configuration, database migrations, Worker deployment, paid AI settings, or MCP execution.
