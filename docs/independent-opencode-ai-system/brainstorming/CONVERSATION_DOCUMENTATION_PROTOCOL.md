# Session 2 — Conversation-to-Documentation Continuity Protocol

**Status:** ACTIVE PROJECT WORKING RULE  
**Scope:** Session 2 only

## 1. Permanent rule

Every substantive Session 2 conversation must result in a durable GitHub documentation update before the conversation's work is considered recorded. The chat is a working interface; the repository documentation is the project continuity record.

This applies to:
- New owner goals, preferences and constraints.
- Answers to questionnaires and clarifications.
- Brainstorming ideas and rejected alternatives.
- Research findings and source links.
- Architecture proposals, diagrams and trade-offs.
- Decisions, approvals and explicit non-approvals.
- Progress, completed work, blockers and unresolved questions.
- Security incidents, risks and recovery plans.
- Corrections to earlier records.
- Next actions and dependency changes.

## 2. Required update behavior

At the end of each substantive conversation/work session:
1. Identify all new facts, decisions, hypotheses, questions and actions.
2. Classify each as OWNER-CONFIRMED, PROPOSED, RESEARCHED, VERIFIED, REJECTED, BLOCKED or SUPERSEDED.
3. Update the relevant canonical document rather than creating duplicate notes unnecessarily.
4. Add dated research/source records when external facts are involved.
5. Update the decision register, open-question register, workstream status and next-action list.
6. Record exactly what changed in a short session log.
7. Re-read the changed GitHub files to verify that the documentation was saved.
8. Report branch, commit and verified file links to the owner.

If a documentation write fails or GitHub is unavailable, explicitly say that the new information is not yet persisted; do not claim it is recorded.

## 3. No duplicate-note clutter

- Maintain canonical documents for vision, architecture, requirements, research, decisions, roadmap, risks and progress.
- Prefer updating the appropriate canonical file over making another similarly named note.
- Create a new document only when it is a distinct durable artifact or research report.
- Keep a dated append-only session log for traceability; do not rewrite history to make an earlier decision appear different.
- When correcting an earlier record, preserve the original entry and add a superseding correction with date and reason.

## 4. Evidence and status integrity

- Never mark work complete based only on an agent statement or passing unit tests.
- Distinguish designed, implemented, tested, independently verified, staged, approved and released.
- Attach evidence/source links and verification date to externally changing claims.
- Clearly label assumptions, estimates and unknowns.
- Do not silently convert proposals into owner decisions.
- Do not inflate project progress using question counts, document counts or test counts.

## 5. Conversation session log

For each substantive work session, record:
- Date/time (UTC where available).
- Topic/workstream.
- Owner input and new decisions.
- Research performed and source links.
- Documents changed.
- Git branch and commit.
- Verification performed.
- What was not done.
- Blockers and next action.

## 6. Approval and safety rules remain in force

Documentation updates on an isolated planning branch do not authorize:
- Coding or changes to implementation branches.
- Original session resume/unarchive/repair.
- Live database or server mutation.
- Provider account connection or inference testing.
- Paid plans, credits, cards, billing or trials.
- External MCP execution.
- PR merge, staging writes, production configuration or deployment.

Each gated action still requires explicit owner approval. Session 1 and Session 3 remain separate and must not be modified by Session 2 work.
