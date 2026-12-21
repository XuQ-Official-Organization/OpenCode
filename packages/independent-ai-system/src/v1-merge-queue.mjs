// v1-merge-queue.mjs — P4 merge orchestration, queue+state slice
// (Batch 1, owner-approved 2026-12-21; policy: "queue+state lang, walang push").
//
// IOAIS owns the merge QUEUE and its state machine; the actual git mutation
// (rebase/merge/push) is performed by the katawan/OpenCode executor through
// the transitions recorded here. This module never touches git and never
// pushes. Safety properties implemented here:
//   - single active owner per branch (DB partial unique index + pre-check)
//   - merger lease with fencing epochs (stale merger refused, same pattern
//     as v1-runtime task leases)
//   - legal-edge-only transitions (REBASING→VERIFYING→READY→MERGED)
//   - MERGED requires an approval_ref (the executor's approval record id) —
//     IOAIS records the merge, it does not authorize it
//   - ABORTED is reachable from every non-terminal state, with reason
import { v1Error } from "./contracts.mjs";
import { tx, newId, appendAuditV1 } from "./v1-store.mjs";

export const MERGE_STATES = ["QUEUED_FOR_MERGE", "REBASING", "VERIFYING", "READY", "MERGED", "ABORTED"];
export const MERGE_TERMINAL = new Set(["MERGED", "ABORTED"]);

const EDGES = {
  QUEUED_FOR_MERGE: ["REBASING", "ABORTED"],
  REBASING: ["VERIFYING", "ABORTED"],
  VERIFYING: ["READY", "ABORTED"],
  READY: ["MERGED", "ABORTED"],
  MERGED: [],
  ABORTED: [],
};

export function enqueueMerge(db, { id = newId("merge"), taskId, branch, baseSha = null, headSha = null, now = Date.now(), actor = "system" } = {}) {
  if (!taskId) throw v1Error("VALIDATION_ERROR", "taskId required");
  if (!branch || typeof branch !== "string" || !branch.startsWith("ioais/")) {
    throw v1Error("VALIDATION_ERROR", `branch must follow the ioais/<task> ownership convention, got ${String(branch).slice(0, 60)}`);
  }
  const task = db.prepare("SELECT id FROM ioais_v1_tasks WHERE id=?").get(taskId);
  if (!task) throw v1Error("VALIDATION_ERROR", `unknown task ${taskId}`);
  const active = db.prepare("SELECT id FROM ioais_v1_merge_queue WHERE branch=? AND state NOT IN ('MERGED','ABORTED')").get(branch);
  if (active) throw v1Error("CONFLICT", `branch ${branch} already has an active merge (${active.id})`);
  return tx(db, () => {
    db.prepare(`INSERT INTO ioais_v1_merge_queue(id,task_id,branch,base_sha,head_sha,state,fencing_epoch,evidence_refs_json,created_at,updated_at)
      VALUES (?,?,?,?,?,'QUEUED_FOR_MERGE',0,'[]',?,?)`).run(id, taskId, branch, baseSha, headSha, now, now);
    appendAuditV1(db, { actor, role: "control-plane", action: "merge.enqueue", targetRef: id, decision: "queued", detail: { taskId, branch }, ts: now });
    return getMerge(db, id);
  });
}

export function getMerge(db, id) {
  return db.prepare("SELECT * FROM ioais_v1_merge_queue WHERE id=?").get(id) ?? null;
}

export function listMergeQueue(db, { state = null, limit = 200 } = {}) {
  if (state) return db.prepare("SELECT * FROM ioais_v1_merge_queue WHERE state=? ORDER BY created_at ASC, id ASC LIMIT ?").all(state, limit);
  return db.prepare("SELECT * FROM ioais_v1_merge_queue ORDER BY created_at ASC, id ASC LIMIT ?").all(limit);
}

// Claim the oldest available merge for a merger worker: bumps the fencing
// epoch and takes a lease. QUEUED_FOR_MERGE moves to REBASING (the executor
// then performs the rebase and reports VERIFYING when done). Mid-pipeline
// rows whose lease EXPIRED (crashed merger) can be re-claimed in place —
// the epoch bump fences the stale holder out. The lease persists across
// non-terminal transitions and clears only on MERGED/ABORTED.
export function claimNextMerge(db, { mergerId, leaseTtlMs = 60_000, now = Date.now(), actor = null } = {}) {
  if (!mergerId) throw v1Error("VALIDATION_ERROR", "mergerId required");
  return tx(db, () => {
    const row = db.prepare(`SELECT * FROM ioais_v1_merge_queue
      WHERE state='QUEUED_FOR_MERGE'
         OR (state IN ('REBASING','VERIFYING','READY') AND (lease_expires_at IS NULL OR lease_expires_at<=?))
      ORDER BY created_at ASC, id ASC LIMIT 1`).get(now);
    if (!row) return null;
    const leaseId = newId("mlease");
    const epoch = row.fencing_epoch + 1;
    const nextState = row.state === "QUEUED_FOR_MERGE" ? "REBASING" : row.state;
    db.prepare("UPDATE ioais_v1_merge_queue SET state=?, lease_id=?, lease_owner=?, lease_expires_at=?, fencing_epoch=?, updated_at=? WHERE id=? AND fencing_epoch=?")
      .run(nextState, leaseId, mergerId, now + leaseTtlMs, epoch, now, row.id, row.fencing_epoch);
    appendAuditV1(db, { actor: actor ?? mergerId, role: "worker", action: "merge.claim", targetRef: row.id, decision: "claimed", detail: { mergerId, fencingEpoch: epoch, branch: row.branch, resumed: row.state !== "QUEUED_FOR_MERGE" }, ts: now });
    return { ...getMerge(db, row.id), leaseId, fencingEpoch: epoch };
  });
}

function loadOwned(db, { id, leaseId, fencingEpoch }) {
  const row = getMerge(db, id);
  if (!row) throw v1Error("VALIDATION_ERROR", `unknown merge ${String(id).slice(0, 60)}`);
  if (MERGE_TERMINAL.has(row.state)) throw v1Error("ILLEGAL_TRANSITION", `merge ${id} is already ${row.state}`);
  if (row.lease_id !== leaseId) throw v1Error("LEASE_NOT_OWNED", `merge ${id} is leased by another merger`);
  if (row.fencing_epoch !== fencingEpoch) throw v1Error("STALE_FENCING_EPOCH", `stale epoch ${fencingEpoch} (current ${row.fencing_epoch}); refusing`);
  return row;
}

export function transitionMerge(db, { id, leaseId, fencingEpoch, to, approvalRef = null, evidenceRefs = null, now = Date.now(), actor = null } = {}) {
  if (!MERGE_STATES.includes(to)) throw v1Error("VALIDATION_ERROR", `unknown merge state ${String(to).slice(0, 40)}`);
  return tx(db, () => {
    const row = loadOwned(db, { id, leaseId, fencingEpoch });
    if (!EDGES[row.state].includes(to)) throw v1Error("ILLEGAL_TRANSITION", `merge ${row.state} -> ${to} is not legal`);
    if (to === "MERGED" && !approvalRef) throw v1Error("APPROVAL_REF_REQUIRED", "MERGED requires the executor approval_ref; IOAIS records merges, it does not authorize them");
    const refs = evidenceRefs ? JSON.stringify(evidenceRefs.map((r) => String(r).slice(0, 200))) : row.evidence_refs_json;
    if (MERGE_TERMINAL.has(to)) {
      db.prepare("UPDATE ioais_v1_merge_queue SET state=?, approval_ref=COALESCE(?,approval_ref), evidence_refs_json=?, lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, updated_at=? WHERE id=?")
        .run(to, approvalRef, refs, now, id);
    } else {
      // Lease persists across pipeline steps (same claim holder continues).
      db.prepare("UPDATE ioais_v1_merge_queue SET state=?, approval_ref=COALESCE(?,approval_ref), evidence_refs_json=?, updated_at=? WHERE id=?")
        .run(to, approvalRef, refs, now, id);
    }
    appendAuditV1(db, { actor: actor ?? row.lease_owner ?? "merger", role: "worker", action: "merge.transition", targetRef: id, decision: to.toLowerCase(), detail: { from: row.state, to, branch: row.branch, ...(approvalRef ? { approvalRef } : {}) }, ts: now });
    return getMerge(db, id);
  });
}

export function abortMerge(db, { id, leaseId, fencingEpoch, reason, now = Date.now(), actor = null } = {}) {
  if (!reason || typeof reason !== "string") throw v1Error("VALIDATION_ERROR", "abort reason required");
  return tx(db, () => {
    const row = loadOwned(db, { id, leaseId, fencingEpoch });
    if (!EDGES[row.state].includes("ABORTED")) throw v1Error("ILLEGAL_TRANSITION", `merge ${row.state} cannot be aborted`);
    db.prepare("UPDATE ioais_v1_merge_queue SET state='ABORTED', abort_reason=?, lease_id=NULL, lease_owner=NULL, lease_expires_at=NULL, updated_at=? WHERE id=?")
      .run(String(reason).slice(0, 500), now, id);
    appendAuditV1(db, { actor: actor ?? row.lease_owner ?? "merger", role: "worker", action: "merge.abort", targetRef: id, decision: "aborted", detail: { from: row.state, reason: String(reason).slice(0, 200) }, ts: now });
    return getMerge(db, id);
  });
}
