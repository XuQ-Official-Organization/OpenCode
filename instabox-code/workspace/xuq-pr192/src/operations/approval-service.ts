import type { Env } from "../types";
import type { ActionApproval } from "./action-policy";

export type ApprovalRisk =
  | "reversible"
  | "sensitive"
  | "production"
  | "destructive"
  | "external_execution"
  | "paid_ai";
export type ApprovalEnvironment = "production" | "staging" | "development" | "other";

export interface CreateApprovalInput {
  ownerId: string;
  requesterId: string;
  action: string;
  targetType: string;
  targetId: string;
  providerKey?: string | null;
  riskLevel: ApprovalRisk;
  environment: ApprovalEnvironment;
  justification?: string;
  now?: number;
  ttlMs?: number;
}

const clean = (value: string, max: number): string => value.trim().slice(0, max);

const isActiveWorkspaceOwner = async (env: Env, ownerId: string, subjectId: string): Promise<boolean> => {
  if (!ownerId || !subjectId) return false;
  try {
    const membership = await env.DB.prepare(
      "SELECT 1 AS allowed FROM organization_memberships WHERE organization_id = ? AND subject_id = ? AND role = 'owner' AND status = 'active' LIMIT 1"
    ).bind(ownerId, subjectId).first<{ allowed: number }>();
    return Number(membership?.allowed ?? 0) === 1;
  } catch {
    return false;
  }
};

const approvalTtl = (value: number | undefined): number =>
  Number.isFinite(value) ? Math.min(Math.max(Math.trunc(value!), 60_000), 86_400_000) : 900_000;

export async function createActionApproval(env: Env, input: CreateApprovalInput): Promise<string> {
  const ownerId = clean(input.ownerId, 200);
  const requesterId = clean(input.requesterId, 200);
  const action = clean(input.action, 120);
  const targetType = clean(input.targetType, 100);
  const targetId = clean(input.targetId, 240);
  if (!ownerId || !requesterId || !action || !targetType || !targetId ||
      !["reversible", "sensitive", "production", "destructive", "external_execution", "paid_ai"].includes(input.riskLevel) ||
      !["production", "staging", "development", "other"].includes(input.environment)) {
    throw new Error("approval_request_invalid");
  }
  const now = input.now ?? Date.now();
  const id = crypto.randomUUID();
  const requestedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + approvalTtl(input.ttlMs)).toISOString();
  await env.DB.prepare(
    "INSERT INTO action_approvals (id, owner_id, requester_id, action, target_type, target_id, provider_key, risk_level, environment, justification, status, requested_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)"
  ).bind(
    id, ownerId, requesterId, action, targetType, targetId,
    input.providerKey ? clean(input.providerKey, 64) : null,
    input.riskLevel, input.environment, clean(input.justification ?? "", 500),
    requestedAt, expiresAt
  ).run();
  return id;
}

export async function decideActionApproval(
  env: Env,
  input: {
    ownerId: string;
    approverId: string;
    approvalId: string;
    decision: "approved" | "rejected";
    reason?: string;
    now?: number;
    ttlMs?: number;
  }
): Promise<boolean> {
  if (!(await isActiveWorkspaceOwner(env, input.ownerId, input.approverId))) return false;
  const now = input.now ?? Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresAt = new Date(now + approvalTtl(input.ttlMs)).toISOString();
  const result = await env.DB.prepare(
    "UPDATE action_approvals SET status = ?, approver_id = ?, decided_at = ?, expires_at = ?, decision_reason = ? WHERE id = ? AND owner_id = ? AND status = 'pending' AND expires_at > ? AND (requester_id <> ? OR (risk_level = 'reversible' AND environment IN ('development', 'other'))) AND EXISTS (SELECT 1 FROM organization_memberships WHERE organization_id = ? AND subject_id = ? AND role = 'owner' AND status = 'active')"
  ).bind(
    input.decision, input.approverId, nowIso, expiresAt,
    clean(input.reason ?? "", 500) || null,
    input.approvalId, input.ownerId, nowIso, input.approverId, input.ownerId, input.approverId
  ).run();
  return result.meta.changes === 1;
}

export async function getUsableActionApproval(
  env: Env,
  input: {
    ownerId: string;
    actorId: string;
    approvalId: string;
    action: string;
    targetType: string;
    targetId: string;
    riskLevel: ApprovalRisk;
    environment: ApprovalEnvironment;
    now?: number;
  }
): Promise<ActionApproval | null> {
  const now = input.now ?? Date.now();
  const row = await env.DB.prepare(
    "SELECT id, owner_id, requester_id, approver_id, action, target_type, target_id, risk_level, environment, decided_at, expires_at, consumed_at FROM action_approvals WHERE id = ? AND owner_id = ? AND requester_id = ? AND action = ? AND target_type = ? AND target_id = ? AND risk_level = ? AND environment = ? AND status = 'approved' AND consumed_at IS NULL AND expires_at > ? AND EXISTS (SELECT 1 FROM organization_memberships WHERE organization_id = action_approvals.owner_id AND subject_id = action_approvals.approver_id AND role = 'owner' AND status = 'active') AND (approver_id <> requester_id OR (risk_level = 'reversible' AND environment IN ('development', 'other')))"
  ).bind(
    input.approvalId, input.ownerId, input.actorId,
    input.action, input.targetType, input.targetId, input.riskLevel, input.environment, new Date(now).toISOString()
  ).first<{
    id: string; owner_id: string; requester_id: string; approver_id: string;
    action: string; target_type: string; target_id: string; risk_level: ApprovalRisk; environment: ApprovalEnvironment; decided_at: string; expires_at: string; consumed_at: string | null;
  }>();
  if (!row || !(await isActiveWorkspaceOwner(env, input.ownerId, row.approver_id))) return null;
  return {
    id: row.id,
    ownerId: row.owner_id,
    actorId: row.requester_id,
    approverId: row.approver_id,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    risk: row.risk_level,
    environment: row.environment,
    approvedAt: Date.parse(row.decided_at),
    expiresAt: Date.parse(row.expires_at),
    consumedAt: row.consumed_at ? Date.parse(row.consumed_at) : null
  };
}

/**
 * Consume immediately before performing the approved action. The conditional
 * update is the replay guard; a false result means the action must not run.
 */
export async function consumeActionApproval(
  env: Env,
  input: {
    ownerId: string;
    actorId: string;
    approverId: string;
    approvalId: string;
    action: string;
    targetType: string;
    targetId: string;
    riskLevel: ApprovalRisk;
    environment: ApprovalEnvironment;
    now?: number;
  }
): Promise<boolean> {
  if (!(await isActiveWorkspaceOwner(env, input.ownerId, input.approverId))) return false;
  const nowIso = new Date(input.now ?? Date.now()).toISOString();
  const result = await env.DB.prepare(
    "UPDATE action_approvals SET status = 'consumed', consumed_at = ?, consumed_by = ? WHERE id = ? AND owner_id = ? AND requester_id = ? AND approver_id = ? AND action = ? AND target_type = ? AND target_id = ? AND risk_level = ? AND environment = ? AND status = 'approved' AND consumed_at IS NULL AND expires_at > ? AND EXISTS (SELECT 1 FROM organization_memberships WHERE organization_id = ? AND subject_id = ? AND role = 'owner' AND status = 'active')"
  ).bind(
    nowIso, input.actorId, input.approvalId, input.ownerId, input.actorId,
    input.approverId, input.action, input.targetType, input.targetId, input.riskLevel, input.environment, nowIso,
    input.ownerId, input.approverId
  ).run();
  return result.meta.changes === 1;
}
