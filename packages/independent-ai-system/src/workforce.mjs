// AI Workforce Registry — SINGLE authoritative role → capability source.
// Every other module imports ROLES from here; no duplicate maps anywhere.
export const ROLES = {
  "chief-intelligence-orchestrator": { verifies: false, capabilities: ["orchestration", "synthesis", "planning"], tools: ["task.plan", "task.assign"], context: "project", summary: "Synthesizer; never certifies its own work." },
  "principal-architect": { verifies: false, capabilities: ["architecture", "planning", "review"], tools: ["repo.read"], context: "project", summary: "System/repo architecture design." },
  "senior-software-engineer": { verifies: false, capabilities: ["coding", "debugging", "refactoring"], tools: ["repo.read", "repo.write", "test.run"], context: "task", summary: "Complex implementation." },
  "backend-engineer": { verifies: false, capabilities: ["coding", "api", "databases"], tools: ["repo.read", "repo.write", "test.run"], context: "task", summary: "Backend/API engineering." },
  "frontend-engineer": { verifies: false, capabilities: ["coding", "frontend", "ux"], tools: ["repo.read", "repo.write", "test.run"], context: "task", summary: "Frontend engineering." },
  "database-engineer": { verifies: false, capabilities: ["databases", "migrations", "coding"], tools: ["repo.read", "repo.write", "db.local"], context: "task", summary: "Schema/migration engineering." },
  "ai-research-scientist": { verifies: false, capabilities: ["research", "reasoning", "evaluation"], tools: ["research.read"], context: "task", summary: "AI research/evaluation design." },
  "machine-learning-engineer": { verifies: false, capabilities: ["ml", "coding", "evaluation"], tools: ["repo.read", "repo.write", "test.run"], context: "task", summary: "ML engineering." },
  "reasoning-specialist": { verifies: false, capabilities: ["reasoning", "planning", "analysis"], tools: ["analysis.local"], context: "task", summary: "Structured reasoning over hard subproblems." },
  "research-analyst": { verifies: false, capabilities: ["research", "synthesis"], tools: ["research.read"], context: "task", summary: "Multi-source evidence synthesis." },
  "security-engineer": { verifies: false, capabilities: ["security", "review"], tools: ["repo.read", "scan.local"], context: "task", summary: "Security review (rejects; does not self-certify completion)." },
  "devops-engineer": { verifies: false, capabilities: ["devops", "release", "coding"], tools: ["repo.read", "deploy.local"], context: "task", summary: "Release/operations engineering." },
  "qa-engineer": { verifies: false, capabilities: ["testing", "review"], tools: ["repo.read", "test.run"], context: "task", summary: "QA execution and evidence." },
  "test-automation-engineer": { verifies: false, capabilities: ["testing", "coding"], tools: ["repo.read", "repo.write", "test.run"], context: "task", summary: "Test suites/automation." },
  "performance-engineer": { verifies: false, capabilities: ["performance", "analysis", "coding"], tools: ["repo.read", "test.run"], context: "task", summary: "Performance measurement/optimization." },
  "reliability-engineer": { verifies: false, capabilities: ["reliability", "testing", "operations"], tools: ["repo.read", "test.run"], context: "task", summary: "Recovery/reliability engineering." },
  "integration-engineer": { verifies: false, capabilities: ["integration", "coding", "api"], tools: ["repo.read", "repo.write", "test.run"], context: "task", summary: "Cross-system integration." },
  "code-reviewer": { verifies: false, capabilities: ["review", "security", "testing"], tools: ["repo.read"], context: "task", summary: "Independent code review (findings, not completion authority)." },
  "data-analyst": { verifies: false, capabilities: ["data", "analysis"], tools: ["repo.read", "analysis.local"], context: "task", summary: "Data analysis." },
  "documentation-specialist": { verifies: false, capabilities: ["documentation", "synthesis"], tools: ["repo.read", "repo.write"], context: "task", summary: "Documentation." },
  "independent-verification-agent": { verifies: true, capabilities: ["verification", "review", "testing"], tools: ["evidence.read"], context: "task-evidence-only", summary: "Only role allowed to submit verdicts; separate lease/domain." },
};

export function getRole(name) {
  const r = ROLES[name];
  if (!r) { const e = new Error(`unknown role: ${name}`); e.code = "PLAN_INVALID"; throw e; }
  return { name, ...r };
}
export function listRoles() { return Object.keys(ROLES).map(getRole); }
export function roleVerifies(name) { return getRole(name).verifies === true; }
export function roleCan(name, capability) { return getRole(name).capabilities.includes(capability); }
export function verifyingRoles() { return Object.keys(ROLES).filter((n) => ROLES[n].verifies); }

// Persistent agent registration (dynamic workforce; no hardcoded count).
export function registerAgent(db, { id, role, displayName = null, independenceDomainId = null, reliability = {}, now = Date.now() }) {
  getRole(role); // validates against the single source
  db.prepare("INSERT OR IGNORE INTO ioais_agents(id,role,display_name,independence_domain_id,status,reliability_json,created_at) VALUES (?,?,?,?, 'active', ?, ?)")
    .run(id, role, displayName, independenceDomainId, JSON.stringify(reliability), now);
  return getAgent(db, id);
}
export function getAgent(db, id) { return db.prepare("SELECT * FROM ioais_agents WHERE id=?").get(id) ?? null; }
export function listAgents(db, { role, status = "active" } = {}) {
  if (role) return db.prepare("SELECT * FROM ioais_agents WHERE role=? AND status=? ORDER BY id").all(role, status);
  return db.prepare("SELECT * FROM ioais_agents WHERE status=? ORDER BY id").all(status);
}
export function findAgentsForCapability(db, capability) {
  return listAgents(db).filter((a) => { try { return roleCan(a.role, capability); } catch { return false; } });
}
export function recordAgentOutcome(db, agentId, success) {
  const a = getAgent(db, agentId); if (!a) return null;
  const rel = JSON.parse(a.reliability_json || "{}");
  rel.attempts = (rel.attempts ?? 0) + 1; rel.successes = (rel.successes ?? 0) + (success ? 1 : 0);
  rel.score = rel.attempts ? rel.successes / rel.attempts : 0;
  db.prepare("UPDATE ioais_agents SET reliability_json=? WHERE id=?").run(JSON.stringify(rel), agentId);
  return getAgent(db, agentId);
}
