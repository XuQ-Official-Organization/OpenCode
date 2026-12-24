import { listProjects, ownsProject } from "./db";
import type { Env, Project, WorkspaceRole } from "./types";
import { getProviderDefinition, listProviderDefinitions } from "./integrations/registry";
import { deleteProviderCredential, getCredentialVaultStatus, loadProviderCredential, storeProviderCredential } from "./integrations/credential-vault";
import { createCloudflareAdapter, verifyCloudflareToken } from "./integrations/cloudflare-adapter";
import { createGitHubAdapter, listGitHubActionsArtifacts, listGitHubBranches, listGitHubCodeScanningAlerts, listGitHubCommits, listGitHubDependabotAlerts, getGitHubDefaultBranchProtection, getGitHubCodeOwners, listGitHubPullRequests, listGitHubWorkflowRuns, listGitHubWorkflows } from "./integrations/github-adapter";
import { createGitHubInstallationToken, fetchGitHubInstallation } from "./integrations/github-app-auth";
import { createSupabaseAdapter, verifySupabaseToken } from "./integrations/supabase-adapter";
import { createVercelAdapter, verifyVercelToken } from "./integrations/vercel-adapter";
import { createActionApproval, decideActionApproval } from "./operations/approval-service";
import { deleteProjectWithApproval } from "./operations/project-deletion-service";
import { authorizeControlPlaneChange } from "./operations/control-plane-authorization";
import { acceptOrganizationInvitation, createOrganizationInvitation, listOrganizationInvitations, revokeOrganizationInvitation } from "./operations/organization-invitation-service";
import { bootstrapXuqOrganization } from "./operations/organization-bootstrap-service";
import { listActiveOrganizationMemberships, resolveActiveOrganizationMembership, resolveUniqueActiveOrganizationMembership, listOrganizationAuditEvents, listOrganizationMembers, updateOrganizationMembership } from "./operations/organization-membership-service";
import { addTaskDependency, createManualTaskRun, createTask, listTaskDependencies, listTaskEvents, listTaskRunEvents, listTaskRuns, listTasks, retryFailedTaskRun, updateTask, updateTaskRunStatus } from "./operations/task-service";
import { getProjectImpactReport, listProjectDependencies, replaceProjectDependencies } from "./operations/project-dependency-service";
import type { TaskPriority, TaskRunStatus, TaskStatus } from "./operations/task-service";
import { createTaskComment, createTaskFromTemplate, createTaskTemplateFromTask, deleteTaskTemplate, listTaskComments, listTaskTemplates } from "./operations/task-enhancements-service";
import { assignAgentToTask, createAgent, getAgentPerformanceOverview, getTaskRoutingPreview, listAgentAssignments, listAgentEvents, listAgents, updateAgentAssignment, updateAgentStatus } from "./operations/agent-service";
import { createAgentRecoveryCase, createAgentTrustAssessment, createAgentVersion, getAgentGovernanceOverview, requestAgentPermission, restoreAgentVersion, reviewAgentPermission, updateAgentRecoveryCase } from "./operations/agent-governance-service";
import type { AgentPermissionKey, AgentPermissionStatus, AgentRecoveryStatus } from "./operations/agent-governance-service";
import type { AgentOperatingMode, AgentType, AgentStatus, AssignmentStatus } from "./operations/agent-service";
import { serializeAuditEventsCsv } from "./operations/audit-export";
import { listCorrelatedSecurityEvents } from "./operations/security-event-correlation-service";
import { backfillKnowledgeSearchIndex, createKnowledgeDocument, createKnowledgeRelationship, deleteKnowledgeRelationship, getKnowledgeDocument, getKnowledgeFreshnessReport, getKnowledgeHistoryAnalysis, getKnowledgeRelationshipGraph, getKnowledgeSearchIndexStatus, listKnowledgeDocuments, listKnowledgeEvents, listKnowledgeVersions, restoreKnowledgeVersion, updateKnowledgeDocument, verifyKnowledgeSearchIndex } from "./operations/knowledge-service";
import { getAnalyticsOverview, getProjectAnalytics } from "./operations/analytics-service";
import { captureAnalyticsSnapshot, listAnalyticsSnapshots } from "./operations/analytics-snapshot-service";
import { getMonitoringOverview } from "./operations/monitoring-service";
import { addSecurityIncidentNote, assignSecurityIncident, createSecurityIncidentFromCorrelatedEvent, evaluateMonitoringIncidents, listMonitoringIncidents, listSecurityIncidents, listMonitoringIncidentEvents, updateMonitoringIncident } from "./operations/monitoring-incident-service";
import type { MonitoringIncidentStatus } from "./operations/monitoring-incident-service";
import { createOrchestrationPlan, listOrchestrationEvents, listOrchestrationPlans, simulateOrchestrationPlan, updateOrchestrationPlanStatus } from "./operations/orchestration-service";
import type { OrchestrationStatus } from "./operations/orchestration-service";
import type { KnowledgeRelationshipType, KnowledgeSourceType, KnowledgeStatus } from "./operations/knowledge-service";
import { hasBoundedJsonBody, isSameOriginJson } from "./security/request-guards";
import { getCentralAgentContext, getCentralAgentProfile, listCentralAgentIntakes, submitCentralAgentIntake } from "./operations/central-agent-service";
import { addAIOfficeMember, createAIOffice, createAIOfficeHandoff, listAIOfficeEvents, listAIOfficeMembers, listAIOfficeResources, listAIOffices, listAIOfficeHandoffs, linkAIOfficeResource, updateAIOfficeHandoffStatus, updateAIOfficeMemberStatus, updateAIOfficeStatus } from "./operations/ai-office-service";
import type { AIOfficeHandoffStatus, AIOfficeMembershipStatus, AIOfficeResourceType, AIOfficeRole, AIOfficeStatus } from "./operations/ai-office-service";
import { createConversation, listConversations, listConversationEvents, listConversationMessages, markConversationRead, sendConversationMessage, updateConversationStatus } from "./operations/messenger-service";
import { cancelAutomationRun, createAutomationTrigger, createAutomationVersion, createAutomationWorkflow, getAutomationDependencyAnalysis, getAutomationPerformanceAnalytics, getAutomationScheduleConflicts, listAutomationVersions, listAutomationEvents, listAutomationRunSteps, listAutomationRuns, listAutomationWorkflows, planAutomationRun, updateAutomationWorkflowStatus } from "./operations/automation-service";
import type { AutomationStepInput, AutomationTriggerType, AutomationWorkflowStatus } from "./operations/automation-service";
import { createAIModelProfile, createAIProviderConnection, createAIRoutingProfile, listAIProviderControlPlane, previewAIRoutingProfile, revokeAIProviderCredential, storeAIProviderCredential, verifyAIProviderConnection } from "./ai/providers/service";
import { getAIProviderDefinition } from "./ai/providers/registry";
import type { AIProviderKey } from "./ai/providers/registry";
import type { ConversationContextType, ConversationStatus } from "./operations/messenger-service";
import { createMCPServer, listMCPRegistry, previewMCPTool, registerMCPToolMetadata, revokeMCPServerCredential, revokeMCPServer, storeMCPServerCredential, updateMCPServerReview } from "./operations/mcp-registry-service";
import type { MCPServerStatus, MCPToolRisk, MCPTransport, MCPTrustLevel } from "./operations/mcp-registry-service";
import { getAdminControlPlane, updateAdminNotifications, updateAdminPreferences, updateAdminProfile } from "./operations/admin-service";
import { completeAccessReview, createAccessReview, getAccessReview, listAccessReviews, recordAccessReviewDecision } from "./operations/access-review-service";
import type { AccessReviewDecision, AccessReviewRole } from "./operations/access-review-service";
import { createTechDebtItem, listTechDebtEvents, listTechDebtOverview, updateTechDebtItemStatus } from "./operations/tech-debt-service";
import type { TechDebtSeverity, TechDebtStatus } from "./operations/tech-debt-service";
import { addInfrastructureDependency, getInfrastructureDependencyGraph, listInfrastructureDependencyEvents, removeInfrastructureDependency } from "./operations/infrastructure-dependency-service";
import type { InfrastructureDependencyType } from "./operations/infrastructure-dependency-service";
import { getInfrastructureDriftReport, recordInfrastructureBaseline } from "./operations/configuration-drift-service";
import { createInfrastructureDeployment, listInfrastructureDeployments, listInfrastructureDeploymentEvents, updateInfrastructureDeploymentStatus } from "./operations/infrastructure-deployment-service";
import type { InfrastructureDeploymentStatus } from "./operations/infrastructure-deployment-service";
import { getInfrastructureHealthOverview, listInfrastructureHealthHistory, recordInfrastructureHealthObservation } from "./operations/infrastructure-health-service";
import type { InfrastructureHealthState } from "./operations/infrastructure-health-service";
import { createInfrastructureEnvironment, listInfrastructureEnvironments, updateInfrastructureEnvironment } from "./operations/environment-service";
import type { EnvironmentStatus, EnvironmentType } from "./operations/environment-service";
import { getInfrastructureCapacityOverview, listInfrastructureCapacityHistory, recordInfrastructureCapacityObservation } from "./operations/capacity-service";
import type { CapacityState } from "./operations/capacity-service";
import { listInfrastructureCosts, recordInfrastructureCost } from "./operations/cost-service";
import { createKnowledgeGap, listKnowledgeGaps, listKnowledgeGapEvents, updateKnowledgeGapStatus } from "./operations/knowledge-gap-service";
import type { KnowledgeGapPriority, KnowledgeGapStatus } from "./operations/knowledge-gap-service";
import { createRecoveryCase, listRecoveryCases, listRecoveryCaseEvents, updateRecoveryCaseStatus } from "./operations/recovery-service";
import type { RecoveryCaseStatus, RecoveryFailureClass } from "./operations/recovery-service";
import { listProviderUsage, recordProviderUsageObservation } from "./operations/usage-service";
import { listProviderCosts, recordProviderCost } from "./operations/provider-cost-service";
import { listProviderRateLimits, recordProviderRateLimitObservation } from "./operations/rate-limit-service";
import { listProviderCredentialEvents, recordProviderCredentialEvent } from "./operations/credential-governance-service";
import type { CredentialEventType } from "./operations/credential-governance-service";
import { createFailoverPolicy, listFailoverPolicies, listFailoverPolicyEvents, updateFailoverPolicyStatus } from "./operations/provider-failover-service";
import type { FailoverPolicyStatus, FailoverTriggerClass } from "./operations/provider-failover-service";
import { listModelEvaluations, recordModelEvaluation } from "./operations/model-evaluation-service";
import type { ModelEvaluationDimension, ModelEvaluationVerdict } from "./operations/model-evaluation-service";
import { createIntegrationRecoveryCase, listIntegrationRecoveryCases, listIntegrationRecoveryEvents, updateIntegrationRecoveryStatus } from "./operations/integration-recovery-service";
import type { IntegrationFailureClass, IntegrationRecoveryStatus } from "./operations/integration-recovery-service";
import { createIntegrationVersionRecord, listIntegrationVersionRecords, listIntegrationVersionEvents, updateIntegrationVersionStatus } from "./operations/integration-version-service";
import type { IntegrationVersionStatus } from "./operations/integration-version-service";
import { getRiskIndicators } from "./operations/risk-indicator-service";
import { listBenchmarks, recordBenchmark } from "./operations/benchmark-service";
import { getResourceUtilization } from "./operations/resource-utilization-service";
import { createCustomReportDefinition, listCustomReportDefinitions, listCustomReportEvents, updateCustomReportStatus } from "./operations/custom-report-service";
import type { CustomReportStatus } from "./operations/custom-report-service";
import { listApplicationPerformance, recordApplicationPerformanceObservation } from "./operations/application-performance-service";
import type { ApplicationPerformanceMetric } from "./operations/application-performance-service";
import { createInfrastructureWatch, listInfrastructureWatches, listInfrastructureWatchEvents, updateInfrastructureWatchStatus } from "./operations/infrastructure-watch-service";
import type { InfrastructureWatchStatus, InfrastructureWatchSeverity } from "./operations/infrastructure-watch-service";
import { createErrorRecord, listErrorRecords, listErrorRecordEvents, updateErrorRecordStatus, bumpErrorRecurrence } from "./operations/error-tracking-service";
import type { ErrorTrackingStatus, ErrorTrackingSeverity } from "./operations/error-tracking-service";
import { createRootCauseCase, listRootCauseCases, listRootCauseEvents, updateRootCauseStatus } from "./operations/root-cause-investigation-service";
import type { RootCauseStatus } from "./operations/root-cause-investigation-service";
import { createReliabilityObjective, listReliabilityObjectives, listReliabilityObjectiveEvents, updateReliabilityObjectiveStatus } from "./operations/reliability-objective-service";
import type { ReliabilityObjectiveStatus, ReliabilityObjectiveMetric, ReliabilityObjectiveComparison } from "./operations/reliability-objective-service";
import { createRegressionAlert, listRegressionAlerts, listRegressionAlertEvents, updateRegressionAlertStatus } from "./operations/regression-alert-service";
import type { RegressionAlertStatus } from "./operations/regression-alert-service";
import { createPostReleaseVerification, listPostReleaseVerifications, listPostReleaseVerificationEvents, updatePostReleaseVerificationStatus } from "./operations/post-release-verification-service";
import type { PostReleaseVerificationStatus } from "./operations/post-release-verification-service";
import { createRetentionPolicy, listRetentionPolicies, listRetentionPolicyEvents, updateRetentionPolicyStatus } from "./operations/data-retention-service";
import type { DataRetentionStatus, DataRetentionAction } from "./operations/data-retention-service";
import { createReleaseReadinessCriterion, listReleaseReadiness, listReleaseReadinessEvents, updateReleaseReadinessCriterionStatus } from "./operations/release-readiness-service";
import type { ReleaseReadinessStatus, ReleaseReadinessCategory } from "./operations/release-readiness-service";
import { recordReleaseDeployment, listReleaseDeploymentHistory } from "./operations/deployment-history-service";
import type { DeploymentOutcome } from "./operations/deployment-history-service";
import { createPostDeploymentAssessment, listPostDeploymentAssessments, listPostDeploymentAssessmentEvents, updatePostDeploymentAssessmentStatus } from "./operations/post-deployment-assessment-service";
import type { PostDeploymentAssessmentStatus } from "./operations/post-deployment-assessment-service";
import { createRecoveryPlan, listRecoveryPlans, listRecoveryPlanEvents, updateRecoveryPlanStatus } from "./operations/recovery-plan-service";
import type { RecoveryPlanStatus } from "./operations/recovery-plan-service";
import { createBusinessContinuityPlan, listBusinessContinuityPlans, listBusinessContinuityEvents, updateBusinessContinuityStatus } from "./operations/business-continuity-service";
import type { BusinessContinuityStatus } from "./operations/business-continuity-service";
import { createCriticalResourcePriority, listCriticalResourcePriorities, listCriticalResourcePriorityEvents, updateCriticalResourcePriorityStatus } from "./operations/critical-resource-priority-service";
import type { CriticalResourcePriorityStatus } from "./operations/critical-resource-priority-service";
import { createIncidentRecoveryRecord, listIncidentRecoveryRecords, listIncidentRecoveryEvents, updateIncidentRecoveryPhase } from "./operations/incident-recovery-service";
import type { IncidentRecoveryPhase } from "./operations/incident-recovery-service";
import { createExecutionBudget, listExecutionBudgets, listExecutionBudgetEvents, updateExecutionBudgetStatus } from "./operations/execution-budget-service";
import type { ExecutionBudgetStatus, ExecutionBudgetPeriod } from "./operations/execution-budget-service";
import { createDashboardWidget, listDashboardWidgets, listDashboardWidgetEvents, updateDashboardWidgetStatus } from "./operations/dashboard-widget-service";
import type { DashboardWidgetStatus } from "./operations/dashboard-widget-service";
import { createContextualHelpEntry, listContextualHelpEntries, listContextualHelpEvents, updateContextualHelpStatus } from "./operations/contextual-help-service";
import type { ContextualHelpStatus } from "./operations/contextual-help-service";
import { createWebhookEndpoint, listWebhookEndpoints, listWebhookEndpointEvents, updateWebhookEndpointStatus } from "./operations/webhook-endpoint-service";
import type { WebhookEndpointStatus } from "./operations/webhook-endpoint-service";
import { createPlatformVersionRecord, listPlatformVersions, listPlatformVersionEvents, updatePlatformVersionStatus } from "./operations/platform-version-service";
import type { PlatformVersionStatus } from "./operations/platform-version-service";
import { createApprovalNotifications, createAnnouncementNotifications, createAutomationNotifications, createMonitoringIncidentNotifications, createMonitoringIncidentStatusNotifications, createSecurityEventNotifications, createTaskNotifications, listInAppNotifications, markAllInAppNotificationsRead, markInAppNotificationRead } from "./operations/notification-service";
import { archiveAnnouncement, createAnnouncement, listAnnouncementEvents, listAnnouncements, publishAnnouncement, updateAnnouncement } from "./operations/announcement-service";
import type { AdminDateFormat, AdminDensity, AdminLandingView, AdminTheme } from "./operations/admin-service";
import { enforceApiRateLimit } from "./security/rate-limit";
import { buildBackupV2Envelope } from "./operations/backup-v2-export";
import { createBackupV2RestorePreview } from "./operations/backup-v2-validation";
import { restoreBackupV2 } from "./operations/backup-v2-restore";
import { applySharedWorkspaceMigration, getSharedWorkspaceMigrationPreview } from "./operations/shared-workspace-migration-service";

const json = (data: unknown, status = 200): Response =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

const cleanText = (value: unknown, max: number): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

const validUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch { return false; }
};

const backupRestoreSchemaReady = async (env: Env): Promise<boolean> => {
  try {
    const row = await env.DB.prepare(
      "SELECT COUNT(*) AS table_count FROM sqlite_master WHERE type = 'table' AND name = 'backup_restore_receipts'"
    ).first<{ table_count: number }>();
    return Number(row?.table_count ?? 0) === 1;
  } catch {
    return false;
  }
};
const safeProviderUrl = (value: unknown): string | null => {
  const raw = cleanText(value, 2048);
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch { return null; }
};

const cleanColor = (value: unknown): string =>
  /^#[0-9a-fA-F]{6}$/.test(String(value ?? "")) ? String(value) : "#8b7cf6";
const readSmallJson = async (request: Request, maxBytes = 8192): Promise<Record<string, unknown> | null> => {
  const declaredLength = Number(request.headers.get("Content-Length") ?? 0);
  if (declaredLength > maxBytes) return null;
  const raw = await request.text();
  if (!raw || new TextEncoder().encode(raw).byteLength > maxBytes) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
};

const providerError = (error: unknown): string => {
  const code = error instanceof Error ? error.message : "";
  return ({
    cloudflare_authorization_failed: "Cloudflare rejected this token or its permissions.",
    cloudflare_request_failed: "Cloudflare could not complete the request.",
    cloudflare_response_invalid: "Cloudflare returned an unexpected response.",
    cloudflare_token_inactive: "This Cloudflare token is not active.",
    cloudflare_token_invalid: "The Cloudflare token format is invalid.",
    cloudflare_connection_invalid: "The Cloudflare connection is invalid.",
    cloudflare_cursor_invalid: "The discovery cursor is invalid.",
    cloudflare_resource_type_unsupported: "This Cloudflare resource type is not supported yet.",
    github_app_not_configured: "GitHub App credentials are not configured on the Worker.",
    github_app_private_key_invalid: "The GitHub App private key is invalid.",
    github_installation_id_invalid: "The GitHub installation identifier is invalid.",
    github_installation_authorization_failed: "GitHub could not verify this App installation.",
    github_installation_response_invalid: "GitHub returned an unexpected installation response.",
    github_provider_unavailable: "GitHub is temporarily unavailable.",
    github_installation_verification_failed: "GitHub installation verification failed.",
    github_credential_unavailable: "The encrypted GitHub installation reference is unavailable.",
    github_connection_invalid: "The GitHub connection is invalid.",
    github_authorization_failed: "GitHub authorization must be renewed.",
    github_resource_type_unsupported: "This GitHub resource type is not supported yet.",
    github_cursor_invalid: "The GitHub discovery cursor is invalid.",
    supabase_token_invalid: "The Supabase access token format is invalid.",
    supabase_authorization_failed: "Supabase rejected this token or its permissions.",
    supabase_request_failed: "Supabase could not complete the request.",
    supabase_response_invalid: "Supabase returned an unexpected response.",
    supabase_provider_unavailable: "Supabase is temporarily unavailable.",
    supabase_resource_not_found: "The Supabase organization or project was not found.",
    supabase_connection_invalid: "The Supabase connection is invalid.",
    supabase_cursor_invalid: "The Supabase discovery cursor is invalid.",
    supabase_resource_type_unsupported: "This Supabase resource type is not supported yet.",
    supabase_credential_unavailable: "The encrypted Supabase credential is unavailable.",
    vercel_token_invalid: "The Vercel access token format is invalid.",
    vercel_authorization_failed: "Vercel rejected this token or its permissions.",
    vercel_request_failed: "Vercel could not complete the request.",
    vercel_response_invalid: "Vercel returned an unexpected response.",
    vercel_provider_unavailable: "Vercel is temporarily unavailable.",
    vercel_resource_not_found: "The Vercel account or resource was not found.",
    vercel_connection_invalid: "The Vercel connection is invalid.",
    vercel_cursor_invalid: "The Vercel discovery cursor is invalid.",
    vercel_resource_type_unsupported: "This Vercel resource type is not supported yet.",
    vercel_credential_unavailable: "The encrypted Vercel credential is unavailable."
  } as Record<string, string>)[code] ?? "The provider request could not be completed.";
};

export async function handleApi(request: Request, env: Env, ownerId: string, authenticatedEmail?: string, authenticatedActorSubject = ownerId, authenticatedRole: WorkspaceRole = "owner"): Promise<Response> {
  const actorSubject = authenticatedActorSubject || ownerId;
  const actorRole = authenticatedRole;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (request.method === "GET" && path === "/api/health") {
    return json({ ok: true, app: env.APP_NAME ?? "XûQ Central Command Center" });
  }

  const authorizeCredentialChange = async (action: string, targetType: string, targetId: string): Promise<Response | null> => {
    try {
      const decision = await authorizeControlPlaneChange(env, {
        ownerId,
        actorId: actorSubject,
        actorRole,
        action,
        targetType,
        targetId,
        approvalId: request.headers.get("X-Action-Approval-Id")
      });
      const approvalMessages: Record<string, string> = {
        workspace_owner_required: "Only an active workspace owner can make this provider connection change.",
        explicit_approval_required: "No usable approval matched this exact action, target, workspace owner, requester/approver identity, risk, environment, expiry, and unused status.",
        approval_mismatch: "The approval does not match the signed-in owner, requester, action, target, risk, or environment.",
        approval_expired: "The matching owner approval has expired. Request a fresh approval before retrying.",
        approval_already_consumed: "The matching owner approval has already been used and cannot be replayed."
      };
      return decision.allowed ? null : json({
        error: approvalMessages[decision.reasonCode] ?? "The provider connection change was blocked by the approval policy.",
        code: decision.reasonCode
      }, 403);
    } catch {
      return json({ error: "The approval service is unavailable; the credential change was blocked." }, 503);
    }
  };

  // Apply one CSRF boundary to every state-changing API route, including workspace and backup operations.
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const bodyLimit = path === "/api/import/preview" ? 5 * 1024 * 1024 : path === "/api/import/restore" ? 6 * 1024 * 1024 : 1_048_576;
    if (!(await hasBoundedJsonBody(request, bodyLimit))) {
      return json({ error: `The request body is invalid or exceeds the ${Math.floor(bodyLimit / 1_048_576)} MiB limit.` }, 413);
    }
  }
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    try {
      const decision = await enforceApiRateLimit(env, ownerId, path);
      if (!decision.allowed) {
        return new Response(JSON.stringify({ error: "Too many changes were submitted. Wait before trying again." }), {
          status: 429,
          headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Retry-After": String(decision.retryAfterSeconds) }
        });
      }
    } catch {
      return json({ error: "The mutation rate-limit service is unavailable until migration 0023 is applied." }, 503);
    }
  }

  // Explicit one-time initialization; only a verified, currently active GitHub Organization Owner can initialize the workspace.
  if (request.method === "POST" && path === "/api/organization/bootstrap") {
    const body = await readSmallJson(request, 1024);
    if (!body || body.confirm !== "initialize-xuq-workspace") {
      return json({ error: "Explicit workspace initialization confirmation is required." }, 400);
    }
    const result = await bootstrapXuqOrganization(env, actorSubject, actorRole);
    if (result.status === "created") return json({ organization_id: result.organization_id, status: result.status }, 201);
    if (result.status === "already_initialized") return json({ status: result.status }, 409);
    if (result.status === "not_authorized") return json({ error: "This authenticated identity is not authorized to initialize the XûQ workspace." }, 403);
    return json({ error: "Workspace initialization is unavailable. No successful initialization was confirmed." }, 503);
  }
  if (request.method === "GET" && path === "/api/organization/legacy-data-migration/preview") {
    return json({ ...(await getSharedWorkspaceMigrationPreview(env)), canApply: actorRole === "owner" });
  }
  if (request.method === "POST" && path === "/api/organization/legacy-data-migration/apply") {
    const body = await readSmallJson(request, 4096);
    if (!body) return json({ error: "A valid migration confirmation is required." }, 400);
    const result = await applySharedWorkspaceMigration(
      env,
      actorSubject,
      cleanText(body.fingerprint, 64),
      cleanText(body.confirmation, 80)
    );
    return json(result, result.applied ? 200 : 409);
  }

  // Do not seed or expose application modules until the owner-approved
  // shared-workspace data consolidation has completed and verified.
  const migrationState = await getSharedWorkspaceMigrationPreview(env);
  if (migrationState.status !== "complete") {
    return json({
      error: "The shared workspace data consolidation must be reviewed and completed before application modules are enabled.",
      code: "shared_workspace_migration_required",
      migration: migrationState
    }, 409);
  }

  // Restore preview is handled before owner bootstrap so it cannot create
  // workspace records or perform restore-side application data writes.
  if (request.method === "POST" && path === "/api/import/restore") {
    if (env.BACKUP_V2_RESTORE_ENABLED !== "true") {
      return json({ error: "Backup v2 restore execution is disabled by the workspace owner.", code: "backup_restore_disabled" }, 404);
    }
    if (!(await backupRestoreSchemaReady(env))) {
      return json({ error: "Backup restore migration 0024 is not applied.", code: "backup_restore_migration_required" }, 503);
    }
    let body: { backup?: unknown; idempotency_key?: unknown; approval_id?: unknown };
    try {
      body = await request.json() as typeof body;
    } catch {
      return json({ error: "Restore requires a valid JSON request.", code: "backup_json_invalid" }, 400);
    }
    if (!body || !body.backup || typeof body.backup !== "object" || Array.isArray(body.backup)) {
      return json({ error: "A validated backup envelope is required.", code: "backup_envelope_invalid" }, 400);
    }
    try {
      const result = await restoreBackupV2(
        env,
        ownerId,
        actorSubject,
        cleanText(body.idempotency_key, 128),
        cleanText(body.approval_id, 128),
        body.backup
      );
      return json({ result });
    } catch (error) {
      const code = error instanceof Error ? error.message : "backup_restore_unavailable";
      if (code === "backup_restore_approval_required" || code === "backup_restore_approval_consumed" || code === "backup_restore_owner_only") {
        return json({ error: "A valid one-use owner approval for this exact backup is required.", code }, 403);
      }
      if (code === "backup_idempotency_conflict") return json({ error: "This idempotency key was already used for a different backup.", code }, 409);
      if (code === "backup_restore_record_limit_exceeded" || code === "backup_restore_statement_limit_exceeded") {
        return json({ error: "The backup exceeds the safe restore capacity.", code }, 413);
      }
      if (code.startsWith("backup_validation_failed:") || code === "backup_restore_schema_incompatible" ||
          code === "backup_idempotency_key_invalid" || code === "backup_restore_identity_invalid" || code === "backup_receipt_invalid") {
        return json({ error: "The backup or restore request is invalid.", code }, 400);
      }
      return json({ error: "The backup restore service is unavailable. No successful restore was confirmed.", code: "backup_restore_unavailable" }, 503);
    }
  }

  if (request.method === "GET" && path === "/api/import/restore/status") {
    const fingerprint = url.searchParams.get("source_sha256") ?? "";
    if (!/^[a-f0-9]{64}$/.test(fingerprint)) {
      return json({ error: "A valid backup fingerprint is required.", code: "backup_fingerprint_invalid" }, 400);
    }
    if (!(await backupRestoreSchemaReady(env))) {
      return json({ available: false, restored: false });
    }
    try {
      const idempotencyKey = "backup-v2-" + fingerprint;
      const receipt = await env.DB.prepare(
        "SELECT result_json, created_at FROM backup_restore_receipts WHERE owner_id = ? AND idempotency_key = ? AND source_sha256 = ?"
      ).bind(ownerId, idempotencyKey, fingerprint).first<{ result_json: string; created_at: string }>();
      if (!receipt) return json({ available: true, restored: false });
      const result = JSON.parse(receipt.result_json) as { total_records?: number; restored?: Record<string, number> };
      return json({
        available: true,
        restored: true,
        created_at: receipt.created_at,
        total_records: Number(result.total_records ?? 0),
        restored_counts: result.restored ?? {}
      });
    } catch {
      return json({ error: "The restore receipt could not be read.", code: "backup_restore_status_unavailable" }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/import/preview") {
    let backup: unknown;
    try {
      backup = await request.json();
    } catch {
      return json({ error: "Backup preview requires valid JSON.", code: "backup_json_invalid" }, 400);
    }
    const preview = await createBackupV2RestorePreview(backup, 23);
    if (!preview.valid) {
      return json({
        error: "The backup is invalid or incompatible with this workspace schema.",
        code: "backup_preview_invalid",
        errors: preview.errors.slice(0, 50)
      }, 400);
    }
    return json({ ...preview, execution_available: env.BACKUP_V2_RESTORE_ENABLED === "true" && await backupRestoreSchemaReady(env) });
  }

  // Organization invitation lifecycle is tenant-scoped and uses the verified Access subject/email.
  const invitationCollection = path.match(/^\/api\/organizations\/([^/]{16,80})\/invitations$/);
  if (invitationCollection && request.method === "GET") {
    try {
      const invitations = await listOrganizationInvitations(env, invitationCollection[1]!, actorSubject);
      return json({ invitations });
    } catch (error) {
      const denied = error instanceof Error && error.message === "organization_permission_denied";
      return json({ error: denied ? "Organization administrator permission is required." : "Invitations could not be loaded." }, denied ? 403 : 503);
    }
  }
  if (invitationCollection && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid invitation request is required." }, 400);
    try {
      const invitation = await createOrganizationInvitation(env, {
        organizationId: invitationCollection[1]!,
        actorSubject,
        inviteeEmail: typeof body.email === "string" ? body.email : "",
        role: (typeof body.role === "string" ? body.role : "") as "administrator" | "operator" | "viewer",
        ...(body.expires_in_hours === undefined ? {} : { expiresInHours: Number(body.expires_in_hours) })
      });
      return json({ invitation, delivery: "manual", token_notice: "Copy this one-time token now. It is not stored in plaintext and cannot be retrieved later." }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const status = code === "organization_permission_denied" || code === "organization_invitation_role_forbidden" ? 403 : code.startsWith("organization_invitation_") ? 400 : 503;
      return json({ error: code === "organization_invitation_role_forbidden" ? "Only an organization owner may invite administrators." : status === 403 ? "Organization administrator permission is required." : status === 400 ? "The invitation details are invalid." : "The invitation could not be created." }, status);
    }
  }
  const invitationRevoke = path.match(/^\/api\/organizations\/([^/]{16,80})\/invitations\/([^/]{1,80})$/);
  if (invitationRevoke && request.method === "DELETE") {
    try {
      const revoked = await revokeOrganizationInvitation(env, {
        organizationId: invitationRevoke[1]!, invitationId: invitationRevoke[2]!, actorSubject
      });
      return revoked ? json({ revoked: true }) : json({ error: "The invitation is no longer pending or does not exist." }, 404);
    } catch (error) {
      const denied = error instanceof Error && error.message === "organization_permission_denied";
      return json({ error: denied ? "Organization administrator permission is required." : "The invitation could not be revoked." }, denied ? 403 : 503);
    }
  }
  if (request.method === "POST" && path === "/api/organization-invitations/accept") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid invitation acceptance request is required." }, 400);
    if (!authenticatedEmail) return json({ error: "The signed-in identity has no email claim." }, 403);
    try {
      const membership = await acceptOrganizationInvitation(env, {
        token: typeof body.token === "string" ? body.token : "",
        authenticatedSubject: actorSubject,
        authenticatedEmail
      });
      return json({ accepted: true, membership });
    } catch {
      return json({ error: "The invitation is invalid, expired, already used, or does not match this signed-in email." }, 400);
    }
  }

  // Tenant discovery is derived only from the verified Access subject.
  if (request.method === "GET" && path === "/api/organization-memberships") {
    try {
      return json({ memberships: await listActiveOrganizationMemberships(env, actorSubject) });
    } catch {
      return json({ error: "Organization memberships could not be loaded." }, 503);
    }
  }
  if (request.method === "GET" && path === "/api/organization-context") {
    const requestedOrganizationId = cleanText(url.searchParams.get("organization_id"), 80);
    try {
      if (requestedOrganizationId) {
        const membership = await resolveActiveOrganizationMembership(env, requestedOrganizationId, actorSubject);
        return membership
          ? json({ organization: membership, selection_required: false })
          : json({ error: "The selected organization is unavailable." }, 404);
      }
      const membership = await resolveUniqueActiveOrganizationMembership(env, actorSubject);
      if (membership) return json({ organization: membership, selection_required: false });
      const memberships = await listActiveOrganizationMemberships(env, actorSubject);
      return memberships.length > 1
        ? json({ error: "Choose an organization before continuing.", selection_required: true, memberships }, 409)
        : json({ error: "No active organization membership is available.", selection_required: false }, 403);
    } catch {
      return json({ error: "Organization context could not be resolved." }, 503);
    }
  }

  const organizationMembersMatch = path.match(/^\/api\/organizations\/([^/]{16,80})\/members$/);
  if (organizationMembersMatch && request.method === "GET") {
    try {
      return json({ members: await listOrganizationMembers(env, organizationMembersMatch[1]!, actorSubject) });
    } catch (error) {
      const denied = error instanceof Error && error.message === "organization_permission_denied";
      return json({ error: denied ? "Organization administrator permission is required." : "Organization members could not be loaded." }, denied ? 403 : 503);
    }
  }
  if (organizationMembersMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid organization membership update is required." }, 400);
    try {
      const updated = await updateOrganizationMembership(env, {
        organizationId: organizationMembersMatch[1]!,
        actorSubjectId: actorSubject,
        targetSubjectId: cleanText(body.subject_id, 255),
        role: cleanText(body.role, 20) as "owner" | "administrator" | "operator" | "viewer",
        status: cleanText(body.status, 20) as "active" | "suspended" | "revoked"
      });
      return updated ? json({ updated: true }) : json({ error: "The membership is no longer active or does not exist." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const status = code === "organization_permission_denied" || code === "organization_membership_role_forbidden" ||
        code === "organization_membership_self_change_forbidden" ? 403 :
        code === "organization_last_owner_required" ? 409 :
        code === "organization_membership_update_invalid" ? 400 : 503;
      const messages: Record<string, string> = {
        organization_permission_denied: "Organization administrator permission is required.",
        organization_membership_role_forbidden: "Only an organization owner may manage owner or administrator memberships.",
        organization_membership_self_change_forbidden: "Administrators cannot change their own membership.",
        organization_last_owner_required: "The organization must retain at least one active owner.",
        organization_membership_update_invalid: "Choose a valid member, role, and membership status."
      };
      return json({ error: messages[code] ?? "The organization membership could not be updated." }, status);
    }
  }
  const organizationAuditMatch = path.match(/^\/api\/organizations\/([^/]{16,80})\/audit-events$/);
  if (organizationAuditMatch && request.method === "GET") {
    try {
      return json({ events: await listOrganizationAuditEvents(env, organizationAuditMatch[1]!, actorSubject) });
    } catch (error) {
      const denied = error instanceof Error && error.message === "organization_permission_denied";
      return json({ error: denied ? "Organization administrator permission is required." : "Organization audit events could not be loaded." }, denied ? 403 : 503);
    }
  }

  if (path === "/api/tasks" && request.method === "GET") {
    try {
      const status = url.searchParams.get("status") as TaskStatus | null;
      const tasks = await listTasks(env, ownerId, status, Number(url.searchParams.get("limit") ?? 100));
      return json({ tasks });
    } catch {
      return json({ error: "The task status or list limit is invalid." }, 400);
    }
  }

  if (path === "/api/tasks" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid task request is required." }, 400);
    const priority = cleanText(body.priority, 20) as TaskPriority;
    // Normalize missing, null, empty, and whitespace-only workspace selections to
    // SQL NULL. An empty-string workspace_id would violate the tasks workspace
    // owner-match trigger on real D1 even though mock-database tests pass.
    const workspaceIdValue = cleanText(body.workspace_id, 128);
    const workspaceId = workspaceIdValue === "" ? null : workspaceIdValue;
    const dueValue = body.due_at === null || body.due_at === "" ? null : cleanText(body.due_at, 40);
    let dueAt: string | null = null;
    if (dueValue) {
      const timestamp = Date.parse(dueValue);
      if (!Number.isFinite(timestamp)) return json({ error: "The due date is invalid." }, 400);
      dueAt = new Date(timestamp).toISOString();
    }
    try {
      const task = await createTask(env, ownerId, actorSubject, {
        title: cleanText(body.title, 121),
        description: cleanText(body.description, 4001),
        priority: priority || "normal",
        workspaceId,
        dueAt
      });
      try {
        const event = await env.DB.prepare(
          "SELECT id, event_type FROM task_events WHERE owner_id = ? AND task_id = ? AND actor_id = ? ORDER BY created_at DESC, id DESC LIMIT 1"
        ).bind(ownerId, task.id, actorSubject).first<{ id: string; event_type: string }>();
        if (event && (event.event_type === "task.created" || event.event_type === "task.updated")) {
          await createTaskNotifications(env, {
            ownerId, actorSubject, taskId: task.id, taskEventId: event.id,
            eventType: event.event_type, title: task.title, status: task.status, priority: task.priority
          });
        }
      } catch {
        // Task creation must remain available if optional in-app notification delivery fails.
      }
      return json({ task }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        task_title_invalid: "Task title must contain 1–120 characters.",
        task_description_invalid: "Task description must be 4,000 characters or fewer.",
        task_priority_invalid: "Choose a valid task priority.",
        task_workspace_not_found: "The selected workspace does not exist in this account.",
        task_due_date_invalid: "The due date is invalid."
      };
      return json({ error: messages[code] ?? "The task could not be created." }, code === "task_workspace_not_found" ? 404 : 400);
    }
  }

  if (path === "/api/task-templates" && request.method === "GET") {
    try { return json({ templates: await listTaskTemplates(env, ownerId) }); }
    catch { return json({ error: "Task templates are unavailable until migration 0015 is applied." }, 503); }
  }

  if (path === "/api/task-templates" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body || typeof body.task_id !== "string") return json({ error: "Choose a task to save as a template." }, 400);
    const offset = body.due_offset_days === null || body.due_offset_days === "" || body.due_offset_days === undefined
      ? null : Number(body.due_offset_days);
    try {
      return json({ template: await createTaskTemplateFromTask(env, ownerId, body.task_id, offset) }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string,string> = {
        task_template_due_offset_invalid: "Due offset must be between 0 and 365 days.",
        task_template_source_not_found: "The source task was not found in this account."
      };
      return json({ error: messages[code] ?? "The task template could not be created." }, code === "task_template_source_not_found" ? 404 : 400);
    }
  }

  const taskTemplateMatch = path.match(/^\/api\/task-templates\/([\w-]+)$/);
  if (taskTemplateMatch && request.method === "DELETE") {
    const deleted = await deleteTaskTemplate(env, ownerId, taskTemplateMatch[1]);
    return deleted ? json({ deleted: true }) : json({ error: "Task template not found." }, 404);
  }

  const taskTemplateCreateMatch = path.match(/^\/api\/task-templates\/([\w-]+)\/tasks$/);
  if (taskTemplateCreateMatch && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid workspace selection is required." }, 400);
    const templateWorkspaceValue = cleanText(body.workspace_id, 128);
    const workspaceId = templateWorkspaceValue === "" ? null : templateWorkspaceValue;
    try {
      const task = await createTaskFromTemplate(env, ownerId, actorSubject, taskTemplateCreateMatch[1], workspaceId);
      return json({ task }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      return json({ error: code === "task_template_not_found" ? "Task template not found." : "A task could not be created from this template." }, code === "task_template_not_found" ? 404 : 400);
    }
  }

  const taskCommentsMatch = path.match(/^\/api\/tasks\/([\w-]+)\/comments$/);
  if (taskCommentsMatch && request.method === "GET") {
    const task = await env.DB.prepare("SELECT id FROM tasks WHERE id = ? AND owner_id = ?")
      .bind(taskCommentsMatch[1], ownerId).first<{ id: string }>();
    if (!task) return json({ error: "Task not found." }, 404);
    return json({ comments: await listTaskComments(env, ownerId, task.id) });
  }
  if (taskCommentsMatch && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body || typeof body.body !== "string") return json({ error: "A comment is required." }, 400);
    try {
      return json({ comment: await createTaskComment(env, ownerId, actorSubject, taskCommentsMatch[1], cleanText(body.body, 2001)) }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string,string> = {
        task_comment_body_invalid: "A comment must contain 1–2,000 characters.",
        task_comment_task_not_found: "Task not found."
      };
      return json({ error: messages[code] ?? "The comment could not be added." }, code === "task_comment_task_not_found" ? 404 : 400);
    }
  }

  const taskRunsMatch = path.match(/^\/api\/tasks\/([\w-]+)\/runs$/);
  if (taskRunsMatch && request.method === "GET") {
    const task = await env.DB.prepare("SELECT id FROM tasks WHERE id = ? AND owner_id = ?")
      .bind(taskRunsMatch[1], ownerId).first<{ id: string }>();
    if (!task) return json({ error: "Task not found." }, 404);
    return json({ runs: await listTaskRuns(env, ownerId, task.id) });
  }
  if (taskRunsMatch && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid manual run request is required." }, 400);
    if (body.execution_mode && body.execution_mode !== "manual") {
      return json({ error: "Agent and automation execution are disabled. Only manual run records are available." }, 403);
    }
    try {
      const run = await createManualTaskRun(env, ownerId, actorSubject, taskRunsMatch[1],
        (typeof body?.idempotency_key === "string" ? body.idempotency_key : undefined));
      return json({ run }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        task_run_task_not_found: "Task not found.",
        task_run_task_terminal: "Completed or cancelled tasks cannot start a new run.",
        task_run_idempotency_invalid: "The idempotency key is too long.",
        task_run_idempotency_conflict: "This idempotency key is already used for a different task run."
      };
      return json({ error: messages[code] ?? "The manual run could not be recorded." }, code === "task_run_task_not_found" ? 404 : 400);
    }
  }

  const taskRunRetryMatch = path.match(/^\/api\/task-runs\/([\w-]+)\/retry$/);
  if (taskRunRetryMatch && request.method === "POST") {
    try {
      const run = await retryFailedTaskRun(env, ownerId, actorSubject, taskRunRetryMatch[1]);
      return json({ run });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        task_run_not_found: "Task run not found.",
        task_run_execution_disabled: "Only manual task runs can be retried. Agent and automation execution remain disabled.",
        task_run_retry_not_failed: "Only failed manual runs can be retried.",
        task_run_retry_limit_reached: "The maximum of five manual attempts has been reached.",
        task_run_task_not_found: "Task not found.",
        task_run_task_terminal: "Completed or cancelled tasks cannot be retried."
      };
      const status = code === "task_run_not_found" || code === "task_run_task_not_found" ? 404
        : code === "task_run_execution_disabled" ? 403
        : code === "task_run_retry_not_failed" || code === "task_run_retry_limit_reached" || code === "task_run_task_terminal" ? 409 : 500;
      return json({ error: messages[code] ?? "The failed task run could not be retried." }, status);
    }
  }

  const taskRunEventsMatch = path.match(/^\/api\/task-runs\/([\w-]+)\/events$/);
  if (taskRunEventsMatch && request.method === "GET") {
    const run = await env.DB.prepare("SELECT id FROM task_runs WHERE id = ? AND owner_id = ?")
      .bind(taskRunEventsMatch[1], ownerId).first<{ id: string }>();
    if (!run) return json({ error: "Task run not found." }, 404);
    return json({ events: await listTaskRunEvents(env, ownerId, run.id) });
  }

  const taskRunMatch = path.match(/^\/api\/task-runs\/([\w-]+)$/);
  if (taskRunMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body || typeof body.status !== "string") return json({ error: "A valid run status is required." }, 400);
    try {
      const run = await updateTaskRunStatus(env, ownerId, actorSubject, taskRunMatch[1],
        cleanText(body.status, 20) as TaskRunStatus,
        cleanText(body.result_summary, 2001),
        body.error_code ? cleanText(body.error_code, 81) : null);
      return run ? json({ run }) : json({ error: "Task run not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        task_run_execution_disabled: "Only manual task runs can be updated through this endpoint. Agent and automation execution remain disabled.",
        task_run_status_invalid: "Choose a valid task run status.",
        task_run_transition_invalid: "That task run status transition is not allowed.",
        task_run_summary_invalid: "The result summary must be 2,000 characters or fewer.",
        task_run_error_code_invalid: "The error code is invalid.",
        task_run_status_conflict: "This task run changed in another request. Refresh the task and retry your update."
      };
      return json({ error: messages[code] ?? "The task run could not be updated." }, code === "task_run_status_conflict" ? 409 : 400);
    }
  }

  const taskEventsMatch = path.match(/^\/api\/tasks\/([\w-]+)\/events$/);
  if (taskEventsMatch && request.method === "GET") {
    const task = await env.DB.prepare("SELECT id FROM tasks WHERE id = ? AND owner_id = ?")
      .bind(taskEventsMatch[1], ownerId).first<{ id: string }>();
    if (!task) return json({ error: "Task not found." }, 404);
    return json({ events: await listTaskEvents(env, ownerId, task.id) });
  }

  const taskDependenciesMatch = path.match(/^\/api\/tasks\/([\w-]+)\/dependencies$/);
  if (taskDependenciesMatch && request.method === "GET") {
    const task = await env.DB.prepare("SELECT id FROM tasks WHERE id = ? AND owner_id = ?")
      .bind(taskDependenciesMatch[1], ownerId).first<{ id: string }>();
    if (!task) return json({ error: "Task not found." }, 404);
    return json({ dependencies: await listTaskDependencies(env, ownerId, task.id) });
  }
  if (taskDependenciesMatch && request.method === "POST") {
    const body = await readSmallJson(request);
    const dependsOnTaskId = cleanText(body?.depends_on_task_id, 128);
    if (!dependsOnTaskId) return json({ error: "Choose a task dependency." }, 400);
    try {
      await addTaskDependency(env, ownerId, actorSubject, taskDependenciesMatch[1], dependsOnTaskId);
      return json({ added: true }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        task_dependency_cycle: "This dependency would create a task cycle.",
        task_not_found: "One or both tasks were not found in this account."
      };
      return json({ error: messages[code] ?? "The dependency could not be added." }, 400);
    }
  }

  const taskRoutingPreviewMatch = path.match(/^\/api\/tasks\/([\w-]+)\/routing-preview$/);
  if (taskRoutingPreviewMatch && request.method === "GET") {
    try {
      return json({ routing: await getTaskRoutingPreview(env, ownerId, taskRoutingPreviewMatch[1]!) });
    } catch (error) {
      return json({ error: error instanceof Error && error.message === "task_not_found" ? "Task not found." : "Task routing preview is unavailable." }, 404);
    }
  }

  const taskMatch = path.match(/^\/api\/tasks\/([\w-]+)$/);
  if (taskMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid task update is required." }, 400);
    const input: {
      title?: string; description?: string; priority?: TaskPriority; status?: TaskStatus;
      workspaceId?: string | null; dueAt?: string | null;
    } = {};
    if ("title" in body) input.title = cleanText(body.title, 121);
    if ("description" in body) input.description = cleanText(body.description, 4001);
    if ("priority" in body) input.priority = cleanText(body.priority, 20) as TaskPriority;
    if ("status" in body) input.status = cleanText(body.status, 30) as TaskStatus;
    if ("workspace_id" in body) {
      const updateWorkspaceValue = cleanText(body.workspace_id, 128);
      input.workspaceId = updateWorkspaceValue === "" ? null : updateWorkspaceValue;
    }
    if ("due_at" in body) {
      const dueValue = body.due_at === null || body.due_at === "" ? null : cleanText(body.due_at, 40);
      if (dueValue) {
        const timestamp = Date.parse(dueValue);
        if (!Number.isFinite(timestamp)) return json({ error: "The due date is invalid." }, 400);
        input.dueAt = new Date(timestamp).toISOString();
      } else input.dueAt = null;
    }
    try {
      const task = await updateTask(env, ownerId, actorSubject, taskMatch[1], input);
      if (task) {
        try {
          const event = await env.DB.prepare(
            "SELECT id, event_type FROM task_events WHERE owner_id = ? AND task_id = ? AND actor_id = ? ORDER BY created_at DESC, id DESC LIMIT 1"
          ).bind(ownerId, task.id, actorSubject).first<{ id: string; event_type: string }>();
          if (event && event.event_type === "task.updated") {
            await createTaskNotifications(env, {
              ownerId, actorSubject, taskId: task.id, taskEventId: event.id,
              eventType: "task.updated", title: task.title, status: task.status, priority: task.priority
            });
          }
        } catch {
          // Task updates must remain committed if optional in-app notification delivery fails.
        }
      }
      return task ? json({ task }) : json({ error: "Task not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        task_title_invalid: "Task title must contain 1–120 characters.",
        task_description_invalid: "Task description must be 4,000 characters or fewer.",
        task_priority_invalid: "Choose a valid task priority.",
        task_status_invalid: "Choose a valid task status.",
        task_transition_invalid: "That task status transition is not allowed.",
        task_update_conflict: "This task changed in another request. Refresh the task and retry your update.",
        task_workspace_not_found: "The selected workspace does not exist in this account.",
        task_due_date_invalid: "The due date is invalid."
      };
      return json({ error: messages[code] ?? "The task could not be updated." }, code === "task_workspace_not_found" ? 404 : code === "task_update_conflict" ? 409 : 400);
    }
  }

  if (request.method === "GET" && path === "/api/monitoring/incidents") {
    try {
      return json({ incidents: await listMonitoringIncidents(env, ownerId) });
    } catch {
      return json({ error: "Monitoring incident storage is unavailable until migration 0013 is applied." }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/monitoring/evaluate") {
    try {
      const result = await evaluateMonitoringIncidents(env, ownerId, actorSubject);
      try {
        await createMonitoringIncidentNotifications(env, {
          ownerId, actorSubject, incidents: result.incidents
        });
      } catch {
        // Monitoring evaluation must remain available if notification storage is unavailable.
      }
      return json(result);
    } catch {
      return json({ error: "Monitoring evaluation could not be recorded. Confirm migration 0013 is available." }, 503);
    }
  }

  const monitoringIncidentEventsMatch = path.match(/^\/api\/monitoring\/incidents\/([\w-]+)\/events$/);
  if (monitoringIncidentEventsMatch && request.method === "GET") {
    const incident = await env.DB.prepare("SELECT id FROM monitoring_incidents WHERE id = ? AND owner_id = ?")
      .bind(monitoringIncidentEventsMatch[1], ownerId).first<{ id: string }>();
    if (!incident) return json({ error: "Monitoring incident not found." }, 404);
    return json({ events: await listMonitoringIncidentEvents(env, ownerId, incident.id) });
  }

  const monitoringIncidentMatch = path.match(/^\/api\/monitoring\/incidents\/([\w-]+)$/);
  if (monitoringIncidentMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid incident status is required." }, 400);
    try {
      const previous = await env.DB.prepare(
        "SELECT id, issue_code, severity, status, summary FROM monitoring_incidents WHERE id = ? AND owner_id = ?"
      ).bind(monitoringIncidentMatch[1], ownerId).first<{ id: string; issue_code: string; severity: string; status: string; summary: string }>();
      const incident = await updateMonitoringIncident(env, ownerId, actorSubject,
        monitoringIncidentMatch[1], cleanText(body.status, 20) as MonitoringIncidentStatus);
      if (incident && previous && incident.status !== previous.status) {
        try {
          await createMonitoringIncidentStatusNotifications(env, {
            ownerId, actorSubject, incident, previousStatus: previous.status
          });
        } catch {
          // Incident state and its append-only event remain authoritative if optional notifications fail.
        }
      }
      return incident ? json({ incident }) : json({ error: "Monitoring incident not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        monitoring_incident_status_invalid: "Choose a valid incident status.",
        monitoring_incident_transition_invalid: "That incident status transition is not allowed.",
        monitoring_incident_status_conflict: "The incident changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The incident could not be updated." }, 400);
    }
  }

  if (request.method === "GET" && path === "/api/monitoring/overview") {
    try {
      return json({ monitoring: await getMonitoringOverview(env, ownerId) });
    } catch {
      return json({ error: "Monitoring data is not available until the required module migrations are applied." }, 503);
    }
  }

  if (request.method === "GET" && path === "/api/analytics/snapshots") {
    try {
      return json({ snapshots: await listAnalyticsSnapshots(env, ownerId) });
    } catch {
      return json({ error: "Analytics snapshot storage is unavailable until migration 0014 is applied." }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/analytics/snapshots") {
    try {
      return json({ snapshot: await captureAnalyticsSnapshot(env, ownerId) }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      return json({ error: code === "analytics_snapshot_too_large"
        ? "The current analytics report is too large to snapshot."
        : "Analytics snapshot could not be recorded. Confirm migration 0014 is available." }, 503);
    }
  }

  if (request.method === "GET" && path === "/api/analytics/projects") {
    return json({ projects: await getProjectAnalytics(env, ownerId) });
  }

  if (request.method === "GET" && path === "/api/analytics/overview") {
    try {
      return json({ analytics: await getAnalyticsOverview(env, ownerId) });
    } catch {
      return json({ error: "Analytics data is not available until the required module migrations are applied." }, 503);
    }
  }

  if (request.method === "GET" && path === "/api/mcp") {
    try { return json(await listMCPRegistry(env, ownerId)); }
    catch { return json({ error: "MCP registry is unavailable until migration 0021 is applied." }, 503); }
  }

  if (request.method === "POST" && ["/api/mcp-servers", "/api/mcp/servers"].includes(path)) {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid MCP server registration is required." }, 400);
    const serverName = cleanText(body.name, 121);
    const serverEndpoint = cleanText(body.endpoint_url, 2049);
    const blocked = await authorizeCredentialChange("mcp.server.create", "mcp_server_endpoint", serverEndpoint);
    if (blocked) return blocked;
    try {
      const server = await createMCPServer(env, ownerId, actorSubject, {
        name: serverName, transport: cleanText(body.transport, 40) as MCPTransport, endpointUrl: serverEndpoint, scopes: Array.isArray(body.granted_scopes) ? body.granted_scopes.filter((value): value is string => typeof value === "string") : []
      });
      return json({ server }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        mcp_server_name_invalid: "Server name must contain 1–120 characters.",
        mcp_transport_invalid: "Choose Streamable HTTP or SSE transport.",
        mcp_endpoint_invalid: "MCP endpoints must use public HTTPS URLs without embedded credentials or local/private hosts.",
        mcp_scopes_invalid: "Scopes must be up to 12 unique, valid identifiers."
      };
      return json({ error: messages[code] ?? "The MCP server could not be registered." }, 400);
    }
  }

  const mcpCredentialMatch = path.match(/^\/api\/mcp-servers\/([\w-]+)\/credential$/) || path.match(/^\/api\/mcp\/servers\/([\w-]+)\/credential$/);
  if (mcpCredentialMatch && request.method === "PUT") {
    const body = await readSmallJson(request, 24_000);
    if (!body || typeof body.credential !== "string" || new TextEncoder().encode(body.credential).byteLength < 1 || new TextEncoder().encode(body.credential).byteLength > 16_384) return json({ error: "A valid MCP credential is required." }, 400);
    const target = await env.DB.prepare("SELECT id FROM mcp_servers WHERE id = ? AND owner_id = ?")
      .bind(mcpCredentialMatch[1], ownerId).first<{ id: string }>();
    if (!target) return json({ error: "MCP server not found." }, 404);
    const blocked = await authorizeCredentialChange("mcp.credential.store", "mcp_server", mcpCredentialMatch[1]);
    if (blocked) return blocked;
    try {
      await storeMCPServerCredential(env, ownerId, actorSubject, mcpCredentialMatch[1], body.credential);
      return json({ credential_stored: true, execution_enabled: false });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        mcp_server_not_found: "MCP server not found.",
        mcp_credential_invalid: "Credential must contain 1–16,384 bytes."
      };
      return json({ error: messages[code] ?? "The encrypted MCP credential could not be stored." }, 400);
    }
  }
  if (mcpCredentialMatch && request.method === "DELETE") {
    const target = await env.DB.prepare("SELECT id FROM mcp_servers WHERE id = ? AND owner_id = ?")
      .bind(mcpCredentialMatch[1], ownerId).first<{ id: string }>();
    if (!target) return json({ error: "MCP server not found." }, 404);
    const blocked = await authorizeCredentialChange("mcp.credential.revoke", "mcp_server", mcpCredentialMatch[1]);
    if (blocked) return blocked;
    try {
      await revokeMCPServerCredential(env, ownerId, actorSubject, mcpCredentialMatch[1]);
      return json({ credential_revoked: true, execution_enabled: false });
    } catch { return json({ error: "MCP server not found." }, 404); }
  }

  const mcpReviewMatch = path.match(/^\/api\/mcp\/servers\/([\w-]+)\/trust$/);
  if (mcpReviewMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid MCP review update is required." }, 400);
    const trustLevel = cleanText(body.trust_level, 20);
    const requestedStatus = body.status === undefined ? null : cleanText(body.status, 20);
    if (!["unreviewed", "reviewed", "trusted"].includes(trustLevel) ||
        (requestedStatus !== null && !["configured", "disabled", "revoked"].includes(requestedStatus))) {
      return json({ error: "Choose a valid MCP trust level and server status." }, 400);
    }
    const target = await env.DB.prepare("SELECT id FROM mcp_servers WHERE id = ? AND owner_id = ?")
      .bind(mcpReviewMatch[1], ownerId).first<{ id: string }>();
    if (!target) return json({ error: "MCP server not found." }, 404);
    const blocked = await authorizeCredentialChange("mcp.server.review", "mcp_server", mcpReviewMatch[1]);
    if (blocked) return blocked;
    try {
      const updated = await updateMCPServerReview(env, ownerId, actorSubject, mcpReviewMatch[1],
        trustLevel as MCPTrustLevel,
        requestedStatus ? requestedStatus as MCPServerStatus : undefined);
      return updated ? json({ updated: true, execution_enabled: false })
        : json({ error: "MCP server not found or already revoked." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      return json({ error: code === "mcp_trust_invalid" ? "Choose a valid MCP trust level."
        : code === "mcp_status_invalid" ? "Choose a valid MCP server status."
        : "MCP server review could not be updated." }, 400);
    }
  }

  const mcpRevokeMatch = path.match(/^\/api\/mcp(?:-servers|\/servers)\/([\w-]+)\/revoke$/);
  if (mcpRevokeMatch && request.method === "POST") {
    const target = await env.DB.prepare("SELECT id FROM mcp_servers WHERE id = ? AND owner_id = ?")
      .bind(mcpRevokeMatch[1], ownerId).first<{ id: string }>();
    if (!target) return json({ error: "MCP server not found." }, 404);
    const blocked = await authorizeCredentialChange("mcp.server.revoke", "mcp_server", mcpRevokeMatch[1]);
    if (blocked) return blocked;
    const revoked = await revokeMCPServer(env, ownerId, actorSubject, mcpRevokeMatch[1]);
    return revoked ? json({ revoked: true, execution_enabled: false })
      : json({ error: "MCP server not found." }, 404);
  }

  const mcpToolsMatch = path.match(/^\/api\/mcp-servers\/([\w-]+)\/tools$/) || path.match(/^\/api\/mcp\/servers\/([\w-]+)\/tools$/);
  if (mcpToolsMatch && request.method === "POST") {
    const body = await readSmallJson(request, 40_000);
    if (!body) return json({ error: "Valid MCP tool metadata is required." }, 400);
    const toolName = cleanText(body.name, 121);
    const blocked = await authorizeCredentialChange("mcp.tool.register", "mcp_tool", mcpToolsMatch[1] + ":" + toolName);
    if (blocked) return blocked;
    try {
      const inputSchema = body.input_schema && typeof body.input_schema === "object" && !Array.isArray(body.input_schema) ? body.input_schema as Record<string, unknown> : {};
      const outputSchema = body.output_schema && typeof body.output_schema === "object" && !Array.isArray(body.output_schema) ? body.output_schema as Record<string, unknown> : null;
      const tool = await registerMCPToolMetadata(env, ownerId, actorSubject, mcpToolsMatch[1], {
        name: toolName, description: cleanText(body.description, 2001), inputSchema,
        outputSchema, riskLevel: cleanText(body.risk_level, 40) as MCPToolRisk
      });
      return json({ tool }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        mcp_server_not_found: "MCP server not found.",
        mcp_tool_metadata_invalid: "Tool name and description exceed their allowed limits.",
        mcp_tool_risk_invalid: "Choose a valid tool risk classification.",
        mcp_tool_schema_invalid: "Tool schemas must be JSON objects within the size limit."
      };
      return json({ error: messages[code] ?? "MCP tool metadata could not be recorded." }, 400);
    }
  }

  const mcpToolPreviewMatch = path.match(/^\/api\/mcp\/tools\/([\w-]+)\/preview$/);
  if (mcpToolPreviewMatch && request.method === "GET") {
    const preview = await previewMCPTool(env, ownerId, mcpToolPreviewMatch[1]);
    return preview ? json({ preview }) : json({ error: "MCP tool metadata not found." }, 404);
  }

  if (request.method === "GET" && path === "/api/ai-providers") {
    try { return json(await listAIProviderControlPlane(env, ownerId)); }
    catch { return json({ error: "AI Provider configuration is unavailable until migration 0020 is applied." }, 503); }
  }

  if (request.method === "POST" && path === "/api/ai-provider-connections") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid AI provider connection is required." }, 400);
    const providerKey = cleanText(body.provider_key, 40);
    const displayName = cleanText(body.display_name, 121);
    const accountLabel = cleanText(body.account_label, 161);
    const baseUrl = body.base_url === null || body.base_url === "" ? null : cleanText(body.base_url, 2049);
    const provider = getAIProviderDefinition(providerKey);
    if (!provider) return json({ error: "Choose a supported AI provider." }, 400);
    if (displayName.length < 1 || displayName.length > 120) return json({ error: "Connection name must contain 1–120 characters." }, 400);
    if (accountLabel.length > 160) return json({ error: "Account label must be 160 characters or fewer." }, 400);
    if (baseUrl) {
      let parsed: URL;
      try { parsed = new URL(baseUrl); } catch { return json({ error: "Custom provider URLs must be valid HTTPS URLs without embedded credentials." }, 400); }
      if (parsed.protocol !== "https:" || parsed.username || parsed.password || (provider.key === "cloudflare_workers_ai")) {
        return json({ error: "Custom provider URLs must be valid HTTPS URLs without embedded credentials." }, 400);
      }
    }
    const blocked = await authorizeCredentialChange("ai_provider.connection.create", "ai_provider_catalog", provider.key);
    if (blocked) return blocked;
    try {
      const connection = await createAIProviderConnection(env, ownerId, actorSubject, {
        providerKey: provider.key as AIProviderKey,
        displayName,
        accountLabel,
        baseUrl
      });
      return json({ connection }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        ai_provider_unsupported: "Choose a supported AI provider.",
        ai_provider_name_invalid: "Connection name must contain 1–120 characters.",
        ai_provider_account_invalid: "Account label must be 160 characters or fewer.",
        ai_provider_url_invalid: "Custom provider URLs must be valid HTTPS URLs without embedded credentials."
      };
      return json({ error: messages[code] ?? "The AI provider connection could not be created." }, 400);
    }
  }

  const aiProviderCredentialMatch = path.match(/^\/api\/ai-provider-connections\/([\w-]+)\/credential$/);
  if (aiProviderCredentialMatch && request.method === "PUT") {
    const body = await readSmallJson(request, 24_000);
    if (!body || typeof body.credential !== "string" || new TextEncoder().encode(body.credential).byteLength < 1 || new TextEncoder().encode(body.credential).byteLength > 16_384) return json({ error: "A valid provider credential is required." }, 400);
    const target = await env.DB.prepare("SELECT id FROM ai_provider_connections WHERE id = ? AND owner_id = ?")
      .bind(aiProviderCredentialMatch[1], ownerId).first<{ id: string }>();
    if (!target) return json({ error: "AI provider connection not found." }, 404);
    const blocked = await authorizeCredentialChange("ai_provider.credential.store", "ai_provider_connection", aiProviderCredentialMatch[1]);
    if (blocked) return blocked;
    try {
      await storeAIProviderCredential(env, ownerId, actorSubject, aiProviderCredentialMatch[1], body.credential);
      return json({ credential_stored: true, execution_enabled: false });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        ai_provider_connection_not_found: "AI provider connection not found.",
        ai_provider_credential_not_required: "Cloudflare Workers AI uses a Worker binding and does not accept an API key here.",
        ai_provider_credential_invalid: "Credential must contain 1–16,384 bytes."
      };
      return json({ error: messages[code] ?? "The encrypted AI provider credential could not be stored." }, 400);
    }
  }
  if (aiProviderCredentialMatch && request.method === "DELETE") {
    const target = await env.DB.prepare("SELECT id FROM ai_provider_connections WHERE id = ? AND owner_id = ?")
      .bind(aiProviderCredentialMatch[1], ownerId).first<{ id: string }>();
    if (!target) return json({ error: "AI provider connection not found." }, 404);
    const blocked = await authorizeCredentialChange("ai_provider.credential.revoke", "ai_provider_connection", aiProviderCredentialMatch[1]);
    if (blocked) return blocked;
    try {
      await revokeAIProviderCredential(env, ownerId, actorSubject, aiProviderCredentialMatch[1]);
      return json({ credential_revoked: true, execution_enabled: false });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      return json({ error: code === "ai_provider_connection_not_found" ? "AI provider connection not found." : "The AI provider credential could not be revoked." }, 404);
    }
  }


  const aiProviderVerifyMatch = path.match(/^\/api\/ai-provider-connections\/([\w-]+)\/verify$/);
  if (aiProviderVerifyMatch && request.method === "POST") {
    const connectionId = aiProviderVerifyMatch[1];
    const target = await env.DB.prepare("SELECT id FROM ai_provider_connections WHERE id = ? AND owner_id = ?")
      .bind(connectionId, ownerId).first<{ id: string }>();
    if (!target) return json({ error: "AI provider connection not found." }, 404);
    const blocked = await authorizeCredentialChange("ai_provider.connection.verify", "ai_provider_connection", connectionId);
    if (blocked) return blocked;
    try {
      const verification = await verifyAIProviderConnection(env, ownerId, actorSubject, connectionId);
      return json({ verification });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        ai_provider_connection_not_found: "AI provider connection not found.",
        ai_provider_verification_unsupported: "Cloudflare Workers AI verification requires its separately authorized Worker binding.",
        ai_provider_custom_endpoint_verification_unsupported: "Custom provider endpoints are not contacted by credential verification.",
        ai_provider_credential_invalid: "The stored provider credential is invalid."
      };
      return json({ error: messages[code] ?? "The provider credential could not be verified." }, 400);
    }
  }

  if (request.method === "POST" && path === "/api/ai-model-profiles") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid AI model profile is required." }, 400);
    const capabilities = Array.isArray(body.capabilities) ? body.capabilities.filter((value): value is string => typeof value === "string") : [];
    const connectionId = cleanText(body.connection_id, 128);
    const modelKey = cleanText(body.model_key, 121);
    const blocked = await authorizeCredentialChange("ai_provider.model_profile.create", "ai_model_profile", connectionId + ":" + modelKey);
    if (blocked) return blocked;
    try {
      const model = await createAIModelProfile(env, ownerId, actorSubject, {
        connectionId,
        modelKey,
        displayName: cleanText(body.display_name, 121),
        capabilities,
        contextWindow: body.context_window === null || body.context_window === "" ? null : Number(body.context_window)
      });
      return json({ model }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        ai_provider_connection_not_found: "AI provider connection not found.",
        ai_model_key_invalid: "Model key format is invalid.",
        ai_model_name_invalid: "Model name must contain 1–120 characters.",
        ai_model_capabilities_invalid: "Choose supported model capabilities.",
        ai_model_context_window_invalid: "Context window must be between 1 and 2,000,000 tokens."
      };
      return json({ error: messages[code] ?? "The AI model profile could not be created." }, 400);
    }
  }

  if (request.method === "POST" && path === "/api/ai-routing-profiles") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid AI routing profile is required." }, 400);
    const fallbackIds = Array.isArray(body.fallback_profile_ids)
      ? body.fallback_profile_ids.filter((value): value is string => typeof value === "string")
      : [];
    const routingName = cleanText(body.name, 121);
    const primaryModelProfileId = cleanText(body.primary_model_profile_id, 128);
    const blocked = await authorizeCredentialChange("ai_provider.routing_profile.create", "ai_routing_profile", routingName + ":" + primaryModelProfileId);
    if (blocked) return blocked;
    try {
      const profile = await createAIRoutingProfile(env, ownerId, actorSubject, {
        name: routingName,
        purpose: cleanText(body.purpose, 81),
        primaryModelProfileId,
        fallbackProfileIds: fallbackIds
      });
      return json({ profile }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        ai_route_name_invalid: "Routing profile name and purpose are required and bounded.",
        ai_route_fallback_invalid: "Choose up to five unique fallback profiles other than the primary.",
        ai_route_model_not_found: "All selected model profiles must belong to this account and be available."
      };
      return json({ error: messages[code] ?? "The AI routing profile could not be created." }, 400);
    }
  }

  const aiRoutingPreviewMatch = path.match(/^\/api\/ai-routing-profiles\/([\w-]+)\/preview$/);
  if (aiRoutingPreviewMatch && request.method === "GET") {
    const preview = await previewAIRoutingProfile(env, ownerId, aiRoutingPreviewMatch[1]);
    return preview ? json({ preview }) : json({ error: "AI routing profile not found." }, 404);
  }

  if (request.method === "GET" && path === "/api/automations/analytics") {
    const requestedDays = Number(new URL(request.url).searchParams.get("days") ?? 30);
    return json(await getAutomationPerformanceAnalytics(env, ownerId, requestedDays));
  }

  if (request.method === "GET" && path === "/api/automations") {
    return json({ workflows: await listAutomationWorkflows(env, ownerId) });
  }

  if (request.method === "POST" && path === "/api/automations") {
    const body = await readSmallJson(request, 60_000);
    if (!body) return json({ error: "A valid automation workflow is required." }, 400);
    const steps = Array.isArray(body.steps) ? body.steps.filter((step): step is AutomationStepInput =>
      Boolean(step) && typeof step === "object" && !Array.isArray(step)) : [];
    try {
      const workflow = await createAutomationWorkflow(env, ownerId, actorSubject, {
        name: cleanText(body.name, 121),
        description: cleanText(body.description, 2001),
        steps
      });
      try {
        await createAutomationNotifications(env, {
          ownerId, actorSubject, eventKey: "workflow:" + String(workflow.id) + ":created",
          eventType: "automation.workflow.created", targetType: "automation_workflow",
          targetId: String(workflow.id), title: "Automation workflow created",
          message: String(workflow.name ?? "A new automation workflow was created.")
        });
      } catch {
        // Workflow creation must remain committed if optional notification delivery fails.
      }
      return json({ workflow }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        automation_name_invalid: "Workflow name must contain 1–120 characters.",
        automation_description_invalid: "Workflow description must be 2,000 characters or fewer.",
        automation_steps_invalid: "A workflow must contain 1–25 steps.",
        automation_action_invalid: "One or more steps use an unsupported action type.",
        automation_step_payload_invalid: "A step payload or condition exceeds its size limit.",
        automation_timeout_invalid: "Step timeout must be 100–120,000 milliseconds.",
        automation_retry_invalid: "Step retry limit must be 0–3.",
        automation_task_title_invalid: "Task creation steps require a title of 1–120 characters.",
        automation_task_reference_invalid: "Task update or approval steps require a valid task reference.",
        automation_task_not_found: "A referenced task was not found in this account.",
        automation_assignment_reference_invalid: "Agent assignment steps require valid task and agent references.",
        automation_agent_not_available: "The referenced agent is not available in this account.",
        automation_plan_reference_invalid: "Orchestrator steps require a valid plan reference.",
        automation_plan_not_found: "The referenced Orchestrator plan was not found in this account."
      };
      return json({ error: messages[code] ?? "The automation workflow could not be created." }, 400);
    }
  }

  const automationEventsMatch = path.match(/^\/api\/automations\/([\w-]+)\/events$/);
  if (automationEventsMatch && request.method === "GET") {
    const workflow = await env.DB.prepare("SELECT id FROM automation_workflows WHERE id = ? AND owner_id = ?")
      .bind(automationEventsMatch[1], ownerId).first<{ id: string }>();
    if (!workflow) return json({ error: "Automation workflow not found." }, 404);
    return json({ events: await listAutomationEvents(env, ownerId, workflow.id) });
  }

  const automationRunsMatch = path.match(/^\/api\/automations\/([\w-]+)\/runs$/);
  if (automationRunsMatch && request.method === "GET") {
    const workflow = await env.DB.prepare("SELECT id FROM automation_workflows WHERE id = ? AND owner_id = ?")
      .bind(automationRunsMatch[1], ownerId).first<{ id: string }>();
    if (!workflow) return json({ error: "Automation workflow not found." }, 404);
    return json({ runs: await listAutomationRuns(env, ownerId, workflow.id) });
  }
  if (automationRunsMatch && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid dry-run planning request is required." }, 400);
    try {
      const run = await planAutomationRun(env, ownerId, actorSubject, automationRunsMatch[1], cleanText(body.idempotency_key, 129));
      try {
        await createAutomationNotifications(env, {
          ownerId, actorSubject, eventKey: "run:" + String(run.id) + ":planned",
          eventType: "automation.run.planned", targetType: "automation_run",
          targetId: String(run.id), title: "Automation dry-run planned",
          message: "A dry-run plan was recorded. No workflow steps were executed."
        });
      } catch {
        // Dry-run planning must remain committed if optional notification delivery fails.
      }
      return json({ run }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        automation_idempotency_invalid: "A valid idempotency key is required.",
        automation_idempotency_conflict: "This idempotency key was already used for another workflow.",
        automation_workflow_not_found: "Automation workflow not found.",
        automation_workflow_not_ready: "Only ready workflows can be planned.",
        automation_definition_invalid: "The saved workflow definition is invalid.",
        automation_steps_invalid: "The saved workflow must contain 1–25 valid steps.",
        automation_action_invalid: "The workflow contains an unsupported action.",
        automation_step_payload_invalid: "A step payload or condition exceeds its size limit.",
        automation_timeout_invalid: "Step timeout must be 100–120,000 milliseconds.",
        automation_retry_invalid: "Step retry limit must be 0–3.",
        automation_task_title_invalid: "Task creation steps require a title of 1–120 characters.",
        automation_task_reference_invalid: "Task update or approval steps require a valid task reference.",
        automation_task_not_found: "A referenced task was not found in this account.",
        automation_assignment_reference_invalid: "Agent assignment steps require valid task and agent references.",
        automation_agent_not_available: "The referenced agent is not available in this account.",
        automation_plan_reference_invalid: "Orchestrator steps require a valid plan reference.",
        automation_plan_not_found: "The referenced Orchestrator plan was not found in this account."
      };
      return json({ error: messages[code] ?? "The dry-run plan could not be created." }, 400);
    }
  }

  const automationVersionListMatch = path.match(/^\/api\/automations\/([\w-]+)\/versions$/);
  if (automationVersionListMatch && request.method === "GET") {
    const workflow = await env.DB.prepare("SELECT id FROM automation_workflows WHERE id = ? AND owner_id = ?")
      .bind(automationVersionListMatch[1], ownerId).first<{ id: string }>();
    if (!workflow) return json({ error: "Automation workflow not found." }, 404);
    return json({ versions: await listAutomationVersions(env, ownerId, workflow.id) });
  }

  const automationVersionsMatch = path.match(/^\/api\/automations\/([\w-]+)\/versions$/);
  if (automationVersionsMatch && request.method === "POST") {
    const body = await readSmallJson(request, 60_000);
    if (!body) return json({ error: "A valid workflow version is required." }, 400);
    const steps = Array.isArray(body.steps) ? body.steps.filter((step): step is AutomationStepInput =>
      Boolean(step) && typeof step === "object" && !Array.isArray(step)) : [];
    try {
      const version = await createAutomationVersion(env, ownerId, actorSubject, automationVersionsMatch[1], steps);
      return json({ version }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        automation_workflow_not_found: "Automation workflow not found.",
        automation_version_requires_paused_workflow: "Pause or keep the workflow in draft before creating a new version.",
        automation_version_conflict: "The workflow changed in another request. Refresh and try again.",
        automation_steps_invalid: "A workflow version must contain 1–25 steps.",
        automation_action_invalid: "One or more steps use an unsupported action type.",
        automation_step_payload_invalid: "A step payload or condition exceeds its size limit.",
        automation_timeout_invalid: "Step timeout must be 100–120,000 milliseconds.",
        automation_retry_invalid: "Step retry limit must be 0–3.",
        automation_task_title_invalid: "Task creation steps require a title of 1–120 characters.",
        automation_task_reference_invalid: "Task update or approval steps require a valid task reference.",
        automation_task_not_found: "A referenced task was not found in this account.",
        automation_assignment_reference_invalid: "Agent assignment steps require valid task and agent references.",
        automation_agent_not_available: "The referenced agent is not available in this account.",
        automation_plan_reference_invalid: "Orchestrator steps require a valid plan reference.",
        automation_plan_not_found: "The referenced Orchestrator plan was not found in this account."
      };
      return json({ error: messages[code] ?? "The workflow version could not be created." }, 400);
    }
  }

  const automationStatusMatch = path.match(/^\/api\/automations\/([\w-]+)$/);
  if (automationStatusMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid workflow status is required." }, 400);
    try {
      const workflow = await updateAutomationWorkflowStatus(env, ownerId, actorSubject, automationStatusMatch[1], cleanText(body.status, 20) as AutomationWorkflowStatus);
      if (workflow) {
        try {
          await createAutomationNotifications(env, {
            ownerId, actorSubject,
            eventKey: "workflow:" + String(workflow.id) + ":status:" + String(workflow.status) + ":" + String(workflow.updated_at ?? ""),
            eventType: "automation.workflow.status.changed", targetType: "automation_workflow",
            targetId: String(workflow.id), title: "Automation workflow status changed",
            message: String(workflow.name ?? workflow.id) + " · " + String(workflow.status)
          });
        } catch {
          // Workflow status changes must remain committed if optional notification delivery fails.
        }
      }
      return workflow ? json({ workflow }) : json({ error: "Automation workflow not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        automation_status_invalid: "Choose a valid workflow status.",
        automation_status_transition_invalid: "That workflow status transition is not allowed.",
        automation_status_conflict: "The workflow changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The workflow status could not be updated." }, code === "automation_status_conflict" ? 409 : 400);
    }
  }

  const automationDependencyAnalysisMatch = path.match(/^\/api\/automations\/([\w-]+)\/dependency-analysis$/);
  if (automationDependencyAnalysisMatch && request.method === "GET") {
    try { return json(await getAutomationDependencyAnalysis(env, ownerId, automationDependencyAnalysisMatch[1])); }
    catch (error) {
      if (error instanceof Error && error.message === "automation_workflow_not_found") return json({ error: "Automation workflow not found." }, 404);
      return json({ error: "Workflow dependencies could not be analyzed." }, 400);
    }
  }

  const automationScheduleConflictsMatch = path.match(/^\/api\/automations\/([\w-]+)\/schedule-conflicts$/);
  if (automationScheduleConflictsMatch && request.method === "GET") {
    try {
      return json(await getAutomationScheduleConflicts(env, ownerId, automationScheduleConflictsMatch[1]));
    } catch (error) {
      if (error instanceof Error && error.message === "automation_workflow_not_found") {
        return json({ error: "Automation workflow not found." }, 404);
      }
      return json({ error: "Schedule conflicts could not be analyzed." }, 500);
    }
  }

  const automationTriggersMatch = path.match(/^\/api\/automations\/([\w-]+)\/triggers$/);
  if (automationTriggersMatch && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid disabled trigger definition is required." }, 400);
    try {
      const trigger = await createAutomationTrigger(env, ownerId, actorSubject, automationTriggersMatch[1],
        cleanText(body.trigger_type, 20) as AutomationTriggerType,
        body.config && typeof body.config === "object" && !Array.isArray(body.config) ? body.config as Record<string, unknown> : {});
      try {
        await createAutomationNotifications(env, {
          ownerId, actorSubject, eventKey: "trigger:" + String(trigger.id) + ":created",
          eventType: "automation.trigger.created", targetType: "automation_trigger",
          targetId: String(trigger.id), title: "Automation trigger recorded",
          message: String(trigger.trigger_type ?? "manual") + " trigger recorded; execution remains disabled."
        });
      } catch {
        // Trigger creation must remain committed if optional notification delivery fails.
      }
      return json({ trigger }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        automation_trigger_invalid: "Choose manual, schedule, or event trigger type.",
        automation_trigger_config_invalid: "Trigger configuration must be 2,000 characters or fewer.",
        automation_workflow_not_found: "Automation workflow not found."
      };
      return json({ error: messages[code] ?? "The disabled trigger could not be recorded." }, 400);
    }
  }

  const automationRunStepsMatch = path.match(/^\/api\/automation-runs\/([\w-]+)\/steps$/);
  if (automationRunStepsMatch && request.method === "GET") {
    const run = await env.DB.prepare("SELECT id FROM automation_runs WHERE id = ? AND owner_id = ?")
      .bind(automationRunStepsMatch[1], ownerId).first<{ id: string }>();
    if (!run) return json({ error: "Automation run not found." }, 404);
    return json({ steps: await listAutomationRunSteps(env, ownerId, run.id) });
  }

  const automationRunCancelMatch = path.match(/^\/api\/automation-runs\/([\w-]+)\/cancel$/);
  if (automationRunCancelMatch && request.method === "POST") {
    try {
      const run = await cancelAutomationRun(env, ownerId, actorSubject, automationRunCancelMatch[1]);
      if (run && run.status === "cancelled") {
        try {
          await createAutomationNotifications(env, {
            ownerId, actorSubject, eventKey: "run:" + String(run.id) + ":cancelled",
            eventType: "automation.run.cancelled", targetType: "automation_run",
            targetId: String(run.id), title: "Automation dry-run cancelled",
            message: "The planned dry-run was cancelled. No workflow steps were executed."
          });
        } catch {
          // Run cancellation must remain committed if optional notification delivery fails.
        }
      }
      return run ? json({ run }) : json({ error: "Automation run not found." }, 404);
    } catch {
      return json({ error: "The automation run changed in another request. Refresh and try again." }, 409);
    }
  }

  if (request.method === "GET" && path === "/api/conversations") {
    return json({ conversations: await listConversations(env, ownerId) });
  }

  if (request.method === "POST" && path === "/api/conversations") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid conversation is required." }, 400);
    const agentIds = Array.isArray(body.agent_ids)
      ? body.agent_ids.filter((value): value is string => typeof value === "string")
      : [];
    try {
      const conversation = await createConversation(env, ownerId, actorSubject, {
        title: cleanText(body.title, 161),
        contextType: body.context_type === null || body.context_type === "" ? null : cleanText(body.context_type, 40) as ConversationContextType,
        contextId: body.context_id === null || body.context_id === "" ? null : cleanText(body.context_id, 128),
        agentIds
      });
      return json({ conversation }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        conversation_title_invalid: "Conversation title must contain 1–160 characters.",
        conversation_context_invalid: "Choose a valid context type and matching record.",
        conversation_context_not_found: "The selected context record was not found in this account.",
        conversation_agents_invalid: "Choose no more than 20 unique agent participants.",
        conversation_agent_not_found: "One or more agent profiles were not found in this account.",
        conversation_create_failed: "The conversation could not be created."
      };
      return json({ error: messages[code] ?? "The conversation could not be created." }, 400);
    }
  }

  const conversationMessagesMatch = path.match(/^\/api\/conversations\/([\w-]+)\/messages$/);
  if (conversationMessagesMatch && request.method === "GET") {
    const conversation = await env.DB.prepare("SELECT id FROM conversations WHERE id = ? AND owner_id = ?")
      .bind(conversationMessagesMatch[1], ownerId).first<{ id: string }>();
    if (!conversation) return json({ error: "Conversation not found." }, 404);
    return json({ messages: await listConversationMessages(env, ownerId, conversation.id) });
  }
  if (conversationMessagesMatch && request.method === "POST") {
    const body = await readSmallJson(request, 12_000);
    if (!body) return json({ error: "A valid message is required." }, 400);
    try {
      const message = await sendConversationMessage(env, ownerId, actorSubject, conversationMessagesMatch[1],
        cleanText(body.body, 8001), body.reply_to_id === null || body.reply_to_id === "" ? null : cleanText(body.reply_to_id, 128));
      return json({ message }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        message_body_invalid: "Message must contain 1–8,000 characters.",
        conversation_not_found: "Conversation not found.",
        conversation_archived: "Archived conversations cannot receive new messages.",
        conversation_participant_required: "You must be an active conversation participant.",
        message_reply_target_not_found: "The reply target was not found in this conversation."
      };
      return json({ error: messages[code] ?? "The message could not be sent." }, 400);
    }
  }

  const conversationReadMatch = path.match(/^\/api\/conversations\/([\w-]+)\/read$/);
  if (conversationReadMatch && request.method === "POST") {
    const updated = await markConversationRead(env, ownerId, actorSubject, conversationReadMatch[1]);
    return updated ? json({ marked_read: true }) : json({ error: "Conversation not found." }, 404);
  }

  const conversationEventsMatch = path.match(/^\/api\/conversations\/([\w-]+)\/events$/);
  if (conversationEventsMatch && request.method === "GET") {
    const conversation = await env.DB.prepare("SELECT id FROM conversations WHERE id = ? AND owner_id = ?")
      .bind(conversationEventsMatch[1], ownerId).first<{ id: string }>();
    if (!conversation) return json({ error: "Conversation not found." }, 404);
    return json({ events: await listConversationEvents(env, ownerId, conversation.id) });
  }

  const conversationMatch = path.match(/^\/api\/conversations\/([\w-]+)$/);
  if (conversationMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid conversation status is required." }, 400);
    try {
      const conversation = await updateConversationStatus(env, ownerId, actorSubject, conversationMatch[1], cleanText(body.status, 20) as ConversationStatus);
      return conversation ? json({ conversation }) : json({ error: "Conversation not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        conversation_status_invalid: "Choose a valid conversation status.",
        conversation_status_conflict: "The conversation changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The conversation could not be updated." }, 400);
    }
  }

  if (request.method === "GET" && path === "/api/ai-offices") {
    return json({ offices: await listAIOffices(env, ownerId), handoffs: await listAIOfficeHandoffs(env, ownerId) });
  }

  if (request.method === "POST" && path === "/api/ai-offices") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid AI Office definition is required." }, 400);
    try {
      const office = await createAIOffice(env, ownerId, actorSubject, {
        name: cleanText(body.name, 101), slug: cleanText(body.slug, 81),
        description: cleanText(body.description, 2001),
        responsibilities: cleanText(body.responsibilities, 4001)
      });
      return json({ office }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        ai_office_name_invalid: "Office name must contain 1–100 characters.",
        ai_office_slug_invalid: "Office name must produce a valid unique slug.",
        ai_office_description_invalid: "Office description or responsibilities exceed their limits.",
        ai_office_slug_conflict: "An office with this name or slug already exists.",
        ai_office_create_failed: "The AI Office could not be created."
      };
      return json({ error: messages[code] ?? "The AI Office could not be created." }, 400);
    }
  }

  const officeMembersMatch = path.match(/^\/api\/ai-offices\/([\w-]+)\/members$/);
  if (officeMembersMatch && request.method === "GET") {
    return json({ members: await listAIOfficeMembers(env, ownerId, officeMembersMatch[1]) });
  }
  if (officeMembersMatch && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid office membership is required." }, 400);
    try {
      const membership = await addAIOfficeMember(env, ownerId, actorSubject, officeMembersMatch[1],
        cleanText(body.agent_id, 128), (cleanText(body.membership_role, 20) || "member") as AIOfficeRole);
      return json({ membership }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        ai_office_role_invalid: "Choose a valid office role.",
        ai_office_member_target_not_found: "The office or agent profile was not found in this account.",
        ai_office_not_active: "Only active offices can receive members.",
        ai_office_member_exists: "This agent already has an active or pending membership."
      };
      return json({ error: messages[code] ?? "The office membership could not be added." }, 400);
    }
  }

  const officeResourcesMatch = path.match(/^\/api\/ai-offices\/([\w-]+)\/resources$/);
  if (officeResourcesMatch && request.method === "GET") {
    return json({ resources: await listAIOfficeResources(env, ownerId, officeResourcesMatch[1]) });
  }
  if (officeResourcesMatch && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid canonical resource reference is required." }, 400);
    try {
      const resource = await linkAIOfficeResource(env, ownerId, actorSubject, officeResourcesMatch[1],
        cleanText(body.resource_type, 40) as AIOfficeResourceType, cleanText(body.resource_id, 128));
      return json({ resource }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        ai_office_resource_type_invalid: "Choose a supported canonical resource type.",
        ai_office_not_found: "The AI Office was not found.",
        ai_office_not_active: "Only active offices can receive resources.",
        ai_office_resource_not_found: "The canonical resource was not found in this account.",
        ai_office_resource_already_linked: "This resource is already linked to the office."
      };
      return json({ error: messages[code] ?? "The resource could not be linked." }, 400);
    }
  }

  const officeEventsMatch = path.match(/^\/api\/ai-offices\/([\w-]+)\/events$/);
  if (officeEventsMatch && request.method === "GET") {
    return json({ events: await listAIOfficeEvents(env, ownerId, officeEventsMatch[1]) });
  }

  const officeStatusMatch = path.match(/^\/api\/ai-offices\/([\w-]+)$/);
  if (officeStatusMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid office status is required." }, 400);
    try {
      const office = await updateAIOfficeStatus(env, ownerId, actorSubject, officeStatusMatch[1], cleanText(body.status, 20) as AIOfficeStatus);
      return office ? json({ office }) : json({ error: "AI Office not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        ai_office_status_invalid: "Choose a valid office status.",
        ai_office_status_transition_invalid: "That office status transition is not allowed."
      };
      return json({ error: messages[code] ?? "The office status could not be updated." }, 400);
    }
  }

  if (request.method === "GET" && path === "/api/ai-office-handoffs") {
    const officeId = cleanText(url.searchParams.get("office_id"), 128) || undefined;
    return json({ handoffs: await listAIOfficeHandoffs(env, ownerId, officeId) });
  }
  if (request.method === "POST" && path === "/api/ai-office-handoffs") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid office handoff is required." }, 400);
    try {
      const handoff = await createAIOfficeHandoff(env, ownerId, actorSubject,
        cleanText(body.source_office_id, 128), cleanText(body.target_office_id, 128),
        cleanText(body.task_id, 128), cleanText(body.notes, 2001));
      return json({ handoff }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        ai_office_handoff_same_office: "Choose two different offices.",
        ai_office_handoff_notes_invalid: "Handoff notes must be 2,000 characters or fewer.",
        ai_office_handoff_target_not_found: "Both offices and the task must belong to this account.",
        ai_office_not_active: "Both offices must be active to coordinate a handoff.",
        ai_office_handoff_task_terminal: "Completed or cancelled tasks cannot be handed off."
      };
      return json({ error: messages[code] ?? "The office handoff could not be created." }, 400);
    }
  }

  const officeMembershipMatch = path.match(/^\/api\/ai-office-memberships\/([\w-]+)$/);
  if (officeMembershipMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid membership status is required." }, 400);
    try {
      const membership = await updateAIOfficeMemberStatus(env, ownerId, actorSubject, officeMembershipMatch[1], cleanText(body.status, 20) as AIOfficeMembershipStatus);
      return membership ? json({ membership }) : json({ error: "Office membership not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        ai_office_membership_status_invalid: "Choose a valid membership status.",
        ai_office_membership_transition_invalid: "That membership transition is not allowed."
      };
      return json({ error: messages[code] ?? "The office membership could not be updated." }, 400);
    }
  }

  const officeHandoffMatch = path.match(/^\/api\/ai-office-handoffs\/([\w-]+)$/);
  if (officeHandoffMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid handoff status is required." }, 400);
    try {
      const handoff = await updateAIOfficeHandoffStatus(env, ownerId, actorSubject, officeHandoffMatch[1], cleanText(body.status, 20) as AIOfficeHandoffStatus);
      return handoff ? json({ handoff }) : json({ error: "Office handoff not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        ai_office_handoff_status_invalid: "Choose a valid handoff status.",
        ai_office_handoff_transition_invalid: "That handoff transition is not allowed."
      };
      return json({ error: messages[code] ?? "The office handoff could not be updated." }, 400);
    }
  }

  if (request.method === "GET" && path === "/api/central-agent/overview") {
    try {
      return json({
        profile: await getCentralAgentProfile(env, ownerId),
        overview: await getCentralAgentContext(env, ownerId),
        intakes: await listCentralAgentIntakes(env, ownerId)
      });
    } catch {
      return json({ error: "Central Agent context is unavailable until migration 0016 is applied." }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/central-agent/intakes") {
    const body = await readSmallJson(request, 12000);
    if (!body) return json({ error: "A valid task intake is required." }, 400);
    try {
      const intake = await submitCentralAgentIntake(env, ownerId, actorSubject, {
        title: cleanText(body.title, 121),
        requestText: cleanText(body.request_text, 4001),
        priority: (cleanText(body.priority, 20) || "normal") as "low" | "normal" | "high" | "urgent",
        idempotencyKey: cleanText(body.idempotency_key, 129)
      });
      return json({ intake }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        central_agent_title_invalid: "Task title must contain 1–120 characters.",
        central_agent_request_invalid: "Describe the request in 1–4,000 characters.",
        central_agent_idempotency_invalid: "A valid idempotency key is required.",
        central_agent_priority_invalid: "Choose a valid task priority.",
        central_agent_idempotency_conflict: "This idempotency key was already used for a different task request. Submit the request again with a new key."
      };
      return json({ error: messages[code] ?? "Central Agent could not accept this task intake." }, code === "central_agent_idempotency_conflict" ? 409 : 400);
    }
  }

  if (request.method === "GET" && path === "/api/orchestration-plans") {
    return json({ plans: await listOrchestrationPlans(env, ownerId) });
  }

  if (request.method === "POST" && path === "/api/orchestration-plans") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid orchestration plan is required." }, 400);
    const taskIds = Array.isArray(body.task_ids)
      ? body.task_ids.filter((value): value is string => typeof value === "string")
      : [];
    try {
      const plan = await createOrchestrationPlan(env, ownerId, actorSubject,
        cleanText(body.title, 121), cleanText(body.description, 2001), taskIds);
      return json({ plan }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        orchestration_title_invalid: "Plan title must contain 1–120 characters.",
        orchestration_description_invalid: "Plan description must be 2,000 characters or fewer.",
        orchestration_tasks_invalid: "Select 1–50 unique tasks.",
        orchestration_task_not_found: "One or more tasks were not found in this account."
      };
      return json({ error: messages[code] ?? "The orchestration plan could not be created." }, code === "orchestration_task_not_found" ? 404 : 400);
    }
  }

  const orchestrationSimulationMatch = path.match(/^\/api\/orchestration-plans\/([\w-]+)\/simulation$/);
  if (orchestrationSimulationMatch && request.method === "GET") {
    const simulation = await simulateOrchestrationPlan(env, ownerId, orchestrationSimulationMatch[1]);
    return simulation ? json({ simulation }) : json({ error: "Orchestration plan not found." }, 404);
  }

  const orchestrationEventsMatch = path.match(/^\/api\/orchestration-plans\/([\w-]+)\/events$/);
  if (orchestrationEventsMatch && request.method === "GET") {
    const plan = await env.DB.prepare("SELECT id FROM orchestration_plans WHERE id = ? AND owner_id = ?")
      .bind(orchestrationEventsMatch[1], ownerId).first<{ id: string }>();
    if (!plan) return json({ error: "Orchestration plan not found." }, 404);
    return json({ events: await listOrchestrationEvents(env, ownerId, plan.id) });
  }

  const orchestrationPlanMatch = path.match(/^\/api\/orchestration-plans\/([\w-]+)$/);
  if (orchestrationPlanMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid plan status is required." }, 400);
    try {
      const plan = await updateOrchestrationPlanStatus(env, ownerId, actorSubject,
        orchestrationPlanMatch[1], cleanText(body.status, 20) as OrchestrationStatus);
      return plan ? json({ plan }) : json({ error: "Orchestration plan not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        orchestration_status_invalid: "Choose a valid plan status.",
        orchestration_transition_invalid: "That plan status transition is not allowed.",
        orchestration_plan_empty: "A plan needs at least one task.",
        orchestration_task_cancelled: "A plan cannot be readied while one of its tasks is cancelled.",
        orchestration_dependency_order_invalid: "Order dependent tasks after the tasks they depend on.",
        orchestration_external_dependency_unresolved: "Complete dependencies outside this plan before marking it ready.",
        orchestration_tasks_incomplete: "Complete every task in the plan before marking it completed.",
        orchestration_status_conflict: "The plan changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The orchestration plan could not be updated." }, code === "orchestration_status_conflict" ? 409 : 400);
    }
  }

  if (request.method === "GET" && path === "/api/agents") {
    return json({ agents: await listAgents(env, ownerId) });
  }

  if (request.method === "POST" && path === "/api/agents") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid agent profile is required." }, 400);
    const rawCapabilities = Array.isArray(body.capabilities)
      ? body.capabilities.filter((value): value is string => typeof value === "string")
      : typeof body.capabilities === "string" ? body.capabilities.split(",") : [];
    try {
      const agent = await createAgent(env, ownerId, actorSubject, {
        displayName: cleanText(body.display_name, 101),
        role: cleanText(body.role, 81),
        description: cleanText(body.description, 2001),
        agentType: (cleanText(body.agent_type, 20) || "ai") as AgentType,
        providerKey: body.provider_key === null || body.provider_key === "" ? null : cleanText(body.provider_key, 40),
        modelKey: body.model_key === null || body.model_key === "" ? null : cleanText(body.model_key, 100),
        capabilities: rawCapabilities.map((value) => value.trim()).filter(Boolean),
        operatingMode: (cleanText(body.operating_mode, 30) || "manual_only") as AgentOperatingMode
      });
      return json({ agent }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        agent_name_invalid: "Agent name must contain 1–100 characters.",
        agent_role_invalid: "Agent role must contain 1–80 characters.",
        agent_description_invalid: "Agent description must be 2,000 characters or fewer.",
        agent_type_invalid: "Choose a valid agent type.",
        agent_mode_invalid: "Choose a valid operating mode.",
        agent_provider_invalid: "The provider key is invalid.",
        agent_model_invalid: "The model key is invalid."
      };
      return json({ error: messages[code] ?? "The agent profile could not be created." }, 400);
    }
  }

  if (request.method === "GET" && path === "/api/agent-performance") {
    return json({ agents: await getAgentPerformanceOverview(env, ownerId), scope: "assignment_outcomes_only" });
  }

  if (request.method === "GET" && path === "/api/agent-assignments") {
    const taskId = cleanText(url.searchParams.get("task_id"), 128) || undefined;
    return json({ assignments: await listAgentAssignments(env, ownerId, taskId) });
  }

  if (request.method === "GET" && path === "/api/agent-events") {
    const requestedLimit = Number(url.searchParams.get("limit") ?? 50);
    const requestedOffset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number.isSafeInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 50;
    const offset = Number.isSafeInteger(requestedOffset) ? Math.min(Math.max(requestedOffset, 0), 1_000_000) : 0;
    const [events, total] = await Promise.all([
      listAgentEvents(env, ownerId, limit, offset),
      env.DB.prepare("SELECT COUNT(*) AS total FROM agent_events WHERE owner_id = ?")
        .bind(ownerId).first<{ total: number }>()
    ]);
    const totalCount = Number(total?.total ?? 0);
    return json({ events, page: { limit, offset, total: totalCount, has_more: offset + events.length < totalCount } });
  }

  const agentMatch = path.match(/^\/api\/agents\/([\w-]+)$/);
  if (agentMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    const status = cleanText(body?.status, 20) as AgentStatus;
    try {
      const agent = await updateAgentStatus(env, ownerId, actorSubject, agentMatch[1], status);
      return agent ? json({ agent }) : json({ error: "Agent not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        agent_status_invalid: "Choose a valid agent status.",
        agent_status_transition_invalid: "That agent status transition is not allowed.",
        agent_status_conflict: "This agent profile changed in another request. Refresh and retry your update."
      };
      return json({ error: messages[code] ?? "The agent profile could not be updated." }, code === "agent_status_conflict" ? 409 : 400);
    }
  }

  const taskAssignmentMatch = path.match(/^\/api\/tasks\/([\w-]+)\/assignment$/);
  if (taskAssignmentMatch && request.method === "POST") {
    const body = await readSmallJson(request);
    const agentId = cleanText(body?.agent_id, 128);
    const notes = cleanText(body?.notes, 1001);
    if (!agentId) return json({ error: "Choose an available agent." }, 400);
    try {
      const assignment = await assignAgentToTask(env, ownerId, actorSubject, taskAssignmentMatch[1], agentId, notes);
      return json({ assignment }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        agent_assignment_target_not_found: "The task or agent was not found in this account.",
        agent_not_available: "Only an available agent can receive a proposed assignment.",
        task_already_assigned: "This task already has an open agent assignment.",
        agent_assignment_task_terminal: "Completed or cancelled tasks cannot receive new agent assignments.",
        agent_assignment_task_blocked: "Blocked tasks must be unblocked before they can receive an agent assignment."
      };
      return json({ error: messages[code] ?? "The task assignment could not be created." }, code === "task_already_assigned" || code === "agent_assignment_task_blocked" ? 409 : 400);
    }
  }

  const assignmentMatch = path.match(/^\/api\/agent-assignments\/([\w-]+)$/);
  if (assignmentMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    const status = cleanText(body?.status, 20) as AssignmentStatus;
    try {
      const assignment = await updateAgentAssignment(env, ownerId, actorSubject, assignmentMatch[1], status);
      return assignment ? json({ assignment }) : json({ error: "Assignment not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        agent_assignment_status_invalid: "Choose a valid assignment status.",
        agent_assignment_transition_invalid: "That assignment status transition is not allowed.",
        agent_assignment_conflict: "This assignment changed in another request. Refresh and retry your update."
      };
      return json({ error: messages[code] ?? "The assignment could not be updated." }, code === "agent_assignment_conflict" ? 409 : 400);
    }
  }

  if (request.method === "GET" && path === "/api/agent-governance") {
    return json({ governance: await getAgentGovernanceOverview(env, ownerId) });
  }

  const agentVersionMatch = path.match(/^\/api\/agents\/([\w-]+)\/versions$/);
  if (agentVersionMatch && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid agent version snapshot is required." }, 400);
    const rawCapabilities = Array.isArray(body.capabilities)
      ? body.capabilities.filter((value): value is string => typeof value === "string")
      : typeof body.capabilities === "string" ? body.capabilities.split(",") : undefined;
    try {
      const version = await createAgentVersion(env, ownerId, actorSubject, agentVersionMatch[1], {
        ...(body.display_name === undefined ? {} : { displayName: cleanText(body.display_name, 101) }),
        ...(body.role === undefined ? {} : { role: cleanText(body.role, 81) }),
        ...(body.description === undefined ? {} : { description: cleanText(body.description, 2001) }),
        ...(rawCapabilities === undefined ? {} : { capabilities: rawCapabilities.map((value) => value.trim()).filter(Boolean) }),
        changeNote: cleanText(body.change_note, 501)
      });
      return json({ version }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        agent_not_found: "Agent not found.",
        agent_archived: "Archived agent profiles cannot be versioned.",
        agent_name_invalid: "Agent name must contain 1–100 characters.",
        agent_role_invalid: "Agent role must contain 1–80 characters.",
        agent_description_invalid: "Agent description must be 2,000 characters or fewer.",
        agent_version_note_invalid: "A change note of 1–500 characters is required.",
        agent_capability_invalid: "Each capability must be 80 characters or fewer.",
        agent_version_conflict: "This profile changed concurrently. Refresh and create the version again."
      };
      return json({ error: messages[code] ?? "Agent version could not be created." }, code === "agent_version_conflict" ? 409 : 400);
    }
  }

  const agentVersionRestoreMatch = path.match(/^\/api\/agent-versions\/([\w-]+)\/restore$/);
  if (agentVersionRestoreMatch && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid agent version restore request is required." }, 400);
    try {
      const version = await restoreAgentVersion(
        env, ownerId, actorSubject,
        cleanText(body.agent_id, 80),
        agentVersionRestoreMatch[1],
        cleanText(body.change_note, 401)
      );
      return json({ version, restored_as_new_version: true }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        agent_not_found: "Agent not found.",
        agent_version_not_found: "The selected version does not belong to this agent or workspace.",
        agent_version_snapshot_invalid: "The selected version snapshot is invalid and cannot be restored.",
        agent_version_note_invalid: "A restore note of 1–400 characters is required.",
        agent_archived: "Archived agent profiles cannot be restored.",
        agent_version_conflict: "This profile changed concurrently. Refresh and try again."
      };
      const status = code === "agent_not_found" || code === "agent_version_not_found" ? 404 :
        code === "agent_version_conflict" ? 409 : 400;
      return json({ error: messages[code] ?? "Agent version could not be restored." }, status);
    }
  }

  const agentPermissionRequestMatch = path.match(/^\/api\/agents\/([\w-]+)\/permissions$/);
  if (agentPermissionRequestMatch && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid permission request is required." }, 400);
    try {
      const permission = await requestAgentPermission(env, ownerId, actorSubject, agentPermissionRequestMatch[1],
        cleanText(body.permission_key, 40) as AgentPermissionKey, cleanText(body.justification, 501));
      return json({ permission, effective: false }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        agent_not_found: "Agent not found.",
        agent_permission_invalid: "Choose a supported permission.",
        agent_permission_justification_invalid: "A justification of 1–500 characters is required."
      };
      return json({ error: messages[code] ?? "Permission request could not be recorded." }, 400);
    }
  }

  const agentPermissionMatch = path.match(/^\/api\/agent-permissions\/([\w-]+)$/);
  if (agentPermissionMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    try {
      const permission = await reviewAgentPermission(env, ownerId, actorSubject, agentPermissionMatch[1],
        cleanText(body?.status, 20) as AgentPermissionStatus);
      return permission ? json({ permission, effective: false }) : json({ error: "Permission request not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        agent_permission_status_invalid: "Choose approved, revoked, or blocked.",
        agent_permission_execution_disabled: "Provider writes, MCP calls, and paid AI permissions cannot be approved while execution is disabled.",
        agent_permission_terminal: "A revoked or blocked permission request is terminal.",
        agent_permission_conflict: "This permission changed concurrently. Refresh and retry."
      };
      return json({ error: messages[code] ?? "Permission review failed." }, code === "agent_permission_conflict" ? 409 : 400);
    }
  }

  const agentTrustMatch = path.match(/^\/api\/agents\/([\w-]+)\/trust-assessments$/);
  if (agentTrustMatch && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body || ["identity_verified","profile_reviewed","capabilities_reviewed","permissions_reviewed","history_reviewed"].some((key) => typeof body[key] !== "boolean")) {
      return json({ error: "Complete all five trust review checks with explicit true or false values." }, 400);
    }
    try {
      const assessment = await createAgentTrustAssessment(env, ownerId, actorSubject, agentTrustMatch[1], {
        identityVerified: body.identity_verified as boolean,
        profileReviewed: body.profile_reviewed as boolean,
        capabilitiesReviewed: body.capabilities_reviewed as boolean,
        permissionsReviewed: body.permissions_reviewed as boolean,
        historyReviewed: body.history_reviewed as boolean,
        riskLevel: cleanText(body.risk_level, 10) as "low" | "medium" | "high",
        rationale: cleanText(body.rationale, 1001)
      });
      return json({ assessment }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        agent_not_found: "Agent not found.",
        agent_trust_risk_invalid: "Choose low, medium, or high risk.",
        agent_trust_rationale_invalid: "A rationale of 1–1,000 characters is required."
      };
      return json({ error: messages[code] ?? "Trust assessment could not be recorded." }, 400);
    }
  }

  const agentRecoveryMatch = path.match(/^\/api\/agents\/([\w-]+)\/recovery-cases$/);
  if (agentRecoveryMatch && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid recovery case is required." }, 400);
    try {
      const recoveryCase = await createAgentRecoveryCase(env, ownerId, actorSubject, agentRecoveryMatch[1], {
        assignmentId: body.assignment_id ? cleanText(body.assignment_id, 128) : null,
        failureCategory: cleanText(body.failure_category, 30),
        summary: cleanText(body.summary, 2001)
      });
      return json({ recoveryCase, automatic_retry: false }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        agent_not_found: "Agent not found.",
        agent_recovery_category_invalid: "Choose a supported failure category.",
        agent_recovery_summary_invalid: "A failure summary of 1–2,000 characters is required.",
        agent_recovery_assignment_not_found: "The linked assignment was not found for this agent."
      };
      return json({ error: messages[code] ?? "Recovery case could not be created." }, 400);
    }
  }

  const agentRecoveryCaseMatch = path.match(/^\/api\/agent-recovery-cases\/([\w-]+)$/);
  if (agentRecoveryCaseMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    try {
      const recoveryCase = await updateAgentRecoveryCase(env, ownerId, actorSubject, agentRecoveryCaseMatch[1], {
        status: cleanText(body?.status, 20) as AgentRecoveryStatus,
        resolutionNote: cleanText(body?.resolution_note, 1001)
      });
      return recoveryCase ? json({ recoveryCase, automatic_retry: false }) : json({ error: "Recovery case not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        agent_recovery_status_invalid: "Choose a supported recovery status.",
        agent_recovery_transition_invalid: "That recovery status transition is not allowed.",
        agent_recovery_resolution_invalid: "Resolution notes must be 1,000 characters or fewer.",
        agent_recovery_conflict: "This recovery case changed concurrently. Refresh and retry."
      };
      return json({ error: messages[code] ?? "Recovery case could not be updated." }, code === "agent_recovery_conflict" ? 409 : 400);
    }
  }

  if (request.method === "GET" && path === "/api/knowledge/freshness") {
    return json({ freshness: await getKnowledgeFreshnessReport(env, ownerId) });
  }

  if (request.method === "GET" && path === "/api/knowledge/index/status") {
    try {
      return json({ index: await getKnowledgeSearchIndexStatus(env, ownerId) });
    } catch {
      return json({ error: "The Knowledge search index is not available yet." }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/knowledge/index/backfill") {
    const body = await readSmallJson(request) ?? {};
    const cursor = cleanText(body.cursor, 128);
    const limit = Number(body.limit ?? 10);
    try {
      const result = await backfillKnowledgeSearchIndex(env, ownerId, cursor, limit);
      const index = await getKnowledgeSearchIndexStatus(env, ownerId);
      return json({ ...result, index });
    } catch {
      return json({ error: "The Knowledge search index backfill could not be completed." }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/knowledge/index/verify") {
    const body = await readSmallJson(request) ?? {};
    const cursor = cleanText(body.cursor, 128);
    const limit = Number(body.limit ?? 10);
    try {
      const result = await verifyKnowledgeSearchIndex(env, ownerId, cursor, limit);
      const index = await getKnowledgeSearchIndexStatus(env, ownerId);
      return json({ ...result, index });
    } catch {
      return json({ error: "The Knowledge search index verification could not be completed." }, 503);
    }
  }

  if (request.method === "GET" && path === "/api/knowledge/history-analysis") {
    const requestedDays = Number(new URL(request.url).searchParams.get("days") ?? 30);
    return json({ analysis: await getKnowledgeHistoryAnalysis(env, ownerId, requestedDays) });
  }

  if (request.method === "GET" && path === "/api/knowledge/graph") {
    return json({ graph: await getKnowledgeRelationshipGraph(env, ownerId) });
  }

  if (request.method === "POST" && path === "/api/knowledge/relationships") {
    const body = await readSmallJson(request, 4096);
    if (!body) return json({ error: "A valid Knowledge relationship is required." }, 400);
    try {
      const relationship = await createKnowledgeRelationship(env, ownerId, actorSubject, {
        sourceDocumentId: cleanText(body.source_document_id, 128),
        targetDocumentId: cleanText(body.target_document_id, 128),
        relationshipType: cleanText(body.relationship_type, 32) as KnowledgeRelationshipType,
        description: cleanText(body.description, 501)
      });
      return json({ relationship }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        knowledge_relationship_type_invalid: "Choose a supported relationship type.",
        knowledge_relationship_documents_invalid: "Choose two different Knowledge documents.",
        knowledge_relationship_description_invalid: "Relationship description must be 500 characters or fewer.",
        knowledge_document_not_found: "Both documents must exist in your workspace."
      };
      const status = code === "knowledge_document_not_found" ? 404 : 400;
      return json({ error: messages[code] ?? "The Knowledge relationship could not be created." }, status);
    }
  }

  // Knowledge Gap Detection (capability #93): owner-scoped gap register with
  // lifecycle and append-only history. Registered before the generic
  // /api/knowledge/:id document matchers so "gaps" is never read as a
  // document id. Mutations are operator-and-above per the shared workspace
  // route policy.
  if (path === "/api/knowledge/gaps" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as KnowledgeGapStatus | null;
    const priorityParam = url.searchParams.get("priority") as KnowledgeGapPriority | null;
    try {
      return json(await listKnowledgeGaps(env, ownerId, { status: statusParam, priority: priorityParam, limit: Number(url.searchParams.get("limit") ?? 50) }));
    } catch {
      return json({ error: "The knowledge gap register could not be loaded." }, 500);
    }
  }
  if (path === "/api/knowledge/gaps" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid knowledge gap is required." }, 400);
    try {
      const gap = await createKnowledgeGap(env, ownerId, actorSubject, {
        topic: cleanText(body.topic, 161),
        description: cleanText(body.description, 2001),
        priority: (cleanText(body.priority, 10) || "medium") as KnowledgeGapPriority,
        sourceHint: cleanText(body.source_hint, 241)
      });
      return json({ gap }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        knowledge_gap_topic_invalid: "A gap topic of 1–160 characters is required.",
        knowledge_gap_description_invalid: "The gap description must be 2,000 characters or fewer.",
        knowledge_gap_source_invalid: "The source hint must be 240 characters or fewer.",
        knowledge_gap_priority_invalid: "Choose a supported priority."
      };
      return json({ error: messages[code] ?? "The knowledge gap could not be recorded." }, 400);
    }
  }
  const knowledgeGapEventsMatch = path.match(/^\/api\/knowledge\/gaps\/([\w-]+)\/events$/);
  if (knowledgeGapEventsMatch && request.method === "GET") {
    const events = await listKnowledgeGapEvents(env, ownerId, knowledgeGapEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const knowledgeGapMatch = path.match(/^\/api\/knowledge\/gaps\/([\w-]+)$/);
  if (knowledgeGapMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const gap = await updateKnowledgeGapStatus(env, ownerId, actorSubject, knowledgeGapMatch[1]!, {
        status: cleanText(body.status, 14) as KnowledgeGapStatus,
        resolutionNotes: cleanText(body.resolution_notes, 2001)
      });
      if (!gap) return json({ error: "Knowledge gap not found." }, 404);
      return json({ gap });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        knowledge_gap_status_invalid: "Choose a supported gap status.",
        knowledge_gap_resolution_invalid: "The resolution notes must be 2,000 characters or fewer.",
        knowledge_gap_update_conflict: "The knowledge gap changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The knowledge gap could not be updated." }, code === "knowledge_gap_update_conflict" ? 409 : 400);
    }
  }

  const knowledgeRelationshipMatch = path.match(/^\/api\/knowledge\/relationships\/([\w-]+)$/);
  if (knowledgeRelationshipMatch && request.method === "DELETE") {
    const removed = await deleteKnowledgeRelationship(env, ownerId, actorSubject, knowledgeRelationshipMatch[1]);
    return removed ? json({ deleted: true }) : json({ error: "Knowledge relationship not found." }, 404);
  }

  if (request.method === "GET" && path === "/api/knowledge") {
    try {
      const query = cleanText(url.searchParams.get("q"), 121);
      const status = (cleanText(url.searchParams.get("status"), 20) || null) as KnowledgeStatus | null;
      const documents = await listKnowledgeDocuments(env, ownerId, query, status, Number(url.searchParams.get("limit") ?? 100));
      return json({ documents });
    } catch {
      return json({ error: "The Knowledge search filters are invalid." }, 400);
    }
  }

  if (request.method === "POST" && path === "/api/knowledge") {
    const body = await readSmallJson(request, 60_000);
    if (!body) return json({ error: "A valid Knowledge document is required." }, 400);
    const tags = Array.isArray(body.tags) ? body.tags.filter((value): value is string => typeof value === "string") : [];
    try {
      const document = await createKnowledgeDocument(env, ownerId, actorSubject, {
        title: cleanText(body.title, 161),
        description: cleanText(body.description, 2001),
        content: typeof body.content === "string" ? body.content.slice(0, 50001) : "",
        sourceType: (cleanText(body.source_type, 20) || "note") as KnowledgeSourceType,
        sourceUrl: body.source_url === null || body.source_url === "" ? null : cleanText(body.source_url, 2049),
        tags
      });
      return json({ document }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        knowledge_title_invalid: "Document title must contain 1–160 characters.",
        knowledge_description_invalid: "Document description must be 2,000 characters or fewer.",
        knowledge_content_invalid: "Document content must be 50,000 characters or fewer.",
        knowledge_source_type_invalid: "Choose a valid Knowledge source type.",
        knowledge_source_url_invalid: "Link sources must use a valid HTTPS URL without embedded credentials."
      };
      return json({ error: messages[code] ?? "The Knowledge document could not be created." }, 400);
    }
  }

  const knowledgeVersionRestoreMatch = path.match(/^\/api\/knowledge\/([\w-]+)\/versions\/([\w-]+)\/restore$/);
  if (knowledgeVersionRestoreMatch && request.method === "POST") {
    const body = await readSmallJson(request, 2048);
    if (!body) return json({ error: "A valid Knowledge restore request is required." }, 400);
    try {
      const document = await restoreKnowledgeVersion(
        env, ownerId, actorSubject,
        knowledgeVersionRestoreMatch[1],
        knowledgeVersionRestoreMatch[2],
        cleanText(body.change_note, 501)
      );
      return json({ document, restored_as_new_version: true }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        knowledge_document_not_found: "Knowledge document not found.",
        knowledge_version_not_found: "The selected version does not belong to this document or workspace.",
        knowledge_version_snapshot_invalid: "The selected Knowledge version is invalid and cannot be restored.",
        knowledge_restore_note_invalid: "A restore note of 1–500 characters is required.",
        knowledge_version_already_current: "The selected version already matches the current document."
      };
      const status = code === "knowledge_document_not_found" || code === "knowledge_version_not_found" ? 404 : 400;
      return json({ error: messages[code] ?? "Knowledge version could not be restored." }, status);
    }
  }

  const knowledgeVersionsMatch = path.match(/^\/api\/knowledge\/([\w-]+)\/versions$/);
  if (knowledgeVersionsMatch && request.method === "GET") {
    const document = await getKnowledgeDocument(env, ownerId, knowledgeVersionsMatch[1]);
    if (!document) return json({ error: "Knowledge document not found." }, 404);
    return json({ versions: await listKnowledgeVersions(env, ownerId, document.id) });
  }

  const knowledgeEventsMatch = path.match(/^\/api\/knowledge\/([\w-]+)\/events$/);
  if (knowledgeEventsMatch && request.method === "GET") {
    const document = await getKnowledgeDocument(env, ownerId, knowledgeEventsMatch[1]);
    if (!document) return json({ error: "Knowledge document not found." }, 404);
    return json({ events: await listKnowledgeEvents(env, ownerId, document.id) });
  }

  const knowledgeMatch = path.match(/^\/api\/knowledge\/([\w-]+)$/);
  if (knowledgeMatch && request.method === "GET") {
    const document = await getKnowledgeDocument(env, ownerId, knowledgeMatch[1]);
    return document ? json({ document }) : json({ error: "Knowledge document not found." }, 404);
  }
  if (knowledgeMatch && request.method === "PATCH") {
    const body = await readSmallJson(request, 60_000);
    if (!body) return json({ error: "A valid Knowledge update is required." }, 400);
    const input: {
      title?: string; description?: string; content?: string; sourceType?: KnowledgeSourceType;
      sourceUrl?: string | null; status?: KnowledgeStatus; tags?: string[];
    } = {};
    if ("title" in body) input.title = cleanText(body.title, 161);
    if ("description" in body) input.description = cleanText(body.description, 2001);
    if ("content" in body) input.content = typeof body.content === "string" ? body.content.slice(0, 50001) : "";
    if ("source_type" in body) input.sourceType = cleanText(body.source_type, 20) as KnowledgeSourceType;
    if ("source_url" in body) input.sourceUrl = body.source_url === null || body.source_url === "" ? null : cleanText(body.source_url, 2049);
    if ("status" in body) input.status = cleanText(body.status, 20) as KnowledgeStatus;
    if ("tags" in body) input.tags = Array.isArray(body.tags) ? body.tags.filter((value): value is string => typeof value === "string") : [];
    try {
      const document = await updateKnowledgeDocument(env, ownerId, actorSubject, knowledgeMatch[1], input);
      return document ? json({ document }) : json({ error: "Knowledge document not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        knowledge_title_invalid: "Document title must contain 1–160 characters.",
        knowledge_description_invalid: "Document description must be 2,000 characters or fewer.",
        knowledge_content_invalid: "Document content must be 50,000 characters or fewer.",
        knowledge_source_type_invalid: "Choose a valid Knowledge source type.",
        knowledge_source_url_invalid: "Link sources must use a valid HTTPS URL without embedded credentials.",
        knowledge_status_invalid: "Choose a valid Knowledge document status.",
        knowledge_status_transition_invalid: "That Knowledge publication transition is not allowed."
      };
      return json({ error: messages[code] ?? "The Knowledge document could not be updated." }, 400);
    }
  }

  if (request.method === "GET" && path === "/api/providers") {
    return json({ providers: listProviderDefinitions() });
  }

  if (request.method === "GET" && path === "/api/announcements") {
    const canManage = actorRole === "owner" || actorRole === "administrator";
    try {
      return json({ announcements: await listAnnouncements(env, ownerId, canManage), can_manage: canManage });
    } catch {
      return json({ error: "Announcements are unavailable until migration 0037 is applied." }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/announcements") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const body = await readSmallJson(request, 12000);
    if (!body) return json({ error: "A valid announcement is required." }, 400);
    try {
      const announcement = await createAnnouncement(
        env, ownerId, actorSubject, cleanText(body.title, 160), cleanText(body.body, 4000)
      );
      return json({ announcement }, 201);
    } catch {
      return json({ error: "The announcement draft could not be created." }, 400);
    }
  }

  const announcementEventsMatch = path.match(/^\/api\/announcements\/([\w-]+)\/events$/);
  if (announcementEventsMatch && request.method === "GET") {
    const announcement = await env.DB.prepare(
      "SELECT id FROM organization_announcements WHERE id = ? AND owner_id = ?"
    ).bind(announcementEventsMatch[1], ownerId).first<{ id: string }>();
    if (!announcement) return json({ error: "Announcement not found." }, 404);
    return json({ events: await listAnnouncementEvents(env, ownerId, announcement.id) });
  }

  const announcementActionMatch = path.match(/^\/api\/announcements\/([\w-]+)\/(publish|archive)$/);
  if (announcementActionMatch && request.method === "POST") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    try {
      const announcement = announcementActionMatch[2] === "publish"
        ? await publishAnnouncement(env, ownerId, actorSubject, announcementActionMatch[1]!)
        : await archiveAnnouncement(env, ownerId, actorSubject, announcementActionMatch[1]!);
      if (!announcement) return json({ error: "The announcement is not in a state that allows this action." }, 409);
      if (announcementActionMatch[2] === "publish") {
        try {
          await createAnnouncementNotifications(env, {
            ownerId, actorSubject, announcementId: announcement.id,
            title: announcement.title, body: announcement.body
          });
        } catch {
          // Publishing remains committed if optional in-app delivery is unavailable.
        }
      }
      return json({ announcement });
    } catch {
      return json({ error: "The announcement action could not be completed." }, 400);
    }
  }

  const announcementMatch = path.match(/^\/api\/announcements\/([\w-]+)$/);
  if (announcementMatch && request.method === "PATCH") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const body = await readSmallJson(request, 12000);
    if (!body) return json({ error: "A valid announcement update is required." }, 400);
    try {
      const announcement = await updateAnnouncement(
        env, ownerId, actorSubject, announcementMatch[1]!,
        cleanText(body.title, 160), cleanText(body.body, 4000)
      );
      return announcement
        ? json({ announcement })
        : json({ error: "Only a draft announcement can be edited." }, 409);
    } catch {
      return json({ error: "The announcement draft could not be updated." }, 400);
    }
  }

  if (request.method === "GET" && path === "/api/notifications") {
    try {
      return json(await listInAppNotifications(env, ownerId, actorSubject));
    } catch {
      return json({ error: "Notifications are unavailable until migration 0036 is applied." }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/notifications/read-all") {
    try {
      const updated = await markAllInAppNotificationsRead(env, ownerId, actorSubject);
      return json({ ok: true, updated });
    } catch {
      return json({ error: "Notifications could not be marked as read." }, 503);
    }
  }

  const notificationReadMatch = path.match(/^\/api\/notifications\/([\w-]+)\/read$/);
  if (notificationReadMatch && request.method === "POST") {
    try {
      const changed = await markInAppNotificationRead(env, ownerId, actorSubject, notificationReadMatch[1]!);
      return json({ ok: true, changed });
    } catch {
      return json({ error: "Notification could not be marked as read." }, 503);
    }
  }

  if (request.method === "GET" && path === "/api/approvals") {
    const result = await env.DB.prepare(
      "SELECT id, requester_id, approver_id, action, target_type, target_id, provider_key, risk_level, environment, justification, status, requested_at, decided_at, expires_at, consumed_at, consumed_by, decision_reason FROM action_approvals WHERE owner_id = ? ORDER BY requested_at DESC LIMIT 100"
    ).bind(ownerId).all<Record<string, unknown>>();
    return json({ approvals: result.results, actor_id: actorSubject });
  }

  if (request.method === "GET" && path === "/api/approval-events") {
    const result = await env.DB.prepare(
      "SELECT id, approval_id, actor_id, event_type, details_json, created_at FROM action_approval_events WHERE owner_id = ? ORDER BY created_at DESC, id DESC LIMIT 100"
    ).bind(ownerId).all<Record<string, unknown>>();
    return json({ events: result.results.map((row) => ({
      id: row.id,
      approval_id: row.approval_id,
      actor_id: row.actor_id,
      event_type: row.event_type,
      created_at: row.created_at,
      details: (() => { try { const value = JSON.parse(String(row.details_json ?? "{}")); return value && typeof value === "object" && !Array.isArray(value) ? value : {}; } catch { return {}; } })()
    })) });
  }

  if (request.method === "POST" && path === "/api/approvals") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid approval request is required." }, 400);
    const risks = ["reversible", "sensitive", "production", "destructive", "external_execution", "paid_ai"];
    const environments = ["production", "staging", "development", "other"];
    const riskLevel = risks.includes(String(body.risk_level)) ? String(body.risk_level) : "";
    const environment = environments.includes(String(body.environment)) ? String(body.environment) : "";
    if (!riskLevel || !environment) return json({ error: "Choose a supported risk level and environment." }, 400);
    try {
      const action = cleanText(body.action, 120);
      const targetType = cleanText(body.target_type, 100);
      const targetId = cleanText(body.target_id, 240);
      const providerKey = cleanText(body.provider_key, 64) || null;
      const nowIso = new Date().toISOString();
      const existingPending = await env.DB.prepare(
        "SELECT id FROM action_approvals WHERE owner_id = ? AND requester_id = ? AND action = ? AND target_type = ? AND target_id = ? AND provider_key IS ? AND risk_level = ? AND environment = ? AND status = 'pending' AND expires_at > ? ORDER BY requested_at DESC LIMIT 1"
      ).bind(ownerId, actorSubject, action, targetType, targetId, providerKey, riskLevel, environment, nowIso)
        .first<{ id: string }>();
      if (existingPending) {
        try {
          await createApprovalNotifications(env, {
            ownerId, requesterSubject: actorSubject, approvalId: existingPending.id, action, targetType, targetId
          });
        } catch {
          // Retry notification delivery without changing the pending approval.
        }
        return json({ id: existingPending.id, status: "pending", reused: true });
      }

      const providerConnectionApproval =
        action === "provider.connection.create" &&
        targetType === "provider_catalog" &&
        providerKey === targetId &&
        ["cloudflare", "supabase", "vercel"].includes(providerKey ?? "");
      const id = await createActionApproval(env, {
        ownerId,
        requesterId: actorSubject,
        action,
        targetType,
        targetId,
        providerKey,
        riskLevel: riskLevel as "reversible" | "sensitive" | "production" | "destructive" | "external_execution" | "paid_ai",
        environment: environment as "production" | "staging" | "development" | "other",
        justification: cleanText(body.justification, 500),
        ...(providerConnectionApproval ? { ttlMs: 30 * 60 * 1000 } : {})
      });
      try {
        await createApprovalNotifications(env, {
          ownerId, requesterSubject: actorSubject, approvalId: id, action, targetType, targetId
        });
      } catch {
        // Notification delivery is best-effort and must never block approval creation.
      }
      return json({ id, status: "pending", reused: false }, 201);
    } catch (error) {
      return json({ error: error instanceof Error && error.message === "approval_request_invalid" ? "Complete the action and target details." : "The approval request could not be created." }, 400);
    }
  }

  const approvalDecisionMatch = path.match(/^\/api\/approvals\/([\w-]+)\/decision$/);
  if (approvalDecisionMatch && request.method === "POST") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const body = await readSmallJson(request);
    if (!body || (body.decision !== "approved" && body.decision !== "rejected")) {
      return json({ error: "Choose approve or reject." }, 400);
    }
    const pendingApproval = await env.DB.prepare(
      "SELECT action, target_type FROM action_approvals WHERE id = ? AND owner_id = ? AND status = 'pending'"
    ).bind(approvalDecisionMatch[1]!, ownerId).first<{ action: string; target_type: string }>();
    const providerConnectionApproval =
      pendingApproval?.action === "provider.connection.create" &&
      pendingApproval.target_type === "provider_catalog";
    const changed = await decideActionApproval(env, {
      ownerId,
      approverId: actorSubject,
      approvalId: approvalDecisionMatch[1]!,
      decision: body.decision,
      reason: cleanText(body.reason, 500),
      ...(providerConnectionApproval ? { ttlMs: 30 * 60 * 1000 } : {})
    });
    if (!changed) return json({ error: "This approval is no longer pending or has expired." }, 409);
    return json({ ok: true, status: body.decision });
  }

  if (request.method === "POST" && path === "/api/github/installations/start") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const slug = cleanText(env.GITHUB_APP_SLUG, 100);
    if (!/^[a-z0-9-]{1,100}$/.test(slug) || !env.GITHUB_APP_ID || !env.GITHUB_APP_PRIVATE_KEY) {
      return json({ error: "GitHub App installation is not configured on this Worker." }, 503);
    }
    // The owner approves the installation intent before leaving for GitHub.
    // The one-time OAuth state created below carries that authorization to the callback.
    const blocked = await authorizeCredentialChange("provider.connection.install", "provider_catalog", "github");
    if (blocked) return blocked;
    const stateBytes = crypto.getRandomValues(new Uint8Array(32));
    let binary = "";
    for (const byte of stateBytes) binary += String.fromCharCode(byte);
    const state = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(state));
    const stateHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    await env.DB.batch([
      env.DB.prepare("DELETE FROM github_installation_states WHERE expires_at < datetime('now', '-1 day') OR consumed_at < datetime('now', '-1 day')"),
      env.DB.prepare("INSERT INTO github_installation_states (state_hash, owner_id, expires_at) VALUES (?, ?, datetime('now', '+10 minutes'))").bind(stateHash, ownerId)
    ]);
    const installationUrl = "https://github.com/apps/" + encodeURIComponent(slug) +
      "/installations/new?state=" + encodeURIComponent(state);
    return json({ installation_url: installationUrl, expires_in_seconds: 600 });
  }

  if (request.method === "GET" && path === "/api/github/installations/callback") {
    const state = cleanText(url.searchParams.get("state"), 128);
    const installationId = url.searchParams.get("installation_id") ?? "";
    const setupAction = cleanText(url.searchParams.get("setup_action"), 20);
    const failure = (): Response => Response.redirect(new URL("/?github_install=failed", url.origin), 303);
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(state) || !["install", "update", "cancel"].includes(setupAction)) return failure();
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(state));
    const stateHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const stateRecord = await env.DB.prepare(
      "SELECT owner_id FROM github_installation_states WHERE state_hash = ? AND consumed_at IS NULL AND expires_at > CURRENT_TIMESTAMP"
    ).bind(stateHash).first<{ owner_id: string }>();
    if (!stateRecord || stateRecord.owner_id !== ownerId) return failure();
    if (setupAction === "cancel") {
      await env.DB.prepare(
        "UPDATE github_installation_states SET consumed_at = CURRENT_TIMESTAMP WHERE state_hash = ? AND owner_id = ? AND consumed_at IS NULL AND expires_at > CURRENT_TIMESTAMP"
      ).bind(stateHash, ownerId).run();
      return Response.redirect(new URL("/?github_install=cancelled", url.origin), 303);
    }
    if (!/^\d{1,20}$/.test(installationId) || !env.GITHUB_APP_ID || !env.GITHUB_APP_PRIVATE_KEY || !env.PROVIDER_CREDENTIAL_ENCRYPTION_KEY) return failure();
    let installation;
    try { installation = await fetchGitHubInstallation(env, installationId); }
    catch { return failure(); }
    const consumed = await env.DB.prepare(
      "UPDATE github_installation_states SET consumed_at = CURRENT_TIMESTAMP WHERE state_hash = ? AND owner_id = ? AND consumed_at IS NULL AND expires_at > CURRENT_TIMESTAMP"
    ).bind(stateHash, ownerId).run();
    if (consumed.meta.changes !== 1) return failure();

    const existing = await env.DB.prepare(
      "SELECT id FROM provider_connections WHERE owner_id = ? AND provider_key = 'github' AND external_account_id = ?"
    ).bind(ownerId, installation.accountLogin).first<{ id: string }>();
    const connectionId = existing?.id ?? crypto.randomUUID();
    if (!existing) {
      await env.DB.prepare(
        "INSERT INTO provider_connections (id, owner_id, provider_key, display_name, external_account_id, status, scopes_json) VALUES (?, ?, 'github', ?, ?, 'pending', '[]')"
      ).bind(connectionId, ownerId, installation.accountLogin, installation.accountLogin).run();
    }
    try {
      await storeProviderCredential(env, ownerId, connectionId, JSON.stringify({ installationId: installation.id }));
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE provider_connections SET display_name = ?, status = 'connected', last_checked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ?"
        ).bind(installation.accountLogin, connectionId, ownerId),
        env.DB.prepare(
          "INSERT INTO audit_events (id, owner_id, actor_id, action, target_type, target_id, provider_key, result, details_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ).bind(crypto.randomUUID(), ownerId, actorSubject, "provider.connection.connect", "provider_connection", connectionId, "github", "succeeded", JSON.stringify({ account_type: "Organization", installation_id_verified: true, credential_storage: "encrypted" }))
      ]);
    } catch {
      if (!existing) await env.DB.prepare("DELETE FROM provider_connections WHERE id = ? AND owner_id = ?").bind(connectionId, ownerId).run();
      return failure();
    }
    return Response.redirect(new URL("/?github_install=connected", url.origin), 303);
  }



  if (request.method === "GET" && path === "/api/github/repository-insights") {
    const connectionId = cleanText(url.searchParams.get("connection_id"), 80);
    const repository = cleanText(url.searchParams.get("repository"), 220);
    const [repositoryOwner, repositoryName, ...extra] = repository.split("/");
    const kind = cleanText(url.searchParams.get("kind"), 20);
    const pageValue = Number(url.searchParams.get("page") ?? 1);
    if (!connectionId || !repositoryOwner || !repositoryName || extra.length || !["branches", "commits", "workflow_runs", "workflows", "branch_protection", "artifacts", "dependabot_alerts", "code_scanning_alerts", "codeowners"].includes(kind) || !Number.isSafeInteger(pageValue) || pageValue < 1 || pageValue > 10000) {
      return json({ error: "Provide a connected GitHub account, owner/repository, supported insight type, and page." }, 400);
    }
    const connection = await env.DB.prepare(
      "SELECT id, external_account_id FROM provider_connections WHERE id = ? AND owner_id = ? AND provider_key = 'github' AND status = 'connected'"
    ).bind(connectionId, ownerId).first<{ id: string; external_account_id: string }>();
    if (!connection) return json({ error: "Connected GitHub organization not found." }, 404);
    if (repositoryOwner.toLowerCase() !== connection.external_account_id.toLowerCase()) {
      return json({ error: "The repository must belong to the connected GitHub organization." }, 403);
    }
    try {
      const payload = await loadProviderCredential(env, ownerId, connection.id);
      if (!payload) return json({ error: "GitHub installation credentials are unavailable. Reconnect the organization." }, 503);
      const installationId = String((JSON.parse(payload) as { installationId?: unknown }).installationId ?? "");
      if (!/^\d{1,20}$/.test(installationId)) return json({ error: "GitHub installation credentials are invalid. Reconnect the organization." }, 503);
      const installation = await createGitHubInstallationToken(env, installationId);
      if (kind === "branches") {
        const result = await listGitHubBranches(installation.token, repositoryOwner, repositoryName, pageValue);
        return json({ repository, kind, items: result.branches, next_page: result.nextPage });
      }
      if (kind === "commits") {
        const result = await listGitHubCommits(installation.token, repositoryOwner, repositoryName, pageValue);
        return json({ repository, kind, items: result.commits, next_page: result.nextPage });
      }
      if (kind === "workflow_runs") {
        const result = await listGitHubWorkflowRuns(installation.token, repositoryOwner, repositoryName, pageValue);
        return json({ repository, kind, items: result.workflowRuns, next_page: result.nextPage });
      }
      if (kind === "workflows") {
        const result = await listGitHubWorkflows(installation.token, repositoryOwner, repositoryName, pageValue);
        return json({ repository, kind, items: result.workflows, next_page: result.nextPage });
      }
      if (kind === "branch_protection") {
        const result = await getGitHubDefaultBranchProtection(installation.token, repositoryOwner, repositoryName);
        return json({ repository, kind, protection: result });
      }
      if (kind === "artifacts") {
        const result = await listGitHubActionsArtifacts(installation.token, repositoryOwner, repositoryName, pageValue);
        return json({ repository, kind, items: result.artifacts, next_page: result.nextPage });
      }
      if (kind === "codeowners") {
        const result = await getGitHubCodeOwners(installation.token, repositoryOwner, repositoryName);
        return json({
          repository, kind, items: result.rules, next_page: null,
          codeowners_path: result.path, default_branch: result.defaultBranch, message: result.message
        });
      }
      if (kind === "code_scanning_alerts") {
        const result = await listGitHubCodeScanningAlerts(installation.token, repositoryOwner, repositoryName, pageValue);
        return json({ repository, kind, items: result.alerts, next_page: result.nextPage });
      }
      const result = await listGitHubDependabotAlerts(installation.token, repositoryOwner, repositoryName, pageValue);
      return json({ repository, kind, items: result.alerts, next_page: result.nextPage });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const status = code === "github_authorization_failed" ? 403 : code === "github_resource_not_found" ? 404 : code === "github_codeowners_too_large" ? 413 : code === "github_repository_invalid" || code === "github_cursor_invalid" ? 400 : 502;
      const message = code === "github_authorization_failed" ? "GitHub installation cannot read this repository insight. Confirm the required GitHub App repository permission and that the security feature is enabled." :
        code === "github_resource_not_found" ? "GitHub repository was not found." :
        code === "github_codeowners_too_large" ? "The CODEOWNERS file exceeds the safe inspection limit." :
        code === "github_provider_unavailable" ? "GitHub is temporarily unavailable. Try again later." :
        "GitHub repository insights could not be loaded.";
      return json({ error: message }, status);
    }
  }

  if (request.method === "GET" && path === "/api/github/pull-requests") {
    const connectionId = cleanText(url.searchParams.get("connection_id"), 80);
    const repository = cleanText(url.searchParams.get("repository"), 220);
    const [repositoryOwner, repositoryName, ...extra] = repository.split("/");
    const stateValue = cleanText(url.searchParams.get("state"), 12) || "open";
    const pageValue = Number(url.searchParams.get("page") ?? 1);
    if (!connectionId || !repositoryOwner || !repositoryName || extra.length || !["open", "closed", "all"].includes(stateValue) || !Number.isSafeInteger(pageValue) || pageValue < 1 || pageValue > 10000) {
      return json({ error: "Provide a connected GitHub account, owner/repository, valid state, and page." }, 400);
    }
    const connection = await env.DB.prepare(
      "SELECT id, external_account_id FROM provider_connections WHERE id = ? AND owner_id = ? AND provider_key = 'github' AND status = 'connected'"
    ).bind(connectionId, ownerId).first<{ id: string; external_account_id: string }>();
    if (!connection) return json({ error: "Connected GitHub organization not found." }, 404);
    if (repositoryOwner.toLowerCase() !== connection.external_account_id.toLowerCase()) {
      return json({ error: "The repository must belong to the connected GitHub organization." }, 403);
    }
    try {
      const payload = await loadProviderCredential(env, ownerId, connection.id);
      if (!payload) return json({ error: "GitHub installation credentials are unavailable. Reconnect the organization." }, 503);
      const installationId = String((JSON.parse(payload) as { installationId?: unknown }).installationId ?? "");
      if (!/^\d{1,20}$/.test(installationId)) return json({ error: "GitHub installation credentials are invalid. Reconnect the organization." }, 503);
      const installation = await createGitHubInstallationToken(env, installationId);
      const result = await listGitHubPullRequests(installation.token, repositoryOwner, repositoryName, stateValue as "open" | "closed" | "all", pageValue);
      return json({ repository, state: stateValue, pull_requests: result.pullRequests, next_page: result.nextPage });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const status = code === "github_authorization_failed" ? 403 : code === "github_resource_not_found" ? 404 : code === "github_repository_invalid" || code === "github_pull_request_state_invalid" || code === "github_cursor_invalid" ? 400 : 502;
      const message = code === "github_authorization_failed" ? "GitHub installation cannot read this repository." :
        code === "github_resource_not_found" ? "GitHub repository was not found." :
        code === "github_provider_unavailable" ? "GitHub is temporarily unavailable. Try again later." :
        "GitHub pull requests could not be loaded.";
      return json({ error: message }, status);
    }
  }

  if (request.method === "GET" && path === "/api/provider-connections") {
    const result = await env.DB.prepare(
      "SELECT id, provider_key, display_name, external_account_id, status, scopes_json, last_checked_at, created_at, updated_at FROM provider_connections WHERE owner_id = ? ORDER BY provider_key, display_name LIMIT 200"
    ).bind(ownerId).all<Record<string, unknown>>();
    return json({ connections: result.results.map((row) => ({
      ...row,
      scopes: (() => { try { const value = JSON.parse(String(row.scopes_json ?? "[]")); return Array.isArray(value) ? value.filter((scope) => typeof scope === "string").slice(0, 50) : []; } catch { return []; } })()
    })) });
  }

  if (request.method === "POST" && path === "/api/provider-connections/verify") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const body = await readSmallJson(request);
    if (!body || !["cloudflare", "supabase", "vercel"].includes(String(body.provider_key))) return json({ error: "Choose a supported provider." }, 400);
    try {
      if (body.provider_key === "cloudflare") {
        const verified = await verifyCloudflareToken(body.token);
        return json({ verified: true, accounts: verified.accounts });
      }
      if (body.provider_key === "supabase") {
        const verified = await verifySupabaseToken(body.token);
        return json({ verified: true, accounts: verified.organizations.map((org) => ({ id: org.slug, name: org.name })) });
      }
      const verified = await verifyVercelToken(body.token);
      return json({ verified: true, accounts: verified.accounts.map((account) => ({ id: account.id, name: account.name })) });
    } catch (error) {
      return json({ error: providerError(error) }, 400);
    }
  }

  // Technical Debt Management (capability #35): owner-scoped debt register with
  // append-only history. Reads are open to workspace roles; mutations are
  // operator-and-above per the shared workspace route policy.
  if (path === "/api/tech-debt" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as TechDebtStatus | null;
    const severityParam = url.searchParams.get("severity") as TechDebtSeverity | null;
    try {
      return json(await listTechDebtOverview(env, ownerId, {
        status: statusParam, severity: severityParam, limit: Number(url.searchParams.get("limit") ?? 50)
      }));
    } catch {
      return json({ error: "The technical debt register could not be loaded." }, 500);
    }
  }
  if (path === "/api/tech-debt" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid technical debt item is required." }, 400);
    try {
      const item = await createTechDebtItem(env, ownerId, actorSubject, {
        title: cleanText(body.title, 161),
        area: cleanText(body.area, 81),
        severity: (cleanText(body.severity, 10) || "medium") as TechDebtSeverity,
        description: cleanText(body.description, 4001),
        sourceRef: cleanText(body.source_ref, 241)
      });
      return json({ item }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        tech_debt_title_invalid: "A debt title of 1–160 characters is required.",
        tech_debt_area_invalid: "The debt area must be 80 characters or fewer.",
        tech_debt_description_invalid: "The debt description must be 4,000 characters or fewer.",
        tech_debt_source_invalid: "The source reference must be 240 characters or fewer.",
        tech_debt_severity_invalid: "Choose a supported severity."
      };
      return json({ error: messages[code] ?? "The technical debt item could not be recorded." }, 400);
    }
  }
  const techDebtEventsMatch = path.match(/^\/api\/tech-debt\/([\w-]+)\/events$/);
  if (techDebtEventsMatch && request.method === "GET") {
    const events = await listTechDebtEvents(env, ownerId, techDebtEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const techDebtMatch = path.match(/^\/api\/tech-debt\/([\w-]+)$/);
  if (techDebtMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const item = await updateTechDebtItemStatus(env, ownerId, actorSubject, techDebtMatch[1]!, {
        status: cleanText(body.status, 12) as TechDebtStatus,
        note: cleanText(body.note, 501)
      });
      if (!item) return json({ error: "Technical debt item not found." }, 404);
      return json({ item });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        tech_debt_status_invalid: "Choose a supported status.",
        tech_debt_note_invalid: "The status note must be 500 characters or fewer.",
        tech_debt_update_conflict: "The debt item changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The technical debt item could not be updated." }, code === "tech_debt_update_conflict" ? 409 : 400);
    }
  }

  // Infrastructure Dependency Mapping (capability #44): owner-scoped dependency
  // edges between discovered inventory resources with append-only history.
  // Mutations are operator-and-above per the shared workspace route policy.
  if (path === "/api/infrastructure/dependencies" && request.method === "GET") {
    try {
      return json(await getInfrastructureDependencyGraph(env, ownerId));
    } catch {
      return json({ error: "The infrastructure dependency graph could not be loaded." }, 500);
    }
  }
  if (path === "/api/infrastructure/dependencies" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid dependency edge is required." }, 400);
    try {
      const dependency = await addInfrastructureDependency(env, ownerId, actorSubject, {
        sourceResourceId: cleanText(body.source_resource_id, 128),
        targetResourceId: cleanText(body.target_resource_id, 128),
        dependencyType: (cleanText(body.dependency_type, 20) || "depends_on") as InfrastructureDependencyType,
        note: cleanText(body.note, 501)
      });
      return json({ dependency }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        infra_dependency_source_invalid: "Choose a source resource.",
        infra_dependency_target_invalid: "Choose a target resource.",
        infra_dependency_self_reference: "A resource cannot depend on itself.",
        infra_dependency_note_invalid: "The dependency note must be 500 characters or fewer.",
        infra_dependency_type_invalid: "Choose a supported dependency type.",
        infra_dependency_resource_not_found: "One or both resources were not found in this workspace.",
        infra_dependency_cycle: "These dependencies would create a cycle in the infrastructure graph.",
        infra_dependency_duplicate: "This dependency edge already exists.",
        infra_dependency_graph_too_large: "The dependency graph exceeds its safe analysis limit. Remove edges before adding more."
      };
      return json({ error: messages[code] ?? "The dependency edge could not be recorded." }, code === "infra_dependency_duplicate" ? 409 : 400);
    }
  }
  const infraDependencyEventsMatch = path.match(/^\/api\/infrastructure\/dependencies\/([\w-]+)\/events$/);
  if (infraDependencyEventsMatch && request.method === "GET") {
    const events = await listInfrastructureDependencyEvents(env, ownerId, infraDependencyEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const infraDependencyMatch = path.match(/^\/api\/infrastructure\/dependencies\/([\w-]+)$/);
  if (infraDependencyMatch && request.method === "DELETE") {
    const deleted = await removeInfrastructureDependency(env, ownerId, actorSubject, infraDependencyMatch[1]!);
    return deleted ? json({ deleted: true }) : json({ error: "Dependency not found." }, 404);
  }

  // Configuration Drift Detection (capability #45): owner-scoped configuration
  // observations with deterministic on-demand drift comparison. Mutations are
  // operator-and-above per the shared workspace route policy.
  if (path === "/api/infrastructure/baselines" && request.method === "POST") {
    const body = await readSmallJson(request, 16_384);
    if (!body) return json({ error: "A valid configuration observation is required." }, 400);
    try {
      const baseline = await recordInfrastructureBaseline(env, ownerId, actorSubject, {
        resourceId: cleanText(body.resource_id, 128),
        config: body.config
      });
      return json({ baseline }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        config_baseline_resource_invalid: "Choose a resource.",
        config_baseline_resource_not_found: "The resource was not found in this workspace.",
        config_baseline_payload_invalid: "The configuration must be a JSON object.",
        config_baseline_too_large: "The configuration observation must be 8,192 bytes or fewer."
      };
      return json({ error: messages[code] ?? "The configuration observation could not be recorded." }, code === "config_baseline_resource_not_found" ? 404 : 400);
    }
  }
  const configDriftMatch = path.match(/^\/api\/infrastructure\/baselines\/([\w-]+)\/drift$/);
  if (configDriftMatch && request.method === "GET") {
    const report = await getInfrastructureDriftReport(env, ownerId, configDriftMatch[1]!);
    return json(report);
  }

  // Deployment Management (capability #46): owner-scoped deployment register
  // for discovered infrastructure resources with append-only transition
  // history. Mutations are operator-and-above per the shared workspace policy.
  if (path === "/api/infrastructure/deployments" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as InfrastructureDeploymentStatus | null;
    try {
      return json(await listInfrastructureDeployments(env, ownerId, {
        resourceId: url.searchParams.get("resource_id"), status: statusParam, limit: Number(url.searchParams.get("limit") ?? 50)
      }));
    } catch {
      return json({ error: "The deployment register could not be loaded." }, 500);
    }
  }
  if (path === "/api/infrastructure/deployments" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid deployment record is required." }, 400);
    try {
      const deployment = await createInfrastructureDeployment(env, ownerId, actorSubject, {
        resourceId: cleanText(body.resource_id, 128),
        versionRef: cleanText(body.version_ref, 161),
        notes: cleanText(body.notes, 501)
      });
      return json({ deployment }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        infra_deployment_resource_invalid: "Choose a resource.",
        infra_deployment_version_invalid: "A version reference of 1–160 characters is required.",
        infra_deployment_notes_invalid: "The deployment notes must be 500 characters or fewer.",
        infra_deployment_resource_not_found: "The resource was not found in this workspace."
      };
      return json({ error: messages[code] ?? "The deployment record could not be created." }, code === "infra_deployment_resource_not_found" ? 404 : 400);
    }
  }
  const infraDeploymentEventsMatch = path.match(/^\/api\/infrastructure\/deployments\/([\w-]+)\/events$/);
  if (infraDeploymentEventsMatch && request.method === "GET") {
    const events = await listInfrastructureDeploymentEvents(env, ownerId, infraDeploymentEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const infraDeploymentMatch = path.match(/^\/api\/infrastructure\/deployments\/([\w-]+)$/);
  if (infraDeploymentMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const deployment = await updateInfrastructureDeploymentStatus(env, ownerId, actorSubject, infraDeploymentMatch[1]!, {
        status: cleanText(body.status, 16) as InfrastructureDeploymentStatus,
        notes: cleanText(body.notes, 501)
      });
      if (!deployment) return json({ error: "Deployment record not found." }, 404);
      return json({ deployment });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        infra_deployment_status_invalid: "Choose a supported deployment status.",
        infra_deployment_notes_invalid: "The deployment notes must be 500 characters or fewer.",
        infra_deployment_update_conflict: "The deployment record changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The deployment record could not be updated." }, code === "infra_deployment_update_conflict" ? 409 : 400);
    }
  }

  // Infrastructure Health Monitoring (capability #48): owner-scoped point-in-time
  // health observations for discovered resources. Mutations are
  // operator-and-above per the shared workspace route policy.
  if (path === "/api/infrastructure/health" && request.method === "GET") {
    try {
      return json(await getInfrastructureHealthOverview(env, ownerId));
    } catch {
      return json({ error: "The infrastructure health overview could not be loaded." }, 500);
    }
  }
  if (path === "/api/infrastructure/health" && request.method === "POST") {
    const body = await readSmallJson(request, 8_192);
    if (!body) return json({ error: "A valid health observation is required." }, 400);
    try {
      const observation = await recordInfrastructureHealthObservation(env, ownerId, actorSubject, {
        resourceId: cleanText(body.resource_id, 128),
        state: cleanText(body.state, 12) as InfrastructureHealthState,
        details: body.details && typeof body.details === "object" && !Array.isArray(body.details)
          ? body.details as Record<string, unknown> : {}
      });
      return json({ observation }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        infra_health_resource_invalid: "Choose a resource.",
        infra_health_state_invalid: "Choose a supported health state.",
        infra_health_details_too_large: "The observation details must be 2,048 bytes or fewer.",
        infra_health_resource_not_found: "The resource was not found in this workspace."
      };
      return json({ error: messages[code] ?? "The health observation could not be recorded." }, code === "infra_health_resource_not_found" ? 404 : 400);
    }
  }
  const infraHealthHistoryMatch = path.match(/^\/api\/infrastructure\/health\/([\w-]+)$/);
  if (infraHealthHistoryMatch && request.method === "GET") {
    const history = await listInfrastructureHealthHistory(env, ownerId, infraHealthHistoryMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ history });
  }

  // Environment Management (capability #47): owner-scoped environment registry
  // consistent with the resource inventory classification. Mutations are
  // operator-and-above per the shared workspace route policy.
  if (path === "/api/infrastructure/environments" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as EnvironmentStatus | null;
    try {
      return json(await listInfrastructureEnvironments(env, ownerId, { status: statusParam, limit: Number(url.searchParams.get("limit") ?? 100) }));
    } catch {
      return json({ error: "The environment registry could not be loaded." }, 500);
    }
  }
  if (path === "/api/infrastructure/environments" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid environment is required." }, 400);
    try {
      const environment = await createInfrastructureEnvironment(env, ownerId, actorSubject, {
        name: cleanText(body.name, 81),
        environmentType: (cleanText(body.environment_type, 20) || "development") as EnvironmentType,
        description: cleanText(body.description, 501)
      });
      return json({ environment }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        environment_name_invalid: "An environment name of 1–80 characters is required.",
        environment_description_invalid: "The environment description must be 500 characters or fewer.",
        environment_type_invalid: "Choose a supported environment type.",
        environment_duplicate: "An environment with this name already exists."
      };
      return json({ error: messages[code] ?? "The environment could not be recorded." }, code === "environment_duplicate" ? 409 : 400);
    }
  }
  const environmentMatch = path.match(/^\/api\/infrastructure\/environments\/([\w-]+)$/);
  if (environmentMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid environment update is required." }, 400);
    try {
      const environment = await updateInfrastructureEnvironment(env, ownerId, actorSubject, environmentMatch[1]!, {
        status: body.status === undefined ? undefined : cleanText(body.status, 12) as EnvironmentStatus,
        description: body.description === undefined ? undefined : cleanText(body.description, 501)
      });
      if (!environment) return json({ error: "Environment not found." }, 404);
      return json({ environment });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        environment_status_invalid: "Choose a supported environment status.",
        environment_description_invalid: "The environment description must be 500 characters or fewer.",
        environment_update_conflict: "The environment changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The environment could not be updated." }, code === "environment_update_conflict" ? 409 : 400);
    }
  }

  // Capacity Monitoring (capability #49): owner-scoped point-in-time capacity
  // observations with deterministic derived utilization. Mutations are
  // operator-and-above per the shared workspace route policy.
  if (path === "/api/infrastructure/capacity" && request.method === "GET") {
    try {
      return json(await getInfrastructureCapacityOverview(env, ownerId));
    } catch {
      return json({ error: "The capacity overview could not be loaded." }, 500);
    }
  }
  if (path === "/api/infrastructure/capacity" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid capacity observation is required." }, 400);
    try {
      const observation = await recordInfrastructureCapacityObservation(env, ownerId, actorSubject, {
        resourceId: cleanText(body.resource_id, 128),
        metricKey: cleanText(body.metric_key, 81),
        usedValue: Number(body.used_value),
        totalValue: body.total_value === "" || body.total_value === undefined ? null : Number(body.total_value),
        unit: cleanText(body.unit, 41),
        state: (cleanText(body.state, 10) || "unknown") as CapacityState
      });
      return json({ observation }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        capacity_resource_invalid: "Choose a resource.",
        capacity_metric_invalid: "A metric key of 1–80 characters is required.",
        capacity_used_invalid: "The used value must be a non-negative number.",
        capacity_total_invalid: "The total value must be a positive number when provided.",
        capacity_unit_invalid: "The unit must be 40 characters or fewer.",
        capacity_state_invalid: "Choose a supported capacity state.",
        capacity_resource_not_found: "The resource was not found in this workspace."
      };
      return json({ error: messages[code] ?? "The capacity observation could not be recorded." }, code === "capacity_resource_not_found" ? 404 : 400);
    }
  }
  const capacityHistoryMatch = path.match(/^\/api\/infrastructure\/capacity\/([\w-]+)$/);
  if (capacityHistoryMatch && request.method === "GET") {
    const history = await listInfrastructureCapacityHistory(env, ownerId, capacityHistoryMatch[1]!, url.searchParams.get("metric_key"), Number(url.searchParams.get("limit") ?? 50));
    return json({ history });
  }

  // Cost Intelligence (capability #50): owner-scoped cost records for discovered
  // resources and account-level spend. Amounts are never summed across
  // currencies. Mutations are operator-and-above per the shared workspace policy.
  if (path === "/api/infrastructure/costs" && request.method === "GET") {
    try {
      return json(await listInfrastructureCosts(env, ownerId, {
        resourceId: url.searchParams.get("resource_id"),
        costPeriod: url.searchParams.get("period"),
        currency: url.searchParams.get("currency"),
        limit: Number(url.searchParams.get("limit") ?? 100)
      }));
    } catch {
      return json({ error: "The cost register could not be loaded." }, 500);
    }
  }
  if (path === "/api/infrastructure/costs" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid cost record is required." }, 400);
    try {
      const record = await recordInfrastructureCost(env, ownerId, actorSubject, {
        resourceId: body.resource_id === null || body.resource_id === "" ? null : cleanText(body.resource_id, 129),
        costPeriod: cleanText(body.cost_period, 21),
        amount: Number(body.amount),
        currency: body.currency === undefined || body.currency === "" ? "USD" : cleanText(body.currency, 4),
        category: cleanText(body.category, 61),
        notes: cleanText(body.notes, 501)
      });
      return json({ record }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        cost_period_invalid: "A cost period of 1–20 characters is required.",
        cost_amount_invalid: "The amount must be a non-negative number.",
        cost_currency_invalid: "The currency must be a three-letter ISO code.",
        cost_category_invalid: "The category must be 60 characters or fewer.",
        cost_notes_invalid: "The notes must be 500 characters or fewer.",
        cost_resource_invalid: "The resource reference is invalid.",
        cost_resource_not_found: "The resource was not found in this workspace."
      };
      return json({ error: messages[code] ?? "The cost record could not be recorded." }, code === "cost_resource_not_found" ? 404 : 400);
    }
  }

  // Execution Recovery (capability #105): owner-scoped recovery-case register
  // for failed automation/task executions. Automation execution remains
  // disabled by policy; nothing here dispatches or executes. Mutations are
  // operator-and-above per the shared workspace route policy.
  if (path === "/api/recovery-cases" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as RecoveryCaseStatus | null;
    const classParam = url.searchParams.get("failure_class") as RecoveryFailureClass | null;
    try {
      return json(await listRecoveryCases(env, ownerId, { status: statusParam, failureClass: classParam, limit: Number(url.searchParams.get("limit") ?? 50) }));
    } catch {
      return json({ error: "The recovery case register could not be loaded." }, 500);
    }
  }
  if (path === "/api/recovery-cases" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid recovery case is required." }, 400);
    try {
      const recoveryCase = await createRecoveryCase(env, ownerId, actorSubject, {
        title: cleanText(body.title, 161),
        automationRunId: body.automation_run_id === null || body.automation_run_id === "" ? null : cleanText(body.automation_run_id, 129),
        failureClass: (cleanText(body.failure_class, 12) || "other") as RecoveryFailureClass,
        recoveryPlan: cleanText(body.recovery_plan, 2001)
      });
      return json({ case: recoveryCase }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        recovery_case_title_invalid: "A case title of 1–160 characters is required.",
        recovery_case_plan_invalid: "The recovery plan must be 2,000 characters or fewer.",
        recovery_case_class_invalid: "Choose a supported failure class.",
        recovery_case_run_invalid: "The run reference is invalid.",
        recovery_case_run_not_found: "The referenced run was not found in this workspace."
      };
      return json({ error: messages[code] ?? "The recovery case could not be recorded." }, code === "recovery_case_run_not_found" ? 404 : 400);
    }
  }
  const recoveryCaseEventsMatch = path.match(/^\/api\/recovery-cases\/([\w-]+)\/events$/);
  if (recoveryCaseEventsMatch && request.method === "GET") {
    const events = await listRecoveryCaseEvents(env, ownerId, recoveryCaseEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const recoveryCaseMatch = path.match(/^\/api\/recovery-cases\/([\w-]+)$/);
  if (recoveryCaseMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const recoveryCase = await updateRecoveryCaseStatus(env, ownerId, actorSubject, recoveryCaseMatch[1]!, {
        status: cleanText(body.status, 14) as RecoveryCaseStatus,
        recoveryPlan: body.recovery_plan === undefined ? undefined : cleanText(body.recovery_plan, 2001)
      });
      if (!recoveryCase) return json({ error: "Recovery case not found." }, 404);
      return json({ case: recoveryCase });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        recovery_case_status_invalid: "Choose a supported case status.",
        recovery_case_plan_invalid: "The recovery plan must be 2,000 characters or fewer.",
        recovery_case_update_conflict: "The recovery case changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The recovery case could not be updated." }, code === "recovery_case_update_conflict" ? 409 : 400);
    }
  }

  // Usage Monitoring (capability #124): owner-scoped point-in-time provider
  // usage observations. Mutations are operator-and-above per the shared
  // workspace route policy. Usage is never inferred from other data.
  if (path === "/api/provider-usage" && request.method === "GET") {
    try {
      return json(await listProviderUsage(env, ownerId, {
        providerKey: url.searchParams.get("provider_key"),
        metricKey: url.searchParams.get("metric_key"),
        usagePeriod: url.searchParams.get("period"),
        limit: Number(url.searchParams.get("limit") ?? 100)
      }));
    } catch {
      return json({ error: "The usage register could not be loaded." }, 500);
    }
  }
  if (path === "/api/provider-usage" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid usage observation is required." }, 400);
    try {
      const observation = await recordProviderUsageObservation(env, ownerId, actorSubject, {
        providerKey: cleanText(body.provider_key, 65),
        connectionId: body.connection_id === null || body.connection_id === "" ? null : cleanText(body.connection_id, 129),
        metricKey: cleanText(body.metric_key, 81),
        value: Number(body.value),
        unit: cleanText(body.unit, 41),
        usagePeriod: cleanText(body.usage_period, 21),
        notes: cleanText(body.notes, 501)
      });
      return json({ observation }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        usage_provider_invalid: "A provider key of 2–64 characters is required.",
        usage_metric_invalid: "A metric key of 1–80 characters is required.",
        usage_value_invalid: "The value must be a non-negative number.",
        usage_unit_invalid: "The unit must be 40 characters or fewer.",
        usage_period_invalid: "A usage period of 1–20 characters is required.",
        usage_notes_invalid: "The notes must be 500 characters or fewer.",
        usage_connection_invalid: "The connection reference is invalid.",
        usage_connection_not_found: "The connection was not found in this workspace."
      };
      return json({ error: messages[code] ?? "The usage observation could not be recorded." }, code === "usage_connection_not_found" ? 404 : 400);
    }
  }

  // Cost Tracking (capability #125): owner-scoped AI provider cost records.
  // Amounts are never summed across currencies. Mutations are
  // operator-and-above per the shared workspace route policy.
  if (path === "/api/ai-provider-costs" && request.method === "GET") {
    try {
      return json(await listProviderCosts(env, ownerId, {
        providerKey: url.searchParams.get("provider_key"),
        costPeriod: url.searchParams.get("period"),
        currency: url.searchParams.get("currency"),
        limit: Number(url.searchParams.get("limit") ?? 100)
      }));
    } catch {
      return json({ error: "The provider cost register could not be loaded." }, 500);
    }
  }
  if (path === "/api/ai-provider-costs" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid cost record is required." }, 400);
    try {
      const record = await recordProviderCost(env, ownerId, actorSubject, {
        providerKey: cleanText(body.provider_key, 65),
        connectionId: body.connection_id === null || body.connection_id === "" ? null : cleanText(body.connection_id, 129),
        costPeriod: cleanText(body.cost_period, 21),
        amount: Number(body.amount),
        currency: body.currency === undefined || body.currency === "" ? "USD" : cleanText(body.currency, 4),
        category: cleanText(body.category, 61),
        notes: cleanText(body.notes, 501)
      });
      return json({ record }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        provider_cost_provider_invalid: "A provider key of 2–64 characters is required.",
        provider_cost_period_invalid: "A cost period of 1–20 characters is required.",
        provider_cost_amount_invalid: "The amount must be a non-negative number.",
        provider_cost_currency_invalid: "The currency must be a three-letter ISO code.",
        provider_cost_category_invalid: "The category must be 60 characters or fewer.",
        provider_cost_notes_invalid: "The notes must be 500 characters or fewer.",
        provider_cost_connection_invalid: "The connection reference is invalid.",
        provider_cost_connection_not_found: "The connection was not found in this workspace."
      };
      return json({ error: messages[code] ?? "The cost record could not be recorded." }, code === "provider_cost_connection_not_found" ? 404 : 400);
    }
  }

  // Rate Limit Monitoring (capability #126): owner-scoped point-in-time
  // provider rate-limit observations. Mutations are operator-and-above per the
  // shared workspace route policy. Nothing here enforces or consumes limits.
  if (path === "/api/provider-rate-limits" && request.method === "GET") {
    try {
      return json(await listProviderRateLimits(env, ownerId, {
        providerKey: url.searchParams.get("provider_key"),
        rateLimitPeriod: url.searchParams.get("period"),
        limit: Number(url.searchParams.get("limit") ?? 100)
      }));
    } catch {
      return json({ error: "The rate limit register could not be loaded." }, 500);
    }
  }
  if (path === "/api/provider-rate-limits" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid rate limit observation is required." }, 400);
    try {
      const observation = await recordProviderRateLimitObservation(env, ownerId, actorSubject, {
        providerKey: cleanText(body.provider_key, 65),
        connectionId: body.connection_id === null || body.connection_id === "" ? null : cleanText(body.connection_id, 129),
        limitKey: cleanText(body.limit_key, 81),
        limitValue: Number(body.limit_value),
        observedPeak: body.observed_peak === undefined || body.observed_peak === "" ? undefined : Number(body.observed_peak),
        unit: cleanText(body.unit, 41),
        rateLimitPeriod: cleanText(body.rate_limit_period, 21),
        notes: cleanText(body.notes, 501)
      });
      return json({ observation }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        rate_limit_provider_invalid: "A provider key of 2–64 characters is required.",
        rate_limit_key_invalid: "A limit key of 1–80 characters is required.",
        rate_limit_value_invalid: "The limit value must be a positive number.",
        rate_limit_peak_invalid: "The observed peak must be a non-negative number.",
        rate_limit_unit_invalid: "The unit must be 40 characters or fewer.",
        rate_limit_period_invalid: "A rate limit period of 1–20 characters is required.",
        rate_limit_notes_invalid: "The notes must be 500 characters or fewer.",
        rate_limit_connection_invalid: "The connection reference is invalid.",
        rate_limit_connection_not_found: "The connection was not found in this workspace."
      };
      return json({ error: messages[code] ?? "The rate limit observation could not be recorded." }, code === "rate_limit_connection_not_found" ? 404 : 400);
    }
  }

  // Credential Governance (capability #127): owner-scoped append-only register
  // of provider credential lifecycle events. The encrypted credential vault
  // remains authoritative; secret values are never recorded here. Mutations
  // are operator-and-above per the shared workspace route policy.
  if (path === "/api/provider-credential-events" && request.method === "GET") {
    try {
      return json(await listProviderCredentialEvents(env, ownerId, {
        providerKey: url.searchParams.get("provider_key"),
        eventType: url.searchParams.get("event_type") as CredentialEventType | null,
        limit: Number(url.searchParams.get("limit") ?? 100)
      }));
    } catch {
      return json({ error: "The credential governance register could not be loaded." }, 500);
    }
  }
  if (path === "/api/provider-credential-events" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid credential event is required." }, 400);
    try {
      const event = await recordProviderCredentialEvent(env, ownerId, actorSubject, {
        providerKey: cleanText(body.provider_key, 65),
        connectionId: body.connection_id === null || body.connection_id === "" ? null : cleanText(body.connection_id, 129),
        eventType: cleanText(body.event_type, 10) as CredentialEventType,
        expiryDate: cleanText(body.expiry_date, 41),
        notes: cleanText(body.notes, 501)
      });
      return json({ event }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        credential_event_provider_invalid: "A provider key of 2–64 characters is required.",
        credential_event_type_invalid: "Choose a supported credential event type.",
        credential_event_expiry_invalid: "The expiry date must be 40 characters or fewer.",
        credential_event_notes_invalid: "The notes must be 500 characters or fewer.",
        credential_event_connection_invalid: "The connection reference is invalid.",
        credential_event_connection_not_found: "The connection was not found in this workspace."
      };
      return json({ error: messages[code] ?? "The credential event could not be recorded." }, code === "credential_event_connection_not_found" ? 404 : 400);
    }
  }

  // Provider Failover (capability #128): owner-scoped failover policy register.
  // No traffic is routed or executed by this register. Mutations are
  // operator-and-above per the shared workspace route policy.
  if (path === "/api/provider-failover-policies" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as FailoverPolicyStatus | null;
    try {
      return json(await listFailoverPolicies(env, ownerId, { status: statusParam, limit: Number(url.searchParams.get("limit") ?? 50) }));
    } catch {
      return json({ error: "The failover policy register could not be loaded." }, 500);
    }
  }
  if (path === "/api/provider-failover-policies" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid failover policy is required." }, 400);
    const rawFallbacks = Array.isArray(body.fallback_providers)
      ? body.fallback_providers.filter((value): value is string => typeof value === "string")
      : typeof body.fallback_providers === "string"
        ? body.fallback_providers.split(",").map((value: string) => value.trim()).filter(Boolean)
        : [];
    try {
      const policy = await createFailoverPolicy(env, ownerId, actorSubject, {
        name: cleanText(body.name, 81),
        primaryProviderKey: cleanText(body.primary_provider_key, 65),
        fallbackProviders: rawFallbacks,
        triggerClass: (cleanText(body.trigger_class, 12) || "any") as FailoverTriggerClass,
        notes: cleanText(body.notes, 501)
      });
      return json({ policy }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        failover_policy_name_invalid: "A policy name of 1–80 characters is required.",
        failover_policy_primary_invalid: "A primary provider key of 2–64 characters is required.",
        failover_policy_notes_invalid: "The notes must be 500 characters or fewer.",
        failover_policy_trigger_invalid: "Choose a supported trigger class.",
        failover_policy_fallbacks_invalid: "Provide 1–10 valid fallback provider keys.",
        failover_policy_primary_in_fallbacks: "The primary provider cannot also be a fallback.",
        failover_policy_duplicate_fallback: "Fallback provider keys must be unique.",
        failover_policy_duplicate: "A policy with this name already exists."
      };
      return json({ error: messages[code] ?? "The failover policy could not be recorded." }, code === "failover_policy_duplicate" ? 409 : 400);
    }
  }
  const failoverPolicyEventsMatch = path.match(/^\/api\/provider-failover-policies\/([\w-]+)\/events$/);
  if (failoverPolicyEventsMatch && request.method === "GET") {
    const events = await listFailoverPolicyEvents(env, ownerId, failoverPolicyEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const failoverPolicyMatch = path.match(/^\/api\/provider-failover-policies\/([\w-]+)$/);
  if (failoverPolicyMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const policy = await updateFailoverPolicyStatus(env, ownerId, actorSubject, failoverPolicyMatch[1]!, {
        status: cleanText(body.status, 10) as FailoverPolicyStatus
      });
      if (!policy) return json({ error: "Failover policy not found." }, 404);
      return json({ policy });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        failover_policy_status_invalid: "Choose a supported policy status.",
        failover_policy_update_conflict: "The failover policy changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The failover policy could not be updated." }, code === "failover_policy_update_conflict" ? 409 : 400);
    }
  }

  // Model Evaluation (capability #129): owner-scoped point-in-time model
  // evaluation records. Nothing here invokes a model. Mutations are
  // operator-and-above per the shared workspace route policy.
  if (path === "/api/model-evaluations" && request.method === "GET") {
    try {
      return json(await listModelEvaluations(env, ownerId, {
        providerKey: url.searchParams.get("provider_key"),
        modelKey: url.searchParams.get("model_key"),
        dimension: url.searchParams.get("dimension") as ModelEvaluationDimension | null,
        limit: Number(url.searchParams.get("limit") ?? 100)
      }));
    } catch {
      return json({ error: "The model evaluation register could not be loaded." }, 500);
    }
  }
  if (path === "/api/model-evaluations" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid model evaluation is required." }, 400);
    try {
      const record = await recordModelEvaluation(env, ownerId, actorSubject, {
        providerKey: cleanText(body.provider_key, 65),
        modelKey: cleanText(body.model_key, 121),
        dimension: (cleanText(body.dimension, 12) || "other") as ModelEvaluationDimension,
        score: body.score === undefined || body.score === null || body.score === "" ? null : Number(body.score),
        verdict: (cleanText(body.verdict, 8) || "unknown") as ModelEvaluationVerdict,
        notes: cleanText(body.notes, 501)
      });
      return json({ record }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        model_evaluation_provider_invalid: "A provider key of 2–64 characters is required.",
        model_evaluation_model_invalid: "A model key of 1–120 characters is required.",
        model_evaluation_dimension_invalid: "Choose a supported evaluation dimension.",
        model_evaluation_score_invalid: "The score must be between 0 and 100 when provided.",
        model_evaluation_verdict_invalid: "Choose a supported verdict.",
        model_evaluation_notes_invalid: "The notes must be 500 characters or fewer."
      };
      return json({ error: messages[code] ?? "The model evaluation could not be recorded." }, 400);
    }
  }

  // Integration Failure Recovery (capability #138): owner-scoped recovery-case
  // register for MCP and external integration failures. External MCP execution
  // remains disabled by policy; nothing here dispatches or executes. Mutations
  // are operator-and-above per the shared workspace route policy.
  if (path === "/api/integration-recovery-cases" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as IntegrationRecoveryStatus | null;
    const classParam = url.searchParams.get("failure_class") as IntegrationFailureClass | null;
    try {
      return json(await listIntegrationRecoveryCases(env, ownerId, { status: statusParam, failureClass: classParam, limit: Number(url.searchParams.get("limit") ?? 50) }));
    } catch {
      return json({ error: "The integration recovery register could not be loaded." }, 500);
    }
  }
  if (path === "/api/integration-recovery-cases" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid recovery case is required." }, 400);
    try {
      const recoveryCase = await createIntegrationRecoveryCase(env, ownerId, actorSubject, {
        title: cleanText(body.title, 161),
        mcpServerId: body.mcp_server_id === null || body.mcp_server_id === "" ? null : cleanText(body.mcp_server_id, 129),
        failureClass: (cleanText(body.failure_class, 12) || "other") as IntegrationFailureClass,
        recoveryPlan: cleanText(body.recovery_plan, 2001)
      });
      return json({ case: recoveryCase }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        integration_recovery_title_invalid: "A case title of 1–160 characters is required.",
        integration_recovery_plan_invalid: "The recovery plan must be 2,000 characters or fewer.",
        integration_recovery_class_invalid: "Choose a supported failure class.",
        integration_recovery_server_invalid: "The server reference is invalid.",
        integration_recovery_server_not_found: "The server was not found in this workspace."
      };
      return json({ error: messages[code] ?? "The recovery case could not be recorded." }, code === "integration_recovery_server_not_found" ? 404 : 400);
    }
  }
  const integrationRecoveryEventsMatch = path.match(/^\/api\/integration-recovery-cases\/([\w-]+)\/events$/);
  if (integrationRecoveryEventsMatch && request.method === "GET") {
    const events = await listIntegrationRecoveryEvents(env, ownerId, integrationRecoveryEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const integrationRecoveryMatch = path.match(/^\/api\/integration-recovery-cases\/([\w-]+)$/);
  if (integrationRecoveryMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const recoveryCase = await updateIntegrationRecoveryStatus(env, ownerId, actorSubject, integrationRecoveryMatch[1]!, {
        status: cleanText(body.status, 14) as IntegrationRecoveryStatus,
        recoveryPlan: body.recovery_plan === undefined ? undefined : cleanText(body.recovery_plan, 2001)
      });
      if (!recoveryCase) return json({ error: "Recovery case not found." }, 404);
      return json({ case: recoveryCase });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        integration_recovery_status_invalid: "Choose a supported case status.",
        integration_recovery_plan_invalid: "The recovery plan must be 2,000 characters or fewer.",
        integration_recovery_update_conflict: "The recovery case changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The recovery case could not be updated." }, code === "integration_recovery_update_conflict" ? 409 : 400);
    }
  }

  // Integration Version Tracking (capability #139): owner-scoped version
  // records with lifecycle and append-only history. Nothing here installs,
  // upgrades or executes. Mutations are operator-and-above per the shared
  // workspace route policy.
  if (path === "/api/integration-versions" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as IntegrationVersionStatus | null;
    try {
      return json(await listIntegrationVersionRecords(env, ownerId, {
        mcpServerId: url.searchParams.get("mcp_server_id"), status: statusParam, limit: Number(url.searchParams.get("limit") ?? 50)
      }));
    } catch {
      return json({ error: "The integration version register could not be loaded." }, 500);
    }
  }
  if (path === "/api/integration-versions" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid version record is required." }, 400);
    try {
      const record = await createIntegrationVersionRecord(env, ownerId, actorSubject, {
        mcpServerId: body.mcp_server_id === null || body.mcp_server_id === "" ? null : cleanText(body.mcp_server_id, 129),
        versionRef: cleanText(body.version_ref, 81),
        changeSummary: cleanText(body.change_summary, 501)
      });
      return json({ record }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        integration_version_ref_invalid: "A version reference of 1–80 characters is required.",
        integration_version_summary_invalid: "The change summary must be 500 characters or fewer.",
        integration_version_server_invalid: "The server reference is invalid.",
        integration_version_server_not_found: "The server was not found in this workspace."
      };
      return json({ error: messages[code] ?? "The version record could not be recorded." }, code === "integration_version_server_not_found" ? 404 : 400);
    }
  }
  const integrationVersionEventsMatch = path.match(/^\/api\/integration-versions\/([\w-]+)\/events$/);
  if (integrationVersionEventsMatch && request.method === "GET") {
    const events = await listIntegrationVersionEvents(env, ownerId, integrationVersionEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const integrationVersionMatch = path.match(/^\/api\/integration-versions\/([\w-]+)$/);
  if (integrationVersionMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const record = await updateIntegrationVersionStatus(env, ownerId, actorSubject, integrationVersionMatch[1]!, {
        status: cleanText(body.status, 12) as IntegrationVersionStatus,
        changeSummary: body.change_summary === undefined ? undefined : cleanText(body.change_summary, 501)
      });
      if (!record) return json({ error: "Version record not found." }, 404);
      return json({ record });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        integration_version_status_invalid: "Choose a supported version status.",
        integration_version_summary_invalid: "The change summary must be 500 characters or fewer.",
        integration_version_update_conflict: "The version record changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The version record could not be updated." }, code === "integration_version_update_conflict" ? 409 : 400);
    }
  }

  // Predictive Risk Indicators (capability #149): deterministic, read-only
  // risk indicators derived from recorded operational signals. Not forecasts;
  // no model inference is performed.
  if (path === "/api/analytics/risk-indicators" && request.method === "GET") {
    try {
      return json(await getRiskIndicators(env, ownerId));
    } catch {
      return json({ error: "The risk indicator overview could not be loaded." }, 500);
    }
  }

  // Performance Benchmarking (capability #150): owner-scoped benchmark
  // records with deterministic improved/regressed verdicts derived on read.
  // Mutations are operator-and-above per the shared workspace route policy.
  if (path === "/api/performance-benchmarks" && request.method === "GET") {
    try {
      return json(await listBenchmarks(env, ownerId, {
        benchmarkKey: url.searchParams.get("benchmark_key"),
        benchmarkPeriod: url.searchParams.get("period"),
        limit: Number(url.searchParams.get("limit") ?? 100)
      }));
    } catch {
      return json({ error: "The benchmark register could not be loaded." }, 500);
    }
  }
  if (path === "/api/performance-benchmarks" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid benchmark record is required." }, 400);
    try {
      const record = await recordBenchmark(env, ownerId, actorSubject, {
        benchmarkKey: cleanText(body.benchmark_key, 81),
        subjectLabel: cleanText(body.subject_label, 121),
        baselineValue: Number(body.baseline_value),
        observedValue: Number(body.observed_value),
        higherIsBetter: body.higher_is_better === "1" || body.higher_is_better === 1 || body.higher_is_better === true,
        unit: cleanText(body.unit, 41),
        benchmarkPeriod: cleanText(body.benchmark_period, 21),
        notes: cleanText(body.notes, 501)
      });
      return json({ record }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        benchmark_key_invalid: "A benchmark key of 1–80 characters is required.",
        benchmark_subject_invalid: "The subject label must be 120 characters or fewer.",
        benchmark_baseline_invalid: "The baseline value must be a number.",
        benchmark_observed_invalid: "The observed value must be a number.",
        benchmark_unit_invalid: "The unit must be 40 characters or fewer.",
        benchmark_period_invalid: "A benchmark period of 1–20 characters is required.",
        benchmark_notes_invalid: "The notes must be 500 characters or fewer."
      };
      return json({ error: messages[code] ?? "The benchmark record could not be recorded." }, 400);
    }
  }

  // Resource Utilization Analytics (capability #151): deterministic, read-only
  // utilization analytics aggregated from the owner-scoped inventory, capacity
  // and provider-usage registers. Nothing is inferred beyond recorded values.
  if (path === "/api/analytics/resource-utilization" && request.method === "GET") {
    try {
      return json(await getResourceUtilization(env, ownerId));
    } catch {
      return json({ error: "The resource utilization overview could not be loaded." }, 500);
    }
  }

  // Custom Reports (capability #152): owner-scoped register of custom report
  // definitions with lifecycle and append-only history. Nothing here generates,
  // schedules or executes reports automatically. Mutations are
  // operator-and-above per the shared workspace route policy.
  if (path === "/api/custom-reports" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as CustomReportStatus | null;
    try {
      return json(await listCustomReportDefinitions(env, ownerId, { status: statusParam, limit: Number(url.searchParams.get("limit") ?? 50) }));
    } catch {
      return json({ error: "The custom report register could not be loaded." }, 500);
    }
  }
  if (path === "/api/custom-reports" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid custom report definition is required." }, 400);
    try {
      const definition = await createCustomReportDefinition(env, ownerId, actorSubject, {
        name: cleanText(body.name, 81),
        reportKey: cleanText(body.report_key, 61),
        description: cleanText(body.description, 501),
        scheduleHint: cleanText(body.schedule_hint, 81)
      });
      return json({ definition }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        custom_report_name_invalid: "A report name of 1–80 characters is required.",
        custom_report_key_invalid: "A report key of 1–60 characters is required.",
        custom_report_description_invalid: "The description must be 500 characters or fewer.",
        custom_report_schedule_invalid: "The schedule hint must be 80 characters or fewer.",
        custom_report_duplicate: "A report with this name already exists."
      };
      return json({ error: messages[code] ?? "The custom report could not be recorded." }, code === "custom_report_duplicate" ? 409 : 400);
    }
  }
  const customReportEventsMatch = path.match(/^\/api\/custom-reports\/([\w-]+)\/events$/);
  if (customReportEventsMatch && request.method === "GET") {
    const events = await listCustomReportEvents(env, ownerId, customReportEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const customReportMatch = path.match(/^\/api\/custom-reports\/([\w-]+)$/);
  if (customReportMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const definition = await updateCustomReportStatus(env, ownerId, actorSubject, customReportMatch[1]!, {
        status: cleanText(body.status, 8) as CustomReportStatus
      });
      if (!definition) return json({ error: "Custom report not found." }, 404);
      return json({ definition });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        custom_report_status_invalid: "Choose a supported report status.",
        custom_report_update_conflict: "The custom report changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The custom report could not be updated." }, code === "custom_report_update_conflict" ? 409 : 400);
    }
  }

  // Application Performance Monitoring (capability #155): owner-scoped
  // point-in-time application performance observations. Nothing here probes
  // or measures automatically. Mutations are operator-and-above per the
  // shared workspace route policy.
  if (path === "/api/application-performance" && request.method === "GET") {
    try {
      return json(await listApplicationPerformance(env, ownerId, {
        serviceName: url.searchParams.get("service_name"),
        observationPeriod: url.searchParams.get("period"),
        limit: Number(url.searchParams.get("limit") ?? 100)
      }));
    } catch {
      return json({ error: "The application performance register could not be loaded." }, 500);
    }
  }
  if (path === "/api/application-performance" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid performance observation is required." }, 400);
    try {
      const observation = await recordApplicationPerformanceObservation(env, ownerId, actorSubject, {
        serviceName: cleanText(body.service_name, 81),
        endpoint: cleanText(body.endpoint, 201),
        metric: (cleanText(body.metric, 12) || "latency") as ApplicationPerformanceMetric,
        value: Number(body.value),
        unit: cleanText(body.unit, 41),
        observationPeriod: cleanText(body.observation_period, 21),
        notes: cleanText(body.notes, 501)
      });
      return json({ observation }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        app_performance_service_invalid: "A service name of 1–80 characters is required.",
        app_performance_endpoint_invalid: "The endpoint must be 200 characters or fewer.",
        app_performance_metric_invalid: "Choose a supported metric.",
        app_performance_value_invalid: "The value must be a non-negative number.",
        app_performance_unit_invalid: "The unit must be 40 characters or fewer.",
        app_performance_period_invalid: "An observation period of 1–20 characters is required.",
        app_performance_notes_invalid: "The notes must be 500 characters or fewer."
      };
      return json({ error: messages[code] ?? "The performance observation could not be recorded." }, 400);
    }
  }

  // Infrastructure Monitoring (capability #156): owner-scoped register of
  // monitoring watch entries (which resources are under active monitoring,
  // expected severity posture, lifecycle) with append-only history. Nothing
  // here probes or measures anything. Mutations are operator-and-above per
  // the shared workspace route policy.
  if (path === "/api/infrastructure/watches" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as InfrastructureWatchStatus | null;
    try {
      return json(await listInfrastructureWatches(env, ownerId, { status: statusParam, limit: Number(url.searchParams.get("limit") ?? 50) }));
    } catch {
      return json({ error: "The infrastructure watch register could not be loaded." }, 500);
    }
  }
  if (path === "/api/infrastructure/watches" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid watch entry is required." }, 400);
    try {
      const entry = await createInfrastructureWatch(env, ownerId, actorSubject, {
        watchLabel: cleanText(body.watch_label, 81),
        resourceId: cleanText(body.resource_id, 256) || null,
        watchReason: cleanText(body.watch_reason, 501),
        expectedSeverity: (cleanText(body.expected_severity, 10) || "normal") as InfrastructureWatchSeverity
      });
      return json({ entry }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        infrastructure_watch_label_invalid: "A watch label of 1–80 characters is required.",
        infrastructure_watch_reason_invalid: "The watch reason must be 500 characters or fewer.",
        infrastructure_watch_severity_invalid: "Choose a supported expected severity.",
        infrastructure_watch_resource_not_found: "The referenced resource was not found in your inventory.",
        infrastructure_watch_duplicate: "A watch with this label already exists."
      };
      return json({ error: messages[code] ?? "The watch entry could not be recorded." }, code === "infrastructure_watch_duplicate" ? 409 : 400);
    }
  }
  const infrastructureWatchEventsMatch = path.match(/^\/api\/infrastructure\/watches\/([\w-]+)\/events$/);
  if (infrastructureWatchEventsMatch && request.method === "GET") {
    const events = await listInfrastructureWatchEvents(env, ownerId, infrastructureWatchEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const infrastructureWatchMatch = path.match(/^\/api\/infrastructure\/watches\/([\w-]+)$/);
  if (infrastructureWatchMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const entry = await updateInfrastructureWatchStatus(env, ownerId, actorSubject, infrastructureWatchMatch[1]!, {
        status: cleanText(body.status, 8) as InfrastructureWatchStatus
      });
      if (!entry) return json({ error: "Watch entry not found." }, 404);
      return json({ entry });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        infrastructure_watch_status_invalid: "Choose a supported watch status.",
        infrastructure_watch_update_conflict: "The watch entry changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The watch entry could not be updated." }, code === "infrastructure_watch_update_conflict" ? 409 : 400);
    }
  }

  // Error and Exception Tracking (capability #158): owner-scoped register of
  // explicitly recorded error occurrences with severity/status lifecycle,
  // recurrence counting and append-only history. Live automatic capture
  // remains owner-gated. Mutations are operator-and-above per the shared
  // workspace route policy.
  if (path === "/api/error-tracking" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as ErrorTrackingStatus | null;
    try {
      return json(await listErrorRecords(env, ownerId, {
        status: statusParam,
        source: url.searchParams.get("source"),
        limit: Number(url.searchParams.get("limit") ?? 50)
      }));
    } catch {
      return json({ error: "The error tracking register could not be loaded." }, 500);
    }
  }
  if (path === "/api/error-tracking" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid error record is required." }, 400);
    try {
      const record = await createErrorRecord(env, ownerId, actorSubject, {
        source: cleanText(body.source, 81),
        errorType: cleanText(body.error_type, 61),
        message: cleanText(body.message, 501),
        severity: (cleanText(body.severity, 10) || "medium") as ErrorTrackingSeverity,
        occurrenceCount: body.occurrence_count === undefined ? undefined : Number(body.occurrence_count)
      });
      return json({ record }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        error_tracking_source_invalid: "A source of 1–80 characters is required.",
        error_tracking_type_invalid: "An error type of 1–60 characters is required.",
        error_tracking_message_invalid: "The message must be 500 characters or fewer.",
        error_tracking_severity_invalid: "Choose a supported severity.",
        error_tracking_occurrences_invalid: "The occurrence count must be a positive integer."
      };
      return json({ error: messages[code] ?? "The error record could not be recorded." }, 400);
    }
  }
  const errorTrackingRecurrenceMatch = path.match(/^\/api\/error-tracking\/([\w-]+)\/recurrence$/);
  if (errorTrackingRecurrenceMatch && request.method === "POST") {
    try {
      const record = await bumpErrorRecurrence(env, ownerId, actorSubject, errorTrackingRecurrenceMatch[1]!);
      if (!record) return json({ error: "Error record not found." }, 404);
      return json({ record });
    } catch {
      return json({ error: "The recurrence could not be recorded." }, 409);
    }
  }
  const errorTrackingEventsMatch = path.match(/^\/api\/error-tracking\/([\w-]+)\/events$/);
  if (errorTrackingEventsMatch && request.method === "GET") {
    const events = await listErrorRecordEvents(env, ownerId, errorTrackingEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const errorTrackingMatch = path.match(/^\/api\/error-tracking\/([\w-]+)$/);
  if (errorTrackingMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const record = await updateErrorRecordStatus(env, ownerId, actorSubject, errorTrackingMatch[1]!, {
        status: cleanText(body.status, 12) as ErrorTrackingStatus
      });
      if (!record) return json({ error: "Error record not found." }, 404);
      return json({ record });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        error_tracking_status_invalid: "Choose a supported error status.",
        error_tracking_update_conflict: "The error record changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The error record could not be updated." }, code === "error_tracking_update_conflict" ? 409 : 400);
    }
  }

  // Root Cause Investigation (capability #161): owner-scoped register of
  // investigation cases opened by operators, optionally linked to owner-scoped
  // error records, with lifecycle and corrective action notes. Automated
  // diagnosis remains owner-gated. Mutations are operator-and-above per the
  // shared workspace route policy.
  if (path === "/api/root-cause-investigations" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as RootCauseStatus | null;
    try {
      return json(await listRootCauseCases(env, ownerId, { status: statusParam, limit: Number(url.searchParams.get("limit") ?? 50) }));
    } catch {
      return json({ error: "The investigation register could not be loaded." }, 500);
    }
  }
  if (path === "/api/root-cause-investigations" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid investigation case is required." }, 400);
    try {
      const investigation = await createRootCauseCase(env, ownerId, actorSubject, {
        title: cleanText(body.title, 121),
        summary: cleanText(body.summary, 1001),
        errorId: cleanText(body.error_id, 256) || null,
        correctiveAction: cleanText(body.corrective_action, 1001)
      });
      return json({ investigation }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        root_cause_title_invalid: "A title of 1–120 characters is required.",
        root_cause_summary_invalid: "The summary must be 1000 characters or fewer.",
        root_cause_corrective_invalid: "The corrective action must be 1000 characters or fewer.",
        root_cause_error_not_found: "The referenced error record was not found in your register."
      };
      return json({ error: messages[code] ?? "The investigation case could not be recorded." }, 400);
    }
  }
  const rootCauseEventsMatch = path.match(/^\/api\/root-cause-investigations\/([\w-]+)\/events$/);
  if (rootCauseEventsMatch && request.method === "GET") {
    const events = await listRootCauseEvents(env, ownerId, rootCauseEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const rootCauseMatch = path.match(/^\/api\/root-cause-investigations\/([\w-]+)$/);
  if (rootCauseMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const investigation = await updateRootCauseStatus(env, ownerId, actorSubject, rootCauseMatch[1]!, {
        status: cleanText(body.status, 14) as RootCauseStatus,
        correctiveAction: body.corrective_action === undefined ? "" : cleanText(body.corrective_action, 1001)
      });
      if (!investigation) return json({ error: "Investigation case not found." }, 404);
      return json({ investigation });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        root_cause_status_invalid: "Choose a supported investigation status.",
        root_cause_corrective_invalid: "The corrective action must be 1000 characters or fewer.",
        root_cause_update_conflict: "The investigation changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The investigation could not be updated." }, code === "root_cause_update_conflict" ? 409 : 400);
    }
  }

  // Reliability Objectives (capability #162): owner-scoped register of
  // SLO-style reliability objectives with metric, target value, comparison
  // direction and lifecycle. Automated measurement and enforcement remain
  // owner-gated. Mutations are operator-and-above per the shared workspace
  // route policy.
  if (path === "/api/reliability-objectives" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as ReliabilityObjectiveStatus | null;
    try {
      return json(await listReliabilityObjectives(env, ownerId, { status: statusParam, limit: Number(url.searchParams.get("limit") ?? 50) }));
    } catch {
      return json({ error: "The reliability objective register could not be loaded." }, 500);
    }
  }
  if (path === "/api/reliability-objectives" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid reliability objective is required." }, 400);
    try {
      const objective = await createReliabilityObjective(env, ownerId, actorSubject, {
        objectiveKey: cleanText(body.objective_key, 61),
        title: cleanText(body.title, 121),
        targetMetric: cleanText(body.target_metric, 24) as ReliabilityObjectiveMetric,
        targetValue: Number(body.target_value),
        comparison: (cleanText(body.comparison, 10) || "at_least") as ReliabilityObjectiveComparison,
        unit: cleanText(body.unit, 41)
      });
      return json({ objective }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        reliability_objective_key_invalid: "An objective key of 1–60 characters is required.",
        reliability_objective_title_invalid: "A title of 1–120 characters is required.",
        reliability_objective_metric_invalid: "Choose a supported target metric.",
        reliability_objective_value_invalid: "The target value must be a number.",
        reliability_objective_comparison_invalid: "Choose a supported comparison direction.",
        reliability_objective_unit_invalid: "The unit must be 40 characters or fewer.",
        reliability_objective_duplicate: "An objective with this key already exists."
      };
      return json({ error: messages[code] ?? "The reliability objective could not be recorded." }, code === "reliability_objective_duplicate" ? 409 : 400);
    }
  }
  const reliabilityObjectiveEventsMatch = path.match(/^\/api\/reliability-objectives\/([\w-]+)\/events$/);
  if (reliabilityObjectiveEventsMatch && request.method === "GET") {
    const events = await listReliabilityObjectiveEvents(env, ownerId, reliabilityObjectiveEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const reliabilityObjectiveMatch = path.match(/^\/api\/reliability-objectives\/([\w-]+)$/);
  if (reliabilityObjectiveMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const objective = await updateReliabilityObjectiveStatus(env, ownerId, actorSubject, reliabilityObjectiveMatch[1]!, {
        status: cleanText(body.status, 8) as ReliabilityObjectiveStatus
      });
      if (!objective) return json({ error: "Reliability objective not found." }, 404);
      return json({ objective });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        reliability_objective_status_invalid: "Choose a supported objective status.",
        reliability_objective_update_conflict: "The objective changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The reliability objective could not be updated." }, code === "reliability_objective_update_conflict" ? 409 : 400);
    }
  }

  // Regression Detection (capability #163): owner-scoped register of
  // regression alerts raised by operators, with lifecycle and optional
  // baseline references. Automated detection pipelines remain owner-gated;
  // nothing here computes or infers regressions automatically. Mutations are
  // operator-and-above per the shared workspace route policy.
  if (path === "/api/regression-alerts" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as RegressionAlertStatus | null;
    try {
      return json(await listRegressionAlerts(env, ownerId, {
        status: statusParam,
        benchmarkKey: url.searchParams.get("benchmark_key"),
        limit: Number(url.searchParams.get("limit") ?? 50)
      }));
    } catch {
      return json({ error: "The regression alert register could not be loaded." }, 500);
    }
  }
  if (path === "/api/regression-alerts" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid regression alert is required." }, 400);
    try {
      const alert = await createRegressionAlert(env, ownerId, actorSubject, {
        benchmarkKey: cleanText(body.benchmark_key, 81),
        alertTitle: cleanText(body.alert_title, 121),
        observedDelta: body.observed_delta === undefined || body.observed_delta === null || body.observed_delta === "" ? null : Number(body.observed_delta),
        baselineRef: cleanText(body.baseline_ref, 121),
        notes: cleanText(body.notes, 501)
      });
      return json({ alert }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        regression_alert_key_invalid: "A benchmark key of 1–80 characters is required.",
        regression_alert_title_invalid: "An alert title of 1–120 characters is required.",
        regression_alert_baseline_invalid: "The baseline reference must be 120 characters or fewer.",
        regression_alert_notes_invalid: "The notes must be 500 characters or fewer.",
        regression_alert_delta_invalid: "The observed delta must be a number."
      };
      return json({ error: messages[code] ?? "The regression alert could not be recorded." }, 400);
    }
  }
  const regressionAlertEventsMatch = path.match(/^\/api\/regression-alerts\/([\w-]+)\/events$/);
  if (regressionAlertEventsMatch && request.method === "GET") {
    const events = await listRegressionAlertEvents(env, ownerId, regressionAlertEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const regressionAlertMatch = path.match(/^\/api\/regression-alerts\/([\w-]+)$/);
  if (regressionAlertMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const alert = await updateRegressionAlertStatus(env, ownerId, actorSubject, regressionAlertMatch[1]!, {
        status: cleanText(body.status, 16) as RegressionAlertStatus
      });
      if (!alert) return json({ error: "Regression alert not found." }, 404);
      return json({ alert });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        regression_alert_status_invalid: "Choose a supported alert status.",
        regression_alert_update_conflict: "The regression alert changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The regression alert could not be updated." }, code === "regression_alert_update_conflict" ? 409 : 400);
    }
  }

  // Post-Release Verification (capability #164): owner-scoped register of
  // verification checklist items recorded by operators after a release or
  // deployment, with lifecycle (pending/passed/failed/skipped). Automated
  // post-release probes remain owner-gated. Mutations are operator-and-above
  // per the shared workspace route policy.
  if (path === "/api/post-release-verifications" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as PostReleaseVerificationStatus | null;
    try {
      return json(await listPostReleaseVerifications(env, ownerId, {
        status: statusParam,
        releaseRef: url.searchParams.get("release_ref"),
        limit: Number(url.searchParams.get("limit") ?? 50)
      }));
    } catch {
      return json({ error: "The post-release verification register could not be loaded." }, 500);
    }
  }
  if (path === "/api/post-release-verifications" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid verification item is required." }, 400);
    try {
      const verification = await createPostReleaseVerification(env, ownerId, actorSubject, {
        releaseRef: cleanText(body.release_ref, 121),
        checkItem: cleanText(body.check_item, 201),
        expectedResult: cleanText(body.expected_result, 501),
        notes: cleanText(body.notes, 501)
      });
      return json({ verification }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        post_release_ref_invalid: "A release reference of 1–120 characters is required.",
        post_release_check_invalid: "A check item of 1–200 characters is required.",
        post_release_expected_invalid: "The expected result must be 500 characters or fewer.",
        post_release_notes_invalid: "The notes must be 500 characters or fewer."
      };
      return json({ error: messages[code] ?? "The verification item could not be recorded." }, 400);
    }
  }
  const postReleaseVerificationEventsMatch = path.match(/^\/api\/post-release-verifications\/([\w-]+)\/events$/);
  if (postReleaseVerificationEventsMatch && request.method === "GET") {
    const events = await listPostReleaseVerificationEvents(env, ownerId, postReleaseVerificationEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const postReleaseVerificationMatch = path.match(/^\/api\/post-release-verifications\/([\w-]+)$/);
  if (postReleaseVerificationMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const verification = await updatePostReleaseVerificationStatus(env, ownerId, actorSubject, postReleaseVerificationMatch[1]!, {
        status: cleanText(body.status, 8) as PostReleaseVerificationStatus,
        notes: body.notes === undefined ? "" : cleanText(body.notes, 501)
      });
      if (!verification) return json({ error: "Verification item not found." }, 404);
      return json({ verification });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        post_release_verification_status_invalid: "Choose a supported verification status.",
        post_release_notes_invalid: "The notes must be 500 characters or fewer.",
        post_release_verification_update_conflict: "The verification changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The verification could not be updated." }, code === "post_release_verification_update_conflict" ? 409 : 400);
    }
  }

  // Data Retention Policies (capability #183): owner-scoped register of data
  // retention policies (domain, window in days, intended action, lifecycle).
  // Policy register only — automatic enforcement, archival or deletion
  // execution remains owner-gated; nothing here deletes, archives or purges
  // anything. Mutations are operator-and-above per the shared workspace route
  // policy.
  if (path === "/api/retention-policies" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as DataRetentionStatus | null;
    try {
      return json(await listRetentionPolicies(env, ownerId, {
        status: statusParam,
        dataDomain: url.searchParams.get("data_domain"),
        limit: Number(url.searchParams.get("limit") ?? 50)
      }));
    } catch {
      return json({ error: "The retention policy register could not be loaded." }, 500);
    }
  }
  if (path === "/api/retention-policies" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid retention policy is required." }, 400);
    try {
      const policy = await createRetentionPolicy(env, ownerId, actorSubject, {
        policyKey: cleanText(body.policy_key, 61),
        dataDomain: cleanText(body.data_domain, 81),
        retentionDays: Number(body.retention_days),
        retentionAction: (cleanText(body.retention_action, 20) || "retain") as DataRetentionAction,
        notes: cleanText(body.notes, 501)
      });
      return json({ policy }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        retention_policy_key_invalid: "A policy key of 1–60 characters is required.",
        retention_policy_domain_invalid: "A data domain of 1–80 characters is required.",
        retention_policy_days_invalid: "The retention window must be a positive integer number of days.",
        retention_policy_action_invalid: "Choose a supported retention action.",
        retention_policy_notes_invalid: "The notes must be 500 characters or fewer.",
        retention_policy_duplicate: "A policy with this key already exists."
      };
      return json({ error: messages[code] ?? "The retention policy could not be recorded." }, code === "retention_policy_duplicate" ? 409 : 400);
    }
  }
  const retentionPolicyEventsMatch = path.match(/^\/api\/retention-policies\/([\w-]+)\/events$/);
  if (retentionPolicyEventsMatch && request.method === "GET") {
    const events = await listRetentionPolicyEvents(env, ownerId, retentionPolicyEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const retentionPolicyMatch = path.match(/^\/api\/retention-policies\/([\w-]+)$/);
  if (retentionPolicyMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const policy = await updateRetentionPolicyStatus(env, ownerId, actorSubject, retentionPolicyMatch[1]!, {
        status: cleanText(body.status, 8) as DataRetentionStatus
      });
      if (!policy) return json({ error: "Retention policy not found." }, 404);
      return json({ policy });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        retention_policy_status_invalid: "Choose a supported policy status.",
        retention_policy_update_conflict: "The retention policy changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The retention policy could not be updated." }, code === "retention_policy_update_conflict" ? 409 : 400);
    }
  }

  // Release Readiness Checklist (capability #188): owner-scoped register of
  // readiness criteria per release reference. The per-release verdict
  // (ready/blocked/in_progress) is derived deterministically on read from the
  // recorded criteria. Deployment execution remains owner-gated; nothing here
  // deploys or releases anything. Mutations are operator-and-above per the
  // shared workspace route policy.
  if (path === "/api/release-readiness" && request.method === "GET") {
    try {
      return json(await listReleaseReadiness(env, ownerId, {
        releaseRef: url.searchParams.get("release_ref"),
        limit: Number(url.searchParams.get("limit") ?? 100)
      }));
    } catch {
      return json({ error: "The release readiness register could not be loaded." }, 500);
    }
  }
  if (path === "/api/release-readiness" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid readiness criterion is required." }, 400);
    try {
      const criterion = await createReleaseReadinessCriterion(env, ownerId, actorSubject, {
        releaseRef: cleanText(body.release_ref, 121),
        criterionKey: cleanText(body.criterion_key, 61),
        criterionLabel: cleanText(body.criterion_label, 201),
        category: (cleanText(body.category, 14) || "quality") as ReleaseReadinessCategory,
        required: !(body.required === "0" || body.required === 0 || body.required === false || body.required === "false"),
        notes: cleanText(body.notes, 501)
      });
      return json({ criterion }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        release_readiness_ref_invalid: "A release reference of 1–120 characters is required.",
        release_readiness_key_invalid: "A criterion key of 1–60 characters is required.",
        release_readiness_label_invalid: "The criterion label must be 200 characters or fewer.",
        release_readiness_category_invalid: "Choose a supported category.",
        release_readiness_notes_invalid: "The notes must be 500 characters or fewer.",
        release_readiness_duplicate: "This criterion already exists for the release."
      };
      return json({ error: messages[code] ?? "The readiness criterion could not be recorded." }, code === "release_readiness_duplicate" ? 409 : 400);
    }
  }
  const releaseReadinessEventsMatch = path.match(/^\/api\/release-readiness\/([\w-]+)\/events$/);
  if (releaseReadinessEventsMatch && request.method === "GET") {
    const events = await listReleaseReadinessEvents(env, ownerId, releaseReadinessEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const releaseReadinessMatch = path.match(/^\/api\/release-readiness\/([\w-]+)$/);
  if (releaseReadinessMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const criterion = await updateReleaseReadinessCriterionStatus(env, ownerId, actorSubject, releaseReadinessMatch[1]!, {
        status: cleanText(body.status, 16) as ReleaseReadinessStatus
      });
      if (!criterion) return json({ error: "Readiness criterion not found." }, 404);
      return json({ criterion });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        release_readiness_status_invalid: "Choose a supported criterion status.",
        release_readiness_update_conflict: "The criterion changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The criterion could not be updated." }, code === "release_readiness_update_conflict" ? 409 : 400);
    }
  }

  // Deployment History (capability #189): owner-scoped register of release
  // deployment history entries (release reference, environment, outcome).
  // Entries are immutable point-in-time history: no update or delete route
  // exists at any layer. Live deployment execution remains owner-gated;
  // nothing here deploys anything. Mutations are operator-and-above per the
  // shared workspace route policy.
  if (path === "/api/release-deployments" && request.method === "GET") {
    try {
      return json(await listReleaseDeploymentHistory(env, ownerId, {
        releaseRef: url.searchParams.get("release_ref"),
        environment: url.searchParams.get("environment"),
        limit: Number(url.searchParams.get("limit") ?? 100)
      }));
    } catch {
      return json({ error: "The deployment history could not be loaded." }, 500);
    }
  }
  if (path === "/api/release-deployments" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid deployment history entry is required." }, 400);
    try {
      const entry = await recordReleaseDeployment(env, ownerId, actorSubject, {
        releaseRef: cleanText(body.release_ref, 121),
        environment: cleanText(body.environment, 41),
        outcome: cleanText(body.outcome, 12) as DeploymentOutcome,
        notes: cleanText(body.notes, 501)
      });
      return json({ entry }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        deployment_history_ref_invalid: "A release reference of 1–120 characters is required.",
        deployment_history_environment_invalid: "An environment of 1–40 characters is required.",
        deployment_history_outcome_invalid: "Choose a supported outcome (success/failed/rolled_back).",
        deployment_history_notes_invalid: "The notes must be 500 characters or fewer."
      };
      return json({ error: messages[code] ?? "The deployment history entry could not be recorded." }, 400);
    }
  }

  // Post-Deployment Assessment (capability #195): owner-scoped register of
  // the operator's judgment about a release deployment (pending_review →
  // healthy/degraded/incident) with findings and a follow-up flag. Automated
  // assessment remains owner-gated; nothing here evaluates anything
  // automatically. Mutations are operator-and-above per the shared workspace
  // route policy.
  if (path === "/api/post-deployment-assessments" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as PostDeploymentAssessmentStatus | null;
    try {
      return json(await listPostDeploymentAssessments(env, ownerId, {
        status: statusParam,
        releaseRef: url.searchParams.get("release_ref"),
        limit: Number(url.searchParams.get("limit") ?? 50)
      }));
    } catch {
      return json({ error: "The post-deployment assessment register could not be loaded." }, 500);
    }
  }
  if (path === "/api/post-deployment-assessments" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid assessment is required." }, 400);
    try {
      const assessment = await createPostDeploymentAssessment(env, ownerId, actorSubject, {
        releaseRef: cleanText(body.release_ref, 121),
        environment: cleanText(body.environment, 41),
        findings: cleanText(body.findings, 1001),
        followUpRequired: body.follow_up_required === "1" || body.follow_up_required === 1 || body.follow_up_required === true
      });
      return json({ assessment }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        post_deployment_ref_invalid: "A release reference of 1–120 characters is required.",
        post_deployment_environment_invalid: "An environment of 1–40 characters is required.",
        post_deployment_findings_invalid: "The findings must be 1000 characters or fewer."
      };
      return json({ error: messages[code] ?? "The assessment could not be recorded." }, 400);
    }
  }
  const postDeploymentAssessmentEventsMatch = path.match(/^\/api\/post-deployment-assessments\/([\w-]+)\/events$/);
  if (postDeploymentAssessmentEventsMatch && request.method === "GET") {
    const events = await listPostDeploymentAssessmentEvents(env, ownerId, postDeploymentAssessmentEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const postDeploymentAssessmentMatch = path.match(/^\/api\/post-deployment-assessments\/([\w-]+)$/);
  if (postDeploymentAssessmentMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const assessment = await updatePostDeploymentAssessmentStatus(env, ownerId, actorSubject, postDeploymentAssessmentMatch[1]!, {
        status: cleanText(body.status, 16) as PostDeploymentAssessmentStatus
      });
      if (!assessment) return json({ error: "Assessment not found." }, 404);
      return json({ assessment });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        post_deployment_assessment_status_invalid: "Choose a supported assessment status.",
        post_deployment_assessment_update_conflict: "The assessment changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The assessment could not be updated." }, code === "post_deployment_assessment_update_conflict" ? 409 : 400);
    }
  }

  // Recovery Plan Registry (capability #197): owner-scoped register of
  // recovery plans for critical resources and functions, with scope, recovery
  // targets and lifecycle. Automated recovery execution remains owner-gated;
  // nothing here executes, restores or fails over anything. Mutations are
  // operator-and-above per the shared workspace route policy.
  if (path === "/api/recovery-plans" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as RecoveryPlanStatus | null;
    try {
      return json(await listRecoveryPlans(env, ownerId, { status: statusParam, limit: Number(url.searchParams.get("limit") ?? 50) }));
    } catch {
      return json({ error: "The recovery plan register could not be loaded." }, 500);
    }
  }
  if (path === "/api/recovery-plans" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid recovery plan is required." }, 400);
    try {
      const plan = await createRecoveryPlan(env, ownerId, actorSubject, {
        planKey: cleanText(body.plan_key, 61),
        title: cleanText(body.title, 161),
        scope: cleanText(body.scope, 1001),
        targetRecoveryTime: cleanText(body.target_recovery_time, 81),
        targetDataLoss: cleanText(body.target_data_loss, 81)
      });
      return json({ plan }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        recovery_plan_key_invalid: "A plan key of 1–60 characters is required.",
        recovery_plan_title_invalid: "A title of 1–160 characters is required.",
        recovery_plan_scope_invalid: "The scope must be 1000 characters or fewer.",
        recovery_plan_rto_invalid: "The recovery time target must be 80 characters or fewer.",
        recovery_plan_rpo_invalid: "The data loss target must be 80 characters or fewer.",
        recovery_plan_duplicate: "A plan with this key already exists."
      };
      return json({ error: messages[code] ?? "The recovery plan could not be recorded." }, code === "recovery_plan_duplicate" ? 409 : 400);
    }
  }
  const recoveryPlanEventsMatch = path.match(/^\/api\/recovery-plans\/([\w-]+)\/events$/);
  if (recoveryPlanEventsMatch && request.method === "GET") {
    const events = await listRecoveryPlanEvents(env, ownerId, recoveryPlanEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const recoveryPlanMatch = path.match(/^\/api\/recovery-plans\/([\w-]+)$/);
  if (recoveryPlanMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const plan = await updateRecoveryPlanStatus(env, ownerId, actorSubject, recoveryPlanMatch[1]!, {
        status: cleanText(body.status, 12) as RecoveryPlanStatus
      });
      if (!plan) return json({ error: "Recovery plan not found." }, 404);
      return json({ plan });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        recovery_plan_status_invalid: "Choose a supported plan status.",
        recovery_plan_update_conflict: "The recovery plan changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The recovery plan could not be updated." }, code === "recovery_plan_update_conflict" ? 409 : 400);
    }
  }

  // Business Continuity Planning (capability #199): owner-scoped register of
  // organization-level business continuity plans with coverage period,
  // objectives and strategy notes. Complements the recovery plan registry.
  // Automated plan activation or execution remains owner-gated; nothing here
  // activates or executes anything. Mutations are operator-and-above per the
  // shared workspace route policy.
  if (path === "/api/business-continuity-plans" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as BusinessContinuityStatus | null;
    try {
      return json(await listBusinessContinuityPlans(env, ownerId, { status: statusParam, limit: Number(url.searchParams.get("limit") ?? 50) }));
    } catch {
      return json({ error: "The business continuity plan register could not be loaded." }, 500);
    }
  }
  if (path === "/api/business-continuity-plans" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid business continuity plan is required." }, 400);
    try {
      const plan = await createBusinessContinuityPlan(env, ownerId, actorSubject, {
        planKey: cleanText(body.plan_key, 61),
        title: cleanText(body.title, 161),
        coveragePeriod: cleanText(body.coverage_period, 81),
        objectives: cleanText(body.objectives, 1001),
        strategyNotes: cleanText(body.strategy_notes, 2001)
      });
      return json({ plan }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        business_continuity_key_invalid: "A plan key of 1–60 characters is required.",
        business_continuity_title_invalid: "A title of 1–160 characters is required.",
        business_continuity_coverage_invalid: "The coverage period must be 80 characters or fewer.",
        business_continuity_objectives_invalid: "The objectives must be 1000 characters or fewer.",
        business_continuity_strategy_invalid: "The strategy notes must be 2000 characters or fewer.",
        business_continuity_duplicate: "A plan with this key already exists."
      };
      return json({ error: messages[code] ?? "The business continuity plan could not be recorded." }, code === "business_continuity_duplicate" ? 409 : 400);
    }
  }
  const businessContinuityEventsMatch = path.match(/^\/api\/business-continuity-plans\/([\w-]+)\/events$/);
  if (businessContinuityEventsMatch && request.method === "GET") {
    const events = await listBusinessContinuityEvents(env, ownerId, businessContinuityEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const businessContinuityMatch = path.match(/^\/api\/business-continuity-plans\/([\w-]+)$/);
  if (businessContinuityMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const plan = await updateBusinessContinuityStatus(env, ownerId, actorSubject, businessContinuityMatch[1]!, {
        status: cleanText(body.status, 10) as BusinessContinuityStatus
      });
      if (!plan) return json({ error: "Business continuity plan not found." }, 404);
      return json({ plan });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        business_continuity_status_invalid: "Choose a supported plan status.",
        business_continuity_update_conflict: "The business continuity plan changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The business continuity plan could not be updated." }, code === "business_continuity_update_conflict" ? 409 : 400);
    }
  }

  // Critical Resource Prioritization (capability #200): owner-scoped register
  // ranking critical resources and functions by priority tier (1 = most
  // critical) with a criticality rationale. Automated re-prioritization
  // remains owner-gated; nothing reorders, scales or protects anything
  // automatically. Mutations are operator-and-above per the shared workspace
  // route policy.
  if (path === "/api/critical-resource-priorities" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as CriticalResourcePriorityStatus | null;
    try {
      return json(await listCriticalResourcePriorities(env, ownerId, { status: statusParam, limit: Number(url.searchParams.get("limit") ?? 50) }));
    } catch {
      return json({ error: "The critical resource priority register could not be loaded." }, 500);
    }
  }
  if (path === "/api/critical-resource-priorities" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid priority entry is required." }, 400);
    try {
      const priority = await createCriticalResourcePriority(env, ownerId, actorSubject, {
        resourceLabel: cleanText(body.resource_label, 121),
        resourceId: cleanText(body.resource_id, 256) || null,
        priorityTier: Number(body.priority_tier),
        criticalityRationale: cleanText(body.criticality_rationale, 501)
      });
      return json({ priority }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        critical_resource_label_invalid: "A resource label of 1–120 characters is required.",
        critical_resource_tier_invalid: "The priority tier must be an integer from 1 (most critical) to 5.",
        critical_resource_rationale_invalid: "The criticality rationale must be 500 characters or fewer.",
        critical_resource_resource_not_found: "The referenced resource was not found in your inventory.",
        critical_resource_duplicate: "An entry with this label already exists."
      };
      return json({ error: messages[code] ?? "The priority entry could not be recorded." }, code === "critical_resource_duplicate" ? 409 : 400);
    }
  }
  const criticalResourcePriorityEventsMatch = path.match(/^\/api\/critical-resource-priorities\/([\w-]+)\/events$/);
  if (criticalResourcePriorityEventsMatch && request.method === "GET") {
    const events = await listCriticalResourcePriorityEvents(env, ownerId, criticalResourcePriorityEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const criticalResourcePriorityMatch = path.match(/^\/api\/critical-resource-priorities\/([\w-]+)$/);
  if (criticalResourcePriorityMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const priority = await updateCriticalResourcePriorityStatus(env, ownerId, actorSubject, criticalResourcePriorityMatch[1]!, {
        status: cleanText(body.status, 8) as CriticalResourcePriorityStatus
      });
      if (!priority) return json({ error: "Priority entry not found." }, 404);
      return json({ priority });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        critical_resource_status_invalid: "Choose a supported priority status.",
        critical_resource_update_conflict: "The priority entry changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The priority entry could not be updated." }, code === "critical_resource_update_conflict" ? 409 : 400);
    }
  }

  // Incident Recovery Coordination (capability #201): owner-scoped register of
  // recovery coordination records for incidents, tracking the coordination
  // effort through a recovery-specific phase lifecycle (assessment →
  // stabilization → recovery → validation → closed). Automated coordination,
  // paging or failover remains owner-gated; nothing here pages, coordinates
  // externally or fails over anything. Mutations are operator-and-above per
  // the shared workspace route policy.
  if (path === "/api/incident-recovery-coordination" && request.method === "GET") {
    const phaseParam = url.searchParams.get("phase") as IncidentRecoveryPhase | null;
    try {
      return json(await listIncidentRecoveryRecords(env, ownerId, {
        phase: phaseParam,
        incidentRef: url.searchParams.get("incident_ref"),
        limit: Number(url.searchParams.get("limit") ?? 50)
      }));
    } catch {
      return json({ error: "The incident recovery coordination register could not be loaded." }, 500);
    }
  }
  if (path === "/api/incident-recovery-coordination" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid coordination record is required." }, 400);
    try {
      const record = await createIncidentRecoveryRecord(env, ownerId, actorSubject, {
        incidentRef: cleanText(body.incident_ref, 121),
        coordinationTitle: cleanText(body.coordination_title, 161),
        assignedTo: cleanText(body.assigned_to, 121),
        notes: cleanText(body.notes, 1001)
      });
      return json({ record }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        incident_recovery_ref_invalid: "An incident reference of 1–120 characters is required.",
        incident_recovery_title_invalid: "A coordination title of 1–160 characters is required.",
        incident_recovery_assignee_invalid: "The assignee must be 120 characters or fewer.",
        incident_recovery_notes_invalid: "The notes must be 1000 characters or fewer."
      };
      return json({ error: messages[code] ?? "The coordination record could not be recorded." }, 400);
    }
  }
  const incidentRecoveryEventsMatch = path.match(/^\/api\/incident-recovery-coordination\/([\w-]+)\/events$/);
  if (incidentRecoveryEventsMatch && request.method === "GET") {
    const events = await listIncidentRecoveryEvents(env, ownerId, incidentRecoveryEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const incidentRecoveryMatch = path.match(/^\/api\/incident-recovery-coordination\/([\w-]+)$/);
  if (incidentRecoveryMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid phase update is required." }, 400);
    try {
      const record = await updateIncidentRecoveryPhase(env, ownerId, actorSubject, incidentRecoveryMatch[1]!, {
        phase: cleanText(body.phase, 16) as IncidentRecoveryPhase
      });
      if (!record) return json({ error: "Coordination record not found." }, 404);
      return json({ record });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        incident_recovery_phase_invalid: "Choose a supported recovery phase.",
        incident_recovery_update_conflict: "The coordination record changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The coordination record could not be updated." }, code === "incident_recovery_update_conflict" ? 409 : 400);
    }
  }

  // Execution Budget Management (capability #72): owner-scoped register of
  // execution budgets for agent/orchestration work. Budget register only —
  // automatic enforcement (blocking or throttling executions that exceed a
  // budget) remains owner-gated; nothing here measures usage against
  // budgets, blocks or throttles anything. Mutations are operator-and-above
  // per the shared workspace route policy.
  if (path === "/api/execution-budgets" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as ExecutionBudgetStatus | null;
    try {
      return json(await listExecutionBudgets(env, ownerId, { status: statusParam, limit: Number(url.searchParams.get("limit") ?? 50) }));
    } catch {
      return json({ error: "The execution budget register could not be loaded." }, 500);
    }
  }
  if (path === "/api/execution-budgets" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid execution budget is required." }, 400);
    try {
      const budget = await createExecutionBudget(env, ownerId, actorSubject, {
        budgetKey: cleanText(body.budget_key, 61),
        scopeLabel: cleanText(body.scope_label, 121),
        budgetLimit: Number(body.budget_limit),
        period: (cleanText(body.period, 10) || "per_run") as ExecutionBudgetPeriod,
        unit: cleanText(body.unit, 41) || "units"
      });
      return json({ budget }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        execution_budget_key_invalid: "A budget key of 1–60 characters is required.",
        execution_budget_scope_invalid: "The scope label must be 120 characters or fewer.",
        execution_budget_limit_invalid: "The budget limit must be a positive number.",
        execution_budget_period_invalid: "Choose a supported period.",
        execution_budget_unit_invalid: "The unit must be 1–40 characters.",
        execution_budget_duplicate: "A budget with this key already exists."
      };
      return json({ error: messages[code] ?? "The execution budget could not be recorded." }, code === "execution_budget_duplicate" ? 409 : 400);
    }
  }
  const executionBudgetEventsMatch = path.match(/^\/api\/execution-budgets\/([\w-]+)\/events$/);
  if (executionBudgetEventsMatch && request.method === "GET") {
    const events = await listExecutionBudgetEvents(env, ownerId, executionBudgetEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const executionBudgetMatch = path.match(/^\/api\/execution-budgets\/([\w-]+)$/);
  if (executionBudgetMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const budget = await updateExecutionBudgetStatus(env, ownerId, actorSubject, executionBudgetMatch[1]!, {
        status: cleanText(body.status, 8) as ExecutionBudgetStatus
      });
      if (!budget) return json({ error: "Execution budget not found." }, 404);
      return json({ budget });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        execution_budget_status_invalid: "Choose a supported budget status.",
        execution_budget_update_conflict: "The execution budget changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The execution budget could not be updated." }, code === "execution_budget_update_conflict" ? 409 : 400);
    }
  }

  // Customizable Dashboard (capability #205): owner-scoped register of
  // dashboard widgets configuring the operator's dashboard layout (key,
  // source module, position, visibility lifecycle). Layout configuration
  // only — module data renders through the existing canonical views, so no
  // duplicate records are created. Automated layout changes remain
  // owner-gated. Mutations are operator-and-above per the shared workspace
  // route policy.
  if (path === "/api/dashboard-widgets" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as DashboardWidgetStatus | null;
    try {
      return json(await listDashboardWidgets(env, ownerId, { status: statusParam, limit: Number(url.searchParams.get("limit") ?? 50) }));
    } catch {
      return json({ error: "The dashboard widget register could not be loaded." }, 500);
    }
  }
  if (path === "/api/dashboard-widgets" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid dashboard widget is required." }, 400);
    try {
      const widget = await createDashboardWidget(env, ownerId, actorSubject, {
        widgetKey: cleanText(body.widget_key, 61),
        widgetTitle: cleanText(body.widget_title, 121),
        sourceModule: cleanText(body.source_module, 81),
        position: body.position === undefined ? undefined : Number(body.position),
        configJson: cleanText(body.config_json, 2001)
      });
      return json({ widget }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        dashboard_widget_key_invalid: "A widget key of 1–60 characters is required.",
        dashboard_widget_title_invalid: "A widget title of 1–120 characters is required.",
        dashboard_widget_source_invalid: "A source module of 1–80 characters is required.",
        dashboard_widget_position_invalid: "The position must be a non-negative integer.",
        dashboard_widget_config_invalid: "The widget configuration must be valid JSON of 2000 characters or fewer.",
        dashboard_widget_duplicate: "A widget with this key already exists."
      };
      return json({ error: messages[code] ?? "The dashboard widget could not be recorded." }, code === "dashboard_widget_duplicate" ? 409 : 400);
    }
  }
  const dashboardWidgetEventsMatch = path.match(/^\/api\/dashboard-widgets\/([\w-]+)\/events$/);
  if (dashboardWidgetEventsMatch && request.method === "GET") {
    const events = await listDashboardWidgetEvents(env, ownerId, dashboardWidgetEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const dashboardWidgetMatch = path.match(/^\/api\/dashboard-widgets\/([\w-]+)$/);
  if (dashboardWidgetMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const widget = await updateDashboardWidgetStatus(env, ownerId, actorSubject, dashboardWidgetMatch[1]!, {
        status: cleanText(body.status, 8) as DashboardWidgetStatus
      });
      if (!widget) return json({ error: "Dashboard widget not found." }, 404);
      return json({ widget });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        dashboard_widget_status_invalid: "Choose a supported widget status.",
        dashboard_widget_update_conflict: "The dashboard widget changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The dashboard widget could not be updated." }, code === "dashboard_widget_update_conflict" ? 409 : 400);
    }
  }

  // Contextual Help and Documentation (capability #213): owner-scoped register
  // of operator-authored help and documentation entries scoped to a view,
  // with draft/published/archived lifecycle. Nothing here generates, infers
  // or auto-populates help content; automated content generation remains
  // owner-gated. Mutations are operator-and-above per the shared workspace
  // route policy.
  if (path === "/api/contextual-help" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as ContextualHelpStatus | null;
    try {
      return json(await listContextualHelpEntries(env, ownerId, {
        status: statusParam,
        viewScope: url.searchParams.get("view_scope"),
        limit: Number(url.searchParams.get("limit") ?? 50)
      }));
    } catch {
      return json({ error: "The contextual help register could not be loaded." }, 500);
    }
  }
  if (path === "/api/contextual-help" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid help entry is required." }, 400);
    try {
      const entry = await createContextualHelpEntry(env, ownerId, actorSubject, {
        entryKey: cleanText(body.entry_key, 61),
        viewScope: cleanText(body.view_scope, 41),
        title: cleanText(body.title, 161),
        body: cleanText(body.body, 4001)
      });
      return json({ entry }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        contextual_help_key_invalid: "An entry key of 1–60 characters is required.",
        contextual_help_scope_invalid: "A view scope of 1–40 characters is required.",
        contextual_help_title_invalid: "A title of 1–160 characters is required.",
        contextual_help_body_invalid: "The body must be 4000 characters or fewer.",
        contextual_help_duplicate: "An entry with this key already exists."
      };
      return json({ error: messages[code] ?? "The help entry could not be recorded." }, code === "contextual_help_duplicate" ? 409 : 400);
    }
  }
  const contextualHelpEventsMatch = path.match(/^\/api\/contextual-help\/([\w-]+)\/events$/);
  if (contextualHelpEventsMatch && request.method === "GET") {
    const events = await listContextualHelpEvents(env, ownerId, contextualHelpEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const contextualHelpMatch = path.match(/^\/api\/contextual-help\/([\w-]+)$/);
  if (contextualHelpMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const entry = await updateContextualHelpStatus(env, ownerId, actorSubject, contextualHelpMatch[1]!, {
        status: cleanText(body.status, 10) as ContextualHelpStatus
      });
      if (!entry) return json({ error: "Help entry not found." }, 404);
      return json({ entry });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        contextual_help_status_invalid: "Choose a supported entry status.",
        contextual_help_update_conflict: "The help entry changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The help entry could not be updated." }, code === "contextual_help_update_conflict" ? 409 : 400);
    }
  }

  // Webhook Management (capability #219): owner-scoped register of webhook
  // endpoint configurations (https targets only, event types, lifecycle).
  // Register only — actual delivery, signing or re-attempt execution remains
  // owner-gated; nothing here sends HTTP requests, probes targets or
  // delivers anything, and target URLs are never fetched. Mutations are
  // operator-and-above per the shared workspace route policy.
  if (path === "/api/webhook-endpoints" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as WebhookEndpointStatus | null;
    try {
      return json(await listWebhookEndpoints(env, ownerId, { status: statusParam, limit: Number(url.searchParams.get("limit") ?? 50) }));
    } catch {
      return json({ error: "The webhook endpoint register could not be loaded." }, 500);
    }
  }
  if (path === "/api/webhook-endpoints" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid webhook endpoint is required." }, 400);
    try {
      const endpoint = await createWebhookEndpoint(env, ownerId, actorSubject, {
        webhookKey: cleanText(body.webhook_key, 61),
        webhookName: cleanText(body.webhook_name, 121),
        targetUrl: cleanText(body.target_url, 501),
        eventTypes: cleanText(body.event_types, 1001)
      });
      return json({ endpoint }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        webhook_key_invalid: "A webhook key of 1–60 characters is required.",
        webhook_name_invalid: "A webhook name of 1–120 characters is required.",
        webhook_url_invalid: "A target URL of 1–500 characters is required.",
        webhook_url_not_https: "Webhook target URLs must use https.",
        webhook_events_invalid: "The event types must be 1000 characters or fewer.",
        webhook_duplicate: "An endpoint with this key already exists."
      };
      return json({ error: messages[code] ?? "The webhook endpoint could not be recorded." }, code === "webhook_duplicate" ? 409 : 400);
    }
  }
  const webhookEndpointEventsMatch = path.match(/^\/api\/webhook-endpoints\/([\w-]+)\/events$/);
  if (webhookEndpointEventsMatch && request.method === "GET") {
    const events = await listWebhookEndpointEvents(env, ownerId, webhookEndpointEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const webhookEndpointMatch = path.match(/^\/api\/webhook-endpoints\/([\w-]+)$/);
  if (webhookEndpointMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const endpoint = await updateWebhookEndpointStatus(env, ownerId, actorSubject, webhookEndpointMatch[1]!, {
        status: cleanText(body.status, 10) as WebhookEndpointStatus
      });
      if (!endpoint) return json({ error: "Webhook endpoint not found." }, 404);
      return json({ endpoint });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        webhook_status_invalid: "Choose a supported endpoint status.",
        webhook_update_conflict: "The webhook endpoint changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The webhook endpoint could not be updated." }, code === "webhook_update_conflict" ? 409 : 400);
    }
  }

  // Platform Version Management (capability #223): owner-scoped register of
  // platform component versions with status lifecycle (current/previous/
  // deprecated). Recording a new current version demotes the prior current
  // in the same batch — register bookkeeping only. Automated upgrades,
  // rollouts or deployments remain owner-gated; nothing here upgrades,
  // deploys or executes anything. Mutations are operator-and-above per the
  // shared workspace route policy.
  if (path === "/api/platform-versions" && request.method === "GET") {
    const statusParam = url.searchParams.get("status") as PlatformVersionStatus | null;
    try {
      return json(await listPlatformVersions(env, ownerId, {
        status: statusParam,
        componentKey: url.searchParams.get("component_key"),
        limit: Number(url.searchParams.get("limit") ?? 50)
      }));
    } catch {
      return json({ error: "The platform version register could not be loaded." }, 500);
    }
  }
  if (path === "/api/platform-versions" && request.method === "POST") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid platform version record is required." }, 400);
    try {
      const record = await createPlatformVersionRecord(env, ownerId, actorSubject, {
        componentKey: cleanText(body.component_key, 61),
        versionRef: cleanText(body.version_ref, 81),
        status: (cleanText(body.status, 10) || "current") as PlatformVersionStatus,
        notes: cleanText(body.notes, 501)
      });
      return json({ record }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        platform_version_component_invalid: "A component key of 1–60 characters is required.",
        platform_version_ref_invalid: "A version reference of 1–80 characters is required.",
        platform_version_status_invalid: "Choose a supported version status.",
        platform_version_notes_invalid: "The notes must be 500 characters or fewer."
      };
      return json({ error: messages[code] ?? "The platform version record could not be recorded." }, 400);
    }
  }
  const platformVersionEventsMatch = path.match(/^\/api\/platform-versions\/([\w-]+)\/events$/);
  if (platformVersionEventsMatch && request.method === "GET") {
    const events = await listPlatformVersionEvents(env, ownerId, platformVersionEventsMatch[1]!, Number(url.searchParams.get("limit") ?? 50));
    return json({ events });
  }
  const platformVersionMatch = path.match(/^\/api\/platform-versions\/([\w-]+)$/);
  if (platformVersionMatch && request.method === "PATCH") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid status update is required." }, 400);
    try {
      const record = await updatePlatformVersionStatus(env, ownerId, actorSubject, platformVersionMatch[1]!, {
        status: cleanText(body.status, 10) as PlatformVersionStatus
      });
      if (!record) return json({ error: "Platform version record not found." }, 404);
      return json({ record });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        platform_version_status_invalid: "Choose a supported version status.",
        platform_version_update_conflict: "The platform version changed in another request. Refresh and try again."
      };
      return json({ error: messages[code] ?? "The platform version could not be updated." }, code === "platform_version_update_conflict" ? 409 : 400);
    }
  }

  if (request.method === "POST" && path === "/api/provider-connections") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const body = await readSmallJson(request);
    if (!body || !["cloudflare", "supabase", "vercel"].includes(String(body.provider_key))) return json({ error: "Choose a supported provider." }, 400);
    const providerKey = body.provider_key as "cloudflare" | "supabase" | "vercel";
    const token = typeof body.token === "string" ? body.token.trim() : "";
    const accountId = cleanText(body.external_account_id, 128);
    if (!accountId) return json({ error: "Select an account or organization." }, 400);
    let displayName = "";
    try {
      if (providerKey === "cloudflare") {
        const verified = await verifyCloudflareToken(token);
        const account = verified.accounts.find((item) => item.id === accountId);
        if (!account) return json({ error: "The selected account is not accessible with this token." }, 403);
        displayName = account.name;
      } else if (providerKey === "supabase") {
        const verified = await verifySupabaseToken(token);
        const organization = verified.organizations.find((item) => item.slug === accountId);
        if (!organization) return json({ error: "The selected organization is not accessible with this token." }, 403);
        displayName = organization.name;
      } else {
        const verified = await verifyVercelToken(token);
        const account = verified.accounts.find((item) => item.id === accountId);
        if (!account) return json({ error: "The selected Vercel account is not accessible with this token." }, 403);
        displayName = account.name;
      }
    } catch (error) { return json({ error: providerError(error) }, 400); }

    const blocked = await authorizeCredentialChange("provider.connection.create", "provider_catalog", providerKey);
    if (blocked) return blocked;

    const existing = await env.DB.prepare(
      "SELECT id FROM provider_connections WHERE owner_id = ? AND provider_key = ? AND external_account_id = ?"
    ).bind(ownerId, providerKey, accountId).first<{ id: string }>();
    const connectionId = existing?.id ?? crypto.randomUUID();
    if (!existing) {
      await env.DB.prepare(
        "INSERT INTO provider_connections (id, owner_id, provider_key, display_name, external_account_id, status, scopes_json) VALUES (?, ?, ?, ?, ?, 'pending', '[]')"
      ).bind(connectionId, ownerId, providerKey, displayName, accountId).run();
    }
    try {
      await storeProviderCredential(env, ownerId, connectionId, JSON.stringify({ apiToken: token }));
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE provider_connections SET display_name = ?, status = 'connected', last_checked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ?"
        ).bind(displayName, connectionId, ownerId),
        env.DB.prepare(
          "INSERT INTO audit_events (id, owner_id, actor_id, action, target_type, target_id, provider_key, result, details_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ).bind(crypto.randomUUID(), ownerId, actorSubject, "provider.connection.connect", "provider_connection", connectionId, providerKey, "succeeded", JSON.stringify({ external_account_id: accountId, credential_storage: "encrypted", access_mode: "read_only" }))
      ]);
    } catch {
      if (!existing) await env.DB.prepare("DELETE FROM provider_connections WHERE id = ? AND owner_id = ?").bind(connectionId, ownerId).run();
      return json({ error: "The encrypted credential could not be saved. Check the vault configuration." }, 503);
    }
    return json({ connection: { id: connectionId, provider_key: providerKey, display_name: displayName, external_account_id: accountId, status: "connected" } }, 201);
  }

  const disconnectMatch = path.match(/^\/api\/provider-connections\/([\w-]+)$/);
  if (disconnectMatch && request.method === "DELETE") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const connection = await env.DB.prepare(
      "SELECT id, provider_key FROM provider_connections WHERE id = ? AND owner_id = ?"
    ).bind(disconnectMatch[1], ownerId).first<{ id: string; provider_key: string }>();
    if (!connection || !["cloudflare", "github", "supabase", "vercel"].includes(connection.provider_key)) return json({ error: "Provider connection not found." }, 404);
    const blocked = await authorizeCredentialChange("provider.connection.disconnect", "provider_connection", disconnectMatch[1]);
    if (blocked) return blocked;
    await deleteProviderCredential(env, ownerId, connection.id);
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE provider_connections SET status = 'disconnected', last_checked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ?"
      ).bind(connection.id, ownerId),
      env.DB.prepare(
        "INSERT INTO audit_events (id, owner_id, actor_id, action, target_type, target_id, provider_key, result, details_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(crypto.randomUUID(), ownerId, actorSubject, "provider.connection.disconnect", "provider_connection", connection.id, connection.provider_key, "succeeded", JSON.stringify({ local_credential_removed: true, upstream_revocation_performed: false }))
    ]);
    return json({ status: "disconnected", upstream_token_revoked: false });
  }

  const checkConnectionMatch = path.match(/^\/api\/provider-connections\/([\w-]+)\/check$/);
  if (checkConnectionMatch && request.method === "POST") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const connection = await env.DB.prepare(
      "SELECT id, provider_key, display_name, external_account_id, credential_ref FROM provider_connections WHERE id = ? AND owner_id = ?"
    ).bind(checkConnectionMatch[1], ownerId).first<{ id: string; provider_key: string; display_name: string; external_account_id: string; credential_ref: string | null }>();
    if (!connection) return json({ error: "Provider connection not found." }, 404);
    const context = {
      ownerId, connectionId: connection.id, providerKey: connection.provider_key,
      externalAccountId: connection.external_account_id, grantedScopes: [] as string[],
      credentialRef: connection.credential_ref
    };
    let health;
    if (connection.provider_key === "cloudflare") {
      const adapter = createCloudflareAdapter(async (ctx) => {
        const payload = await loadProviderCredential(env, ownerId, ctx.connectionId);
        if (!payload) return null;
        try { return String((JSON.parse(payload) as { apiToken?: unknown }).apiToken ?? "") || null; } catch { return null; }
      }, getProviderDefinition("cloudflare")!);
      health = await adapter.checkHealth(context);
    } else if (connection.provider_key === "github") {
      const adapter = createGitHubAdapter(async (ctx) => {
        const payload = await loadProviderCredential(env, ownerId, ctx.connectionId);
        if (!payload) return null;
        try {
          const installationId = String((JSON.parse(payload) as { installationId?: unknown }).installationId ?? "");
          return (await createGitHubInstallationToken(env, installationId)).token;
        } catch { return null; }
      }, getProviderDefinition("github")!);
      health = await adapter.checkHealth(context);
    } else if (connection.provider_key === "supabase") {
      const adapter = createSupabaseAdapter(async (ctx) => {
        const payload = await loadProviderCredential(env, ownerId, ctx.connectionId);
        if (!payload) return null;
        try { return String((JSON.parse(payload) as { apiToken?: unknown }).apiToken ?? "") || null; } catch { return null; }
      }, getProviderDefinition("supabase")!);
      health = await adapter.checkHealth(context);
    } else if (connection.provider_key === "vercel") {
      const adapter = createVercelAdapter(async (ctx) => {
        const payload = await loadProviderCredential(env, ownerId, ctx.connectionId);
        if (!payload) return null;
        try { return String((JSON.parse(payload) as { apiToken?: unknown }).apiToken ?? "") || null; } catch { return null; }
      }, getProviderDefinition("vercel")!);
      health = await adapter.checkHealth(context);
    } else return json({ error: "This provider health check is not available yet." }, 501);
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE provider_connections SET status = ?, last_checked_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ?"
      ).bind(health.status, health.checkedAt, connection.id, ownerId),
      env.DB.prepare(
        "INSERT INTO audit_events (id, owner_id, actor_id, action, target_type, target_id, provider_key, result, details_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(crypto.randomUUID(), ownerId, actorSubject, "provider.connection.health_check", "provider_connection", connection.id, connection.provider_key, health.status === "connected" ? "succeeded" : "failed", JSON.stringify({ status: health.status, message_code: health.messageCode ?? null }))
    ]);
    if (health.status !== "connected") {
      try {
        const day = String(health.checkedAt).slice(0, 10);
        await createSecurityEventNotifications(env, {
          ownerId, actorSubject,
          eventKey: "provider-health:" + connection.id + ":" + String(health.messageCode ?? health.status) + ":" + day,
          eventType: "security.provider_connection.health_check_failed",
          targetType: "provider_connection", targetId: connection.id,
          title: "Provider connection check failed",
          message: connection.display_name + " (" + connection.provider_key + ") failed its health check. Review the connection and credential status."
        });
      } catch {
        // Security notification delivery is best-effort; the audit record remains authoritative.
      }
    }
    return json({ status: health.status, checked_at: health.checkedAt });
  }

  const discoverMatch = path.match(/^\/api\/provider-connections\/([\w-]+)\/discover$/);
  if (discoverMatch && request.method === "POST") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const body = await readSmallJson(request);
    const requestedType = cleanText(body?.resource_type, 100);
    const cursor = body?.cursor === null || body?.cursor === undefined ? null : cleanText(body.cursor, 20);
    if (!requestedType) return json({ error: "Choose a supported resource type." }, 400);
    const connection = await env.DB.prepare(
      "SELECT id, provider_key, external_account_id, credential_ref FROM provider_connections WHERE id = ? AND owner_id = ? AND status = 'connected'"
    ).bind(discoverMatch[1], ownerId).first<{ id: string; provider_key: string; external_account_id: string; credential_ref: string | null }>();
    if (!connection) return json({ error: "Connected provider account not found." }, 404);
    const context = {
      ownerId, connectionId: connection.id, providerKey: connection.provider_key,
      externalAccountId: connection.external_account_id, grantedScopes: [] as string[],
      credentialRef: connection.credential_ref
    };
    let page;
    try {
    if (connection.provider_key === "cloudflare" && ["worker", "d1_database", "r2_bucket", "kv_namespace"].includes(requestedType)) {
      const previous = cursor === null ? await env.DB.prepare(
        "SELECT cursor, status FROM provider_sync_state WHERE owner_id = ? AND connection_id = ? AND resource_type = ?"
      ).bind(ownerId, connection.id, requestedType).first<{ cursor: string | null; status: string }>() : null;
      const effectiveCursor = previous?.status === "partial" && previous.cursor ? previous.cursor : cursor;
      const adapter = createCloudflareAdapter(async (ctx) => {
        const payload = await loadProviderCredential(env, ownerId, ctx.connectionId);
        if (!payload) return null;
        try { return String((JSON.parse(payload) as { apiToken?: unknown }).apiToken ?? "") || null; } catch { return null; }
      }, getProviderDefinition("cloudflare")!);
      page = await adapter.discoverResources(context, requestedType, effectiveCursor);
    } else if (connection.provider_key === "github" && ["organization", "repository"].includes(requestedType)) {
      const previous = cursor === null ? await env.DB.prepare(
        "SELECT cursor, status FROM provider_sync_state WHERE owner_id = ? AND connection_id = ? AND resource_type = ?"
      ).bind(ownerId, connection.id, requestedType).first<{ cursor: string | null; status: string }>() : null;
      const effectiveCursor = previous?.status === "partial" && previous.cursor ? previous.cursor : cursor;
      const adapter = createGitHubAdapter(async (ctx) => {
        const payload = await loadProviderCredential(env, ownerId, ctx.connectionId);
        if (!payload) return null;
        try {
          const installationId = String((JSON.parse(payload) as { installationId?: unknown }).installationId ?? "");
          return (await createGitHubInstallationToken(env, installationId)).token;
        } catch { return null; }
      }, getProviderDefinition("github")!);
      page = await adapter.discoverResources(context, requestedType, effectiveCursor);
    } else if (connection.provider_key === "supabase" && ["organization", "project"].includes(requestedType)) {
      const previous = cursor === null ? await env.DB.prepare(
        "SELECT cursor, status FROM provider_sync_state WHERE owner_id = ? AND connection_id = ? AND resource_type = ?"
      ).bind(ownerId, connection.id, requestedType).first<{ cursor: string | null; status: string }>() : null;
      const effectiveCursor = previous?.status === "partial" && previous.cursor ? previous.cursor : cursor;
      const adapter = createSupabaseAdapter(async (ctx) => {
        const payload = await loadProviderCredential(env, ownerId, ctx.connectionId);
        if (!payload) return null;
        try { return String((JSON.parse(payload) as { apiToken?: unknown }).apiToken ?? "") || null; } catch { return null; }
      }, getProviderDefinition("supabase")!);
      page = await adapter.discoverResources(context, requestedType, effectiveCursor);
    } else if (connection.provider_key === "vercel" && ["team", "user", "project"].includes(requestedType)) {
      const previous = cursor === null ? await env.DB.prepare(
        "SELECT cursor, status FROM provider_sync_state WHERE owner_id = ? AND connection_id = ? AND resource_type = ?"
      ).bind(ownerId, connection.id, requestedType).first<{ cursor: string | null; status: string }>() : null;
      const effectiveCursor = previous?.status === "partial" && previous.cursor ? previous.cursor : cursor;
      const adapter = createVercelAdapter(async (ctx) => {
        const payload = await loadProviderCredential(env, ownerId, ctx.connectionId);
        if (!payload) return null;
        try { return String((JSON.parse(payload) as { apiToken?: unknown }).apiToken ?? "") || null; } catch { return null; }
      }, getProviderDefinition("vercel")!);
      page = await adapter.discoverResources(context, requestedType, effectiveCursor);
    } else return json({ error: "This provider resource type is not supported yet." }, 400);

      const statements: D1PreparedStatement[] = page.resources.map((resource) => env.DB.prepare(
        "INSERT INTO resource_inventory (id, owner_id, connection_id, provider_key, resource_type, external_resource_id, display_name, description, canonical_url, environment, lifecycle, status, capabilities_json, metadata_json, last_synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(owner_id, connection_id, provider_key, resource_type, external_resource_id) WHERE connection_id IS NOT NULL DO UPDATE SET display_name = excluded.display_name, description = excluded.description, canonical_url = excluded.canonical_url, environment = excluded.environment, status = excluded.status, capabilities_json = excluded.capabilities_json, metadata_json = excluded.metadata_json, last_synced_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP"
      ).bind(crypto.randomUUID(), ownerId, connection.id, resource.providerKey, resource.resourceType, resource.externalResourceId, resource.displayName, resource.description, resource.canonicalUrl, resource.environment, resource.status, JSON.stringify(resource.capabilities), JSON.stringify(resource.metadata)));
      statements.push(env.DB.prepare(
        "INSERT INTO provider_sync_state (id, owner_id, connection_id, resource_type, cursor, status, last_attempt_at, last_success_at, last_error_code, updated_at) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL, CURRENT_TIMESTAMP) ON CONFLICT(owner_id, connection_id, resource_type) DO UPDATE SET cursor = excluded.cursor, status = excluded.status, last_attempt_at = CURRENT_TIMESTAMP, last_success_at = CURRENT_TIMESTAMP, last_error_code = NULL, updated_at = CURRENT_TIMESTAMP"
      ).bind(crypto.randomUUID(), ownerId, connection.id, requestedType, page.nextCursor, page.complete ? "succeeded" : "partial"));
      statements.push(env.DB.prepare(
        "INSERT INTO audit_events (id, owner_id, actor_id, action, target_type, target_id, provider_key, result, details_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(crypto.randomUUID(), ownerId, actorSubject, "provider.resource.discover", "provider_connection", connection.id, connection.provider_key, "succeeded", JSON.stringify({ resource_type: requestedType, count: page.resources.length, complete: page.complete })));
      await env.DB.batch(statements);
      await env.DB.prepare("UPDATE provider_connections SET last_checked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ?").bind(connection.id, ownerId).run();
      return json({ discovered: page.resources.length, resource_type: requestedType, next_cursor: page.nextCursor, complete: page.complete });
    } catch (error) {
      const message = providerError(error);
      await env.DB.prepare(
        "INSERT INTO provider_sync_state (id, owner_id, connection_id, resource_type, cursor, status, last_attempt_at, last_error_code, updated_at) VALUES (?, ?, ?, ?, ?, 'failed', CURRENT_TIMESTAMP, ?, CURRENT_TIMESTAMP) ON CONFLICT(owner_id, connection_id, resource_type) DO UPDATE SET status = 'failed', last_attempt_at = CURRENT_TIMESTAMP, last_error_code = excluded.last_error_code, updated_at = CURRENT_TIMESTAMP"
      ).bind(crypto.randomUUID(), ownerId, connection.id, requestedType, cursor, "provider_request_failed").run();
      return json({ error: message }, 502);
    }
  }



  const resourceWorkspaceMatch = path.match(/^\/api\/resources\/([\w-]+)\/workspace$/);
  if (resourceWorkspaceMatch && request.method === "PATCH") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const body = await readSmallJson(request);
    if (!body || !(body.workspace_id === null || typeof body.workspace_id === "string")) return json({ error: "Choose a valid workspace or unassign this resource." }, 400);
    const resourceId = resourceWorkspaceMatch[1]!;
    const existing = await env.DB.prepare(
      "SELECT id, workspace_id FROM resource_inventory WHERE id = ? AND owner_id = ?"
    ).bind(resourceId, ownerId).first<{ id: string; workspace_id: string | null }>();
    if (!existing) return json({ error: "Resource not found." }, 404);
    const workspaceId = typeof body.workspace_id === "string" ? cleanText(body.workspace_id, 80) : null;
    if (workspaceId && !(await ownsProject(env, ownerId, workspaceId))) return json({ error: "Choose a workspace in your own portfolio." }, 400);
    await env.DB.batch([
      env.DB.prepare("UPDATE resource_inventory SET workspace_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ?").bind(workspaceId, resourceId, ownerId),
      env.DB.prepare("INSERT INTO audit_events (id, owner_id, actor_id, action, target_type, target_id, result, details_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(
        crypto.randomUUID(), ownerId, actorSubject, "resource.workspace.assigned", "resource_inventory", resourceId, "succeeded",
        JSON.stringify({ previous_workspace_id: existing.workspace_id, workspace_id: workspaceId })
      )
    ]);
    return json({ resource_id: resourceId, workspace_id: workspaceId });
  }


  const resourceLifecycleMatch = path.match(/^\/api\/resources\/([\w-]+)\/lifecycle$/);
  if (resourceLifecycleMatch && request.method === "PATCH") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const body = await readSmallJson(request);
    const lifecycle = cleanText(body?.lifecycle, 24);
    if (!body || !["active", "paused", "archived"].includes(lifecycle)) return json({ error: "Choose active, paused, or archived inventory status." }, 400);
    const resourceId = resourceLifecycleMatch[1]!;
    const existing = await env.DB.prepare(
      "SELECT id, lifecycle FROM resource_inventory WHERE id = ? AND owner_id = ?"
    ).bind(resourceId, ownerId).first<{ id: string; lifecycle: string }>();
    if (!existing) return json({ error: "Resource not found." }, 404);
    await env.DB.batch([
      env.DB.prepare("UPDATE resource_inventory SET lifecycle = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ?").bind(lifecycle, resourceId, ownerId),
      env.DB.prepare("INSERT INTO audit_events (id, owner_id, actor_id, action, target_type, target_id, result, details_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(
        crypto.randomUUID(), ownerId, actorSubject, "resource.lifecycle.updated", "resource_inventory", resourceId, "succeeded",
        JSON.stringify({ previous_lifecycle: existing.lifecycle, lifecycle })
      )
    ]);
    return json({ resource_id: resourceId, lifecycle });
  }

  if (request.method === "GET" && path === "/api/resources") {
    const limitValue = Number(url.searchParams.get("limit") ?? 50);
    const offsetValue = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number.isSafeInteger(limitValue) ? Math.min(Math.max(limitValue, 1), 100) : 50;
    const offset = Number.isSafeInteger(offsetValue) ? Math.min(Math.max(offsetValue, 0), 10000) : 0;
    const filters: string[] = ["r.owner_id = ?"];
    const values: Array<string | number> = [ownerId];
    const searchTerm = cleanText(url.searchParams.get("q"), 120);
    if (searchTerm) {
      filters.push("(instr(lower(r.display_name), lower(?)) > 0 OR instr(lower(r.description), lower(?)) > 0 OR instr(lower(r.resource_type), lower(?)) > 0 OR instr(lower(r.provider_key), lower(?)) > 0)");
      values.push(searchTerm, searchTerm, searchTerm, searchTerm);
    }
    for (const [parameter, column, max] of [
      ["provider", "r.provider_key", 64],
      ["type", "r.resource_type", 100],
      ["status", "r.status", 24],
      ["environment", "r.environment", 24],
      ["lifecycle", "r.lifecycle", 24],
      ["workspace_id", "r.workspace_id", 80]
    ] as const) {
      const value = cleanText(url.searchParams.get(parameter), max);
      if (value) { filters.push(column + " = ?"); values.push(value); }
    }
    const where = filters.join(" AND ");
    const [items, count] = await Promise.all([
      env.DB.prepare(
        "SELECT r.id, r.workspace_id, p.name AS workspace_name, r.connection_id, r.provider_key, r.resource_type, r.external_resource_id, r.display_name, r.description, r.canonical_url, r.environment, r.lifecycle, r.status, r.capabilities_json, r.metadata_json, r.last_synced_at, r.updated_at FROM resource_inventory r LEFT JOIN projects p ON p.id = r.workspace_id AND p.owner_id = r.owner_id WHERE " + where + " ORDER BY r.updated_at DESC, r.id LIMIT ? OFFSET ?"
      ).bind(...values, limit, offset).all<Record<string, unknown>>(),
      env.DB.prepare("SELECT COUNT(*) AS total FROM resource_inventory r WHERE " + where).bind(...values).first<{ total: number }>()
    ]);
    const resources = items.results.map((row) => ({
      ...row,
      canonical_url: safeProviderUrl(row.canonical_url),
      capabilities: (() => { try { const value = JSON.parse(String(row.capabilities_json ?? "[]")); return Array.isArray(value) ? value.filter((item) => typeof item === "string").slice(0, 100) : []; } catch { return []; } })(),
      metadata: (() => {
        try {
          const parsed = JSON.parse(String(row.metadata_json ?? "{}")) as unknown;
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
          const safe: Record<string, string | number | boolean | null> = {};
          for (const [key, value] of Object.entries(parsed as Record<string, unknown>).slice(0, 24)) {
            if (!/^[a-z][a-z0-9_]{0,63}$/.test(key) || /token|secret|credential|password|private|authorization|access_key|signing_key/i.test(key)) continue;
            if (typeof value === "string") safe[key] = value.slice(0, 240);
            else if (typeof value === "number" && Number.isFinite(value)) safe[key] = value;
            else if (typeof value === "boolean" || value === null) safe[key] = value;
          }
          return safe;
        } catch { return {}; }
      })()
    }));
    return json({ resources, total: count?.total ?? 0, limit, offset, next_offset: offset + resources.length < (count?.total ?? 0) ? offset + resources.length : null });
  }

  if (request.method === "GET" && path === "/api/provider-sync-state") {
    const result = await env.DB.prepare(
      "SELECT s.id, s.connection_id, c.provider_key, c.display_name AS connection_name, s.resource_type, s.status, s.last_attempt_at, s.last_success_at, s.last_error_code, s.updated_at FROM provider_sync_state s JOIN provider_connections c ON c.id = s.connection_id AND c.owner_id = s.owner_id WHERE s.owner_id = ? ORDER BY s.updated_at DESC LIMIT 100"
    ).bind(ownerId).all<Record<string, unknown>>();
    return json({ sync: result.results });
  }

  if (request.method === "GET" && path === "/api/audit-events/export") {
    const requestUrl = new URL(request.url);
    const requestedLimit = Number(requestUrl.searchParams.get("limit") || 1000);
    const limit = Number.isFinite(requestedLimit) ? Math.min(Math.max(Math.trunc(requestedLimit), 1), 5000) : 1000;
    const result = await env.DB.prepare(
      "SELECT created_at, action, target_type, target_id, provider_key, result, correlation_id FROM audit_events WHERE owner_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
    ).bind(ownerId, limit).all<{
      created_at: string; action: string; target_type: string; target_id: string;
      provider_key: string | null; result: string; correlation_id: string | null;
    }>();
    return new Response(serializeAuditEventsCsv(result.results), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="xuq-security-audit-export.csv"',
        "cache-control": "no-store"
      }
    });
  }

  if (request.method === "GET" && path === "/api/audit-events") {
    const result = await env.DB.prepare(
      "SELECT id, actor_id, action, target_type, target_id, provider_key, result, correlation_id, created_at FROM audit_events WHERE owner_id = ? ORDER BY created_at DESC, id DESC LIMIT 50"
    ).bind(ownerId).all<Record<string, unknown>>();
    return json({ events: result.results });
  }

  if (request.method === "GET" && path === "/api/security/events") {
    const requestedHours = Number(url.searchParams.get("window_hours") ?? 24);
    const requestedMinimum = Number(url.searchParams.get("minimum_events") ?? 3);
    if (!Number.isSafeInteger(requestedHours) || requestedHours < 1 || requestedHours > 168 ||
        !Number.isSafeInteger(requestedMinimum) || requestedMinimum < 2 || requestedMinimum > 20) {
      return json({ error: "Choose a correlation window from 1 to 168 hours and a minimum event count from 2 to 20." }, 400);
    }
    try {
      const events = await listCorrelatedSecurityEvents(env, ownerId, requestedHours, requestedMinimum);
      return json({ events, window_hours: requestedHours, minimum_events: requestedMinimum });
    } catch {
      return json({ error: "Correlated security events are unavailable until the audit schema is ready." }, 503);
    }
  }

  if (request.method === "GET" && path === "/api/security/incidents") {
    try {
      return json({ incidents: await listSecurityIncidents(env, ownerId) });
    } catch {
      return json({ error: "Security incident records are unavailable. Confirm monitoring incident migration 0013 is applied." }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/security/incidents") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A correlated security event is required to open an incident." }, 400);
    const result = body.result === "failed" || body.result === "denied" ? body.result : "";
    const action = cleanText(body.action, 120);
    const targetType = cleanText(body.target_type, 100);
    const targetId = body.target_id === null || body.target_id === undefined ? null : cleanText(body.target_id, 240);
    const providerKey = body.provider_key === null || body.provider_key === undefined ? null : cleanText(body.provider_key, 64);
    const windowHours = Number(body.window_hours ?? 24);
    const minimumEvents = Number(body.minimum_events ?? 3);
    if (!result || !action || !targetType) return json({ error: "The source event action, target type and failed/denied result are required." }, 400);
    try {
      const incident = await createSecurityIncidentFromCorrelatedEvent(env, ownerId, actorSubject, {
        action, target_type: targetType, target_id: targetId, provider_key: providerKey,
        result, window_hours: windowHours, minimum_events: minimumEvents
      });
      try {
        await createMonitoringIncidentNotifications(env, { ownerId, actorSubject, incidents: [incident] });
      } catch {
        // Incident and append-only evidence remain authoritative if optional notification delivery fails.
      }
      return json({ incident }, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        security_incident_correlation_bounds_invalid: "Choose a correlation window from 1 to 168 hours and a minimum event count from 2 to 20.",
        security_incident_source_not_correlated: "This event group no longer meets the selected correlation threshold. Refresh the Security view and retry.",
        security_incident_create_failed: "The security incident could not be recorded."
      };
      return json({ error: messages[code] ?? "The security incident could not be created." }, code === "security_incident_source_not_correlated" ? 409 : 400);
    }
  }

  const securityIncidentEventsMatch = path.match(/^\/api\/security\/incidents\/([\w-]+)\/events$/);
  if (securityIncidentEventsMatch && request.method === "GET") {
    const incident = await env.DB.prepare("SELECT id FROM monitoring_incidents WHERE id = ? AND owner_id = ? AND issue_code LIKE 'security:%'")
      .bind(securityIncidentEventsMatch[1], ownerId).first<{ id: string }>();
    if (!incident) return json({ error: "Security incident not found." }, 404);
    return json({ events: await listMonitoringIncidentEvents(env, ownerId, incident.id) });
  }

  const securityIncidentAssignMatch = path.match(/^\/api\/security\/incidents\/([\w-]+)\/assign$/);
  if (securityIncidentAssignMatch && request.method === "POST") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const body = await readSmallJson(request);
    if (!body || !Object.prototype.hasOwnProperty.call(body, "assigned_to_subject")) {
      return json({ error: "Choose an active workspace member or null to unassign." }, 400);
    }
    const assignee = body.assigned_to_subject === null || body.assigned_to_subject === ""
      ? null : cleanText(body.assigned_to_subject, 256);
    if (body.assigned_to_subject && !assignee) return json({ error: "The assignee identity is invalid." }, 400);
    try {
      const incident = await assignSecurityIncident(env, ownerId, actorSubject, securityIncidentAssignMatch[1], assignee);
      return incident ? json({ incident }) : json({ error: "Security incident not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        security_incident_assignee_not_active: "The assignee must be an active member of this workspace.",
        security_incident_assignment_closed: "Resolved security incidents cannot be reassigned.",
        security_incident_assignment_conflict: "The incident changed in another request. Refresh and retry."
      };
      return json({ error: messages[code] ?? "The security incident assignment could not be updated." }, code === "security_incident_assignment_conflict" ? 409 : 400);
    }
  }

  const securityIncidentNoteMatch = path.match(/^\/api\/security\/incidents\/([\w-]+)\/notes$/);
  if (securityIncidentNoteMatch && request.method === "POST") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const body = await readSmallJson(request);
    const rawNote = body && typeof body.note === "string" ? body.note.trim() : "";
    if (rawNote.length > 2000) return json({ error: "Investigation notes must be 2,000 characters or fewer." }, 400);
    const note = rawNote ? cleanText(rawNote, 2000) : "";
    if (!note) return json({ error: "Enter an investigation note of up to 2,000 characters." }, 400);
    try {
      const event = await addSecurityIncidentNote(env, ownerId, actorSubject, securityIncidentNoteMatch[1], note);
      return event ? json({ event }, 201) : json({ error: "Security incident not found." }, 404);
    } catch {
      return json({ error: "The investigation note could not be recorded." }, 400);
    }
  }

  const securityIncidentMatch = path.match(/^\/api\/security\/incidents\/([\w-]+)$/);
  if (securityIncidentMatch && request.method === "PATCH") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const body = await readSmallJson(request);
    if (!body || !["acknowledged", "resolved"].includes(String(body.status))) {
      return json({ error: "Choose acknowledged or resolved for the security incident." }, 400);
    }
    const previous = await env.DB.prepare(
      "SELECT id, issue_code, severity, status, summary FROM monitoring_incidents WHERE id = ? AND owner_id = ? AND issue_code LIKE 'security:%'"
    ).bind(securityIncidentMatch[1], ownerId).first<{ id: string; issue_code: string; severity: string; status: string; summary: string }>();
    if (!previous) return json({ error: "Security incident not found." }, 404);
    try {
      const incident = await updateMonitoringIncident(env, ownerId, actorSubject, securityIncidentMatch[1], body.status as MonitoringIncidentStatus);
      if (incident && incident.status !== previous.status) {
        try {
          await createMonitoringIncidentStatusNotifications(env, { ownerId, actorSubject, incident, previousStatus: previous.status });
        } catch {
          // Security incident state and event history remain authoritative if notification delivery fails.
        }
      }
      return incident ? json({ incident }) : json({ error: "Security incident not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        monitoring_incident_transition_invalid: "That security incident status transition is not allowed.",
        monitoring_incident_status_conflict: "The security incident changed in another request. Refresh and retry."
      };
      return json({ error: messages[code] ?? "The security incident could not be updated." }, 409);
    }
  }

  if (request.method === "GET" && path === "/api/security/credential-vault-status") {
    try {
      return json({ credential_vault: await getCredentialVaultStatus(env, ownerId) });
    } catch {
      return json({ error: "Credential vault status is unavailable. Confirm that the credential tables are migrated." }, 503);
    }
  }

  if (request.method === "GET" && path === "/api/operations") {
    const [database, workspaces, shortcuts, lifecycle, ownership, hierarchyCycles] = await Promise.all([
      env.DB.prepare("SELECT 1 AS ok").first<{ok:number}>(),
      env.DB.prepare("SELECT COUNT(*) AS total FROM projects WHERE owner_id = ?").bind(ownerId).first<{total:number}>(),
      env.DB.prepare("SELECT COUNT(*) AS total FROM shortcuts s JOIN projects p ON p.id = s.project_id WHERE p.owner_id = ?").bind(ownerId).first<{total:number}>(),
      env.DB.prepare("SELECT status, COUNT(*) AS total FROM projects WHERE owner_id = ? GROUP BY status").bind(ownerId).all<{status:string;total:number}>(),
      env.DB.prepare("SELECT COUNT(*) AS total FROM projects p LEFT JOIN projects parent ON parent.id = p.parent_id WHERE p.owner_id = ? AND p.parent_id IS NOT NULL AND (parent.id IS NULL OR parent.owner_id <> p.owner_id)").bind(ownerId).first<{total:number}>(),
      env.DB.prepare("WITH RECURSIVE ancestors(origin, node_id) AS (SELECT id, id FROM projects WHERE owner_id = ? UNION SELECT a.origin, p.parent_id FROM ancestors a JOIN projects p ON p.id = a.node_id WHERE p.parent_id IS NOT NULL AND p.owner_id = ?) SELECT COUNT(DISTINCT a.origin) AS total FROM ancestors a JOIN projects p ON p.id = a.node_id WHERE p.parent_id = a.origin").bind(ownerId, ownerId).first<{total:number}>()
    ]);
    const lifecycleCounts = Object.fromEntries((lifecycle.results || []).map((row) => [row.status, row.total]));
    const integrityIssues = (ownership?.total ?? 0) + (hierarchyCycles?.total ?? 0);
    return json({
      checked_at: new Date().toISOString(),
      application: { status: "operational", name: env.APP_NAME ?? "XûQ Central Command Center" },
      database: { status: database?.ok === 1 ? "operational" : "attention" },
      portfolio: {
        workspaces: workspaces?.total ?? 0,
        shortcuts: shortcuts?.total ?? 0,
        active: lifecycleCounts.active ?? 0,
        paused: lifecycleCounts.paused ?? 0,
        archived: lifecycleCounts.archived ?? 0
      },
      integrity: { status: integrityIssues === 0 ? "healthy" : "attention", ownership_violations: ownership?.total ?? 0, hierarchy_cycles: hierarchyCycles?.total ?? 0 }
    });
  }


  const projectImpactMatch = path.match(/^\/api\/projects\/([\w-]+)\/impact$/);
  if (projectImpactMatch && request.method === "GET") {
    try {
      return json({ impact: await getProjectImpactReport(env, ownerId, projectImpactMatch[1]!) });
    } catch (error) {
      return json({ error: error instanceof Error && error.message === "project_not_found" ? "Project not found." : "Project impact report is unavailable." }, 404);
    }
  }

  const projectDependenciesMatch = path.match(/^\/api\/projects\/([\w-]+)\/dependencies$/);
  if (projectDependenciesMatch && request.method === "GET") {
    try {
      const dependencies = await listProjectDependencies(env, ownerId, projectDependenciesMatch[1]!);
      return json({ dependencies });
    } catch (error) {
      return json({ error: error instanceof Error && error.message === "project_not_found" ? "Project not found." : "Project dependencies are unavailable." }, 404);
    }
  }
  if (projectDependenciesMatch && request.method === "PUT") {
    if (!isSameOriginJson(request, url)) return json({ error: "Same-origin JSON requests are required." }, 403);
    const body = await readSmallJson(request, 16_384);
    if (!body || !Array.isArray(body.dependency_ids)) return json({ error: "Provide a list of project dependency IDs." }, 400);
    try {
      const dependencies = await replaceProjectDependencies(env, ownerId, actorSubject, projectDependenciesMatch[1]!, body.dependency_ids);
      return json({ dependencies });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const status = code === "project_not_found" || code === "project_dependency_not_found" ? 404 : code === "project_dependency_cycle" ? 409 : 400;
      const message = code === "project_not_found" ? "Project not found." :
        code === "project_dependency_not_found" ? "One or more dependency projects were not found in this workspace." :
        code === "project_dependency_cycle" ? "These dependencies would create a circular project dependency." :
        code === "project_dependency_self" ? "A project cannot depend on itself." :
        code === "project_dependencies_duplicate" ? "Remove duplicate dependency selections." :
        "Provide up to 100 valid project dependency IDs.";
      return json({ error: message }, status);
    }
  }

  if (request.method === "GET" && path === "/api/projects") {
    return json({ projects: await listProjects(env, ownerId) });
  }

  if (request.method === "POST" && path === "/api/projects") {
    const body = await request.json() as Record<string, unknown>;
    const name = cleanText(body.name, 80);
    if (!name) return json({ error: "Project name is required." }, 400);
    const kind = ["business", "project", "system"].includes(String(body.kind)) ? String(body.kind) : "project";
    const parentId = cleanText(body.parent_id, 80) || null;
    if (parentId && !(await ownsProject(env, ownerId, parentId))) return json({ error: "Choose a parent in your workspace." }, 400);
    const id = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO projects (id, owner_id, name, description, notes, icon, color, kind, parent_id, status, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT MAX(sort_order) + 1 FROM projects WHERE owner_id = ?), 0))"
    ).bind(id, ownerId, name, cleanText(body.description, 240), cleanText(body.notes, 2000), cleanText(body.icon, 8) || "◇", cleanColor(body.color), kind, parentId, ["active", "paused", "archived"].includes(String(body.status)) ? String(body.status) : "active", ownerId).run();
    return json({ id }, 201);
  }

  const projectMatch = path.match(/^\/api\/projects\/([\w-]+)$/);
  if (projectMatch && request.method === "PATCH") {
    const id = projectMatch[1]!;
    if (!(await ownsProject(env, ownerId, id))) return json({ error: "Project not found." }, 404);
    const body = await request.json() as Record<string, unknown>;
    const current = (await listProjects(env, ownerId)).find((item: Project) => item.id === id);
    if (!current) return json({ error: "Project not found." }, 404);
    const name = cleanText(body.name ?? current.name, 80) || current.name;
    const description = cleanText(body.description ?? current.description, 240);
    const notes = cleanText(body.notes ?? current.notes, 2000);
    const icon = cleanText(body.icon ?? current.icon, 8) || "◇";
    const color = body.color === undefined ? current.color : cleanColor(body.color);
    const kind = body.kind === undefined ? current.kind : ["business", "project", "system"].includes(String(body.kind)) ? String(body.kind) : current.kind;
    const parentId = body.parent_id === undefined ? current.parent_id : cleanText(body.parent_id, 80) || null;
    if (parentId === id) return json({ error: "A project cannot be its own parent." }, 400);
    if (parentId && !(await ownsProject(env, ownerId, parentId))) return json({ error: "Choose a parent in your workspace." }, 400);
    if (parentId) {
      const descendants = await env.DB.prepare("WITH RECURSIVE tree(id) AS (SELECT id FROM projects WHERE parent_id = ? AND owner_id = ? UNION ALL SELECT p.id FROM projects p JOIN tree t ON p.parent_id = t.id WHERE p.owner_id = ?) SELECT id FROM tree").bind(id, ownerId, ownerId).all<{id:string}>();
      if (descendants.results.some((row) => row.id === parentId)) return json({ error: "Moving this item would create a hierarchy loop." }, 400);
    }
    const status = body.status === undefined ? current.status : ["active", "paused", "archived"].includes(String(body.status)) ? String(body.status) : current.status;
    const sortOrder = body.sort_order === undefined ? current.sort_order : Number.isFinite(Number(body.sort_order)) ? Math.trunc(Number(body.sort_order)) : current.sort_order;
    await env.DB.prepare(
      "UPDATE projects SET name = ?, description = ?, notes = ?, icon = ?, color = ?, kind = ?, parent_id = ?, status = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ?"
    ).bind(name, description, notes, icon, color, kind, parentId, status, sortOrder, id, ownerId).run();
    return json({ ok: true });
  }
  if (projectMatch && request.method === "DELETE") {
    const id = projectMatch[1]!;
    try {
      const result = await deleteProjectWithApproval(env, {
        ownerId,
        actorId: actorSubject,
        projectId: id,
        approvalId: request.headers.get("X-Action-Approval-Id") ?? ""
      });
      return json({ ok: true, deleted: result });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const messages: Record<string, string> = {
        project_not_found: "Project not found.",
        project_delete_approval_required: "A separate active workspace Owner must approve this exact project deletion before it can proceed.",
        project_delete_approval_invalid: "No valid, unexpired, unused destructive approval matches this exact project and requester.",
        project_delete_relationship_conflict: "Move or delete child workspaces before deleting this workspace. Also reassign assigned tasks and linked resources, or remove project dependencies before deletion.",
        project_delete_conflict: "The project changed before deletion could complete. Refresh and review its relationships.",
        project_delete_audit_failed: "The project deletion audit record could not be confirmed. Verify the project and audit history before retrying."
      };
      const status = code === "project_not_found" ? 404 :
        code === "project_delete_relationship_conflict" || code === "project_delete_conflict" ? 409 :
        code === "project_delete_approval_required" || code === "project_delete_approval_invalid" ? 403 : 503;
      return json({ error: messages[code] ?? "Project deletion could not be completed safely.", code: code || "project_delete_unavailable" }, status);
    }
  }

  if (request.method === "POST" && path === "/api/shortcuts") {
    const body = await request.json() as Record<string, unknown>;
    const projectId = cleanText(body.project_id, 80);
    if (!(await ownsProject(env, ownerId, projectId))) return json({ error: "Choose a valid project." }, 400);
    const title = cleanText(body.title, 80);
    const target = cleanText(body.url, 2048);
    if (!title || !validUrl(target)) return json({ error: "A title and valid HTTP(S) URL are required." }, 400);
    const id = crypto.randomUUID();
    const environment = ["production", "staging", "development", "administration", "documentation", "other"].includes(String(body.environment)) ? String(body.environment) : "other";
    await env.DB.prepare(
      "INSERT INTO shortcuts (id, project_id, title, url, category, description, environment, provider) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, projectId, title, target, cleanText(body.category, 40) || "Other", cleanText(body.description, 160), environment, cleanText(body.provider, 80)).run();
    return json({ id }, 201);
  }

  const shortcutMatch = path.match(/^\/api\/shortcuts\/([\w-]+)$/);
  if (shortcutMatch && request.method === "PATCH") {
    const id = shortcutMatch[1]!;
    const body = await request.json() as Record<string, unknown>;
    const existing = await env.DB.prepare(
      "SELECT s.id FROM shortcuts s JOIN projects p ON p.id = s.project_id WHERE s.id = ? AND p.owner_id = ?"
    ).bind(id, ownerId).first();
    if (!existing) return json({ error: "Shortcut not found." }, 404);
    if (body.url !== undefined && !validUrl(cleanText(body.url, 2048))) return json({ error: "A valid HTTP(S) URL is required." }, 400);
    if (body.title !== undefined && !cleanText(body.title, 80)) return json({ error: "Shortcut title is required." }, 400);
    if (body.environment !== undefined && !["production", "staging", "development", "administration", "documentation", "other"].includes(String(body.environment))) return json({ error: "Choose a supported resource environment." }, 400);
    const allowed = ["title", "url", "category", "description", "environment", "provider", "favorite", "sort_order"] as const;
    const updates = allowed.filter((key) => body[key] !== undefined);
    if (!updates.length) return json({ ok: true });
    const assignments = updates.map((key) => `${key} = ?`).join(", ");
    const values: Array<string | number> = updates.map((key): string | number => {
      if (key === "favorite") return body[key] ? 1 : 0;
      if (key === "environment") return String(body[key]);
      if (key === "sort_order") {
        const order = Number(body[key]);
        return Number.isFinite(order) ? Math.trunc(order) : 0;
      }
      return cleanText(body[key], key === "url" ? 2048 : key === "title" ? 80 : key === "provider" ? 80 : key === "category" ? 40 : 160);
    });
    await env.DB.prepare(`UPDATE shortcuts SET ${assignments}, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)`)
      .bind(...values, id, ownerId).run();
    return json({ ok: true });
  }
  if (shortcutMatch && request.method === "DELETE") {
    const id = shortcutMatch[1]!;
    const result = await env.DB.prepare(
      "DELETE FROM shortcuts WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)"
    ).bind(id, ownerId).run();
    if (!result.meta.changes) return json({ error: "Shortcut not found." }, 404);
    return json({ ok: true });
  }

  if (request.method === "GET" && path === "/api/export") {
    if (url.searchParams.get("version") === "2") {
      try {
        return json(await buildBackupV2Envelope(env, ownerId));
      } catch (error) {
        const rejectedBySafetyContract = error instanceof Error &&
          error.message.startsWith("backup_export_validation_failed:");
        return json({
          error: rejectedBySafetyContract
            ? "The v2 backup was blocked because one or more records did not satisfy the portable export safety contract."
            : "The v2 backup service is temporarily unavailable.",
          code: rejectedBySafetyContract ? "backup_export_not_ready" : "backup_export_unavailable"
        }, rejectedBySafetyContract ? 422 : 503);
      }
    }
    return json({ version: 1, exported_at: new Date().toISOString(), projects: await listProjects(env, ownerId) });
  }

  if (request.method === "POST" && path === "/api/import") {
    let body: { version?: unknown; projects?: unknown };
    try {
      body = await request.json() as { version?: unknown; projects?: unknown };
    } catch {
      return json({ error: "Backup must contain valid JSON." }, 400);
    }
    if (!body || !Array.isArray(body.projects) || body.projects.length > 100) {
      return json({ error: "Invalid backup file. A backup may contain up to 100 projects." }, 400);
    }
    if (body.version !== undefined && body.version !== 1) {
      return json({ error: "This backup version is not supported." }, 400);
    }

    const statements: D1PreparedStatement[] = [];
    const importedIds = new Map<string, string>();
    const parentLinks: Array<{ id: string; parentId: string }> = [];
    let importedProjects = 0;
    for (const [projectIndex, raw] of body.projects.entries()) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const project = raw as Record<string, unknown>;
      if (Array.isArray(project.shortcuts) && project.shortcuts.length > 100) {
        return json({ error: "A project in this backup exceeds the 100-shortcut import limit." }, 413);
      }
      const name = cleanText(project.name, 80);
      if (!name) continue;

      const id = crypto.randomUUID();
      if (typeof project.id === "string") importedIds.set(project.id, id);
      if (typeof project.parent_id === "string") parentLinks.push({ id, parentId: project.parent_id });
      const projectOrder = Number(project.sort_order);
      statements.push(env.DB.prepare(
        "INSERT INTO projects (id, owner_id, name, description, notes, icon, color, kind, parent_id, status, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)"
      ).bind(
        id, ownerId, name, cleanText(project.description, 240), cleanText(project.notes, 2000),
        cleanText(project.icon, 8) || "◇", cleanColor(project.color),
        ["business", "project", "system"].includes(String(project.kind)) ? String(project.kind) : "project",
        ["active", "paused", "archived"].includes(String(project.status)) ? String(project.status) : "active",
        Number.isSafeInteger(projectOrder) ? projectOrder : projectIndex
      ));
      importedProjects += 1;

      if (Array.isArray(project.shortcuts)) {
        for (const [shortcutIndex, item] of project.shortcuts.slice(0, 100).entries()) {
          if (!item || typeof item !== "object" || Array.isArray(item)) continue;
          const shortcut = item as Record<string, unknown>;
          const title = cleanText(shortcut.title, 80);
          const target = cleanText(shortcut.url, 2048);
          if (!title || !validUrl(target)) continue;

          const shortcutOrder = Number(shortcut.sort_order);
          statements.push(env.DB.prepare(
            "INSERT INTO shortcuts (id, project_id, title, url, category, description, environment, provider, favorite, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
          ).bind(
            crypto.randomUUID(), id, title, target, cleanText(shortcut.category, 40) || "Other",
            cleanText(shortcut.description, 160),
            ["production", "staging", "development", "administration", "documentation", "other"].includes(String(shortcut.environment)) ? String(shortcut.environment) : "other",
            cleanText(shortcut.provider, 80), shortcut.favorite ? 1 : 0,
            Number.isSafeInteger(shortcutOrder) ? shortcutOrder : shortcutIndex
          ));
        }
      }
    }

    const parentGraph = new Map<string, string>();
    for (const link of parentLinks) {
      const parentId = importedIds.get(link.parentId);
      if (parentId && parentId !== link.id) parentGraph.set(link.id, parentId);
    }
    for (const startId of parentGraph.keys()) {
      const visited = new Set<string>();
      let currentId: string | undefined = startId;
      while (currentId && parentGraph.has(currentId)) {
        if (visited.has(currentId)) return json({ error: "Backup contains a circular workspace hierarchy." }, 400);
        visited.add(currentId);
        currentId = parentGraph.get(currentId);
      }
    }
    const parentUpdates: D1PreparedStatement[] = [];
    for (const link of parentLinks) {
      const parentId = importedIds.get(link.parentId);
      if (parentId && parentId !== link.id) {
        parentUpdates.push(env.DB.prepare("UPDATE projects SET parent_id = ? WHERE id = ? AND owner_id = ?").bind(parentId, link.id, ownerId));
      }
    }
    if (statements.length + parentUpdates.length > 1000) {
      return json({ error: "This backup exceeds the 1,000-record atomic import limit. Split it into smaller backups and retry." }, 413);
    }
    statements.push(...parentUpdates);
    if (statements.length) await env.DB.batch(statements);
    return json({ imported: importedProjects }, 201);
  }

  if (request.method === "GET" && ["/api/admin", "/api/admin/overview"].includes(path)) {
    try { return json(await getAdminControlPlane(env, ownerId)); }
    catch { return json({ error: "Administration is unavailable until migration 0022 is applied." }, 503); }
  }

  if (request.method === "PATCH" && path === "/api/admin/profile") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid account profile update is required." }, 400);
    try {
      const profile = await updateAdminProfile(env, ownerId, actorSubject, {
        organizationDisplayName: cleanText(body.organization_display_name, 121),
        contactLabel: cleanText(body.contact_label, 121),
        timezone: cleanText(body.timezone, 81)
      });
      return json({ profile });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      return json({ error: code === "admin_timezone_invalid" ? "Choose a valid IANA timezone."
        : "Organization name and contact label must fit their allowed limits." }, 400);
    }
  }

  if (request.method === "PATCH" && path === "/api/admin/preferences") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "Valid workspace preferences are required." }, 400);
    try {
      const preferences = await updateAdminPreferences(env, ownerId, actorSubject, {
        theme: cleanText(body.theme, 20) as AdminTheme,
        density: cleanText(body.density, 20) as AdminDensity,
        dateFormat: cleanText(body.date_format, 20) as AdminDateFormat,
        defaultLandingView: cleanText(body.default_landing_view, 20) as AdminLandingView
      });
      return json({ preferences });
    } catch { return json({ error: "One or more workspace preferences are invalid." }, 400); }
  }

  if (request.method === "PATCH" && path === "/api/admin/notifications") {
    const body = await readSmallJson(request);
    if (!body || [body.tasks, body.approvals, body.security, body.automation, body.announcements].some((value) => typeof value !== "boolean")) return json({ error: "All in-app notification settings must be boolean values." }, 400);
    try {
      const notifications = await updateAdminNotifications(env, ownerId, actorSubject, {
        tasks: body.tasks === true, approvals: body.approvals === true,
        security: body.security === true, automation: body.automation === true,
        announcements: body.announcements === true
      });
      return json({ notifications });
    } catch { return json({ error: "Notification preferences could not be saved." }, 400); }
  }

  if (request.method === "GET" && path === "/api/admin/access-reviews") {
    try {
      return json({ reviews: await listAccessReviews(env, ownerId, actorSubject) });
    } catch {
      return json({ error: "Access reviews require an active Owner or Administrator membership." }, 403);
    }
  }

  if (request.method === "POST" && path === "/api/admin/access-reviews") {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid access review title is required." }, 400);
    try {
      const review = await createAccessReview(env, ownerId, actorSubject, {
        title: cleanText(body.title, 161),
        dueAt: typeof body.due_at === "string" ? cleanText(body.due_at, 80) : null
      });
      return json(review, 201);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      return json({
        error: code === "access_review_title_invalid" ? "Enter a title of 1–160 characters."
          : code === "access_review_due_date_invalid" ? "Choose a valid review due date."
          : code === "access_review_member_limit_exceeded" ? "This workspace has more than 500 memberships; split the review into smaller governed scopes."
          : code === "access_review_no_members" ? "No reviewable workspace memberships were found."
          : "Access review creation requires an active Owner or Administrator membership."
      }, code === "access_review_permission_denied" ? 403 : 400);
    }
  }

  const accessReviewDetailMatch = path.match(/^\/api\/admin\/access-reviews\/([\w-]+)$/);
  if (request.method === "GET" && accessReviewDetailMatch) {
    try {
      const review = await getAccessReview(env, ownerId, actorSubject, accessReviewDetailMatch[1]!);
      return review ? json(review) : json({ error: "Access review not found." }, 404);
    } catch {
      return json({ error: "Access reviews require an active Owner or Administrator membership." }, 403);
    }
  }

  const accessReviewDecisionMatch = path.match(/^\/api\/admin\/access-reviews\/([\w-]+)\/items\/([\w-]+)$/);
  if (request.method === "PATCH" && accessReviewDecisionMatch) {
    const body = await readSmallJson(request);
    if (!body) return json({ error: "A valid access review decision is required." }, 400);
    try {
      await recordAccessReviewDecision(env, ownerId, actorSubject,
        accessReviewDecisionMatch[1]!, accessReviewDecisionMatch[2]!, {
          decision: cleanText(body.decision, 20) as AccessReviewDecision,
          decisionRole: body.decision_role == null ? null : cleanText(body.decision_role, 20) as AccessReviewRole,
          notes: cleanText(body.notes, 1001)
        });
      const review = await getAccessReview(env, ownerId, actorSubject, accessReviewDecisionMatch[1]!);
      return review ? json(review) : json({ error: "Access review not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      return json({
        error: code === "access_review_item_not_found_or_closed" ? "This review item is unavailable or its review is already complete."
          : code === "access_review_notes_invalid" ? "Review notes must be 1,000 characters or fewer."
          : code === "access_review_decision_role_invalid" ? "Choose a valid role only when recommending a role change."
          : "Access review decisions require an active Owner or Administrator membership."
      }, code === "access_review_permission_denied" ? 403 : 400);
    }
  }

  const accessReviewCompleteMatch = path.match(/^\/api\/admin\/access-reviews\/([\w-]+)\/complete$/);
  if (request.method === "POST" && accessReviewCompleteMatch) {
    try {
      await completeAccessReview(env, ownerId, actorSubject, accessReviewCompleteMatch[1]!);
      const review = await getAccessReview(env, ownerId, actorSubject, accessReviewCompleteMatch[1]!);
      return review ? json(review) : json({ error: "Access review not found." }, 404);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      return json({
        error: code === "access_review_incomplete_or_not_found" ? "Resolve every review item before completion."
          : "Only an active Owner can complete an access review."
      }, code === "access_review_owner_required" ? 403 : 409);
    }
  }


  return json({ error: "Not found." }, 404);
}
