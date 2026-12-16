// Authoritative task state machine (see TASK_STATE_MACHINE.md).
export const STATES = ["PROPOSED","QUEUED","BLOCKED","ASSIGNED","RUNNING","RETRYING","AWAITING_VERIFICATION","COMPLETED","FAILED","ESCALATED","CANCELLED"];
export const TERMINAL = new Set(["COMPLETED","FAILED","CANCELLED"]);

const EDGES = [
  ["PROPOSED","QUEUED"],["PROPOSED","BLOCKED"],["PROPOSED","CANCELLED"],
  ["QUEUED","ASSIGNED"],["QUEUED","BLOCKED"],["QUEUED","CANCELLED"],["QUEUED","ESCALATED"],
  ["BLOCKED","QUEUED"],["BLOCKED","CANCELLED"],
  ["ASSIGNED","RUNNING"],["ASSIGNED","RETRYING"],["ASSIGNED","BLOCKED"],["ASSIGNED","CANCELLED"],["ASSIGNED","FAILED"],
  ["RUNNING","AWAITING_VERIFICATION"],["RUNNING","RETRYING"],["RUNNING","BLOCKED"],["RUNNING","CANCELLED"],["RUNNING","FAILED"],["RUNNING","ESCALATED"],
  ["RETRYING","ASSIGNED"],["RETRYING","BLOCKED"],["RETRYING","CANCELLED"],
  ["AWAITING_VERIFICATION","COMPLETED"],["AWAITING_VERIFICATION","RUNNING"],["AWAITING_VERIFICATION","BLOCKED"],["AWAITING_VERIFICATION","ESCALATED"],["AWAITING_VERIFICATION","CANCELLED"],
  ["ESCALATED","QUEUED"],["ESCALATED","CANCELLED"],
];
export const LEGAL = new Set(EDGES.map(([a,b]) => `${a}->${b}`));
export function canTransition(from, to) {
  if (to === from) return false;
  if (TERMINAL.has(from)) return false;
  return LEGAL.has(`${from}->${to}`);
}
export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    const e = new Error(`illegal transition ${from} -> ${to}`); e.code = "INVALID_TRANSITION"; throw e;
  }
}
