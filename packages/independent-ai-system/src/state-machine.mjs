// Authoritative task state machine (see TASK_STATE_MACHINE.md).
// P3 lifecycle extension (Batch 1, owner-approved 2026-12-21): v2 is
// ADDITIVE over v1 — every v1 edge remains legal, so v1 evidence and flows
// stay valid. Tasks record lifecycle_version (DB column, migration 0020);
// old rows are version 1, new rows default to 2.
export const LIFECYCLE_VERSION = 2;

export const STATES_V1 = ["PROPOSED","QUEUED","BLOCKED","ASSIGNED","RUNNING","RETRYING","AWAITING_VERIFICATION","COMPLETED","FAILED","ESCALATED","CANCELLED"];
export const STATES = ["PROPOSED","SCOPING","PLANNING","CRITIC","QUEUED","BLOCKED","ASSIGNED","RUNNING","RETRYING","AWAITING_VERIFICATION","QUEUED_FOR_MERGE","MERGED","FINALIZING","COMPLETED","FAILED","ESCALATED","CANCELLED"];
export const TERMINAL = new Set(["COMPLETED","FAILED","CANCELLED"]);

const EDGES_V1 = [
  ["PROPOSED","QUEUED"],["PROPOSED","BLOCKED"],["PROPOSED","CANCELLED"],
  ["QUEUED","ASSIGNED"],["QUEUED","BLOCKED"],["QUEUED","CANCELLED"],["QUEUED","ESCALATED"],
  ["BLOCKED","QUEUED"],["BLOCKED","CANCELLED"],
  ["ASSIGNED","RUNNING"],["ASSIGNED","RETRYING"],["ASSIGNED","BLOCKED"],["ASSIGNED","CANCELLED"],["ASSIGNED","FAILED"],
  ["RUNNING","AWAITING_VERIFICATION"],["RUNNING","RETRYING"],["RUNNING","BLOCKED"],["RUNNING","CANCELLED"],["RUNNING","FAILED"],["RUNNING","ESCALATED"],
  ["RETRYING","ASSIGNED"],["RETRYING","BLOCKED"],["RETRYING","CANCELLED"],
  ["AWAITING_VERIFICATION","COMPLETED"],["AWAITING_VERIFICATION","RUNNING"],["AWAITING_VERIFICATION","BLOCKED"],["AWAITING_VERIFICATION","ESCALATED"],["AWAITING_VERIFICATION","CANCELLED"],
  ["ESCALATED","QUEUED"],["ESCALATED","CANCELLED"],
];

const EDGES_V2 = [
  ...EDGES_V1,
  // Front-of-lifecycle: scoping → planning → independent critic → queued.
  ["PROPOSED","SCOPING"],
  ["SCOPING","PLANNING"],["SCOPING","BLOCKED"],["SCOPING","CANCELLED"],
  ["PLANNING","CRITIC"],["PLANNING","BLOCKED"],["PLANNING","CANCELLED"],
  ["CRITIC","QUEUED"],["CRITIC","SCOPING"],["CRITIC","BLOCKED"],["CRITIC","CANCELLED"],
  // Merge tail (driven by the P4 merge queue): verified → queued for merge
  // → merged → finalizing (cleanup) → completed. The direct
  // AWAITING_VERIFICATION→COMPLETED edge (v1) remains for tasks that need
  // no merge step.
  ["AWAITING_VERIFICATION","QUEUED_FOR_MERGE"],
  ["QUEUED_FOR_MERGE","MERGED"],["QUEUED_FOR_MERGE","BLOCKED"],["QUEUED_FOR_MERGE","ESCALATED"],["QUEUED_FOR_MERGE","CANCELLED"],
  ["MERGED","FINALIZING"],["MERGED","BLOCKED"],["MERGED","ESCALATED"],
  ["FINALIZING","COMPLETED"],["FINALIZING","BLOCKED"],["FINALIZING","ESCALATED"],
];

export const LEGAL_V1 = new Set(EDGES_V1.map(([a,b]) => `${a}->${b}`));
export const LEGAL = new Set(EDGES_V2.map(([a,b]) => `${a}->${b}`));

export function statesForVersion(version = LIFECYCLE_VERSION) {
  return version === 1 ? STATES_V1 : STATES;
}

export function canTransition(from, to, version = LIFECYCLE_VERSION) {
  if (to === from) return false;
  if (TERMINAL.has(from)) return false;
  return (version === 1 ? LEGAL_V1 : LEGAL).has(`${from}->${to}`);
}
export function assertTransition(from, to, version = LIFECYCLE_VERSION) {
  if (!canTransition(from, to, version)) {
    const e = new Error(`illegal transition ${from} -> ${to}`); e.code = "INVALID_TRANSITION"; throw e;
  }
}
