# I2 — v1.2 Feature Roadmap (Owner Wishlist: Sections 21–34)

Honest classification of every requested feature. Statuses reflect **verified
reality, not aspiration**. No item is marked done without executed evidence.

**Legend:**
- ✅ IMPLEMENTED — exists, tested (module/test refs)
- 🟡 PARTIAL — foundation exists; extension planned
- 🔨 PLAN-v1.2 — locally buildable next ($0, no blockers); sequenced in rounds
- 🔒 BLOCKED-OWNER — needs owner decision/capture/budget/approval
- 🌐 BLOCKED-EXTERNAL — needs external network/infra/service/provider onboarding
- 💳 BLOCKED-$0 — paid capability; blocked by mandatory $0 policy
- 📱 OUT-OF-SCOPE-APP — Android-app-side; backend-only constraint applies

---

## §21 Compound Reasoning & Multi-Agent Intelligence
| Feature | Status | Notes |
|---|---|---|
| Test-time compute scaling (best-of-N, self-consistency, critique-revise) | 🔨 PLAN-v1.2 (round A) | `v1-consensus.mjs`: deterministic seeded sampling, majority voting, bounded critique-revise loops — local strategies only, $0 |
| Multi-pass specialist routing (planner→coder→verifier→synthesizer, distinct families) | 🟡 PARTIAL | Task graphs + orchestrator + workforce exist (`v1-sessions`, baseline `orchestrator`); distinct model families need ≥2 free providers onboarded → 🔒 owner provider onboarding |
| Adaptive decomposition & tree search | 🟡 PARTIAL | `planner.mjs`, `validateTaskGraph`, `topoBatches`, partial/unknown_outcome states exist; full hypothesis branching/backtracking → 🔨 PLAN |
| Context compression & long-horizon memory | 🟡 PARTIAL | Chunking + memory index + knowledge staleness exist; hybrid BM25+vector retrieval → 🔨 PLAN (deterministic local term index exists; vector embeddings need a local model decision 🔒) |
| Cross-model consensus & hallucination guard | 🔨 PLAN-v1.2 (round A) | Claim extraction + evidence cross-check gate in `v1-consensus.mjs`; multi-provider consensus needs provider onboarding 🔒 |
| Meta-prompt & strategy evolution | 🟡 PARTIAL | Self-improvement loop exists (rounds 3/5); evidence-backed prompt optimization hooks into cycle → 🔨 PLAN |

## §22 Live Sandboxed Execution & Verification Loop
| Feature | Status | Notes |
|---|---|---|
| Ephemeral execution sandboxes (container/WASM/Termux) | 🔒 BLOCKED-OWNER | Execution/PTY disabled pending separate owner approval (original constraint); no secure arbitrary-code sandbox exists in-scope today |
| Autonomous debug-repair loop | 🟡 PARTIAL | Bounded retry/backoff/budget caps/dead-letter exist (`recordAttemptFailure`, `runDueRetries`, budgets); targeted patch generation → 🔨 PLAN (intelligence layer) |
| Live repository grounding (AST index, git diff, impact analysis) | 🌐 BLOCKED-EXTERNAL | Requires real multi-file repos + toolchain; AST parser dependency decision needed; git-diff validation contracts 🔨 buildable once repo access owner-approved |
| Deterministic tool-use verification | ✅ IMPLEMENTED | Tool policies + approval gates + evidence-cited completion (`VERIFICATION_REQUIRED`; model self-reports never complete tasks) — TC-FR-TOL/PRV cases |

## §23 Live Provider Resilience & Zero-Cost Scaling
| Feature | Status | Notes |
|---|---|---|
| Dynamic capability & latency registry | 🟡 PARTIAL | Baseline probe workflow exists (`provider_probes`, tests 16–19: no-credentials → UNVERIFIED, no network); LIVE probing → 🌐 BLOCKED-EXTERNAL (network); registry contracts 🔨 |
| Intelligent queue & burst smoothing | 🟡 PARTIAL | Priority scheduling + rate limiting (round 2) + budgets + failover exist; token-bucket pacing → 🔨 PLAN (small) |
| Local / edge inference adapter | 🟡 PARTIAL | Pluggable adapter contracts + deterministic fallback exist (`reasoning-live`); real llama.cpp/Ollama/WebGPU backends → 🌐 BLOCKED-EXTERNAL (install/weights) + 🔒 owner approval |
| Speculative / tiered routing | 🔨 PLAN-v1.2 (round B) | Triage→escalation policy over `selectStrategy` budget-aware ranking; small, local |

## §24 Multimodal & Rich Interactive UX
| Feature | Status | Notes |
|---|---|---|
| Modality-agnostic pipeline (image/PDF/audio OCR/STT/vision) | 🌐 BLOCKED-EXTERNAL + 📱 | Needs ML model infra + app-side ingestion; text/JSON attachment handling exists (`v1-memory` attachments) |
| Low-latency streaming UX | 🟡 PARTIAL | Backend part-streams exist (`createPartStream`/`consumePartStream`); token-by-token UI, collapsible logs, DAG indicators → 📱 OUT-OF-SCOPE-APP |
| Interactive artifact previews | 📱 OUT-OF-SCOPE-APP | Client-side sandboxed rendering |
| Voice & mobile-first ergonomics | 📱 OUT-OF-SCOPE-APP + 🌐 | Background-safe sync infra external; voice needs STT models 🔒 |

## §25 Real-World Benchmarking & Continuous Evaluation
| Feature | Status | Notes |
|---|---|---|
| Live unseen task suite | 🔨 PLAN-v1.2 (round C) | `runTierA` accepts `extraCases`; rolling non-frozen suite registry + overfitting delta (frozen vs rolling) buildable locally; truly real production tasks → 🔒 (needs production traces) |
| Frontier baseline comparison harness | 💳 BLOCKED-$0 | Paid reference APIs (same gate as Tier-B vs Astra 6.3/Fable 5.2); 🔒 owner budget unblocks |
| Production trace replay & regression gate | 🟡 PARTIAL | `checkRegression` + gap registration exist; anonymized trace replay harness → 🔨 PLAN (local) |
| Real device & environment parity | 🔒 BLOCKED-OWNER | PIN-001..012 device capture (the 2 blocked target cases) |

## §26 Future-Proof Architecture & Ecosystem Interop
| Feature | Status | Notes |
|---|---|---|
| Protocol-first modularity (MCP, OpenAI facade, adapters) | 🟡 PARTIAL | MCP module exists (execution disabled 🔒 pending approval); adapter contracts exist; OpenAI-compatible facade schema validation → 🔨 PLAN (small, contract-only) |
| Swappable cognitive engines (control vs intelligence plane) | ✅ IMPLEMENTED | v1 architecture is exactly this split; provider/adapter replacement tested (TC-NFR-MNT-001: contracts unchanged across provider swap) |
| Decentralized / cloud-offload runtime | 🌐 BLOCKED-EXTERNAL | Cloud orchestration infra; thin-client contracts 🔒 owner decision |
| Capability discovery & auto-onboarding | 🟡 PARTIAL | Read-only ecosystem discovery exists (`ecosystem.mjs`, no execution); sandboxed auto-qualification → 🔒 execution approval; owner approval gate exists |
| Versioned state & forward-compatible schemas | ✅ IMPLEMENTED | Portability bundles (round 9) + schema versions + forward-only migrations 0001–0012 |

## §27 Continual Learning & Episodic Intelligence
| Feature | Status | Notes |
|---|---|---|
| Cross-session skill crystallization | 🔨 PLAN-v1.2 (round D) | `v1-skill-store.mjs`: successful task traces → parameterized playbooks (domain/outcome indexed); migration + tests |
| Negative-example & anti-pattern memory | 🔨 PLAN-v1.2 (round D) | Anti-pattern registry (failed tool calls, dead-end plans) gating future proposals via tool-policy check |
| User-specific cognitive profiling | 🔒 BLOCKED-OWNER (privacy) + 🔨 partial | Local scoped store buildable with D0–D4 isolation; profiling itself needs owner privacy decision + real usage data |
| Dynamic RAG self-tuning | 🔨 PLAN | Citation hit-rate tracking on knowledge module; deterministic rerank heuristics; learned rerankers need model decision 🔒 |
| Temporal knowledge validity | 🟡 PARTIAL | Staleness decay + `markKnowledgeStale` exist; event-time vs ingestion-time tracking → 🔨 PLAN (small) |

## §28 Computer Use, Browser & GUI Autonomy
| Feature | Status | Notes |
|---|---|---|
| Headless & visual browser agent | 🌐 BLOCKED-EXTERNAL + 🔒 | Web browsing = external network action (owner approval required); screenshot grounding needs device/app |
| Desktop/mobile action abstraction | 🔒 BLOCKED-OWNER | UI automation adapters need explicit approval; dry-run preview contracts 🔨 buildable |
| Visual diff & regression inspection | 🌐 BLOCKED-EXTERNAL | Screenshot capture infra external |
| Session-isolated execution profiles | 🟡 PARTIAL | Worker tool scopes + MCP isolation + ephemeral leases/fencing exist; browser/device sandboxes 🔒 |

## §29 Neuro-Symbolic & Formal Verification Engine
| Feature | Status | Notes |
|---|---|---|
| Solver & CAS integration (Z3/SAT/SMT) | 🌐 BLOCKED-EXTERNAL + 🔒 | Solver library dependency decision; small built-in deterministic constraint checker 🔨 PLAN (bounded scope) |
| Static analysis & formal checks as completion gates | 🟡 PARTIAL | Criteria gates + validation exist; type-check/fuzz/property-test wiring into completion gates → 🔨 PLAN (node --test based, local) |
| Executable specification checks (criteria → runnable assertions pre-generation) | 🔨 PLAN-v1.2 (round E) | Criteria compiler: acceptance criteria → deterministic assertion specs before execution; gate on compiled specs |
| Causal & counterfactual trace analysis | 🟡 PARTIAL | Events/checkpoints/audit chain exist; causal isolation across multi-agent DAGs → 🔨 PLAN (builds on trace replay) |

## §30 Collaborative Multi-User & Multi-Agent Protocols
| Feature | Status | Notes |
|---|---|---|
| Agent-to-agent (A2A) negotiation | 🔨 PLAN | Structured delegation/critique/bidding contracts over task graph; heterogeneous fleets need worker onboarding 🔒 |
| Human-in-the-loop (HITL) steering | ✅ IMPLEMENTED | `pauseTask`/`resumeTask`/`forkSession`/`replanTask`/`cancelTask` with lease fencing preserved (TC-FR-SES/WRK cases) |
| Shared workspace CRDTs / locking | 🟡 PARTIAL | Workspace ownership lock exists (CONFLICT on double-ownership); CRDT merge → 🌐 infra decision 🔒 |
| Federated instance peering | 🌐 BLOCKED-EXTERNAL | Zero-trust peering infra; signed capability tokens exist (`v1-approvals`/`v1-auth`), peering layer 🔒 |

## §31 Compute, Latency & Edge-Native Optimization
| Feature | Status | Notes |
|---|---|---|
| Semantic & prefix caching | 🔨 PLAN | Idempotency ledger exists; deterministic response cache + local term-index prefix reuse; embedding cache needs model 🔒 |
| Speculative execution & pre-fetching | 🔒 BLOCKED-OWNER (sandbox warming) + 🔨 partial | Read-only pre-fetch contracts buildable; sandbox warming blocked on execution approval |
| Progressive rendering & anytime answers | 🟡 PARTIAL | Part streams + `partial` task state exist; anytime-answer policy (fast baseline → deeper verify) → 🔨 PLAN |
| Adaptive quantization & hybrid offload | 🌐 BLOCKED-EXTERNAL | Model quantization infra external |

## §32 Adversarial Robustness & Continuous Red-Teaming
| Feature | Status | Notes |
|---|---|---|
| Automated prompt-injection arena | 🔨 PLAN-v1.2 (round F) | Threat corpus + `classifyAbuseInput` exist (SEC-003); continuous arena runner hooked into improvement cycle |
| Supply-chain & MCP hardening | 🟡 PARTIAL | MCP isolation + per-server credential scoping exist; signing/reproducible builds/syscall sandboxing → 🌐 BLOCKED-EXTERNAL |
| Model-drift & silent-degradation alarms | 🔨 PLAN-v1.2 (round G) | Drift detector over probe/quality signals → suspend + owner escalation |
| Honey-token & exfiltration traps | 🔨 PLAN-v1.2 (round A) | `v1-canary-trap.mjs`: deployed trap tokens (hash-only storage), scan → confirmed hit triggers emergency stop + CRITICAL owner escalation (leverages round-6 auto-escalation) |

## §33 Extensibility, Marketplace & Developer Experience
| Feature | Status | Notes |
|---|---|---|
| Plugin & skill SDK | 🔨 PLAN | Versioned sandboxed SDK contracts + declarative capability permissions; marketplace → 🌐 BLOCKED-EXTERNAL |
| Zero-code workflow builder | 🔨 PLAN | Declarative DAG composer compiling to `validateTaskGraph` (local); visual UI → 📱 |
| Interactive trace debugger | 🔨 PLAN-v1.2 (round H) | `v1-trace-replay.mjs`: time-travel query over events/checkpoints/decisions per session; deterministic replay assertions |
| Open standards compliance | 🟡 PARTIAL | JSON-Schema validation exists; OTel trace export (local file) 🔨 small; OAuth/OIDC — device pairing exists, full OIDC needs IdP 🌐 |

## §34 Sustainable Scaling & Post-Frontier Readiness
| Feature | Status | Notes |
|---|---|---|
| Model-generation agnosticism | ✅ IMPLEMENTED | Capability descriptors + adapter contracts; no hard-coded model quirks (TC-NFR-MNT-001/002 verified) |
| Autonomous benchmark evolution | 🟡 PARTIAL | Gap registry + cycle runner exist; saturated-benchmark retirement + fresh held-out generation → 🔨 PLAN (small, hooks cycle) |
| Energy & quota-footprint budgeting | 🔨 PLAN-v1.2 (round I) | Per-verified-task efficiency metrics from existing cost ledger + task tables (tokens/calls per completed task) |
| Long-term cryptographic agility | 🔨 PLAN | Pluggable crypto-suite descriptors (current AES-256-GCM/Ed25519 as v1 suites); post-quantum migration path additive; manifests record suite version |

---

## v1.2 Build Sequence (local, $0, no blockers)

- **Round A** (this commit): `v1-consensus.mjs` (best-of-N, self-consistency,
  claim cross-check gate, bounded critique-revise) + `v1-canary-trap.mjs`
  (honey-token traps → emergency stop + owner escalation)
- **Round B**: tiered routing policy (triage → hard-step escalation)
- **Round C**: rolling unseen-task suite + overfitting delta
- **Round D**: skill store + anti-pattern memory (migration 0013+)
- **Round E**: criteria compiler (executable spec checks)
- **Round F**: injection arena runner (hooked into improvement cycle)
- **Round G**: provider drift detector
- **Round H**: trace replay / time-travel debugger
- **Round I**: per-task efficiency metrics + crypto-suite descriptors

## What stays blocked regardless of rounds (honest)

- 💳 Any paid reference benchmark / frontier comparison ($0 policy; owner budget gate)
- 🔒 Real-device compatibility (PIN-001..012), execution sandboxes (approval),
  external MCP (approval), production deployment (approval), credential rotation
- 🌐 Live provider probing/onboarding, cloud infra, external toolchains, browser automation
- 📱 All Android-app-side UX (backend-only constraint)