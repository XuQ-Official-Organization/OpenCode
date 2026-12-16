// Module 8 — Independence Registry: shared-provider/infrastructure detection.
// Detects when two providers share infrastructure, accounts, or upstream dependencies.
// Never claims independence solely because names differ.
import { randomUUID } from "node:crypto";

export function detectSharedInfrastructure(db, domainA, domainB) {
  const a = db.prepare("SELECT * FROM ioais_independence_domains WHERE id=?").get(domainA);
  const b = db.prepare("SELECT * FROM ioais_independence_domains WHERE id=?").get(domainB);
  if (!a || !b) throw new Error("domain not found");

  const signals = [];
  // 1. Same provider account
  if (a.provider_id && a.provider_id === b.provider_id) {
    signals.push({ type: "shared_provider_account", severity: "critical", detail: `both domains use provider ${a.provider_id}` });
  }
  // 2. Same upstream model vendor
  if (a.upstream_vendor && a.upstream_vendor === b.upstream_vendor) {
    signals.push({ type: "shared_upstream_vendor", severity: "high", detail: `both domains use upstream vendor ${a.upstream_vendor}` });
  }
  // 3. Same infrastructure region/zone
  if (a.infra_region && a.infra_region === b.infra_region) {
    signals.push({ type: "shared_infrastructure_region", severity: "medium", detail: `both domains in region ${a.infra_region}` });
  }
  // 4. Same parent organization
  if (a.parent_org && a.parent_org === b.parent_org) {
    signals.push({ type: "shared_parent_org", severity: "high", detail: `both domains under org ${a.parent_org}` });
  }

  return {
    domainA,
    domainB,
    sharedSignals: signals,
    independent: signals.length === 0,
    independenceLevel: signals.length === 0 ? "INDEPENDENT" : signals.some(s => s.severity === "critical") ? "NOT_INDEPENDENT" : "PARTIALLY_INDEPENDENT",
    reason: signals.length === 0 ? "no shared infrastructure detected" : signals.map(s => s.detail).join("; "),
  };
}

export function recordIndependenceEvidence(db, domainId, evidence, now = Date.now()) {
  const id = `indep-evidence-${randomUUID()}`;
  db.prepare(`INSERT INTO ioais_independence_evidence(id,domain_id,evidence_type,source_uri,confidence,created_at)
    VALUES (?,?,?,?,?,?)`)
    .run(id, domainId, evidence.type, evidence.sourceUri, evidence.confidence ?? "medium", now);
  return { id, domainId, recorded: true };
}

export function verifyIndependenceClaim(db, domainA, domainB, claimerId) {
  const detection = detectSharedInfrastructure(db, domainA, domainB);
  const evidenceA = db.prepare("SELECT COUNT(*) n FROM ioais_independence_evidence WHERE domain_id=?").get(domainA).n;
  const evidenceB = db.prepare("SELECT COUNT(*) n FROM ioais_independence_evidence WHERE domain_id=?").get(domainB).n;

  return {
    domainA,
    domainB,
    claimerId,
    claim: detection.independent ? "INDEPENDENT" : "NOT_INDEPENDENT",
    verified: detection.independent && evidenceA > 0 && evidenceB > 0,
    evidenceCountA: evidenceA,
    evidenceCountB: evidenceB,
    detection,
    reason: detection.independent
      ? (evidenceA > 0 && evidenceB > 0 ? "independence verified with evidence" : "independence claimed but insufficient evidence")
      : detection.reason,
  };
}
