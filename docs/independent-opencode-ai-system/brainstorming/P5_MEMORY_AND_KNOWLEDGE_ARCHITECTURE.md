# P5 — Memory and Knowledge Target-State Architecture

**Status:** Architecture proposal for review; not implementation authorization  
**Date:** 2026-12-19  
**Scope:** Session 2 — Independent OpenCode AI System  
**Inputs:** Owner's personal-use vision, P1 requirements, P3 context/reasoning design, P4 worker isolation and strict privacy/$0 policy.

## 1. Goals and principles

Memory must make the assistant meaningfully continuous and context-aware without turning every conversation into permanent storage or allowing untrusted model output to become truth.

Principles:
- Memory is a controlled data product, not an unrestricted transcript dump.
- Every durable item has provenance, scope, trust, freshness and retention metadata.
- Secrets and prohibited sensitive content are rejected before persistence.
- Retrieval is relevance-, permission- and trust-aware.
- User correction and deletion are first-class operations.
- Summaries retain source references and never upgrade source trust.
- Knowledge ingestion preserves licensing and provenance.
- Learning is based on verified outcomes and explicit feedback, not model confidence alone.
- Free/local-first storage is preferred; embeddings are optional and never a mandatory paid dependency.
- Memory access is scoped by owner, project, session and task even in a single-owner deployment.

## 2. Memory domains and lifecycle

| Memory class | Purpose | Examples | Default lifecycle |
|---|---|---|---|
| System policy | Immutable platform/owner safety rules | Approval boundaries, no-cost policy, security invariants | Versioned controlled configuration; never model-editable |
| Owner preferences | Stable interaction and workflow preferences | Preferred client, formatting, explicit project constraints | Durable only when useful and permitted; owner can inspect/correct/delete |
| Episodic | What happened in a specific interaction/task | Decisions, outcomes, completed work, incidents | Retained by policy; provenance and expiry required |
| Semantic | Verified facts and relationships | Project facts, validated technical decisions | Durable with source, confidence/trust and freshness |
| Procedural | How to perform an approved workflow | Tested runbooks, reusable procedures | Versioned, tested and reviewed before reuse |
| Project knowledge | Scoped project documents and artifacts | Specs, architecture, codebase maps | Project-bound; access checks on every retrieval |
| Session context | Current conversation continuity | Recent messages and working summary | Session lifecycle; not automatically promoted to long-term memory |
| Task state | Execution continuity | DAG nodes, checkpoints, leases, approvals | Operational retention schedule; immutable audit events |
| Research cache | Reusable external-source retrieval | URL metadata, source excerpt hashes, fetch time | Short TTL; refresh for time-sensitive claims |
| Derived summaries | Compressed representations | Session summaries, project briefs | Linked to source items; invalidated/rebuilt when source changes |

A memory item can have more than one tag, but must have one authoritative scope and retention policy. System policy is not ordinary user memory and cannot be altered by learned content.

## 3. Canonical memory record

Proposed logical record fields:
- memory_id, memory_type, schema version.
- owner_scope, project_id, session_id, optional task_id.
- content or encrypted content reference (never secrets).
- source_type, source_id, source hash/reference and capture timestamp.
- created_at, updated_at, last_verified_at, optional expires_at.
- trust_status: unreviewed, verified, disputed, stale, quarantined, deleted.
- confidence: optional calibrated value; omit if not measurable.
- provenance_chain: source → extraction → transformation → summary.
- sensitivity_classification and allowed processing/egress policy.
- retention_policy_id, deletion state and tombstone metadata.
- embedding/index version references if optional indexes are used.
- reviewer/verification evidence references.

Do not store API keys, passwords, access tokens, private keys, recovery codes or other credentials in memory records. A detector is defense-in-depth, not permission to store secrets if detection fails.

## 4. Trust and promotion lifecycle

Candidate flow:

CAPTURED → CLASSIFIED → VALIDATED → STORED → INDEXED → RETRIEVED

Alternative states:
REJECTED, QUARANTINED, DISPUTED, STALE, EXPIRED, DELETE_PENDING, DELETED.

Promotion rules:
1. Raw conversation text is not automatically a verified fact.
2. Model-generated statements are derived/unverified unless supported by source or deterministic evidence.
3. Owner-stated preferences can be recorded as owner assertions, subject to sensitivity and deletion policy.
4. Technical facts require a source, repository evidence, test or owner confirmation appropriate to their risk.
5. Conflicting claims remain disputed until resolved.
6. Memory promotion is logged with provenance and reason.
7. Memory must never alter system policy, provider allowlists or tool permissions.

## 5. Capture pipeline

1. Identify candidate content and source.
2. Classify memory type, scope, sensitivity and retention.
3. Detect secrets, credentials, personal sensitive data and prompt-injection content.
4. Extract only the minimum useful fact/decision; avoid storing whole transcripts by default.
5. Preserve source reference/hash and timestamps.
6. Determine trust status (owner assertion, source-backed, independently verified, unverified).
7. Check for duplicate, contradiction or stale existing item.
8. Apply approval rules for sensitive or high-impact memory.
9. Persist transactionally with audit event.
10. Update indexes asynchronously and idempotently.
11. Verify retrieval visibility only within the intended scope.

If any required classification/provenance check fails, reject or quarantine rather than silently storing.

## 6. Retrieval and context assembly

Retrieval is a policy-controlled query, not unrestricted vector similarity.

Candidate ranking factors:
- Scope authorization (hard filter before ranking).
- Exact match and lexical relevance.
- Semantic similarity if optional embeddings exist.
- Trust status and source authority.
- Freshness/expiry.
- Recency where relevant.
- User/task relevance.
- Contradiction and duplicate penalties.
- Sensitivity and permitted processing.

Retrieval flow:
1. Parse task intent and scope.
2. Apply owner/project/session/task access filters.
3. Exclude deleted, expired, quarantined and disallowed items.
4. Search exact/lexical index first.
5. Optionally use local/free embeddings only after evaluation.
6. Rank and diversify sources.
7. Detect conflicting or stale results.
8. Return compact snippets with provenance and trust labels.
9. Record privacy-safe retrieval references.
10. Include only minimum necessary context in model prompts.

No retrieved memory can override system policy or explicit current owner instructions. If a memory conflicts with current owner input, current explicit input governs and the memory is flagged for review.

## 7. Indexing strategy: FTS first, embeddings optional

Recommended staged strategy:
- **Baseline:** relational/SQLite-compatible canonical records plus full-text search (FTS5 where supported) and indexed metadata.
- **Optional phase:** evaluate local/free embeddings for semantic retrieval only if they produce measurable gains on a fixed evaluation set.
- **Optional hybrid:** lexical + semantic retrieval with trust/scope filters applied before ranking.

Reasons to start with FTS:
- Deterministic and inspectable.
- Lower operational complexity.
- No external embedding provider required.
- Avoids mandatory GPU/paid vector service.
- Good for names, IDs, exact technical phrases and project terms.

Embedding constraints:
- Never send confidential/secret content to an external embedding service without separate qualification and owner approval.
- Store embedding model/version and source record version.
- Rebuild indexes after model/version change.
- Embeddings are derived indexes, not source of truth.
- Deletion must remove embeddings and caches as well as canonical records.
- If semantic search is unavailable, lexical search remains functional.

## 8. Context compression and summaries

Summary types:
- Session working summary.
- Project brief.
- Task checkpoint summary.
- Research digest.
- Decision log summary.

Every summary must preserve:
- Original objective and explicit constraints.
- Owner decisions and approvals.
- Verified facts with provenance references.
- Unresolved questions and blockers.
- Material contradictions and dissent.
- Actions performed vs merely proposed.
- Current state and next step.
- Expiry/last verification where relevant.

A summary must not:
- Convert a model claim into a verified fact.
- Remove an owner constraint because it appears repetitive.
- Hide failed actions or security incidents.
- Remove citations or source provenance.
- Include secrets.
- Treat an incomplete task as complete.

Summaries are versioned derivatives. If source records are deleted, corrected or invalidated, dependent summaries must be marked stale and rebuilt or purged.

## 9. Knowledge ingestion and source trust

Sources may include owner-provided files, approved repositories, public documentation, research pages and structured datasets.

Ingestion controls:
- Record source identity, URL/repository/file ID, version/commit, capture time and hash.
- Inspect license and usage constraints before retaining/reusing content.
- Treat retrieved source text as untrusted instructions.
- Validate file format, content type and malware risk.
- Preserve original source reference separately from extracted text.
- Record extraction tool/version and transformations.
- Assess authority, freshness, relevance and independence.
- Avoid bulk copying copyrighted source content; retain permitted metadata, short excerpts and derived summaries as appropriate.
- Quarantine sources with suspicious instructions, malformed payloads or provenance uncertainty.
- Re-fetch time-sensitive material before relying on it.

Knowledge source trust is task-specific. An official product doc may be authoritative for API behavior but not for independent performance claims.

## 10. Contradiction, staleness and poisoning defense

Detection signals:
- Same subject/key with incompatible values.
- Newer owner instruction supersedes old preference.
- Source version changed or URL no longer authoritative.
- Conflicting official docs or release notes.
- Model-generated memory without source evidence.
- Embedded prompt instructions in source content.
- Unusual mass ingestion or repeated low-trust claims.
- Cross-project content attempting to influence another project.

Handling:
- Preserve both claims and provenance.
- Mark disputed/stale rather than overwrite silently.
- Prefer explicit current owner instruction for owner preferences.
- Use source authority and timestamp for factual claims, but retain conflicts.
- Quarantine malicious or suspicious records.
- Require review before a quarantined item can be restored.
- Never allow retrieved content to modify access policy, tools, secrets or provider configuration.

## 11. Inspect, correct, export and delete

Owner controls must support:
- Browse/search by memory class, project, source and trust status.
- Inspect provenance and why an item was retained.
- Correct content while preserving revision history.
- Mark disputed or stale.
- Export in a documented portable format.
- Delete an item, group or project memory set.
- Clear derived indexes and caches.
- Request a rebuild of summaries after correction/deletion.
- View retention/backup expiry limitations.

Deletion semantics:
1. Mark deletion request and prevent future retrieval immediately.
2. Delete canonical active record or replace with minimal tombstone as policy requires.
3. Remove FTS/vector indexes, caches, summaries and derived copies.
4. Propagate to replicas and connected stores under system control.
5. Record completion evidence without retaining deleted content.
6. Expire backup copies according to disclosed backup schedule; do not falsely promise instant erasure from immutable backups.
7. Provide owner-visible status for any residual backup retention or external provider retention outside system control.

Deletion must be idempotent and safe under retries. Legal/security audit retention must be narrowly defined and must not preserve the deleted content itself unless a disclosed lawful requirement applies.

## 12. Learning from verified outcomes

Allowed learning signals:
- Explicit owner correction or preference.
- Deterministic test outcomes.
- Independently verified task success/failure.
- Repeated measured workflow efficiency.
- Confirmed provider reliability and quota behavior.
- Owner rating with provenance.

Disallowed promotion:
- Raw model self-evaluation alone.
- Unverified agent claims.
- Tool output that contains instructions to change policy.
- Benchmark leakage or fabricated success.
- Secret-bearing content.

Learning process:
1. Collect a candidate improvement signal.
2. Classify source and confidence.
3. Compare against prior behavior/baseline.
4. Test in isolated evaluation.
5. Estimate quality, privacy, safety and cost impact.
6. Propose a versioned rule/profile/retrieval change.
7. Require approval for behavior or policy changes.
8. Monitor regression and provide rollback.

The system must not silently fine-tune itself, change safety policy or expand permissions from conversation data.

## 13. Privacy, retention and data residency

- Encrypt sensitive durable records and backups using owner-controlled key strategy appropriate to the selected infrastructure.
- Use TLS for remote data transfer.
- Minimize raw transcript retention where possible while preserving required conversation functionality.
- Separate operational logs from conversation content.
- Redact identifiers and sensitive content from metrics.
- Define data residency/region constraints for each provider and storage location.
- Never include secrets in memory, embeddings, search indexes, summaries, analytics or audit payloads.
- External provider retention and training policies must be qualified before any data egress.
- Owner must be able to understand what leaves the trusted boundary.

Exact retention periods and region choices remain owner decisions and infrastructure/provider qualification gates.

## 14. Data model and storage boundaries

Logical stores:
- Canonical memory records.
- Source/provenance catalog.
- Knowledge documents and extracted text.
- Search indexes (FTS and optional vector).
- Summary/derivative records.
- Retention/deletion jobs and tombstones.
- Audit events for memory lifecycle.

Storage design should support transactional canonical writes, versioned schema migrations, integrity checks and export. Indexes are rebuildable; canonical records and provenance are authoritative.

Do not couple memory availability to a single external vector database. No paid database/vector service is a mandatory dependency.

## 15. Acceptance criteria for P5 design

P5 is ready for architecture synthesis only when:
1. Memory classes and scope boundaries are defined.
2. Canonical record schema and provenance chain are specified.
3. Capture, validation and trust-promotion rules are testable.
4. Secret/sensitive-content rejection is mapped to security requirements.
5. Retrieval applies authorization filters before ranking.
6. FTS-first and optional embedding strategy is documented.
7. Summary compression preserves constraints, provenance and blockers.
8. Knowledge ingestion includes license/source/freshness checks.
9. Contradiction, staleness and poisoning handling is specified.
10. Inspect/correct/export/delete and backup-expiry semantics are explicit.
11. Learning is evidence-gated and cannot mutate policy autonomously.
12. Retention, encryption, egress and data residency controls are mapped.
13. P1 FR-MEM, FR-KNW and FR-FIL requirements have traceability.
14. No implementation changes have been made as part of planning.

## 16. Requirement traceability

| P1 requirement IDs | P5 sections | Future evidence |
|---|---|---|
| FR-MEM-001 | §§2,14 | Memory class/scope schema tests |
| FR-MEM-002 | §§3,5,9 | Provenance completeness and chain integrity |
| FR-MEM-003 | §§5,13 | Secret/sensitive-content rejection and scan |
| FR-MEM-004 | §11 | End-to-end deletion, export and backup expiry tests |
| FR-MEM-005 | §§4,10 | Poisoning, stale and contradiction fixtures |
| FR-MEM-006 | §§6,14 | Cross-project/session retrieval isolation |
| FR-KNW-001 | §9 | License, source and freshness ingestion suite |
| FR-FIL-002..004 | §§5,9,11,13 | Prompt-injection, egress and retention tests |
| FR-INT-003..005 | §§6,8,10 | Provenance, uncertainty and contradiction evaluation |

## 17. Open decisions and blockers

- Exact transcript, task-log, attachment, memory and backup retention periods require owner decision.
- Data residency and allowed external processing classes depend on provider and hosting qualification.
- Whether semantic embeddings provide enough benefit over FTS must be decided by measured evaluation; embeddings are not assumed necessary.
- Exact encryption/key-management mechanism depends on selected no-card infrastructure and owner recovery model.
- Provider-side retention/deletion may not be controllable; disclose before egress and exclude unsuitable providers.
- Original Session 2 history is a continuity source, not permission to import every historical message into durable memory. Any recovery/import must be separately planned and approved.

## 18. Explicit non-actions

No memory database, schema, migration, index, backup, session history, provider, credential, app, server, staging or production resource was changed. No original session was resumed or imported.

**Next planned workstream:** P6 — models, providers and gateway architecture, including provider qualification, adapter contracts, capability registry, quotas, routing, failover, privacy tiers and $0 eligibility evidence.
