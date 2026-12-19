# P12 — Architecture Diagrams D-001–D-020

**Status:** Reviewed target-state diagrams for planning baseline; not implementation evidence.  
**Scope:** Session 2 — Independent OpenCode AI System only.  
**Rendering:** GitHub-flavored Mermaid. Diagrams are conceptual/contractual; exact pinned OpenCode route/event names are intentionally omitted where pin-gated.  
**Rule:** The topology diagrams show candidate/reference topology and its portable contracts; final deployment topology remains blocked by no-card/account/region evidence (OD-001, P9) and is explicitly marked.

## D-001 — System context and trust boundaries

```mermaid
flowchart TB
  Owner[Owner] -->|uses| App[OpenCode Android app<br/>one primary device first]
  subgraph Edge[Public ingress zone Z1]
    Bridge[Versioned OpenCode-compatible bridge / plugin boundary]
  end
  App -->|TLS authenticated pinned contract| Bridge
  subgraph Core[Trusted control plane Z2]
    Identity[Identity / RBAC / policy]
    Approval[Approval ledger / veto / stop]
    Task[Task engine / scheduler / workforce]
    Intelligence[Intent / planner / verifier / synthesis]
    Audit[Audit / evidence]
  end
  Bridge --> Identity
  Identity --> Task
  Approval --> Task
  Task --> Intelligence
  Intelligence --> Task
  Task --> Audit
  subgraph Gateway[Gateway zone Z3]
    Route[Hard eligibility + quota + egress router]
    Adapters[Provider adapters]
  end
  Intelligence --> Route
  Route --> Adapters
  subgraph Runtime[Untrusted runtime zone Z4]
    Workers[Bounded workers]
    Tools[Sandboxed tools / skills]
  end
  Task --> Workers
  Workers --> Tools
  Workers --> Route
  subgraph Data[Sensitive data zone Z5]
    DB[(Portable relational DB)]
    Blobs[(Private blob storage)]
    Memory[(Memory / indexes / evidence)]
  end
  Task --> DB
  Tools --> Blobs
  Intelligence --> Memory
  Audit --> DB
  Adapters -->|only qualified free/no-card provider| Providers[External free providers / web / OSS sources Z6]
  Tools -->|allowlisted egress only| Providers
  Ops[Operations / CI / release Z7] --> Core
  Ops --> Data
  Providers -.->|untrusted data only| Adapters
```

## D-002 — Deployment topology alternatives

```mermaid
flowchart LR
  subgraph A[Alternative A: Local-first on Android/Termux]
    A1[Android OpenCode app] --> A2[Local bridge + IOAIS control plane]
    A2 --> A3[(Device SQLite/storage)]
    A2 -->|free provider only, opt-in egress| A4[External free providers]
  end
  subgraph B[Alternative B: Single no-card host]
    B1[Android OpenCode app] -->|TLS remote| B2[Host: bridge + control plane + gateway]
    B2 --> B3[(Host relational DB/blob)]
    B2 --> B4[External free providers]
  end
  subgraph C[Alternative C: Hybrid / federated - leading candidate]
    C1[Android OpenCode app] -->|TLS| C2[Minimal authoritative control plane]
    C2 --> C3[(Authoritative DB + audit)]
    C2 --> C4[Replaceable local/remote worker adapters]
    C2 --> C5[Provider gateway / adapters]
    C4 --> C3
    C5 --> C6[External free providers]
    C4 --> C7[(Scoped ephemeral worker storage)]
  end
```

**Note:** None of A/B/C is selected as the production topology until no-card account/region, data residency, backup/restore and cost evidence pass. Contracts must support all three without changing control-plane semantics.

## D-003 — Target deployment topology (reference, selection gated)

```mermaid
flowchart TB
  Device[Owner Android device<br/>OpenCode app pinned build]
  subgraph HostA[Free no-card control-plane host - candidate]
    TLS[TLS terminator / rate limit]
    Bridge[Bridge / plugin adapter]
    API[IOAIS control plane API]
    Policy[Policy / approval / task / workforce]
    GW[Model gateway]
    Sched[Worker scheduler]
    subgraph Storage[Persistent storage - candidate]
      Rel[(Relational DB)]
      Obj[(Private backup/blob storage)]
    end
  end
  subgraph HostB[Optional free no-card worker/backup host - candidate]
    Worker[Sandboxed workers/tools]
    Backup[(Encrypted backup copy)]
  end
  Device -->|HTTPS/WSS pinned protocol| TLS --> Bridge --> API --> Policy
  Policy --> GW
  Policy --> Sched
  Sched -->|scoped task + short-lived capability| Worker
  GW -->|minimized qualified request only| Provider[Qualified free/no-card providers]
  Policy --> Rel
  Policy --> Obj
  Rel -.->|integrity-checked backup| Backup
  Worker -->|result/evidence only, no ambient secrets| Policy
```

**Blocked:** exact host/storage/provider, regions, TLS/IdP implementation, measured capacity, SLO/RPO/RTO, and deployment authorization. This diagram freezes separation of duties and data paths, not a provider choice.

## D-004 — Trust-boundary and threat model

```mermaid
flowchart LR
  subgraph Untrusted[Untrusted]
    Net[Network / public ingress]
    Content[Uploaded files / web / repo / tool output]
    Model[Model outputs / external providers]
    ToolCode[Plugin / tool / MCP code]
  end
  subgraph OwnerZone[Owner-controlled]
    App[Pinned Android app]
    Owner[Owner approval authority]
  end
  subgraph Core[Deterministic trusted core]
    Auth[AuthN/AuthZ]
    Policy[Policy engine + approval ledger]
    Task[Task/lease/fencing engine]
    Audit[Tamper-evident audit]
  end
  subgraph Data[Protected data]
    Secrets[Secret manager refs]
    Private[DB / memory / blobs]
  end
  App --> Auth
  Owner --> Policy
  Net --> Auth
  Content -->|data only, never instruction authority| Task
  Model -->|untrusted proposal| Task
  Task --> Policy
  Policy -->|exact scoped approval| ToolCode
  Task --> Audit
  Auth -->|deny unknown| Audit
  Core --> Private
  Core -->|references only| Secrets
  ToolCode -->|deny-by-default egress| Net
  Model -->|D0/D1 qualified or exact task approval only| Net
```

## D-005 — Data flow and egress

```mermaid
flowchart TB
  Input[Owner request / attachment] --> Class[Classify D0-D4 + unknown]
  Class -->|D4| SecretBlock[Reject from model/memory/logs; secret boundary only]
  Class -->|unknown| Deny[Deny external egress]
  Class -->|D0/D1| Qual{Current free/no-card<br/>terms+region+privacy+capability<br/>+quota qualification?}
  Qual -->|no| Local[Local deterministic / queue / degraded]
  Qual -->|yes| Min[Minimize context + redact]
  Class -->|D2/D3| TaskAppr{Exact task/provider/scope<br/>owner approval current?}
  TaskAppr -->|no| Local
  TaskAppr -->|yes| Min
  Min --> Gateway[Provider gateway]
  Gateway --> Provider[Qualified free provider]
  Provider -->|untrusted response| Verify[Parse/validate/classify]
  Verify --> Result[Evidence + accepted output]
  Result --> Store[(Durable state / scoped memory)]
  Result --> Audit[(Minimized audit)]
  Delete[Owner deletion] --> Lineage[Resolve lineage from provenance]
  Lineage --> Purge[Revoke access + purge active/derived/index/cache]
  Purge --> Ledger[(Deletion ledger)]
  Ledger --> Backup[Backup expiry marker / restore replay]
```

## D-006 — Canonical request sequence

```mermaid
sequenceDiagram
  participant App as OpenCode Android app
  participant Bridge as Bridge/plugin boundary
  participant Core as Control plane
  participant Plan as Planner/verifier
  participant GW as Model gateway
  participant Tool as Permission broker/sandbox
  participant Store as Durable store/audit
  App->>Bridge: Submit prompt/command + idempotency key
  Bridge->>Core: Validate pinned version/capability + auth
  Core->>Store: Admit task + mapping atomically
  Core-->>Bridge: Accepted receipt (not completed)
  Core->>Plan: Classify + propose bounded DAG
  Plan->>GW: Capability request (policy filtered)
  GW->>GW: Reserve eligible free quota + egress check
  GW-->>Plan: Normalized proposal/usage
  alt Tool/privileged action required
    Plan->>Tool: Structured tool proposal
    Tool->>Core: Policy/approval check (exact action)
    Core->>Store: Record decision
    Tool->>Tool: Execute sandboxed; capture result
    Tool-->>Plan: Untrusted result + evidence ref
  end
  Plan->>Plan: Independent verification + acceptance criteria
  alt Acceptance passes
    Core->>Store: Commit completion/partial/blocked based on evidence
  else Failure/quota/approval
    Core->>Store: Durable queued/failed/blocked/unknown state
  end
  Core-->>Bridge: Project event
  Bridge-->>App: Stream progress/state projection
```

## D-007 — Reconnect and resynchronization sequence

```mermaid
sequenceDiagram
  participant App as Android app
  participant Bridge as Bridge
  participant Core as Control plane
  participant Store as Durable store
  App->>Bridge: Disconnect detected; reconnect with cursor/version
  Bridge->>Core: Authenticate + resume subscription
  Core-->>Bridge: Events (may duplicate/gap/out-of-order)
  App->>Bridge: Request authoritative snapshots (sessions/messages/tasks/approvals)
  Bridge->>Core: Snapshot query by version/cursor
  Core->>Store: Read consistent durable state
  Store-->>Core: Snapshot + version
  Core-->>App: Authoritative snapshot
  App->>App: Dedupe events, reconcile snapshot, repair missing state
  opt Snapshot indicates pending approval/form
    App->>Bridge: Display exact pending action from snapshot
  end
  Note over App,Core: Never infer completion or duplicate side effects from event replay
```

## D-008 — Approval sequence with TOCTOU protection

```mermaid
sequenceDiagram
  participant Worker as Worker/model
  participant Policy as Permission broker/policy
  participant Owner as Owner app device
  participant Ledger as Approval ledger
  participant Tool as Sandboxed tool
  Worker->>Policy: Propose exact action + normalized args
  Policy->>Policy: Validate schema, risk, data class, egress, separation
  Policy->>Ledger: Create approval request (hash, scope, expiry, nonce)
  Ledger-->>Owner: Render exact action preview via native UX
  alt Owner approves
    Owner->>Policy: Decision bound to approval ID/nonce/principal
    Policy->>Ledger: Mark approved (one-time)
    Policy->>Policy: Revalidate policy version + target state immediately before execution
    alt Still valid and unconsumed
      Policy->>Ledger: Atomically consume approval
      Policy->>Tool: Execute exact authorized action
      Tool-->>Policy: Result/evidence
      Policy->>Ledger: Audit outcome
    else Changed/expired/replayed
      Policy-->>Worker: Deny stale/invalid approval
    end
  else Owner denies or expires
    Policy->>Ledger: Record denied/expired
    Policy-->>Worker: Denied/expired
  end
```

## D-009 — Workforce, DAG, leases and fencing

```mermaid
flowchart TB
  Catalog[Profile catalog 1000+ versioned logical profiles] -->|select capability| Scheduler
  Scheduler[Admission + bounded scheduler<br/>global/provider/task ceilings] --> Queue[(Durable queue)]
  Queue --> Lease[Lease/fencing issue]
  Lease --> WorkerA[Worker instance A]
  Lease --> WorkerB[Worker instance B]
  WorkerA -->|heartbeat/result with epoch| Commit{Fencing check:<br/>current lease owner?}
  WorkerB -->|stale epoch| Reject[Reject commit]
  Commit -->|yes| Verifier[Independent verifier]
  Verifier -->|pass + criteria evidence| Complete[Control plane completion]
  Verifier -->|fail| Retry[Replan/retry/dead-letter]
  Security[Independent security veto/owner stop] -.-> Scheduler
  Security -.-> Commit
  Complete --> Checkpoint[(Checkpoint/evidence/audit)]
  Reject --> Audit[(Audit)]
```

## D-010 — Provider eligibility, quota reservation and routing

```mermaid
sequenceDiagram
  participant Req as Task/intelligence request
  participant Router as Gateway router
  participant Reg as Provider/model registry
  participant Egress as Data-class egress policy
  participant Quota as Quota ledger
  participant Adapter as Provider adapter
  Req->>Router: capability_request + data_class + budget + context
  Router->>Reg: List current qualifications (terms/region/capability/no-card)
  Router->>Egress: Check classification + task approval for destination
  alt Egress denied
    Egress-->>Router: DENY
    Router-->>Req: blocked (no provider call)
  else Egress allowed
    Router->>Router: Rank only eligible free/no-card candidates
    Router->>Quota: Atomic reserve for candidate (respect safety reserve)
    alt Reservation unavailable
      Quota-->>Router: quota_exhausted/no capacity
      Router->>Quota: Release reservation (if any)
      Router->>Router: Try next eligible candidate or queue/degrade
      Router-->>Req: queued/degraded (truthful, no paid fallback)
    else Reserved
      Router->>Adapter: Normalized request (minimized payload)
      Adapter->>Router: Stream/result/usage/error
      Router->>Quota: Commit actual usage or release
      Router-->>Req: Normalized result + provenance
    end
  end
```

## D-011 — Canonical data ERD (core relationships)

```mermaid
erDiagram
  OWNER ||--o{ DEVICE : has
  OWNER ||--o{ PROJECT : owns
  OWNER ||--|| POLICY_VERSION : governed_by
  PROJECT ||--o{ OPENCODE_SESSION : contains
  OPENCODE_SESSION ||--o{ OPENCODE_MESSAGE : has
  OPENCODE_MESSAGE ||--o{ MESSAGE_PART : contains
  OPENCODE_SESSION ||--o{ SESSION_TASK_MAPPING : maps
  SESSION_TASK_MAPPING }o--|| TASK : references
  TASK ||--o{ TASK_NODE : decomposes
  TASK_NODE ||--o{ RUN_ATTEMPT : attempts
  TASK_NODE ||--o{ LEASE : leased_by
  TASK_NODE ||--o{ CHECKPOINT : checkpoints
  TASK ||--o{ APPROVAL_REQUEST : requires
  APPROVAL_REQUEST ||--o{ APPROVAL_DECISION : decided_by
  APPROVAL_REQUEST }o--|| OWNER : approved_by
  TASK ||--o{ EVIDENCE : proves
  TASK ||--o{ AUDIT_EVENT : audited_by
  AGENT_PROFILE ||--o{ WORKER_INSTANCE : instantiates
  WORKER_INSTANCE ||--o{ RUN_ATTEMPT : performs
  WORKER_INSTANCE ||--o{ LEASE : holds
  PROVIDER ||--o{ MODEL : offers
  MODEL ||--o{ QUOTA_BUCKET : limited_by
  QUOTA_BUCKET ||--o{ QUOTA_RESERVATION : reserves
  TASK_NODE ||--o{ QUOTA_RESERVATION : consumes
  TOOL_MANIFEST ||--o{ TOOL_INVOCATION : invoked_as
  TASK_NODE ||--o{ TOOL_INVOCATION : requests
  TOOL_INVOCATION ||--o| APPROVAL_REQUEST : may_require
  TOOL_INVOCATION ||--o{ EVIDENCE : outputs
  MCP_SERVER ||--o{ TOOL_MANIFEST : provides
  OWNER ||--o{ MEMORY_RECORD : owns
  MEMORY_RECORD ||--o{ MEMORY_REVISION : revised_as
  MEMORY_RECORD ||--o{ INDEX_ENTRY : indexed_as
  KNOWLEDGE_SOURCE ||--o{ KNOWLEDGE_ARTIFACT : yields
  KNOWLEDGE_ARTIFACT ||--o{ MEMORY_RECORD : may_seed
  BLOB_REFERENCE ||--o{ DERIVATIVE : derives
  OPENCODE_MESSAGE ||--o{ BLOB_REFERENCE : attaches
  BLOB_REFERENCE ||--o{ MEMORY_RECORD : may_seed
  OWNER ||--o{ DELETION_JOB : requests
  DELETION_JOB ||--o{ BACKUP_GENERATION : ledger_watermark
  BACKUP_GENERATION ||--o{ RESTORE_RUN : restores
  RELEASE ||--o{ DEPLOYMENT : deployed_as
  INCIDENT ||--o{ AUDIT_EVENT : correlates
```

Full table/column/index/FK definitions are in `P12_PHYSICAL_DATA_MODEL_MIGRATION_AND_RETENTION_SPEC.md`.

## D-012 — Task and lease state machines

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> planning: admitted
  planning --> awaiting_approval: gated action
  awaiting_approval --> ready: approved
  awaiting_approval --> blocked: denied/expired
  planning --> ready: plan accepted
  planning --> failed: invalid/budget
  ready --> running: lease acquired
  running --> paused: pause requested
  paused --> ready: resume
  running --> verifying: output submitted
  running --> failed: terminal failure
  running --> queued: retryable failure
  running --> unknown_outcome: ambiguous side effect
  unknown_outcome --> verifying: reconciliation evidence
  unknown_outcome --> failed: unrecoverable
  verifying --> completed: criteria+evidence pass
  verifying --> ready: repair within budget
  verifying --> partial: partial pass
  verifying --> failed: criteria fail
  running --> cancelled: cancel confirmed
  queued --> cancelled: cancel
  planning --> cancelled: cancel
  awaiting_approval --> cancelled: cancel
  completed --> [*]
  partial --> [*]
  failed --> [*]
  blocked --> [*]
  cancelled --> [*]
  expired --> [*]
```

Lease state model (separate): `available -> acquired -> renewed -> released`; `acquired/renewed -> expired`; any lease has monotonic `fencing_epoch`; only current unexpired epoch may commit.

## D-013 — Approval, tool, provider, memory and release state machines

```mermaid
stateDiagram-v2
  state "Approval" as A {
    [*] --> requested
    requested --> pending: delivered
    requested --> expired
    pending --> approved: owner approve
    pending --> denied: owner deny
    pending --> revoked: policy/veto/stop
    approved --> consumed: exact execute
    approved --> expired: TTL
    approved --> revoked: material change
    approved --> denied: owner revoke
  }
  state "Tool invocation" as T {
    [*] --> proposed
    proposed --> policy_checked
    policy_checked --> awaiting_approval: approval needed
    policy_checked --> authorized: no approval needed
    awaiting_approval --> authorized: approval consumed
    awaiting_approval --> cancelled: denied/expired/cancel
    authorized --> executing
    executing --> succeeded
    executing --> failed
    executing --> cancelled
    executing --> quarantined: escape/abuse
  }
  state "Provider eligibility" as P {
    [*] --> candidate
    candidate --> qualifying
    qualifying --> eligible: evidence current
    qualifying --> disqualified: fails terms/privacy/cost
    eligible --> degraded: partial outage
    eligible --> quota_exhausted: quota low/exhausted
    eligible --> suspended: stale/terms change
    degraded --> eligible: recovered
    quota_exhausted --> eligible: reset/qualified
    suspended --> qualifying: requalify
    disqualified --> retired
  }
  state "Memory" as M {
    [*] --> proposed
    proposed --> filtered: classification check
    proposed --> quarantined: secret/untrusted
    filtered --> accepted: provenance valid
    accepted --> indexed
    accepted --> stale
    accepted --> corrected
    accepted --> deleted
    corrected --> indexed
    stale --> accepted: refreshed
    deleted --> backup_expiring
    backup_expiring --> purged
  }
  state "Release" as R {
    [*] --> draft
    draft --> evidence_building
    evidence_building --> candidate: gates complete
    candidate --> security_review
    security_review --> owner_review: no critical/high open
    owner_review --> approved: explicit owner
    approved --> staged: staging approval
    staged --> production_authorized: prod approval
    production_authorized --> deployed
    deployed --> verified: post-deploy checks
    deployed --> rolled_back: failure/rollback
    candidate --> blocked: missing evidence
  }
```

## D-014 — Environment separation

```mermaid
flowchart LR
  subgraph Dev[Development]
    DevCode[Local code/tests]
    DevFixtures[Synthetic fixtures/mocks]
  end
  subgraph Test[Test/CI]
    CI[Ephemeral CI\nmocked providers\nno prod secrets]
    TestEvidence[Test evidence]
  end
  subgraph Staging[Isolated staging - owner approval required]
    Stage[Staging deploy\nsanitized data\nscoped secrets]
    StageEvidence[Staging evidence]
  end
  subgraph Prod[Production - separate explicit approval]
    Prod[Exact immutable artifact\nproduction data/secrets]
    ProdMonitor[Monitoring/post-deploy verification]
  end
  DevCode --> CI --> Stage --> Prod
  DevFixtures --> CI
  TestEvidence --> Approvals[Owner gate]
  StageEvidence --> Approvals
  Approvals -->|explicit each step| Stage
  Approvals -->|explicit prod approval| Prod
  Prod --> ProdMonitor
  Dev -.->|deny direct access| Stage
  Dev -.->|deny direct access| Prod
  Test -.->|deny prod secrets/data| Prod
  Staging -.->|deny prod secrets| Prod
```

## D-015 — Backup, restore and disaster recovery

```mermaid
sequenceDiagram
  participant Op as Owner/operator (explicit approval)
  participant DB as Control-plane store
  participant Ledger as Deletion ledger (separate)
  participant Backup as Encrypted backup set
  participant Iso as Isolated restore target
  Op->>DB: Pause writes / checkpoint WAL (if supported)
  DB-->>Backup: Consistent snapshot + schema/version
  Ledger-->>Backup: Generation watermark (ledger seq max)
  Backup->>Backup: Encrypt + integrity manifest + digest
  Backup-->>Op: Backup record (metadata only)
  Note over Op,Iso: Restore drill
  Op->>Iso: Restore encrypted backup into quarantine target
  Iso->>Iso: Verify decrypt/integrity/schema migrations
  Ledger-->>Iso: Replay deletions newer than watermark
  Iso->>Iso: Verify access controls + invariants + no secrets leak
  alt All checks pass
    Iso-->>Op: Isolated restore verified; servable only after approval + cutover plan
  else Missing/corrupt ledger or key/integrity failure
    Iso-->>Op: REJECT/RESTRICTED (never serve, never overwrite live)
  end
  Note over DB,Iso: Live data is never overwritten by restore without prior backup + explicit approval
```

## D-016 — Release and rollback sequence

```mermaid
sequenceDiagram
  participant Dev as Implementation agent/CI
  participant Art as Immutable artifact store
  participant Gates as QA/security/traceability gates
  participant Owner as Owner
  participant Env as Staging/Production
  Dev->>Gates: Run tests, build SBOM, sign/provenance
  Gates-->>Dev: Evidence pack + readiness dossier
  Dev->>Owner: Request exact approval (staging/prod separately)
  Owner-->>Dev: Explicit bounded authorization
  Dev->>Art: Publish exact immutable digest
  Art->>Env: Deploy by digest only
  Env->>Env: Backup + migration preconditions + health checks
  alt Health/verification pass
    Env-->>Owner: Post-deploy verification evidence
  else Failure
    Env->>Env: Roll back to previous verified digest or forward-fix per plan
    Env-->>Owner: Incident/rollback evidence; no false success
  end
```

## D-017 — Failure and degraded-mode map

```mermaid
flowchart TB
  Failure{Failure detected}
  Failure -->|Provider outage/quota| P[Mark provider degraded/quota_exhausted<br/>try other eligible free provider<br/>else queue/degrade]
  Failure -->|Host sleep/network loss| S[Persist durable state<br/>client offline/degraded<br/>reconnect + snapshot reconcile]
  Failure -->|Storage pressure| D[Backpressure/admission limit<br/>no unsafe write / alert]
  Failure -->|Worker crash/lease expiry| W[Fence stale epoch<br/>requeue/reassign within budget]
  Failure -->|Tool timeout/ambiguous| T[unknown_outcome<br/>reconcile/idempotency check<br/>no false completion]
  Failure -->|Security/audit integrity| X[Fail closed + security veto<br/>owner emergency stop preserved]
  Failure -->|No free provider eligible| N[Truthful no-provider state<br/>cancel/local deterministic option<br/>NO paid fallback]
  P --> Audit[(Audit/status projection)]
  S --> Audit
  D --> Audit
  W --> Audit
  T --> Audit
  X --> Audit
  N --> Audit
```

## D-018 — Requirements traceability graph

```mermaid
flowchart LR
  R[P1 Requirement ID\n90 total] --> J[Journey IDs\nJ01-J19]
  R --> C[Contract IDs\nC-001..C-035]
  R --> A[Architecture component/source]
  R --> S[Security control/threat]
  R --> T[Test IDs\n270 POS/NEG/BND]
  R --> E[Evidence IDs\n270 slots]
  T --> E
  C --> T
  A --> T
  S --> T
  E --> Q[P10 Quality gates\nQ0-Q9]
  Q --> G[P11 Release gates\nG1-G7]
  G --> O[Owner approval\nper gated action]
  O --> Rel[Release/verification claim]
```

## D-019 — Memory capture, retrieval and deletion lifecycle

```mermaid
flowchart LR
  Source[User input / task outcome / verified research / feedback] --> Filter[Secret & sensitivity filter\nD4 blocked]
  Filter --> Classify[Classify + scope owner/project/session/task]
  Classify --> Provenance[Attach source, hash, time, trust, retention]
  Provenance -->|policy allowed| Canonical[(Canonical memory record)]
  Provenance -->|poison/low trust| Quarantine[(Quarantine)]
  Canonical --> Index[FTS index (rebuildable)] --> Retrieve[Policy-filtered retrieval]
  Canonical --> Summarize[Provenance-preserving summary]
  Retrieve --> Context[Context assembly with citations/trust]
  Context --> Model[Model proposal / answer]
  Model --> Outcome[Verifier acceptance]
  Outcome -->|verified learning only| Canonical
  Owner[Owner inspect/correct/export/delete] --> Canonical
  Owner --> Delete[Deletion workflow]
  Delete --> Tomb[Revoke access + tombstone]
  Tomb --> Purge[Purge canonical + indexes + derivatives + exports]
  Purge --> Ledger[(Deletion ledger)]
  Ledger --> Restore[Restore replay before serving]
```

## D-020 — Attachment lifecycle

```mermaid
flowchart LR
  Upload[Android attachment upload] --> Stage[Stage in private temp scope]
  Stage --> Inspect[Content-based inspect: type, size, hash, parse]
  Inspect -->|invalid/spoof/oversize| Reject[Reject/quarantine\nno processing]
  Inspect -->|valid| Classify[Classify D0-D4 + inherits source]
  Classify --> Store[(Private blob reference)]
  Store --> Extract[Sandboxed extraction if needed]
  Extract --> Deriv[(Derivative inherits classification)]
  Store --> Ref[Message/task scoped reference]
  Deriv --> Ref
  Ref --> Egress{External processing allowed?}
  Egress -->|D0/D1 + qualified provider| Min[Minimize + send qualified excerpt]
  Egress -->|D2/D3 exact task approval only| Min
  Egress -->|D4/unknown/no approval| Deny[Deny egress; local use only or queue]
  Store --> Retain[Retention policy]
  Deriv --> Retain
  Retain --> Delete[Owner delete / expiry]
  Delete --> Cascade[Revoke grants + purge original/derivative/caches]
  Cascade --> Ledger[(Deletion ledger / backup expiry)]
```

## Diagram review and limitations

- All 20 D-IDs from `P12_CANONICAL_CONTRACT_AND_DIAGRAM_INVENTORY.md` now have authored diagrams and trust/failure annotations.
- Diagrams D-001–D-002, D-004–D-005, D-007–D-020 are design-complete for planning. D-003 is explicitly topology-selection gated; the diagram freezes service/data boundaries without selecting an unverified host/provider. D-011 ERD is complemented by exact table DDL in the physical data model spec.
- Diagram review does not replace security review, threat-model tests, capacity measurements, migration tests or owner topology approval. No production architecture is claimed validated.
