import type { Env } from "../types";
import { authorizeOrganizationPermission } from "./organization-membership-service";

export type OrganizationInviteRole = "administrator" | "operator" | "viewer";

const normalizeEmail = (value: string): string => value.trim().toLowerCase();
const sha256Hex = async (value: string): Promise<string> => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
};
const randomToken = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
};
const validEmail = (value: string): boolean =>
  value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export async function createOrganizationInvitation(
  env: Env,
  input: { organizationId: string; actorSubject: string; inviteeEmail: string; role: OrganizationInviteRole; expiresInHours?: number }
): Promise<{ id: string; token: string; role: OrganizationInviteRole; expiresAt: string }> {
  const actor = await authorizeOrganizationPermission(env, input.organizationId, input.actorSubject, "organization:administer");
  if (!actor) throw new Error("organization_permission_denied");
  const email = normalizeEmail(input.inviteeEmail);
  if (!validEmail(email)) throw new Error("organization_invitation_email_invalid");
  if (!["administrator", "operator", "viewer"].includes(input.role)) throw new Error("organization_invitation_role_invalid");
  if (actor.role !== "owner" && input.role === "administrator") throw new Error("organization_invitation_role_forbidden");
  const hours = input.expiresInHours ?? 72;
  if (!Number.isInteger(hours) || hours < 1 || hours > 168) throw new Error("organization_invitation_expiry_invalid");

  const token = randomToken();
  const [emailHash, tokenHash] = await Promise.all([sha256Hex(email), sha256Hex(token)]);
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  const results = await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO organization_invitations (id, organization_id, invitee_email_sha256, token_sha256, role, status, invited_by_subject, expires_at) SELECT ?, ?, ?, ?, ?, 'pending', ?, ? WHERE EXISTS (SELECT 1 FROM organization_memberships actor JOIN organizations org ON org.id = actor.organization_id WHERE actor.organization_id = ? AND actor.subject_id = ? AND actor.status = 'active' AND org.status = 'active' AND actor.role IN ('owner','administrator') AND (? <> 'administrator' OR actor.role = 'owner'))"
    ).bind(id, input.organizationId, emailHash, tokenHash, input.role, input.actorSubject, expiresAt, input.organizationId, input.actorSubject, input.role),
    env.DB.prepare(
      "INSERT INTO organization_audit_events (id, organization_id, actor_subject, event_type, target_subject, details_json) SELECT ?, ?, ?, 'organization.invitation.created', NULL, ? WHERE EXISTS (SELECT 1 FROM organization_invitations WHERE id = ? AND organization_id = ? AND token_sha256 = ? AND invited_by_subject = ? AND status = 'pending')"
    ).bind(crypto.randomUUID(), input.organizationId, input.actorSubject, JSON.stringify({ invitation_id: id, role: input.role, expires_at: expiresAt }), id, input.organizationId, tokenHash, input.actorSubject)
  ]);
  if (Number(results[0]?.meta?.changes ?? 0) !== 1 || Number(results[1]?.meta?.changes ?? 0) !== 1) {
    throw new Error("organization_invitation_create_failed");
  }
  return { id, token, role: input.role, expiresAt };
}

export async function listOrganizationInvitations(
  env: Env, organizationId: string, actorSubject: string
): Promise<Array<Record<string, unknown>>> {
  const actor = await authorizeOrganizationPermission(env, organizationId, actorSubject, "organization:administer");
  if (!actor) throw new Error("organization_permission_denied");
  const result = await env.DB.prepare(
    "SELECT id, role, status, invited_by_subject, accepted_by_subject, expires_at, accepted_at, created_at FROM organization_invitations WHERE organization_id = ? ORDER BY created_at DESC LIMIT 100"
  ).bind(organizationId).all<Record<string, unknown>>();
  return result.results;
}

export async function revokeOrganizationInvitation(
  env: Env, input: { organizationId: string; invitationId: string; actorSubject: string }
): Promise<boolean> {
  const actor = await authorizeOrganizationPermission(env, input.organizationId, input.actorSubject, "organization:administer");
  if (!actor) throw new Error("organization_permission_denied");
  const revokedAt = new Date().toISOString();
  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE organization_invitations SET status = 'revoked', updated_at = ? WHERE id = ? AND organization_id = ? AND status = 'pending' AND julianday(expires_at) > julianday('now') AND EXISTS (SELECT 1 FROM organization_memberships actor JOIN organizations org ON org.id = actor.organization_id WHERE actor.organization_id = ? AND actor.subject_id = ? AND actor.status = 'active' AND org.status = 'active' AND actor.role IN ('owner','administrator'))"
    ).bind(revokedAt, input.invitationId, input.organizationId, input.organizationId, input.actorSubject),
    env.DB.prepare(
      "INSERT INTO organization_audit_events (id, organization_id, actor_subject, event_type, details_json) SELECT ?, ?, ?, 'organization.invitation.revoked', ? WHERE EXISTS (SELECT 1 FROM organization_invitations WHERE id = ? AND organization_id = ? AND status = 'revoked' AND updated_at = ?)"
    ).bind(crypto.randomUUID(), input.organizationId, input.actorSubject, JSON.stringify({ invitation_id: input.invitationId }), input.invitationId, input.organizationId, revokedAt)
  ]);
  if (Number(results[0]?.meta?.changes ?? 0) !== 1) return false;
  if (Number(results[1]?.meta?.changes ?? 0) !== 1) throw new Error("organization_invitation_audit_failed");
  return true;
}

/**
 * Accepts only a signed Cloudflare Access email claim matching the invitation.
 * The raw invitation token is never persisted. The D1 batch consumes the
 * invitation, creates the membership, and appends its audit event atomically.
 */
export async function acceptOrganizationInvitation(
  env: Env,
  input: { token: string; authenticatedSubject: string; authenticatedEmail: string; identityProvider?: "cloudflare_access"; providerSubjectId?: string }
): Promise<{ organizationId: string; role: OrganizationInviteRole }> {
  if (!/^[a-f0-9]{64}$/.test(input.token) || !input.authenticatedSubject || input.authenticatedSubject.length > 255) {
    throw new Error("organization_invitation_invalid");
  }
  if (input.identityProvider && (input.identityProvider !== "cloudflare_access" ||
      !input.providerSubjectId || input.providerSubjectId !== input.authenticatedSubject || input.providerSubjectId.length > 255)) {
    throw new Error("organization_invitation_identity_invalid");
  }
  const email = normalizeEmail(input.authenticatedEmail);
  if (!validEmail(email)) throw new Error("organization_invitation_email_mismatch");
  const [tokenHash, emailHash] = await Promise.all([sha256Hex(input.token), sha256Hex(email)]);
  const invitation = await env.DB.prepare(
    "SELECT i.id, i.organization_id, i.role FROM organization_invitations i JOIN organizations o ON o.id = i.organization_id AND o.status = 'active' WHERE i.token_sha256 = ? AND i.invitee_email_sha256 = ? AND i.status = 'pending' AND julianday(i.expires_at) > julianday('now') LIMIT 1"
  ).bind(tokenHash, emailHash).first<{ id: string; organization_id: string; role: OrganizationInviteRole }>();
  if (!invitation) throw new Error("organization_invitation_invalid_or_expired");
  if (input.identityProvider === "cloudflare_access") {
    const mapped = await env.DB.prepare(
      "SELECT organization_id, subject_id, status FROM organization_external_identities WHERE provider = 'cloudflare_access' AND provider_subject_id = ? LIMIT 1"
    ).bind(input.providerSubjectId).first<{ organization_id: string; subject_id: string; status: string }>();
    if (mapped && (mapped.organization_id !== invitation.organization_id ||
        mapped.subject_id !== input.authenticatedSubject || mapped.status !== "active")) {
      throw new Error("organization_invitation_identity_conflict");
    }
  }
  const acceptedAt = new Date().toISOString();
  const statements = [
    env.DB.prepare("UPDATE organization_invitations SET status = 'accepted', accepted_by_subject = ?, accepted_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND token_sha256 = ? AND invitee_email_sha256 = ? AND status = 'pending' AND julianday(expires_at) > julianday('now') AND EXISTS (SELECT 1 FROM organizations WHERE id = organization_invitations.organization_id AND status = 'active')")
      .bind(input.authenticatedSubject, acceptedAt, invitation.id, tokenHash, emailHash),
    env.DB.prepare("WITH accepted_invitation AS (SELECT i.organization_id, i.role, i.invited_by_subject FROM organization_invitations i JOIN organizations o ON o.id = i.organization_id AND o.status = 'active' WHERE i.id = ? AND i.status = 'accepted' AND i.accepted_by_subject = ? AND i.accepted_at = ?) INSERT INTO organization_memberships (organization_id, subject_id, role, status, invited_by_subject, joined_at) SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM organization_memberships existing WHERE existing.organization_id = accepted_invitation.organization_id AND existing.subject_id = ? AND (existing.status <> 'active' OR existing.role = 'owner')) THEN accepted_invitation.organization_id ELSE NULL END, ?, accepted_invitation.role, 'active', accepted_invitation.invited_by_subject, ? FROM accepted_invitation WHERE 1 = 1 ON CONFLICT(organization_id, subject_id) DO UPDATE SET role = excluded.role, invited_by_subject = excluded.invited_by_subject, updated_at = CURRENT_TIMESTAMP WHERE organization_memberships.status = 'active' AND organization_memberships.role <> 'owner'")
      .bind(invitation.id, input.authenticatedSubject, acceptedAt, input.authenticatedSubject, input.authenticatedSubject, acceptedAt)
  ];
  if (input.identityProvider === "cloudflare_access") {
    statements.push(env.DB.prepare("INSERT INTO organization_external_identities (organization_id, provider, provider_subject_id, subject_id, status, verified_at) SELECT ?, 'cloudflare_access', ?, ?, 'active', CURRENT_TIMESTAMP WHERE EXISTS (SELECT 1 FROM organization_memberships WHERE organization_id = ? AND subject_id = ? AND status = 'active') ON CONFLICT(provider, provider_subject_id) DO UPDATE SET verified_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE organization_external_identities.organization_id = excluded.organization_id AND organization_external_identities.subject_id = excluded.subject_id AND organization_external_identities.status = 'active'")
      .bind(invitation.organization_id, input.providerSubjectId, input.authenticatedSubject, invitation.organization_id, input.authenticatedSubject));
  }
  statements.push(env.DB.prepare("INSERT INTO organization_audit_events (id, organization_id, actor_subject, event_type, details_json) SELECT ?, CASE WHEN EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id = ? AND m.subject_id = ? AND m.status = 'active' AND m.role = ?) THEN ? ELSE NULL END, ?, 'organization.invitation.accepted', ? WHERE EXISTS (SELECT 1 FROM organization_invitations i WHERE i.id = ? AND i.status = 'accepted' AND i.accepted_by_subject = ? AND i.accepted_at = ?)")
    .bind(crypto.randomUUID(), invitation.organization_id, input.authenticatedSubject, invitation.role, invitation.organization_id, input.authenticatedSubject, JSON.stringify({ invitation_id: invitation.id, role: invitation.role }), invitation.id, input.authenticatedSubject, acceptedAt));
  const results = await env.DB.batch(statements);
  const expected = input.identityProvider === "cloudflare_access" ? 4 : 3;
  if (results.length !== expected || Number(results[0]?.meta?.changes ?? 0) !== 1 ||
      Number(results[1]?.meta?.changes ?? 0) !== 1 ||
      (input.identityProvider === "cloudflare_access" && Number(results[2]?.meta?.changes ?? 0) !== 1) ||
      Number(results[expected - 1]?.meta?.changes ?? 0) !== 1) {
    throw new Error("organization_invitation_invalid_or_already_used");
  }
  return { organizationId: invitation.organization_id, role: invitation.role };
}
