// v1-contract-versions.mjs — contract version registry (supplement #6,
// Batch 1 hardening, 2026-12-21).
//
// Every durable schema this system emits (task lifecycle, escalation
// packets, audit chain, evidence packs, run manifests) carries a version so
// old evidence stays verifiable after the contracts evolve. This registry is
// the single place that knows which versions exist: additive evolution only
// — a new version is APPENDED, never rewritten, and `current` moves forward.
import { v1Error } from "./contracts.mjs";
import { STATES_V1, STATES, LIFECYCLE_VERSION } from "./state-machine.mjs";
import { ESCALATION_PACKET_VERSION } from "./v1-owner-queue.mjs";
import { MANIFEST_VERSION } from "./v1-live-runners.mjs";

export const CONTRACT_REGISTRY = {
  taskLifecycle: {
    current: LIFECYCLE_VERSION,
    versions: {
      1: { states: STATES_V1, note: "original 11-state lifecycle" },
      2: { states: STATES, note: "P3: +SCOPING/PLANNING/CRITIC front-of-lifecycle, +QUEUED_FOR_MERGE/MERGED/FINALIZING merge tail (additive edges)" },
    },
  },
  escalationPacket: {
    current: ESCALATION_PACKET_VERSION,
    versions: { 1: { note: "P1: kind/title/summary/evidenceRefs/suggestedActions/taskRef" } },
  },
  runManifest: {
    current: MANIFEST_VERSION,
    versions: { 1: { note: "P5: deterministic environment manifest + fingerprint (record/warn phase)" } },
  },
  auditChain: {
    current: 1,
    versions: { 1: { note: "hash-chained ioais_v1_audit rows (detail stored as hash)" } },
  },
  evidencePack: {
    current: 1,
    versions: { 1: { note: "signed evidence packs (scripts/evidence-pack.mjs)" } },
  },
};

export function listContracts() {
  return Object.entries(CONTRACT_REGISTRY).map(([kind, def]) => ({
    kind,
    current: def.current,
    versions: Object.keys(def.versions).map(Number).sort((a, b) => a - b),
  }));
}

export function contractCurrentVersion(kind) {
  const def = CONTRACT_REGISTRY[kind];
  if (!def) throw v1Error("VALIDATION_ERROR", `unknown contract kind ${String(kind).slice(0, 60)}`);
  return def.current;
}

export function isKnownContractVersion(kind, version) {
  const def = CONTRACT_REGISTRY[kind];
  return Boolean(def && Object.prototype.hasOwnProperty.call(def.versions, version));
}

export function assertContractVersion(kind, version) {
  if (!isKnownContractVersion(kind, version)) {
    throw v1Error("VALIDATION_ERROR", `unknown contract version ${String(kind)}@${String(version)} (known: ${listContracts().filter((c) => c.kind === kind).flatMap((c) => c.versions).join(",") || "none"})`);
  }
  return true;
}
