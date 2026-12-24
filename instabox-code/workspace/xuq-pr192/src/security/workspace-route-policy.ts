import type { WorkspaceRole } from "../types";

export interface WorkspaceRouteDecision {
  allowed: boolean;
  reason: "allowed" | "read_only_role" | "administrator_required" | "owner_required";
}

const ROLE_HIERARCHY: Record<string, number> = {
  viewer: 1,
  operator: 2,
  administrator: 3,
  owner: 4,
};

const roleValue = (role: string): number => {
  return ROLE_HIERARCHY[role] || 0;
}

const isReadMethod = (method: string): boolean =>
  ["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());

const isOwnerOnlyOperation = (method: string, path: string): boolean => {
  const verb = method.toUpperCase();
  if (path === "/api/github/installations/start" || path === "/api/github/installations/callback") return true;
  if (path === "/api/organization/bootstrap") return true;
  if (/^\/api\/admin\/access-reviews\/[\w-]+\/complete$/.test(path)) return true;
  if (path === "/api/organization/legacy-data-migration/apply") return true;
  if (path === "/api/import" && verb !== "GET") return true;
  if (path.startsWith("/api/import/restore")) return true;
  if (/^\/api\/approvals\/[^/]+\/decision$/.test(path)) return true;
  if (path === "/api/provider-connections" && verb !== "GET") return true;
  if (/^\/api\/provider-connections\/[^/]+\/(?:check|discover)$/.test(path)) return true;
  if (/^\/api\/provider-connections\/[^/]+$/.test(path) && !isReadMethod(verb)) return true;
  if (path === "/api/provider-connections/verify" && !isReadMethod(verb)) return true;
  if (path === "/api/ai-provider-connections" && !isReadMethod(verb)) return true;
  if (path === "/api/ai-providers" && !isReadMethod(verb)) return true;
  if (/^\/api\/ai-provider-connections\/[^/]+\/credential$/.test(path)) return true;
  if (path === "/api/ai-model-profiles" && !isReadMethod(verb)) return true;
  if (path === "/api/ai-routing-profiles" && !isReadMethod(verb)) return true;
  if (path.startsWith("/api/mcp") && !isReadMethod(verb)) return true;
  if (path === "/api/credential-vault" && !isReadMethod(verb)) return true;
  if (/^\/api\/agents\/[^/]+\/(?:versions|permissions|trust-assessments|recovery-cases)$/.test(path) && !isReadMethod(verb)) return true;
  if (/^\/api\/agent-versions\/[^/]+\/restore$/.test(path) && !isReadMethod(verb)) return true;
  if (/^\/api\/agent-permissions\/[^/]+$/.test(path) && !isReadMethod(verb)) return true;
  if (/^\/api\/agent-recovery-cases\/[^/]+$/.test(path) && !isReadMethod(verb)) return true;
  if (/^\/api\/notifications\/[^/]+\/archive$/.test(path) && verb !== "GET") return true;
  return false;
};

const isViewerAllowedOperation = (method: string, path: string): boolean =>
  method.toUpperCase() === "POST" &&
  (path === "/api/import/preview" ||
    path === "/api/organization-invitations/accept" ||
    path === "/api/notifications/read-all" ||
    /^\/api\/notifications\/[\w-]+\/read$/.test(path));

const isAdministratorOperation = (method: string, path: string): boolean => {
  const verb = method.toUpperCase();
  if (path === "/api/admin" || path === "/api/admin/overview") return true;
  if (path === "/api/admin/access-reviews" || /^\/api\/admin\/access-reviews\/[\w-]+(?:\/items\/[\w-]+)?$/.test(path)) return true;
  if (path === "/api/announcements" && !isReadMethod(verb)) return true;
  if (/^\/api\/announcements\/[\w-]+$/.test(path) && !isReadMethod(verb)) return true;
  if (/^\/api\/announcements\/[\w-]+\/(?:publish|archive|events)$/.test(path)) return true;
  if (path.startsWith("/api/admin/") && !isReadMethod(verb)) return true;
  if (path === "/api/organization-invitations" && !isReadMethod(verb)) return true;
  if (/^\/api\/organization-invitations\/[^/]+$/.test(path) &&
      path !== "/api/organization-invitations/accept" && !isReadMethod(verb)) return true;
  if (/^\/api\/organizations\/[^/]+\/(?:members|invitations)$/.test(path)) return true;
  if (/^\/api\/organizations\/[^/]+\/invitations\/[^/]+$/.test(path)) return true;
  if (/^\/api\/organizations\/[^/]+\/members\/[^/]+$/.test(path)) return true;
  if (path === "/api/knowledge/index/backfill" || path === "/api/knowledge/index/verify") return true;
  if (path === "/api/audit-events/export" || path === "/api/audit-events") return true;
  if (path === "/api/security/events") return true;
  if (path === "/api/security/incidents" || /^\/api\/security\/incidents\/[\w-]+(?:\/(?:events|assign|notes))?$/.test(path)) return true;
  if (/^\/api\/organizations\/[^/]+\/audit-events$/.test(path)) return true;
  return false;
};

const OPERATOR_MUTATIONS: ReadonlyArray<readonly [string, RegExp]> = [
  ["POST", /^\/api\/tasks$/],
  ["POST", /^\/api\/tech-debt$/],
  ["PATCH", /^\/api\/tech-debt\/[\w-]+$/],
  ["POST", /^\/api\/infrastructure\/dependencies$/],
  ["DELETE", /^\/api\/infrastructure\/dependencies\/[\w-]+$/],
  ["POST", /^\/api\/infrastructure\/baselines$/],
  ["POST", /^\/api\/infrastructure\/deployments$/],
  ["PATCH", /^\/api\/infrastructure\/deployments\/[\w-]+$/],
  ["POST", /^\/api\/infrastructure\/health$/],
  ["POST", /^\/api\/infrastructure\/environments$/],
  ["PATCH", /^\/api\/infrastructure\/environments\/[\w-]+$/],
  ["POST", /^\/api\/infrastructure\/capacity$/],
  ["POST", /^\/api\/infrastructure\/costs$/],
  ["POST", /^\/api\/knowledge\/gaps$/],
  ["PATCH", /^\/api\/knowledge\/gaps\/[\w-]+$/],
  ["POST", /^\/api\/recovery-cases$/],
  ["PATCH", /^\/api\/recovery-cases\/[\w-]+$/],
  ["POST", /^\/api\/provider-usage$/],
  ["POST", /^\/api\/ai-provider-costs$/],
  ["POST", /^\/api\/provider-rate-limits$/],
  ["POST", /^\/api\/provider-credential-events$/],
  ["POST", /^\/api\/provider-failover-policies$/],
  ["PATCH", /^\/api\/provider-failover-policies\/[\w-]+$/],
  ["POST", /^\/api\/model-evaluations$/],
  ["POST", /^\/api\/integration-recovery-cases$/],
  ["PATCH", /^\/api\/integration-recovery-cases\/[\w-]+$/],
  ["POST", /^\/api\/integration-versions$/],
  ["PATCH", /^\/api\/integration-versions\/[\w-]+$/],
  ["POST", /^\/api\/performance-benchmarks$/],
  ["POST", /^\/api\/custom-reports$/],
  ["PATCH", /^\/api\/custom-reports\/[\w-]+$/],
  ["POST", /^\/api\/application-performance$/],
  ["POST", /^\/api\/infrastructure\/watches$/],
  ["PATCH", /^\/api\/infrastructure\/watches\/[\w-]+$/],
  ["POST", /^\/api\/error-tracking$/],
  ["PATCH", /^\/api\/error-tracking\/[\w-]+$/],
  ["POST", /^\/api\/error-tracking\/[\w-]+\/recurrence$/],
  ["POST", /^\/api\/root-cause-investigations$/],
  ["PATCH", /^\/api\/root-cause-investigations\/[\w-]+$/],
  ["POST", /^\/api\/reliability-objectives$/],
  ["PATCH", /^\/api\/reliability-objectives\/[\w-]+$/],
  ["POST", /^\/api\/regression-alerts$/],
  ["PATCH", /^\/api\/regression-alerts\/[\w-]+$/],
  ["POST", /^\/api\/post-release-verifications$/],
  ["PATCH", /^\/api\/post-release-verifications\/[\w-]+$/],
  ["POST", /^\/api\/retention-policies$/],
  ["PATCH", /^\/api\/retention-policies\/[\w-]+$/],
  ["POST", /^\/api\/release-readiness$/],
  ["PATCH", /^\/api\/release-readiness\/[\w-]+$/],
  ["POST", /^\/api\/release-deployments$/],
  ["POST", /^\/api\/post-deployment-assessments$/],
  ["PATCH", /^\/api\/post-deployment-assessments\/[\w-]+$/],
  ["POST", /^\/api\/recovery-plans$/],
  ["PATCH", /^\/api\/recovery-plans\/[\w-]+$/],
  ["POST", /^\/api\/business-continuity-plans$/],
  ["PATCH", /^\/api\/business-continuity-plans\/[\w-]+$/],
  ["POST", /^\/api\/critical-resource-priorities$/],
  ["PATCH", /^\/api\/critical-resource-priorities\/[\w-]+$/],
  ["POST", /^\/api\/incident-recovery-coordination$/],
  ["PATCH", /^\/api\/incident-recovery-coordination\/[\w-]+$/],
  ["POST", /^\/api\/execution-budgets$/],
  ["PATCH", /^\/api\/execution-budgets\/[\w-]+$/],
  ["POST", /^\/api\/dashboard-widgets$/],
  ["PATCH", /^\/api\/dashboard-widgets\/[\w-]+$/],
  ["POST", /^\/api\/contextual-help$/],
  ["PATCH", /^\/api\/contextual-help\/[\w-]+$/],
  ["POST", /^\/api\/webhook-endpoints$/],
  ["PATCH", /^\/api\/webhook-endpoints\/[\w-]+$/],
  ["POST", /^\/api\/platform-versions$/],
  ["PATCH", /^\/api\/platform-versions\/[\w-]+$/],
  ["POST", /^\/api\/task-templates$/],
  ["DELETE", /^\/api\/task-templates\/[\w-]+$/],
  ["POST", /^\/api\/task-templates\/[\w-]+\/tasks$/],
  ["POST", /^\/api\/tasks\/[\w-]+\/comments$/],
  ["POST", /^\/api\/tasks\/[\w-]+\/runs$/],
  ["POST", /^\/api\/task-runs\/[\w-]+\/retry$/],
  ["PATCH", /^\/api\/task-runs\/[\w-]+$/],
  ["POST", /^\/api\/tasks\/[\w-]+\/dependencies$/],
  ["PATCH", /^\/api\/tasks\/[\w-]+$/],
  ["POST", /^\/api\/monitoring\/evaluate$/],
  ["PATCH", /^\/api\/monitoring\/incidents\/[\w-]+$/],
  ["POST", /^\/api\/analytics\/snapshots$/],
  ["POST", /^\/api\/automations$/],
  ["POST", /^\/api\/automations\/[\w-]+\/runs$/],
  ["POST", /^\/api\/automations\/[\w-]+\/versions$/],
  ["PATCH", /^\/api\/automations\/[\w-]+$/],
  ["POST", /^\/api\/automations\/[\w-]+\/triggers$/],
  ["POST", /^\/api\/automation-runs\/[\w-]+\/cancel$/],
  ["POST", /^\/api\/conversations$/],
  ["POST", /^\/api\/conversations\/[\w-]+\/messages$/],
  ["POST", /^\/api\/conversations\/[\w-]+\/read$/],
  ["PATCH", /^\/api\/conversations\/[\w-]+$/],
  ["POST", /^\/api\/ai-offices$/],
  ["POST", /^\/api\/ai-offices\/[\w-]+\/members$/],
  ["POST", /^\/api\/ai-offices\/[\w-]+\/resources$/],
  ["PATCH", /^\/api\/ai-offices\/[\w-]+$/],
  ["PATCH", /^\/api\/ai-office-memberships\/[\w-]+$/],
  ["POST", /^\/api\/ai-office-handoffs$/],
  ["PATCH", /^\/api\/ai-office-handoffs\/[\w-]+$/],
  ["POST", /^\/api\/central-agent\/intakes$/],
  ["POST", /^\/api\/orchestration-plans$/],
  ["PATCH", /^\/api\/orchestration-plans\/[\w-]+$/],
  ["POST", /^\/api\/agents$/],
  ["PATCH", /^\/api\/agents\/[\w-]+$/],
  ["POST", /^\/api\/tasks\/[\w-]+\/assignment$/],
  ["PATCH", /^\/api\/agent-assignments\/[\w-]+$/],
  ["POST", /^\/api\/knowledge$/],
  ["PATCH", /^\/api\/knowledge\/[\w-]+$/],
  ["POST", /^\/api\/knowledge\/[\w-]+\/versions\/[\w-]+\/restore$/],
  ["POST", /^\/api\/approvals$/],
  ["PATCH", /^\/api\/resources\/[\w-]+\/workspace$/],
  ["PATCH", /^\/api\/resources\/[\w-]+\/lifecycle$/],
  ["PUT", /^\/api\/projects\/[\w-]+\/dependencies$/],
  ["POST", /^\/api\/projects$/],
  ["PATCH", /^\/api\/projects\/[\w-]+$/],
  ["DELETE", /^\/api\/projects\/[\w-]+$/],
  ["POST", /^\/api\/shortcuts$/],
  ["PATCH", /^\/api\/shortcuts\/[\w-]+$/],
  ["DELETE", /^\/api\/shortcuts\/[\w-]+$/]
];

const isOperatorAllowedOperation = (method: string, path: string): boolean => {
  const verb = method.toUpperCase();
  return OPERATOR_MUTATIONS.some(([allowedVerb, pattern]) => allowedVerb === verb && pattern.test(path));
};

export function authorizeWorkspaceRoute(
  method: string,
  path: string,
  role: WorkspaceRole
): WorkspaceRouteDecision {
  if (method.toUpperCase() === "OPTIONS") return { allowed: true, reason: "allowed" };

  const roleLvl = roleValue(role);

  if (isOwnerOnlyOperation(method, path)) {
    return { allowed: roleLvl >= ROLE_HIERARCHY['owner'], reason: "owner_required" };
  }

  if (isAdministratorOperation(method, path)) {
    return roleLvl >= ROLE_HIERARCHY['administrator']
      ? { allowed: true, reason: "allowed" }
      : { allowed: false, reason: "administrator_required" };
  }

  // Read methods (GET, HEAD, OPTIONS) are allowed for all roles including viewers
  if (isReadMethod(method)) {
    return { allowed: true, reason: "allowed" };
  }
  
  // Viewer allowed operations (specific POST endpoints) are allowed for viewers and higher
  if (isViewerAllowedOperation(method, path)) {
    if (roleLvl >= ROLE_HIERARCHY['viewer']) {
      return { allowed: true, reason: "allowed" };
    }
    return { allowed: false, reason: "read_only_role" };
  }
  
  // For mutation operations (non-read), check operator permissions
  if (isOperatorAllowedOperation(method, path)) {
    if (roleLvl >= ROLE_HIERARCHY['operator']) {
      return { allowed: true, reason: "allowed" };
    }
    return { allowed: false, reason: "read_only_role" };
  }
  
  // If we reach here, it's an unclassified mutation route: fail closed for every
  // non-owner role. Owners retain full access to classified and unclassified routes.
  if (roleLvl >= ROLE_HIERARCHY['owner']) {
    return { allowed: true, reason: "allowed" };
  }
  if (role === "viewer") {
    return { allowed: false, reason: "read_only_role" };
  }
  return { allowed: false, reason: "owner_required" };
}
