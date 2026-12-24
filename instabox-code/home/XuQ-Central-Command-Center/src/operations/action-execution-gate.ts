import type { ActionApproval, ActionPolicyDecision, ActionPolicyInput } from "./action-policy";

export interface ActionApprovalLookup {
  ownerId: string;
  actorId: string;
  approvalId: string;
  action: string;
  targetType: string;
  targetId: string;
  riskLevel: Exclude<ActionPolicyInput["risk"], "read">;
  environment: ActionPolicyInput["environment"];
}
export interface ActionApprovalConsumption extends ActionApprovalLookup {
  approverId: string;
}

export interface ActionExecutionGateDependencies {
  evaluate(input: ActionPolicyInput): ActionPolicyDecision;
  getApproval(input: ActionApprovalLookup): Promise<ActionApproval | null>;
  consumeApproval(input: ActionApprovalConsumption): Promise<boolean>;
}

/**
 * Shared execution boundary for future mutations and external operations.
 * A successful non-read decision consumes its exact approval immediately
 * before the caller performs the side effect. Callers MUST stop unless allowed.
 */
export async function authorizeActionExecution(
  input: Omit<ActionPolicyInput, "approval"> & {
    approvalId?: string | null;
    approverId?: string;
  },
  dependencies: ActionExecutionGateDependencies
): Promise<ActionPolicyDecision> {
  const { approvalId, ...policyInput } = input;
  if (policyInput.risk === "read") {
    return dependencies.evaluate({ ...policyInput, approval: null });
  }

  if (!approvalId) {
    return dependencies.evaluate({ ...policyInput, approval: null });
  }

  const approvalInput: ActionApprovalLookup = {
    ownerId: policyInput.ownerId,
    actorId: policyInput.actorId,
    approvalId,
    action: policyInput.action,
    targetType: policyInput.targetType,
    targetId: policyInput.targetId,
    riskLevel: policyInput.risk,
    environment: policyInput.environment
  };
  const approval = await dependencies.getApproval(approvalInput);
  const decision = dependencies.evaluate({ ...policyInput, approval });
  if (!decision.allowed || !approval) return decision;

  const consumed = await dependencies.consumeApproval({ ...approvalInput, approverId: approval.approverId });
  if (!consumed) {
    return dependencies.evaluate({
      ...policyInput,
      approval: { ...approval!, consumedAt: policyInput.now ?? Date.now() }
    });
  }
  return decision;
}
