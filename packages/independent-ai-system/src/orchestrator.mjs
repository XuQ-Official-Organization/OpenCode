// Dynamic Orchestrator (Module 06) — assignment, scheduling, reassignment, synthesis.
// Chief synthesis NEVER certifies completion (verifies:false enforced by construction).
import { randomUUID } from "node:crypto";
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

  // Enqueue a plan ATOMICALLY (WRK-003 / OA-3): validate the graph first (all
  // dependencies must resolve; no cycles), then create + wire every task inside
  // ONE adapter transaction. A mid-plan failure leaves ZERO persisted tasks —
  // never dependency-less orphans from a partially-wired plan.
  async enqueuePlan(plan, { keyPrefix = "plan" } = {}) {
    const steps = plan.steps ?? [];
    // 1. Pre-generate task ids so dependencies can be resolved BEFORE insert.
    const stepToTaskId = new Map(steps.map((s) => [s.id, s.id ? `task-${s.id}-${randomUUID()}` : `task-${randomUUID()}`]));
    // 2. Resolve dependencies to real task ids; unknown steps are a hard error
    //    (the old loop silently dropped them, orphaning tasks).
    const specs = steps.map((step) => ({
      id: stepToTaskId.get(step.id),
      idempotencyKey: `${keyPrefix}-${step.id}-${Math.random().toString(36).slice(2, 10)}`,
      title: step.title, role: step.role ?? "senior-software-engineer", capability: step.capability ?? "coding",
      acceptanceCriteria: plan.criteria, dataClass: step.dataClass ?? "INTERNAL", verificationClass: step.verificationClass ?? "standard",
      dependsOn: (step.dependsOn ?? []).map((d) => {
        const resolved = stepToTaskId.get(d);
        if (!resolved) { const e = new Error(`plan step ${step.id} depends on unknown step ${d}`); e.code = "PLAN_INVALID"; throw e; }
        return resolved;
      }),
      filesOwned: step.files ?? [],
    }));
    // 3. Structural/cycle validation before any materialization.
    topoBatches(steps);
    // 4. Single-transaction materialization (create + wire + graph validate).
    await this.adapter.enqueueMany(specs, { actorId: "orchestrator", role: "scheduler" });
    const enqueued = new Map(stepToTaskId);
    return { byStep: Object.fromEntries(enqueued), batches: topoBatches(steps).map((b) => b.map((id) => enqueued.get(id))) };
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
