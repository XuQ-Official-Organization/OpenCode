# Security Architecture (canonical entry point)

Status: TESTED (core). Substantive doc: [`SECURITY_AND_GOVERNANCE.md`](SECURITY_AND_GOVERNANCE.md).
Phase 0 findings (fixed + accepted residual risk): [`audit/SECURITY_AND_DEPS.md`](audit/SECURITY_AND_DEPS.md).

Residual risk that gates any remote deployment: HTTP identity is
client-asserted (`actorId`/`actorRole` in bodies); the loopback UI token is
the only authentication. Core role checks enforce, but a token holder can
assert any role. Authenticated identities must be wired into the HTTP layer
before non-loopback exposure. Loopback-only, single-operator model otherwise
TESTED (token-gated mutations, cross-origin Origin rejection, rate limit,
constant-time compare, 1 MiB body cap, egress secret scan, security veto).
