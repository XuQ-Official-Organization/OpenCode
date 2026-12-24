import type { Env, WorkspaceRole } from "../types";
import { consumeActionApproval, getUsableActionApproval } from "./approval-service";
import { authorizeActionExecution } from "./action-execution-gate";
import { evaluateActionPolicy } from "./action-policy";

export interface ControlPlaneAuthorization {
  allowed: boolean;
  reasonCode: string;
}

/**
 * Authorize owner-initiated changes to local integration credentials and
 * connection state. This boundary never enables provider writes, paid AI,
 * production/staging writes, or external execution.
 */
export async function authorizeControlPlaneChange(
  env: Env,
  input: {
    ownerId: string;
    actorId: string;
    actorRole: WorkspaceRole;
    action: string;
    targetType: string;
    targetId: string;
    approvalId?: string | null;
    now?: number;
  }
): Promise<ControlPlaneAuthorization> {
  if (input.actorRole !== "owner" || !input.actorId) {
    return { allowed: false, reasonCode: "workspace_owner_required" };
  }
  const capability = "control_plane:credential_management";
  const policyInput = {
    ownerId: input.ownerId,
    actorId: input.actorId,
    connectionOwnerId: input.ownerId,
    connectionStatus: "connected" as const,
    grantedCapabilities: [capability],
    requiredCapability: capability,
    targetId: input.targetId,
    risk: "sensitive" as const,
    environment: "other" as const,
    ...(input.approvalId === undefined ? {} : { approvalId: input.approvalId }),
    flags: {
      stagingWritesEnabled: false,
      productionWritesEnabled: false,
      externalExecutionEnabled: false,
      paidAiEnabled: false
    },
    ...(input.now === undefined ? {} : { now: input.now })
  };
  const dependencies = {
    evaluate: evaluateActionPolicy,
    getApproval: (approvalInput: Parameters<typeof getUsableActionApproval>[1]) => getUsableActionApproval(env, approvalInput),
    consumeApproval: (approvalInput: Parameters<typeof consumeActionApproval>[1]) => consumeActionApproval(env, approvalInput)
  };
  const contracts = [{ action: input.action, targetType: input.targetType }];
  const legacyProviderConnectionApproval =
    input.action === "provider.connection.create" &&
    input.targetType === "provider_catalog" &&
    ["cloudflare", "supabase", "vercel"].includes(input.targetId);
  if (legacyProviderConnectionApproval) contracts.push({ action: "provider.connect", targetType: "provider" });
  let decision: ControlPlaneAuthorization = { allowed: false, reasonCode: "explicit_approval_required" };
  for (const contract of contracts) {
    decision = await authorizeActionExecution({
      ...policyInput,
      action: contract.action,
      targetType: contract.targetType
    }, dependencies);
    if (decision.allowed || decision.reasonCode !== "explicit_approval_required") return decision;
  }
  return decision;
}
