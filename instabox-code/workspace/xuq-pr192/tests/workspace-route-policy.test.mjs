import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, unlink } from "node:fs/promises";
import ts from "typescript";
import { join } from "node:path";
import { tmpdir } from "node:os";

let instance = 0;
const load = async () => {
  const source = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  
  // Write to temporary file instead of using data URL
  const tempFile = join(tmpdir(), `workspace-route-policy-test-${++instance}.mjs`);
  await writeFile(tempFile, compiled, 'utf8');
  
  try {
    const module = await import(tempFile);
    return module;
  } finally {
    // Clean up the temporary file
    unlink(tempFile).catch(() => {});
  }
};

const routeCases = [
  // Owner-only identity, integration credentials, control-plane and destructive restore actions.
  ["POST", "/api/organization/bootstrap", "owner"],
  ["POST", "/api/organization/legacy-data-migration/apply", "owner"],
  ["POST", "/api/import/restore", "owner"],
  ["POST", "/api/import", "owner"],
  ["POST", "/api/import/preview", "viewer"],
  ["POST", "/api/approvals/example/decision", "owner"],
  ["POST", "/api/provider-connections", "owner"],
  ["POST", "/api/provider-connections/verify", "owner"],
  ["DELETE", "/api/provider-connections/connection-1", "owner"],
  ["POST", "/api/provider-connections/connection-1/check", "owner"],
  ["POST", "/api/provider-connections/connection-1/discover", "owner"],
  ["POST", "/api/ai-provider-connections", "owner"],
  ["PUT", "/api/ai-provider-connections/connection-1/credential", "owner"],
  ["DELETE", "/api/ai-provider-connections/connection-1/credential", "owner"],
  ["POST", "/api/ai-model-profiles", "owner"],
  ["POST", "/api/ai-routing-profiles", "owner"],
  ["POST", "/api/mcp/servers", "owner"],
  ["POST", "/api/mcp-servers", "owner"],
  ["PUT", "/api/mcp/servers/server-1/credential", "owner"],
  ["DELETE", "/api/mcp-servers/server-1/credential", "owner"],
  ["PUT", "/api/mcp-servers/server-1/credential", "owner"],
  ["PUT", "/api/mcp/servers/server-1/credential", "owner"],
  ["DELETE", "/api/mcp/servers/server-1/credential", "owner"],
  ["PATCH", "/api/mcp/servers/server-1/trust", "owner"],
  ["POST", "/api/mcp/servers/server-1/revoke", "owner"],
  ["POST", "/api/mcp-servers/server-1/revoke", "owner"],
  ["POST", "/api/mcp/servers/server-1/tools", "owner"],
  ["POST", "/api/mcp-servers/server-1/tools", "owner"],
  ["GET", "/api/github/installations/callback", "owner"],
  ["POST", "/api/github/installations/start", "owner"],

  // AI Workforce governance records and restore operations are owner-only.
  ["POST", "/api/agents/agent-1/versions", "owner"],
  ["POST", "/api/agent-versions/version-1/restore", "owner"],
  ["POST", "/api/agents/agent-1/permissions", "owner"],
  ["PATCH", "/api/agent-permissions/permission-1", "owner"],
  ["POST", "/api/agents/agent-1/trust-assessments", "owner"],
  ["POST", "/api/agents/agent-1/recovery-cases", "owner"],
  ["PATCH", "/api/agent-recovery-cases/case-1", "owner"],

  // Administrator-only organization membership and administrative settings.
  ["GET", "/api/organizations/1234567890abcdef/invitations", "administrator"],
  ["POST", "/api/organizations/1234567890abcdef/invitations", "administrator"],
  ["DELETE", "/api/organizations/1234567890abcdef/invitations/invitation-1", "administrator"],
  ["GET", "/api/organizations/1234567890abcdef/members", "administrator"],
  ["PATCH", "/api/organizations/1234567890abcdef/members", "administrator"],
  ["GET", "/api/organizations/1234567890abcdef/audit-events", "administrator"],
  ["GET", "/api/audit-events", "administrator"],
  ["GET", "/api/audit-events/export", "administrator"],
  ["PATCH", "/api/admin/profile", "administrator"],
  ["PATCH", "/api/admin/preferences", "administrator"],
  ["PATCH", "/api/admin/notifications", "administrator"],
  ["GET", "/api/admin/access-reviews", "administrator"],
  ["POST", "/api/admin/access-reviews", "administrator"],
  ["GET", "/api/admin/access-reviews/review-1", "administrator"],
  ["PATCH", "/api/admin/access-reviews/review-1/items/item-1", "administrator"],
  ["POST", "/api/admin/access-reviews/review-1/complete", "owner"],

  // Operator workflow actions remain available; sensitive execution is separately gated.
  ["POST", "/api/organization-invitations/accept", "viewer"],
  ["POST", "/api/tasks", "operator"],
  ["PATCH", "/api/tasks/task-1", "operator"],
  ["POST", "/api/task-templates", "operator"],
  ["DELETE", "/api/task-templates/template-1", "operator"],
  ["POST", "/api/task-templates/template-1/tasks", "operator"],
  ["POST", "/api/tasks/task-1/comments", "operator"],
  ["POST", "/api/tasks/task-1/runs", "operator"],
  ["POST", "/api/task-runs/run-1/retry", "operator"],
  ["PATCH", "/api/task-runs/run-1", "operator"],
  ["POST", "/api/tasks/task-1/dependencies", "operator"],
  ["PATCH", "/api/monitoring/incidents/incident-1", "operator"],
  ["POST", "/api/monitoring/evaluate", "operator"],
  ["POST", "/api/analytics/snapshots", "operator"],
  ["POST", "/api/automations", "operator"],
  ["POST", "/api/automations/workflow-1/runs", "operator"],
  ["POST", "/api/automations/workflow-1/versions", "operator"],
  ["POST", "/api/automations/workflow-1/triggers", "operator"],
  ["PATCH", "/api/automations/workflow-1", "operator"],
  ["POST", "/api/automation-runs/run-1/cancel", "operator"],
  ["POST", "/api/conversations", "operator"],
  ["POST", "/api/conversations/conversation-1/messages", "operator"],
  ["POST", "/api/conversations/conversation-1/read", "operator"],
  ["PATCH", "/api/conversations/conversation-1", "operator"],
  ["POST", "/api/ai-offices", "operator"],
  ["POST", "/api/ai-offices/office-1/members", "operator"],
  ["POST", "/api/ai-offices/office-1/resources", "operator"],
  ["PATCH", "/api/ai-offices/office-1", "operator"],
  ["PATCH", "/api/ai-office-memberships/member-1", "operator"],
  ["PATCH", "/api/ai-office-handoffs/handoff-1", "operator"],
  ["POST", "/api/ai-office-handoffs", "operator"],
  ["POST", "/api/central-agent/intakes", "operator"],
  ["POST", "/api/orchestration-plans", "operator"],
  ["PATCH", "/api/orchestration-plans/plan-1", "operator"],
  ["POST", "/api/agents", "operator"],
  ["PATCH", "/api/agents/agent-1", "operator"],
  ["POST", "/api/tasks/task-1/assignment", "operator"],
  ["PATCH", "/api/agent-assignments/assignment-1", "operator"],
  ["POST", "/api/knowledge/index/backfill", "administrator"],
  ["POST", "/api/knowledge/index/verify", "administrator"],
  ["POST", "/api/knowledge", "operator"],
  ["PATCH", "/api/knowledge/document-1", "operator"],
  ["POST", "/api/knowledge/document-1/versions/version-1/restore", "operator"],
  ["POST", "/api/approvals", "operator"],
  ["PATCH", "/api/resources/resource-1/workspace", "operator"],
  ["PATCH", "/api/resources/resource-1/lifecycle", "operator"],
  ["PUT", "/api/projects/project-1/dependencies", "operator"],
  ["POST", "/api/projects", "operator"],
  ["PATCH", "/api/projects/project-1", "operator"],
  ["DELETE", "/api/projects/project-1", "operator"],
  ["POST", "/api/shortcuts", "operator"],
  ["PATCH", "/api/shortcuts/shortcut-1", "operator"],
  ["DELETE", "/api/shortcuts/shortcut-1", "operator"],
  ["POST", "/api/tech-debt", "operator"],
  ["PATCH", "/api/tech-debt/debt-1", "operator"],
  ["POST", "/api/infrastructure/dependencies", "operator"],
  ["DELETE", "/api/infrastructure/dependencies/dep-1", "operator"],
  ["POST", "/api/infrastructure/baselines", "operator"],
  ["POST", "/api/infrastructure/deployments", "operator"],
  ["PATCH", "/api/infrastructure/deployments/dep-1", "operator"],
  ["POST", "/api/infrastructure/health", "operator"],
  ["POST", "/api/infrastructure/environments", "operator"],
  ["PATCH", "/api/infrastructure/environments/env-1", "operator"],
  ["POST", "/api/infrastructure/capacity", "operator"],
  ["POST", "/api/infrastructure/costs", "operator"],
  ["POST", "/api/knowledge/gaps", "operator"],
  ["PATCH", "/api/knowledge/gaps/gap-1", "operator"],
  ["POST", "/api/recovery-cases", "operator"],
  ["PATCH", "/api/recovery-cases/case-1", "operator"],
  ["POST", "/api/provider-usage", "operator"],
  ["POST", "/api/ai-provider-costs", "operator"],
  ["POST", "/api/provider-rate-limits", "operator"],
  ["POST", "/api/provider-credential-events", "operator"],
  ["POST", "/api/provider-failover-policies", "operator"],
  ["PATCH", "/api/provider-failover-policies/policy-1", "operator"],
  ["POST", "/api/model-evaluations", "operator"],
  ["POST", "/api/integration-recovery-cases", "operator"],
  ["PATCH", "/api/integration-recovery-cases/case-1", "operator"],
  ["POST", "/api/integration-versions", "operator"],
  ["PATCH", "/api/integration-versions/ver-1", "operator"],
  ["POST", "/api/performance-benchmarks", "operator"],
  ["POST", "/api/custom-reports", "operator"],
  ["PATCH", "/api/custom-reports/report-1", "operator"],
  ["POST", "/api/application-performance", "operator"],
  ["POST", "/api/infrastructure/watches", "operator"],
  ["PATCH", "/api/infrastructure/watches/watch-1", "operator"],
  ["POST", "/api/error-tracking", "operator"],
  ["PATCH", "/api/error-tracking/err-1", "operator"],
  ["POST", "/api/error-tracking/err-1/recurrence", "operator"],
  ["POST", "/api/root-cause-investigations", "operator"],
  ["PATCH", "/api/root-cause-investigations/case-1", "operator"],
  ["POST", "/api/reliability-objectives", "operator"],
  ["PATCH", "/api/reliability-objectives/obj-1", "operator"],
  ["POST", "/api/regression-alerts", "operator"],
  ["PATCH", "/api/regression-alerts/alert-1", "operator"],
  ["POST", "/api/post-release-verifications", "operator"],
  ["PATCH", "/api/post-release-verifications/ver-1", "operator"],
  ["POST", "/api/retention-policies", "operator"],
  ["PATCH", "/api/retention-policies/pol-1", "operator"],
  ["POST", "/api/release-readiness", "operator"],
  ["PATCH", "/api/release-readiness/crit-1", "operator"],
  ["POST", "/api/release-deployments", "operator"],
  ["POST", "/api/post-deployment-assessments", "operator"],
  ["PATCH", "/api/post-deployment-assessments/asm-1", "operator"],
  ["POST", "/api/recovery-plans", "operator"],
  ["PATCH", "/api/recovery-plans/plan-1", "operator"],
  ["POST", "/api/business-continuity-plans", "operator"],
  ["PATCH", "/api/business-continuity-plans/bcp-1", "operator"],
  ["POST", "/api/critical-resource-priorities", "operator"],
  ["PATCH", "/api/critical-resource-priorities/crp-1", "operator"],
  ["POST", "/api/incident-recovery-coordination", "operator"],
  ["PATCH", "/api/incident-recovery-coordination/irc-1", "operator"],
  ["POST", "/api/execution-budgets", "operator"],
  ["PATCH", "/api/execution-budgets/bud-1", "operator"],
  ["POST", "/api/dashboard-widgets", "operator"],
  ["PATCH", "/api/dashboard-widgets/wid-1", "operator"],
  ["POST", "/api/contextual-help", "operator"],
  ["PATCH", "/api/contextual-help/help-1", "operator"],
  ["POST", "/api/webhook-endpoints", "operator"],
  ["PATCH", "/api/webhook-endpoints/wh-1", "operator"],
  ["POST", "/api/platform-versions", "operator"],
  ["PATCH", "/api/platform-versions/pv-1", "operator"],
];

test("viewers can read but cannot mutate workspace data", async () => {
  const { authorizeWorkspaceRoute } = await load();
  assert.equal(authorizeWorkspaceRoute("GET", "/api/projects", "viewer").allowed, true);
  assert.equal(authorizeWorkspaceRoute("POST", "/api/tasks", "viewer").reason, "read_only_role");
  assert.equal(authorizeWorkspaceRoute("POST", "/api/import/preview", "viewer").allowed, true);
});

test("route mutation inventory has an explicit role outcome for every covered endpoint", async () => {
  const { authorizeWorkspaceRoute } = await load();
  assert.ok(routeCases.length >= 65, "route inventory unexpectedly lost coverage");
  for (const [method, path, requiredRole] of routeCases) {
    for (const role of ["viewer", "operator", "administrator", "owner"]) {
      const decision = authorizeWorkspaceRoute(method, path, role);
      const expectedAllowed = requiredRole === "viewer"
        ? ["viewer", "operator", "administrator", "owner"].includes(role)
        : requiredRole === "operator"
          ? ["operator", "administrator", "owner"].includes(role)
          : requiredRole === "administrator"
            ? ["administrator", "owner"].includes(role)
            : role === "owner";
      assert.equal(
        decision.allowed,
        expectedAllowed,
        `${method} ${path} should require ${requiredRole}; role=${role}, reason=${decision.reason}`
      );
    }
  }
});

test("operators can run normal workflows but cannot administer memberships or change credentials", async () => {
  const { authorizeWorkspaceRoute } = await load();
  assert.equal(authorizeWorkspaceRoute("POST", "/api/tasks", "operator").allowed, true);
  assert.equal(authorizeWorkspaceRoute("PATCH", "/api/organizations/1234567890abcdef/members", "operator").reason, "administrator_required");
  assert.equal(authorizeWorkspaceRoute("POST", "/api/provider-connections", "operator").reason, "owner_required");
  assert.equal(authorizeWorkspaceRoute("POST", "/api/mcp/servers/server-1/credential", "operator").reason, "owner_required");
  assert.equal(authorizeWorkspaceRoute("POST", "/api/approvals/example/decision", "operator").reason, "owner_required");
});

test("project deletion allows non-viewer requests but requires independent Owner approval at the API boundary", async () => {
  const { authorizeWorkspaceRoute } = await load();
  assert.equal(authorizeWorkspaceRoute("DELETE", "/api/projects/project-1", "operator").allowed, true);
  assert.equal(authorizeWorkspaceRoute("DELETE", "/api/projects/project-1", "owner").allowed, true);
  assert.equal(authorizeWorkspaceRoute("DELETE", "/api/projects/project-1", "administrator").allowed, true);
  assert.equal(authorizeWorkspaceRoute("DELETE", "/api/projects/project-1", "viewer").reason, "read_only_role");
});

test("administrators can manage organization membership but cannot perform owner-only operations", async () => {
  const { authorizeWorkspaceRoute } = await load();
  assert.equal(authorizeWorkspaceRoute("PATCH", "/api/organizations/1234567890abcdef/members", "administrator").allowed, true);
  assert.equal(authorizeWorkspaceRoute("POST", "/api/organization-invitations", "administrator").allowed, true);
  assert.equal(authorizeWorkspaceRoute("PATCH", "/api/admin/preferences", "administrator").allowed, true);
  assert.equal(authorizeWorkspaceRoute("POST", "/api/knowledge/index/backfill", "operator").reason, "administrator_required");
  assert.equal(authorizeWorkspaceRoute("POST", "/api/knowledge/index/verify", "operator").reason, "administrator_required");
  assert.equal(authorizeWorkspaceRoute("POST", "/api/provider-connections", "administrator").reason, "owner_required");
  assert.equal(authorizeWorkspaceRoute("POST", "/api/approvals/example/decision", "administrator").reason, "owner_required");
});

test("owner-only GitHub callback remains protected even though it uses GET", async () => {
  const { authorizeWorkspaceRoute } = await load();
  assert.equal(authorizeWorkspaceRoute("GET", "/api/github/installations/callback", "operator").reason, "owner_required");
  assert.equal(authorizeWorkspaceRoute("GET", "/api/github/installations/callback", "owner").allowed, true);
});

test("preflight remains available and owners can perform every route", async () => {
  const { authorizeWorkspaceRoute } = await load();
  assert.equal(authorizeWorkspaceRoute("OPTIONS", "/api/provider-connections", "viewer").allowed, true);
  assert.equal(authorizeWorkspaceRoute("DELETE", "/api/provider-connections/connection-1", "owner").allowed, true);
});


test("workspace bootstrap is owner-only for every HTTP method", async () => {
  const { authorizeWorkspaceRoute } = await load();
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    assert.equal(authorizeWorkspaceRoute(method, "/api/organization/bootstrap", "owner").allowed, true);
    assert.equal(authorizeWorkspaceRoute(method, "/api/organization/bootstrap", "administrator").reason, "owner_required");
    assert.equal(authorizeWorkspaceRoute(method, "/api/organization/bootstrap", "operator").reason, "owner_required");
    assert.equal(authorizeWorkspaceRoute(method, "/api/organization/bootstrap", "viewer").reason, "owner_required");
  }
});


test("unclassified mutation routes fail closed for every non-owner role", async () => {
  const { authorizeWorkspaceRoute } = await load();
  for (const role of ["viewer", "operator", "administrator"]) {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const decision = authorizeWorkspaceRoute(method, "/api/unregistered/side-effect", role);
      assert.equal(decision.allowed, false, `unknown ${method} mutation must be denied for ${role}`);
      assert.equal(
        decision.reason,
        role === "viewer" ? "read_only_role" : "owner_required",
        `unknown ${method} mutation should fail closed for ${role}`
      );
    }
  }
  assert.equal(authorizeWorkspaceRoute("GET", "/api/unregistered/read", "viewer").allowed, true);
  assert.equal(authorizeWorkspaceRoute("OPTIONS", "/api/unregistered/write", "viewer").allowed, true);
});

test("known operator routes remain explicitly allowed while nearby unknown paths are denied", async () => {
  const { authorizeWorkspaceRoute } = await load();
  assert.equal(authorizeWorkspaceRoute("POST", "/api/tasks", "operator").allowed, true);
  assert.equal(authorizeWorkspaceRoute("PATCH", "/api/tasks/task-1", "operator").allowed, true);
  assert.equal(authorizeWorkspaceRoute("POST", "/api/tasks/task-1/unknown-action", "operator").reason, "owner_required");
  assert.equal(authorizeWorkspaceRoute("POST", "/api/knowledge/document-1/versions/version-1/restore", "operator").allowed, true);
  assert.equal(authorizeWorkspaceRoute("POST", "/api/knowledge/document-1/versions/version-1/publish", "operator").reason, "owner_required");
});


test("notification read actions are self-service for every active workspace role", async () => {
  const { authorizeWorkspaceRoute } = await load();
  for (const role of ["owner", "administrator", "operator", "viewer"]) {
    assert.equal(authorizeWorkspaceRoute("GET", "/api/notifications", role).allowed, true);
    assert.equal(authorizeWorkspaceRoute("POST", "/api/notifications/read-all", role).allowed, true);
    assert.equal(authorizeWorkspaceRoute("POST", "/api/notifications/notification-1/read", role).allowed, true);
  }
  assert.equal(authorizeWorkspaceRoute("POST", "/api/notifications/notification-1/archive", "owner").allowed, true);
  for (const role of ["administrator", "operator", "viewer"]) {
    assert.equal(authorizeWorkspaceRoute("POST", "/api/notifications/notification-1/archive", role).allowed, false);
  }
});

test("announcement publishing and audit are restricted to administrators and Owners", async () => {
  const { authorizeWorkspaceRoute } = await load();
  assert.equal(authorizeWorkspaceRoute("GET", "/api/announcements", "viewer").allowed, true);
  for (const [method, path] of [
    ["POST", "/api/announcements"],
    ["PATCH", "/api/announcements/announcement-1"],
    ["POST", "/api/announcements/announcement-1/publish"],
    ["POST", "/api/announcements/announcement-1/archive"],
    ["GET", "/api/announcements/announcement-1/events"]
  ]) {
    assert.equal(authorizeWorkspaceRoute(method, path, "owner").allowed, true);
    assert.equal(authorizeWorkspaceRoute(method, path, "administrator").allowed, true);
    assert.equal(authorizeWorkspaceRoute(method, path, "operator").reason, "administrator_required");
    assert.equal(authorizeWorkspaceRoute(method, path, "viewer").reason, "administrator_required");
  }
});

test("admin control-plane overview is restricted to administrators and owners", async () => {
  const { authorizeWorkspaceRoute } = await load();
  for (const path of ["/api/admin", "/api/admin/overview"]) {
    assert.equal(authorizeWorkspaceRoute("GET", path, "owner").allowed, true);
    assert.equal(authorizeWorkspaceRoute("GET", path, "administrator").allowed, true);
    assert.equal(authorizeWorkspaceRoute("GET", path, "operator").reason, "administrator_required");
    assert.equal(authorizeWorkspaceRoute("GET", path, "viewer").reason, "administrator_required");
  }
});


test("security event correlation is restricted to administrators and Owners", async () => {
  const { authorizeWorkspaceRoute } = await load();
  assert.equal(authorizeWorkspaceRoute("GET", "/api/security/events", "owner").allowed, true);
  assert.equal(authorizeWorkspaceRoute("GET", "/api/security/events", "administrator").allowed, true);
  assert.equal(authorizeWorkspaceRoute("GET", "/api/security/events", "operator").reason, "administrator_required");
  assert.equal(authorizeWorkspaceRoute("GET", "/api/security/events", "viewer").reason, "administrator_required");
});


test("security incident records, history and lifecycle are restricted to administrators and Owners", async () => {
  const { authorizeWorkspaceRoute } = await load();
  const routes = [
    ["GET", "/api/security/incidents"],
    ["POST", "/api/security/incidents"],
    ["PATCH", "/api/security/incidents/incident-1"],
    ["GET", "/api/security/incidents/incident-1/events"]
  ];
  for (const [method, path] of routes) {
    assert.equal(authorizeWorkspaceRoute(method, path, "owner").allowed, true);
    assert.equal(authorizeWorkspaceRoute(method, path, "administrator").allowed, true);
    assert.equal(authorizeWorkspaceRoute(method, path, "operator").reason, "administrator_required");
    assert.equal(authorizeWorkspaceRoute(method, path, "viewer").reason, "administrator_required");
  }
});


test("Security incident assignment, notes and response history remain administrator-only", async () => {
  const { authorizeWorkspaceRoute } = await load();
  for (const [method, path] of [
    ["POST", "/api/security/incidents/incident-1/assign"],
    ["POST", "/api/security/incidents/incident-1/notes"],
    ["GET", "/api/security/incidents/incident-1/events"]
  ]) {
    assert.equal(authorizeWorkspaceRoute(method, path, "owner").allowed, true);
    assert.equal(authorizeWorkspaceRoute(method, path, "administrator").allowed, true);
    assert.equal(authorizeWorkspaceRoute(method, path, "operator").reason, "administrator_required");
    assert.equal(authorizeWorkspaceRoute(method, path, "viewer").reason, "administrator_required");
  }
});
