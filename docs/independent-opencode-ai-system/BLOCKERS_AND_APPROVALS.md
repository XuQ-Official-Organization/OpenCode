# Blockers & Approvals (canonical entry point)

Status: living register. Substantive register:
[`RISK_AND_DEPENDENCY_REGISTER.md`](RISK_AND_DEPENDENCY_REGISTER.md);
Phase 0 additions in [`audit/SECURITY_AND_DEPS.md`](audit/SECURITY_AND_DEPS.md)
and [`audit/PHASE0_BASELINE.md`](audit/PHASE0_BASELINE.md).

BLOCKED (need explicit Owner approval / external gates):
- GitHub push/publish of `feat/independent-ai-system-v11` (audit did not push).
- Phase 10 live Session 1 wire: G2 + G3 + U4 revisit + Owner approval.
- Tier-B benchmarks (U5, paid — $0 policy forbids).
- Production deployment / non-loopback exposure (also needs authenticated HTTP identities).
- External MCP enablement; any paid provider/fallback.

Owner decisions pending (defaults implemented, not ratified): O1 retention
(episodic 90d / audit 180d / project never), O2 verification-class defaults,
O3 per-batch purge approval, O4 provider-qualification order, O5 retire
prototype lock.
