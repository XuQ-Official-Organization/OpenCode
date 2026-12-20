# I2 — v1.2 Feature Roadmap (Owner Wishlist: Sections 21–34)

Honest classification of every requested feature. Statuses reflect **verified
reality, not aspiration**. No item is marked done without executed evidence.

**Legend:**
- ✅ IMPLEMENTED — exists, tested (module/test refs)
- 🟡 PARTIAL — foundation exists; remaining piece is external/gated
- 🔒 BLOCKED-OWNER — needs owner decision/capture/budget/approval
- 🌐 BLOCKED-EXTERNAL — needs external network/infra/service/provider onboarding
- 💳 BLOCKED-$0 — paid capability; blocked by mandatory $0 policy
- 📱 OUT-OF-SCOPE-APP — Android-app-side; backend-only constraint applies

**v1.2 build status: ALL locally buildable rounds COMPLETE.** Commits:
b1e8fc0 (rounds A), 6de9fbc (C/D/H), 01d6d71 (six-gate pipeline),
1b8b8f4 (B/E/F/G/I), 6b6eba8 (batch 1+2), 51fd95f (batch 3).
Verification: npm test 223/223; target harness 268/270 stable ×3; evidence 270/270.

---

## §21 Compound Reasoning & Multi-Agent Intelligence
| Feature | Status | Notes |
|---|---|---|
| Test-time compute scaling (best-of-N, self-consistency, critique-revise) | ✅ IMPLEMENTED | `v1-consensus.mjs`: seeded best-of-N, majority voting (ties→confidence), bounded critique-revise (hard round cap), audited pipeline |
| Multi-pass specialist routing (planner→coder→verifier→synthesizer, distinct families) | 🟡 PARTIAL | Six-gate pipeline (`v1-patch-pipeline.mjs`) implements pack→scope→type/lint→tests→guard→verifier; distinct model families need ≥2 free providers onboarded → 🔒 owner provider onboarding |
| Adaptive decomposition & tree search | 🟡 PARTIAL | `planner.mjs`, `validateTaskGraph`, `topoBatches`, tiered step planning, partial/unknown_outcome states; full hypothesis branching/backtracking is research-scale → future batch |
| Context compression & long-horizon memory | ✅ IMPLEMENTED (deterministic) | Diff-budgeted context packer (Gate 1), chunking, memory index, knowledge staleness, `v1-hybrid-retrieval.mjs` (deterministic feature-hashing embeddings + BM25-style lexical, alpha-blended); neural embedding upgrade = 🔒 model decision |
| Cross-model consensus & hallucination guard | ✅ IMPLEMENTED (local) | `crossCheckClaims` + `consensusGate` fail-closed; multi-provider consensus needs provider onboarding 🔒 |
| Meta-prompt & strategy evolution | 🟡 PARTIAL | Self-improvement loop + arena gap registration + held-out generation feed the cycle; automated prompt optimization → future batch |

## §22 Live Sandboxed Execution & Verification Loop
| Feature | Status | Notes |
|---|---|---|
| Ephemeral execution sandboxes (container/WASM/Termux) | 🔒 BLOCKED-OWNER | Execution/PTY disabled pending owner approval (owner action #8); six-gate runners are injectable — a sandbox runner drops in when approved |
| Autonomous debug-repair loop | ✅ IMPLEMENTED (framework) | Pipeline: structured error packets + bounded retry + anti-pattern memory on test failure + dead-letter/owner-queue on cap hit; live code execution = the injectable runner (🔒 #8) |
| Live repository grounding (AST index, git diff, impact analysis) | 🟡 PARTIAL | Gate 1 packs symbol graph refs + callers/types deterministically; real AST parser + live repo access → 🔒 owner approval + dependency decision |
| Deterministic tool-use verification | ✅ IMPLEMENTED | Tool policies + approval gates + evidence-cited completion; pipeline Gates 5/6 never trust model self-reports |

## §23 Live Provider Resilience & Zero-Cost Scaling
| Feature | Status | Notes |
|---|---|---|
| Dynamic capability & latency registry | 🟡 PARTIAL | Quality-sample registry + drift detection over recorded signals (`v1-provider-drift.mjs`); LIVE probing → 🌐 BLOCKED-EXTERNAL (network) |
| Intelligent queue & burst smoothing | ✅ IMPLEMENTED | Priority scheduling + `v1-pacing.mjs` token-bucket pacing (deterministic refill, audited denials) + rate limiting + budgets + failover |
| Local / edge inference adapter | 🟡 PARTIAL | Pluggable adapter contracts + deterministic fallback; real llama.cpp/Ollama/WebGPU backends → 🌐 BLOCKED-EXTERNAL + 🔒 owner approval |
| Speculative / tiered routing | ✅ IMPLEMENTED | `v1-tiered-routing.mjs` (hard-signal escalation, budget-capped refusal) + `planSpeculativePreFetch` (read-only contract; execution 🔒) |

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
| Live unseen task suite | ✅ IMPLEMENTED (synthetic-unfrozen) | `v1-rolling-suite.mjs`: provenance registry, retirement, overfitting delta; real production traces → 🔒 (needs production data) |
| Frontier baseline comparison harness | 💳 BLOCKED-$0 | Paid reference APIs (same gate as Tier-B); 🔒 owner budget (action #3) unblocks |
| Production trace replay & regression gate | ✅ IMPLEMENTED (replay) | `v1-trace-replay.mjs` deterministic replay + continuity verification; `checkRegression`; arena corpus; production trace replay → 🔒 |
| Real device & environment parity | 🔒 BLOCKED-OWNER | PIN-001..012 device capture (the 2 blocked target cases) |

## §26 Future-Proof Architecture & Ecosystem Interop
| Feature | Status | Notes |
|---|---|---|
| Protocol-first modularity (MCP, OpenAI facade, adapters) | ✅ IMPLEMENTED | `v1-openai-facade.mjs`: /v1/chat/completions contract validation (role allowlist, forbidden privileged fields, cost_usd=0) + internal mapping; MCP module exists (execution 🔒); pluggable runner contracts |
| Swappable cognitive engines (control vs intelligence plane) | ✅ IMPLEMENTED | v1 architecture is exactly this split; provider/adapter replacement tested (TC-NFR-MNT-001/002) |
| Decentralized / cloud-offload runtime | 🌐 BLOCKED-EXTERNAL | Cloud orchestration infra (ATCM-0 research archived: RESEARCH_ATCM0_EDGE_NATIVE_MESH.md); thin-client contracts 🔒 owner decision |
| Capability discovery & auto-onboarding | 🟡 PARTIAL | Read-only ecosystem discovery exists; sandboxed auto-qualification → 🔒 execution approval |
| Versioned state & forward-compatible schemas | ✅ IMPLEMENTED | Portability bundles + schema versions + forward-only migrations 0001–0016 + crypto-suite descriptors |

## §27 Continual Learning & Episodic Intelligence
| Feature | Status | Notes |
|---|---|---|
| Cross-session skill crystallization | ✅ IMPLEMENTED | `v1-skill-store.mjs`: playbooks from completed/partial task traces only, domain/outcome indexed, usage tracking |
| Negative-example & anti-pattern memory | ✅ IMPLEMENTED | Anti-pattern registry (4 kinds), hash-only signatures, proposal gating, pipeline auto-records dead ends |
| User-specific cognitive profiling | 🔒 BLOCKED-OWNER (privacy) | Local scoped store buildable with D0–D4 isolation; profiling needs owner privacy decision + real usage data |
| Dynamic RAG self-tuning | ✅ IMPLEMENTED | `v1-rag-tuning.mjs`: retrieval samples (cited⊆retrieved enforced), per-source citation hit rates, deterministic tuning suggestions (reduce_top_k, downgrade_source, chunk-size review); learned rerankers = 🔒 model decision |
| Temporal knowledge validity | 🟡 PARTIAL | Staleness decay + `markKnowledgeStale` exist; event-time vs ingestion-time → small future batch |

## §28 Computer Use, Browser & GUI Autonomy
| Feature | Status | Notes |
|---|---|---|
| Headless & visual browser agent | 🌐 BLOCKED-EXTERNAL + 🔒 | Web browsing = external network action (owner approval); screenshot grounding needs device/app |
| Desktop/mobile action abstraction | ✅ IMPLEMENTED (contracts) | `previewAction`/`confirmPreview` dry-run contracts: previews never execute; A2+ requires explicit confirmation actor; live automation adapters → 🔒 owner approval |
| Visual diff & regression inspection | 🌐 BLOCKED-EXTERNAL | Screenshot capture infra external |
| Session-isolated execution profiles | 🟡 PARTIAL | Worker tool scopes + MCP isolation + ephemeral leases/fencing; browser/device sandboxes 🔒 |

## §29 Neuro-Symbolic & Formal Verification Engine
| Feature | Status | Notes |
|---|---|---|
| Solver & CAS integration (Z3/SAT/SMT) | ✅ IMPLEMENTED (bounded) + 🌐 (full) | `v1-constraint-checker.mjs`: deterministic finite-domain solver (eq/neq/lt/gt/leq/geq/all_different, hard search-space cap, honest cap_hit reporting); full Z3/SAT → external dependency decision 🔒 |
| Static analysis & formal checks as completion gates | ✅ IMPLEMENTED (framework) | Pipeline Gates 3/4 (injectable typecheck/test runners, fail-closed when absent); wiring real tsc/vitest runners → 🔒 sandbox approval |
| Executable specification checks (criteria → runnable assertions pre-generation) | ✅ IMPLEMENTED | `v1-criteria-compiler.mjs`: criteria → assertion specs, pre-generation gate, verifyTask-compatible output with real evidence citations |
| Causal & counterfactual trace analysis | ✅ IMPLEMENTED | `v1-causal-trace.mjs`: failure-window isolation, correlated denials/anti-patterns, counterfactual replay; always labeled confidence:heuristic |

## §30 Collaborative Multi-User & Multi-Agent Protocols
| Feature | Status | Notes |
|---|---|---|
| Agent-to-agent (A2A) negotiation | ✅ IMPLEMENTED | `v1-a2a-contracts.mjs`: delegation/critique/bid/conflict contracts (principal validation, self-delegation refused, bids must be $0, winner selection, conflict → owner escalation); heterogeneous fleets need worker onboarding 🔒 |
| Human-in-the-loop (HITL) steering | ✅ IMPLEMENTED | pause/resume/fork/replan/cancel with lease fencing preserved |
| Shared workspace CRDTs / locking | 🟡 PARTIAL | Workspace ownership lock exists (CONFLICT on double-ownership); CRDT merge → 🌐 infra decision 🔒 |
| Federated instance peering | 🌐 BLOCKED-EXTERNAL | Zero-trust peering infra; signed capability tokens exist, peering layer 🔒 |

## §31 Compute, Latency & Edge-Native Optimization
| Feature | Status | Notes |
|---|---|---|
| Semantic & prefix caching | ✅ IMPLEMENTED (deterministic) | `v1-response-cache.mjs`: normalized-question + longest-prefix context reuse, evidence-required storage, TTL, hit accounting; embedding-based cache = 🔒 model decision |
| Speculative execution & pre-fetching | ✅ IMPLEMENTED (contracts) | `planSpeculativePreFetch`: read-only speculation, never executed, writes never speculated; sandbox warming → 🔒 execution approval |
| Progressive rendering & anytime answers | ✅ IMPLEMENTED (policy) | `planAnytimeAnswer`: verified baseline first, bounded deepening under budget caps; part streams + partial state exist |
| Adaptive quantization & hybrid offload | 🌐 BLOCKED-EXTERNAL | Model quantization infra external |

## §32 Adversarial Robustness & Continuous Red-Teaming
| Feature | Status | Notes |
|---|---|---|
| Automated prompt-injection arena | ✅ IMPLEMENTED | `v1-injection-arena.mjs`: 12-attack corpus, honest catch rate, misses auto-register gaps, zero-false-positive controls |
| Supply-chain & MCP hardening | 🟡 PARTIAL | MCP isolation + per-server credential scoping; signing/reproducible builds/syscall sandboxing → 🌐 BLOCKED-EXTERNAL |
| Model-drift & silent-degradation alarms | ✅ IMPLEMENTED | `v1-provider-drift.mjs`: quality samples → baseline-vs-recent drift → suspend + high-urgency escalation; <4 samples = honest no-verdict |
| Honey-token & exfiltration traps | ✅ IMPLEMENTED | `v1-canary-trap.mjs`: hash-only storage, confirmed hit → emergency stop + CRITICAL escalation; anti-DoS anomaly path |

## §33 Extensibility, Marketplace & Developer Experience
| Feature | Status | Notes |
|---|---|---|
| Plugin & skill SDK | 🟡 PARTIAL | Pluggable gate-runner contracts + tool registry + skill store + OpenAI facade; versioned sandboxed SDK packaging → future batch; marketplace → 🌐 BLOCKED-EXTERNAL |
| Zero-code workflow builder | ✅ IMPLEMENTED | `v1-workflow-builder.mjs`: declarative DAG → compile (cycle/dangling/duplicate detection, topo batches) → materialize through EXISTING validateTaskGraph/enqueueTask (no bypass); approval/budget gates per step; visual UI → 📱 |
| Interactive trace debugger | ✅ IMPLEMENTED | `v1-trace-replay.mjs`: ordered traces, deterministic replay at any cursor, continuity/gap verification, redacted bounded timeline + `v1-otel-export.mjs` OTel-shaped export with digest manifests |
| Open standards compliance | ✅ IMPLEMENTED (local) | JSON-Schema validation + OTel export; OTLP push collector → 🌐; OAuth/OIDC — device pairing exists, full OIDC needs IdP 🌐 |

## §34 Sustainable Scaling & Post-Frontier Readiness
| Feature | Status | Notes |
|---|---|---|
| Model-generation agnosticism | ✅ IMPLEMENTED | Capability descriptors + adapter contracts + injectable runners; no hard-coded model quirks (TC-NFR-MNT verified) |
| Autonomous benchmark evolution | ✅ IMPLEMENTED | `v1-heldout-generator.mjs`: fresh adversarial held-out cases from arena-miss gaps (deterministic variants, provenance-linked, abuse-catch kind, honest failures until fixed) + saturation retirement gated on recorded-run threshold + rolling-suite retirement |
| Energy & quota-footprint budgeting | ✅ IMPLEMENTED | `computeTaskEfficiency`: per-completed-task tokens/calls from the $0-enforced ledger |
| Long-term cryptographic agility | ✅ IMPLEMENTED (path) | `cryptoSuiteDescriptor` + additive `registerCryptoSuite` (v1 immutable); post-quantum suites register as ioais-v2+ when available 🌐 |

---

## v1.2 Build Sequence — ALL LOCALLY BUILDABLE ROUNDS COMPLETE

- ✅ **Round A**: `v1-consensus.mjs` + `v1-canary-trap.mjs` + migration 0013 (b1e8fc0)
- ✅ **Round B**: `v1-tiered-routing.mjs` (1b8b8f4)
- ✅ **Round C**: `v1-rolling-suite.mjs` + migration 0014 (6de9fbc)
- ✅ **Round D**: `v1-skill-store.mjs` (6de9fbc)
- ✅ **Round E**: `v1-criteria-compiler.mjs` (1b8b8f4)
- ✅ **Round F**: `v1-injection-arena.mjs` (1b8b8f4)
- ✅ **Round G**: `v1-provider-drift.mjs` (1b8b8f4)
- ✅ **Round H**: `v1-trace-replay.mjs` (6de9fbc)
- ✅ **Round I**: `v1-efficiency.mjs` (1b8b8f4)
- ✅ **Six-gate patch pipeline** (owner diagram): `v1-patch-pipeline.mjs` (01d6d71)
- ✅ **Batch 1**: `v1-pacing.mjs` (token bucket + anytime-answer + pre-fetch contracts),
  `v1-openai-facade.mjs`, `v1-otel-export.mjs` (6b6eba8)
- ✅ **Batch 2**: `v1-a2a-contracts.mjs` (+dry-run previews), `v1-response-cache.mjs`,
  `v1-workflow-builder.mjs`, `v1-rag-tuning.mjs` + migration 0015 (6b6eba8)
- ✅ **Batch 3**: `v1-causal-trace.mjs`, `v1-constraint-checker.mjs`,
  `v1-hybrid-retrieval.mjs`, `v1-heldout-generator.mjs` + migration 0016 (51fd95f)
- ✅ **Research archive**: `RESEARCH_ATCM0_EDGE_NATIVE_MESH.md` (owner-provided
  ATCM-0 blueprint, archived verbatim with provenance + Session 2 mapping)

## What stays blocked regardless of rounds (honest)

- 💳 Any paid reference benchmark / frontier comparison ($0 policy; owner action #3)
- 🔒 Real-device compatibility (PIN-001..012), execution sandboxes (approval #8),
  external MCP (approval #5), production deployment (#4), credential rotation (#2),
  provider onboarding for multi-family consensus, user profiling privacy decision,
  Session-2 workspace recovery (#6), topology/Q6 measurement (#7)
- 🌐 Live provider probing, cloud infra (ATCM-0 external stack), external toolchains
  (real AST parsers, Z3/SAT solvers), browser automation, neural embedding models,
  OTLP collectors, OIDC IdPs
- 📱 All Android-app-side UX (backend-only constraint)

## Future batches (research-scale, not blockers)

- Full hypothesis branching/backtracking tree search (§21)
- Automated meta-prompt optimization loop (§21)
- Event-time vs ingestion-time knowledge tracking (§27)
- Learned rerankers (needs model decision)
- SDK packaging for third-party skills (§33)