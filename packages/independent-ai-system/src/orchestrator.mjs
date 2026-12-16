// Dynamic Orchestrator (Module 06) — assignment, scheduling, reassignment, synthesis.
// Chief synthesis NEVER certifies completion (verifies:false enforced by construction).
import { findAgentsForCapability, getRole, recordAgentOutcome } from "./workforce.mjs";
import { topoBatches } from "./planner.mjs";

export class Orchestrator {
  constructor(adapter, db) { this.adapter = adapter; this.db = db; }

  pickAgent(task) {
    const candidates = findAgentsForCapability(this.db, task.capability);
    const busy = new Set(this.db.prepare("SELECT lease_owner FROM ioais_tasks WHERE lease_owner IS NOT NULL").all().map((r) => r.lease_owner));
    const free = candidates.filter((a) => !busy.has(a.id));
    const pool = free.length ? free : candidates;
    pool.sort((a, b) => ((JSON.parse(b.reliability_json || "{}").score ?? 0) - (JSON.parse(a.reliability_json || "{}").score ?? 0)));
    return pool[0] ?? null;
  }

  // Enqueue a plan, wiring real task ids into dependsOn via DB update after enqueue.
  async enqueuePlan(plan, { keyPrefix = "plan" } = {}) {
    const enqueued = new Map();
    for (const step of plan.steps) {
      const { task } = await this.adapter.enqueue({
        idempotencyKey: `${keyPrefix}-${step.id}-${Math.random().toString(36).slice(2, 10)}`,
        title: step.title, role: step.role ?? "senior-software-engineer", capability: step.capability ?? "coding",
        acceptanceCriteria: plan.criteria, dataClass: step.dataClass ?? "INTERNAL", verificationClass: step.verificationClass ?? "standard",
        dependsOn: [], filesOwned: step.files ?? [],
      }, { actorId: "orchestrator", role: "scheduler" });
      enqueued.set(step.id, task.id);
    }
    for (const step of plan.steps) {
      const deps = (step.dependsOn ?? []).map((d) => enqueued.get(d)).filter(Boolean);
      if (deps.length) this.db.prepare("UPDATE ioais_tasks SET deps_json=? WHERE id=?").run(JSON.stringify(deps), enqueued.get(step.id));
    }
    return { byStep: Object.fromEntries(enqueued), batches: topoBatches(plan.steps).map((b) => b.map((id) => enqueued.get(id))) };
  }

  // Claim+dispatch every currently-ready task (deps COMPLETED, status QUEUED), sequentially ($0-safe default).
  async scheduleReady({ leaseMs = 120000, ctx = {} } = {}) {
    const ready = this.db.prepare("SELECT * FROM ioais_tasks WHERE status='QUEUED' ORDER BY priority DESC, created_at ASC").all();
    const assigned = [];
    for (const t of ready) {
      const deps = JSON.parse(t.deps_json || "[]");
      if (!deps.every((d) => this.db.prepare("SELECT status FROM ioais_tasks WHERE id=?").get(d)?.status === "COMPLETED")) continue;
      const agent = this.pickAgent(t);
      if (!agent) continue;
      const lease = await this.adapter.claim(t.id, agent.id, leaseMs, `claim-${t.id}-${Date.now()}-${Math.random()}`);
      const session = await this.adapter.dispatch(lease, ctx, `dispatch-${t.id}-${Date.now()}-${Math.random()}`);
      assigned.push({ taskId: t.id, agentId: agent.id, role: agent.role, lease, sessionId: session.sessionId });
    }
    return assigned;
  }

  async reassign(taskId) {
    const t = await this.adapter.getTask(taskId);
    if (!t || t.status !== "RETRYING") { const e = new Error("task not retrying"); e.code = "INVALID_TRANSITION"; throw e; }
    const agent = this.pickAgent(t);
    if (!agent) return null;
    const lease = await this.adapter.claim(taskId, agent.id, 120000, `reclaim-${taskId}-${Date.now()}-${Math.random()}`);
    return { agentId: agent.id, role: agent.role, lease };
  }

  recordOutcome(agentId, success) { return recordAgentOutcome(this.db, agentId, success); }

  // Chief synthesis: summarizes results; explicitly NOT verification/completion authority.
  synthesize(resultRefs = []) {
    getRole("chief-intelligence-orchestrator"); // verifies:false in registry
    return {
      synthesis: resultRefs.map((r) => `result: ${r}`).join("\n") || "(no results)",
      verifies: false,
      note: "synthesis only — completion requires the independent verifier + control-plane authorization",
    };
  }
}
