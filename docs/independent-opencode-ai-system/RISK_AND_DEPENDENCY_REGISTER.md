# Risk and Dependency Register

| Risk/dependency | Type | Mitigation |
|---|---|---|
| $0 quota ceilings (OpenRouter 50/day shared; Groq ~100 RPD/model) | VERIFIED constraint | Queue truthfully, multi-pool ledger, degraded mode, sequential default |
| Zen/Kilo quotas; Gemini per-account rates; independence data | UNVERIFIED | Phase 4 probes/research; UNKNOWN-defaults everywhere |
| Session 1 G2/G3 + U4 identity | BLOCKED (Ph.10) | Mocks only; Termux path unaffected; recheck volatile Session 1 state before any integration |
| Tier-B paid benchmarks | BLOCKED (U5) | Tier A first; claims deferred |
| OpenCode experimental-route drift; on-device Ollama quality | UNVERIFIED | Pin 2.5.1-termux; adapter isolation; probe before reliance |
| Incubator uncommitted Hermes-removal; bridge-worktree MASTER_CHECKLIST edit | Dependency | Preserve; recheck before import; scanner sweep before migration |
| Android process death/battery | Risk | Checkpoints, pause-not-fail, sweeper recovery |
| Benchmark leakage/self-deception | Risk | Held-out sets, blinded adjudication, CIs, published failures |
| Sandbox feasibility on Termux/Android | UNVERIFIED | Phase 3 spike before autonomous code execution (Ph.7 gate) |
| Frontier model retirement/version drift | Risk | Pinned versions + portable fixtures/artifacts |

Owner decisions pending: O1 retention windows (episodic 90d; audit 180d
default configurable) · O2 verification-class defaults (critical/standard/low)
· O3 per-batch Owner purge approval · O4 Zen/Kilo qualification order ·
O5 retire prototype lock for coordination (recommend retire).
