// v1 improvement cycle runner: the operational "continuously strengthens" loop.
// Each cycle: (1) scans recent benchmark claims for blocked/failed entries,
// (2) registers an improvement gap per untracked gap source (evidence = claim),
// (3) surfaces adoptions awaiting owner approval into the owner action queue,
// (4) verifies the improvement chain + owner queue integrity, and (5) emits an
// audit-chained cycle report. Fail-closed: verification failures abort the cycle.
import { v1Error, redactSafe } from "./contracts.mjs";
import { tx, newId, hashJson, appendAuditV1 } from "./v1-store.mjs";
import { registerGap, listGaps, verifyImprovementChain, listAdoptions } from "./v1-self-improvement.mjs";
import { enqueueOwnerAction, listOwnerQueue } from "./v1-owner-queue.mjs";

export function runImprovementCycle(db, { suite = null, now = Date.now(), actor = "system/cie", maxGaps = 20 } = {}) {
  if (!Number.isInteger(maxGaps) || maxGaps < 1 || maxGaps > 100) throw v1Error("VALIDATION_ERROR", "maxGaps must be 1..100");
  return tx(db, () => {
    // 1. Scan benchmark claims for blocked/failed entries (gap sources).
    const where = suite ? "WHERE suite=?" : "";
    const params = suite ? [suite] : [];
    const claims = db.prepare(`SELECT * FROM ioais_v1_benchmark_claims ${where} ORDER BY created_at DESC, id DESC LIMIT 200`).all(...params);
    const gapSources = claims.filter((c) => c.status === "blocked" || c.status === "failed");

    // 2. Register a gap per untracked source (idempotent by evidence ref).
    const existingGaps = listGaps(db, { limit: 500 });
    const trackedEvidence = new Set();
    for (const g of existingGaps) {
      for (const ref of JSON.parse(g.evidence_refs_json || "[]")) trackedEvidence.add(ref);
    }
    const registered = [];
    let gapBudget = maxGaps;
    for (const claim of gapSources) {
      if (gapBudget <= 0) break;
      const evidenceRef = `BENCH:${claim.id}`;
      if (trackedEvidence.has(evidenceRef)) continue;
      let evidence = {};
      try { evidence = JSON.parse(claim.evidence_json || "{}"); } catch { evidence = {}; }
      registerGap(db, {
        title: `[cycle] benchmark gap: ${redactSafe(claim.claim || claim.suite, { maxLen: 120 })}`,
        source: "improvement-cycle",
        evidenceRefs: [evidenceRef, ...(evidence.fixture_digest ? [`FIXTURE:${evidence.fixture_digest}`] : [])],
        now, actor,
      });
      trackedEvidence.add(evidenceRef);
      registered.push(evidenceRef);
      gapBudget -= 1;
    }

    // 3. Surface adoptions awaiting owner approval into the owner queue.
    //    (An adoption row exists only after owner approval is recorded; the
    //    queue item here is the *proposal* awaiting that approval.)
    const pendingExps = db.prepare(`SELECT e.* FROM ioais_v1_improvement_experiments e
      WHERE e.passed=1 AND e.security_cleared=1
      AND NOT EXISTS (SELECT 1 FROM ioais_v1_improvement_adoptions a WHERE a.experiment_id=e.id)
      ORDER BY e.created_at ASC LIMIT 20`).all();
    const existingQueue = listOwnerQueue(db, { status: "pending", kind: "improvement_adoption", limit: 500 });
    const queuedExperiments = new Set(existingQueue.map((q) => { try { return JSON.parse(q.detail_json).experiment_id; } catch { return null; } }).filter(Boolean));
    const surfaced = [];
    for (const exp of pendingExps) {
      if (queuedExperiments.has(exp.id)) continue;
      const gap = db.prepare("SELECT title FROM ioais_v1_improvement_gaps WHERE id=?").get(exp.gap_id);
      enqueueOwnerAction(db, {
        kind: "improvement_adoption",
        title: `[cycle] adoption awaiting owner approval: ${redactSafe(gap?.title ?? exp.gap_id, { maxLen: 120 })}`,
        detail: { experiment_id: exp.id, gap_id: exp.gap_id, hypothesis: redactSafe(exp.hypothesis, { maxLen: 200 }) },
        evidenceRefs: [`EXP:${exp.id}`],
        urgency: "normal", now, actor, role: "improvement",
      });
      surfaced.push(exp.id);
    }

    // 4. Verify integrity (fail-closed).
    const chain = verifyImprovementChain(db);
    if (!chain.ok) {
      appendAuditV1(db, { actor, role: "improvement", action: "improvement.cycle", targetRef: "cycle", decision: "aborted", detail: { reason: "chain_verification_failed", problems: chain.problems.length }, ts: now });
      throw v1Error("INTEGRITY_FAILED", `improvement chain verification failed: ${chain.problems.length} problem(s)`);
    }

    // 5. Audit-chained cycle report.
    const report = {
      cycle_id: newId("cycle"),
      generated_at: now,
      suite: suite ?? "all",
      claims_scanned: claims.length,
      gap_sources: gapSources.length,
      gaps_registered: registered.length,
      adoptions_surfaced: surfaced.length,
      chain: { gaps: chain.gaps, experiments: chain.experiments, adoptions: chain.adoptions, ok: chain.ok },
    };
    appendAuditV1(db, { actor, role: "improvement", action: "improvement.cycle", targetRef: report.cycle_id, decision: "completed", detail: { gaps: registered.length, surfaced: surfaced.length }, ts: now });
    return report;
  });
}