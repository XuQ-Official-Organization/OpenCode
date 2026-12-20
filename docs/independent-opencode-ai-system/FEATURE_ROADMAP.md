# I2 — v1.2 Feature Roadmap (Owner Wishlist: Sections 21–34)

Honest classification of every requested feature. Statuses reflect **verified
reality, not aspiration**. No item is marked done without executed evidence.

**Legend:**
- ✅ IMPLEMENTED — exists, tested (module/test refs)
- 🟡 PARTIAL — foundation exists; extension planned
- 🔨 PLAN-v1.2 — locally buildable next ($0, no blockers)
- 🔒 BLOCKED-OWNER — needs owner decision/capture/budget/approval
- 🌐 BLOCKED-EXTERNAL — needs external network/infra/service/provider onboarding
- 💳 BLOCKED-$0 — paid capability; blocked by mandatory $0 policy
- 📱 OUT-OF-SCOPE-APP — Android-app-side; backend-only constraint applies

**v1.2 build status: rounds A–I COMPLETE (commits b1e8fc0, 6de9fbc, 01d6d71,
1b8b8f4). npm test 198/198; target harness 268/270 stable ×3.**

---

## §21 Compound Reasoning & Multi-Agent Intelligence
| Feature | Status | Notes |
|---|---|---|
| Test-time compute scaling (best-of-N, self-consistency, critique-revise) | ✅ IMPLEMENTED | `v1-consensus.mjs`: seeded best-of-N, majority voting (ties→confidence), bounded critique-revise (hard round cap), audited pipeline |
| Multi-pass specialist routing (planner→coder→verifier→synthesizer, distinct families) | 🟡 PARTIAL | Task graphs + orchestrator + workforce exist; six-gate pipeline (`v1-patch-pipeline.mjs`) implements pack→scope→type/lint→tests→guard→verifier; distinct model families need ≥2 free providers onboarded → 🔒 owner provider onboarding |
| Adaptive decomposition & tree search | 🟡 PARTIAL | `planner.mjs`, `validateTaskGraph`, `topoBatches`, partial/unknown_outcome states; tiered step planning (`planTieredSteps`); full hypothesis branching/backtracking → 🔨 future |
| Context compression & long-horizon memory | 🟡 PARTIAL | Diff-budgeted context packer (Gate 1) + chunking + memory index + knowledge staleness; hybrid BM25+vector retrieval → 🔨 PLAN (vector embeddings need a local model decision 🔒) |
| Cross-model consensus & hallucination guard | ✅ IMPLEMENTED (local) | `crossCheckClaims` + `consensusGate` fail-closed; multi-provider consensus needs provider onboarding 🔒 |
| Meta-prompt & strategy evolution | 🟡 PARTIAL | Self-improvement loop + arena gap registration feed the cycle; automated prompt optimization → 🔨 future |

## §22 Live Sandboxed Execution & Verification Loop
| Feature | Status | Notes |
|---|---|---|
| Ephemeral execution sandboxes (container/WASM/Termux) | 🔒 BLOCKED-OWNER | Execution/PTY disabled pending separate owner approval; six-gate pipeline runners are injectable — a sandbox runner drops in when approved |
| Autonomous debug-repair loop | ✅ IMPLEMENTED (framework) | Six-gate pipeline: structured error packets + bounded retry (maxRetries 0..5) + anti-pattern memory on test failure + dead-letter/owner-queue on cap hit; targeted patch generation itself is the injectable runner (🔒 sandbox approval for live code execution) |
| Live repository grounding (AST index, git diff, impact analysis) | 🟡 PARTIAL | Gate 1 packs symbol graph refs + callers/types deterministically; real AST parser + live repo access → 🔒 owner approval + dependency decision |
| Deterministic tool-use verification | ✅ IMPLEMENTED | Tool policies + approval gates + evidence-cited completion; pipeline Gate 5/6 never trust model self-reports |

## §23 Live Provider Resilience & Zero-Cost Scaling
| Feature | Status | Notes |
|---|---|---|
| Dynamic capability & latency registry | 🟡 PARTIAL | Quality-sample registry + drift detection over recorded signals (`v1-provider-drift.mjs`); LIVE probing → 🌐 BLOCKED-EXTERNAL (network) |
| Intelligent queue & burst smoothing | 🟡 PARTIAL | Priority scheduling + rate limiting + budgets + failover exist; tiered routing (`v1-tiered-routing.mjs`) adds fast/hard escalation policy; token-bucket pacing → 🔨 small future |
| Local / edge inference adapter | 🟡 PARTIAL | Pluggable adapter contracts + deterministic fallback; real llama.cpp/Ollama/WebGPU backends → 🌐 BLOCKED-EXTERNAL + 🔒 owner approval |
| Speculative / tiered routing | ✅ IMPLEMENTED | `triage` (hard-signal wins, no-signal escalates), budget-capped escalation refusal, fast-before-hard step ordering |

## §24 Multimodal & Rich Interactive UX
| Feature | Status | Notes |
|---|---|---|
| Modality-agnostic pipeline (image/PDF/audio OCR/STT/vision) | 🌐 BLOCKED-EXTERNAL + 📱 | Needs ML model infra + app-side ingestion; text/JSON attachment handling exists |
| Low-latency streaming UX | 🟡 PARTIAL | Backend part-streams exist; UI → 📱 OUT-OF-SCOPE-APP |
| Interactive artifact previews | 📱 OUT-OF-SCOPE-APP | Client-side sandboxed rendering |
| Voice & mobile-first ergonomics | 📱 OUT-OF-SCOPE-APP + 🌐 | Background-safe sync infra external; voice needs STT models 🔒 |

## §25 Real-World Benchmarking & Continuous Evaluation
| Feature | Status | Notes |
|---|---|---|
| Live unseen task suite | ✅ IMPLEMENTED (synthetic-unfrozen) | `v1-rolling-suite.mjs`: provenance-tracked registry outside frozen Tier-A, retirement with audited reasons, delegated + new kinds; real production traces → 🔒 (needs production data) |
| Frontier baseline comparison harness | 💳 BLOCKED-$0 | Paid reference APIs (same gate as Tier-B); 🔒 owner budget unblocks |
| Production trace replay & regression gate | ✅ IMPLEMENTED (replay) | `v1-trace-replay.mjs`: deterministic replay at any cursor + continuity verification; `checkRegression` + arena corpus; anonymized production trace replay → 🔒 (needs production traces) |
| Real device & environment parity | 🔒 BLOCKED-OWNER | PIN-001..012 device capture (the 2 blocked target cases) |

## §26 Future-Proof Architecture & Ecosystem Interop
| Feature | Status | Notes |
|---|---|---|
| Protocol-first modularity (MCP, OpenAI facade, adapters) | 🟡 PARTIAL | MCP module exists (execution 🔒); six-gate pipeline runners are pluggable contracts; OpenAI-compatible facade schema → 🔨 small future |
| Swappable cognitive engines (control vs intelligence plane) | ✅ IMPLEMENTED | v1 architecture is exactly this split; provider/adapter replacement tested (TC-NFR-MNT-001/002) |
| Decentralized / cloud-offload runtime | 🌐 BLOCKED-EXTERNAL | Cloud orchestration infra; thin-client contracts 🔒 owner decision |
| Capability discovery & auto-onboarding | 🟡 PARTIAL | Read-only ecosystem discovery exists; sandboxed auto-qualification → 🔒 execution approval |
| Versioned state & forward-compatible schemas | ✅ IMPLEMENTED | Portability bundles + schema versions + forward-only migrations 0001–0014 + crypto-suite descriptors |

## §27 Continual Learning & Episodic Intelligence
| Feature | Status | Notes |
|---|---|---|
| Cross-session skill crystallization | ✅ IMPLEMENTED | `v1-skill-store.mjs`: playbooks from completed/partial task traces only (fail-closed), domain/outcome indexed, usage tracking |
| Negative-example & anti-pattern memory | ✅ IMPLEMENTED | Anti-pattern registry (4 kinds), hash-only signatures (raw failure payloads never stored), gate blocks matching proposals, pipeline auto-records test-failure dead ends |
| User-specific cognitive profiling | 🔒 BLOCKED-OWNER (privacy) | Local scoped store buildable with D0–D4 isolation; profiling needs owner privacy decision + real usage data |
| Dynamic RAG self-tuning | 🔨 PLAN | Citation hit-rate tracking on knowledge module; deterministic rerank heuristics; learned rerankers need model decision 🔒 |
| Temporal knowledge validity | 🟡 PARTIAL | Staleness decay + `markKnowledgeStale` exist; event-time vs ingestion-time → 🔨 small future |

## §28 Computer Use, Browser & GUI Autonomy
| Feature | Status | Notes |
|---|---|---|
| Headless & visual browser agent | 🌐 BLOCKED-EXTERNAL + 🔒 | Web browsing = external network action (owner approval); screenshot grounding needs device/app |
| Desktop/mobile action abstraction | 🔒 BLOCKED-OWNER | UI automation adapters need explicit approval; dry-run preview contracts 🔨 buildable |
| Visual diff & regression inspection | 🌐 BLOCKED-EXTERNAL | Screenshot capture infra external |
| Session-isolated execution profiles | 🟡 PARTIAL | Worker tool scopes + MCP isolation + ephemeral leases/fencing; browser/device sandboxes 🔒 |

## §29 Neuro-Symbolic & Formal Verification Engine
| Feature | Status | Notes |
|---|---|---|
| Solver & CAS integration (Z3/SAT/SMT) | 🌐 BLOCKED-EXTERNAL + 🔒 | Solver library dependency decision; bounded built-in constraint checker 🔨 PLAN |
| Static analysis & formal checks as completion gates | ✅ IMPLEMENTED (framework) | Six-gate pipeline Gates 3/4 are exactly this (injectable typecheck/test runners, fail-closed when absent); wiring real tsc/vitest runners → 🔒 sandbox/dependency approval |
| Executable specification checks (criteria → runnable assertions pre-generation) | ✅ IMPLEMENTED | `v1-criteria-compiler.mjs`: criteria → deterministic assertion specs; pre-generation gate blocks required manual-review criteria; feeds verifyTask with real evidence |
| Causal & counterfactual trace analysis | 🟡 PARTIAL | Trace replay + continuity verification + event/checkpoint chains; automated causal isolation → 🔨 PLAN (builds on replay) |

## §30 Collaborative Multi-User & Multi-Agent Protocols
| Feature | Status | Notes |
|---|---|---|
| Agent-to-agent (A2A) negotiation | 🔨 PLAN | Structured delegation/critique/bidding contracts over task graph; heterogeneous fleets need worker onboarding 🔒 |
| Human-in-the-loop (HITL) steering | ✅ IMPLEMENTED | `pauseTask`/`resumeTask`/`forkSession`/`replanTask`/`cancelTask` with lease fencing preserved |
| Shared workspace CRDTs / locking | 🟡 PARTIAL | Workspace ownership lock exists (CONFLICT on double-ownership); CRDT merge → 🌐 infra decision 🔒 |
| Federated instance peering | 🌐 BLOCKED-EXTERNAL | Zero-trust peering infra; signed capability tokens exist, peering layer 🔒 |

## §31 Compute, Latency & Edge-Native Optimization
| Feature | Status | Notes |
|---|---|---|
| Semantic & prefix caching | 🔨 PLAN | Idempotency ledger exists; deterministic response cache + term-index prefix reuse; embedding cache needs model 🔒 |
| Speculative execution & pre-fetching | 🔒 BLOCKED-OWNER (sandbox warming) + 🟡 | Read-only pre-fetch contracts buildable; sandbox warming blocked on execution approval |
| Progressive rendering & anytime answers | 🟡 PARTIAL | Part streams + `partial` task state + consensus anytime-answer potential; policy wiring → 🔨 PLAN |
| Adaptive quantization & hybrid offload | 🌐 BLOCKED-EXTERNAL | Model quantization infra external |

## §32 Adversarial Robustness & Continuous Red-Teaming
| Feature | Status | Notes |
|---|---|---|
| Automated prompt-injection arena | ✅ IMPLEMENTED | `v1-injection-arena.mjs`: 12-attack synthetic corpus, honest catch rate, misses auto-register improvement gaps, clean controls verify zero false positives |
| Supply-chain & MCP hardening | 🟡 PARTIAL | MCP isolation + per-server credential scoping; signing/reproducible builds/syscall sandboxing → 🌐 BLOCKED-EXTERNAL |
| Model-drift & silent-degradation alarms | ✅ IMPLEMENTED | `v1-provider-drift.mjs`: quality samples → baseline-vs-recent drift detection → suspend + high-urgency owner escalation; <4 samples = honest no-verdict |
| Honey-token & exfiltration traps | ✅ IMPLEMENTED | `v1-canary-trap.mjs`: hash-only trap storage, confirmed hit → emergency stop (owner operator) or CRITICAL escalation; fabricated tokens = anomaly review only (anti-DoS); tamper-verifiable |

## §33 Extensibility, Marketplace & Developer Experience
| Feature | Status | Notes |
|---|---|---|
| Plugin & skill SDK | 🟡 PARTIAL | Pluggable gate-runner contracts + tool registry + skill store; versioned sandboxed SDK packaging → 🔨 future; marketplace → 🌐 BLOCKED-EXTERNAL |
| Zero-code workflow builder | 🔨 PLAN | Declarative DAG composer compiling to `validateTaskGraph` (local); visual UI → 📱 |
| Interactive trace debugger | ✅ IMPLEMENTED | `v1-trace-replay.mjs`: ordered session traces, deterministic replay at any cursor, continuity/gap verification, redacted bounded debug timeline |
| Open standards compliance | 🟡 PARTIAL | JSON-Schema validation exists; OTel export 🔨 small; OAuth/OIDC — device pairing exists, full OIDC needs IdP 🌐 |

## §34 Sustainable Scaling & Post-Frontier Readiness
| Feature | Status | Notes |
|---|---|---|
| Model-generation agnosticism | ✅ IMPLEMENTED | Capability descriptors + adapter contracts + injectable runners; no hard-coded model quirks (TC-NFR-MNT verified) |
| Autonomous benchmark evolution | ✅ IMPLEMENTED (mechanism) | Rolling-suite retirement with audited reasons + gap registry + cycle runner; auto-generated harder held-out tasks → 🔨 PLAN |
| Energy & quota-footprint budgeting | ✅ IMPLEMENTED | `computeTaskEfficiency`: per-completed-task tokens/calls from the $0-enforced ledger; zero-cost verification inline |
| Long-term cryptographic agility | ✅ IMPLEMENTED (path) | `cryptoSuiteDescriptor` + additive `registerCryptoSuite` (v1 suite immutable); manifests can record suite version; post-quantum suites register as ioais-v2+ when available 🌐 |

---

## v1.2 Build Sequence — ALL ROUNDS COMPLETE

- ✅ **Round A**: `v1-consensus.mjs` + `v1-canary-trap.mjs` + migration 0013 (commit b1e8fc0)
- ✅ **Round B**: `v1-tiered-routing.mjs` (commit 1b8b8f4)
- ✅ **Round C**: `v1-rolling-suite.mjs` + migration 0014 (commit 6de9fbc)
- ✅ **Round D**: `v1-skill-store.mjs` (commit 6de9fbc)
- ✅ **Round E**: `v1-criteria-compiler.mjs` (commit 1b8b8f4)
- ✅ **Round F**: `v1-injection-arena.mjs` (commit 1b8b8f4)
- ✅ **Round G**: `v1-provider-drift.mjs` (commit 1b8b8f4)
- ✅ **Round H**: `v1-trace-replay.mjs` (commit 6de9fbc)
- ✅ **Round I**: `v1-efficiency.mjs` (commit 1b8b8f4)
- ✅ **Bonus**: six-gate patch pipeline `v1-patch-pipeline.mjs` (owner diagram, commit 01d6d71)

## What stays blocked regardless of rounds (honest)

- 💳 Any paid reference benchmark / frontier comparison ($0 policy; owner budget gate)
- 🔒 Real-device compatibility (PIN-001..012), execution sandboxes (approval),
  external MCP (approval), production deployment (approval), credential rotation,
  provider onboarding (multi-family consensus), user profiling privacy decision
- 🌐 Live provider probing, cloud infra, external toolchains, browser automation,
  real AST parser dependency, solver library decision
- 📱 All Android-app-side UX (backend-only constraint)