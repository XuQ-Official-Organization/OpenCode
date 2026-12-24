import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("organization membership APIs use the authenticated Access subject and server-side role gates", async () => {
  const [api, worker, service] = await Promise.all([
    readFile(new URL("../src/api.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/index.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/operations/organization-membership-service.ts", import.meta.url), "utf8")
  ]);

  assert.match(worker, /authenticate\(request, env\)/);
  assert.match(worker, /handleApi\(request, env, identity\.workspaceId, identity\.email, identity\.actorSubject, identity\.role\)/);
  assert.ok(api.includes("const organizationMembersMatch = path.match(/^\\/api\\/organizations\\/([^/]{16,80})\\/members$/);"));
  assert.match(api, /listOrganizationMembers\(env, organizationMembersMatch\[1\]!, actorSubject\)/);
  assert.match(api, /actorSubjectId: actorSubject/);
  assert.match(api, /targetSubjectId: cleanText\(body\.subject_id, 255\)/);
  assert.match(api, /updateOrganizationMembership\(env/);
  assert.match(api, /listOrganizationAuditEvents\(env, organizationAuditMatch\[1\]!, actorSubject\)/);
  assert.match(service, /authorizeOrganizationPermission\(\s*env, organizationId, authenticatedSubjectId, "organization:administer"/);
  assert.match(service, /input\.actorSubjectId === input\.targetSubjectId/);
  assert.match(service, /organization_membership_role_forbidden/);
  assert.match(service, /organization_last_owner_required/);
  assert.match(service, /WHERE organization_id = \? AND subject_id = \?/);
});

test("organization membership APIs expose no direct member deletion or invitation bypass", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const service = await readFile(new URL("../src/operations/organization-membership-service.ts", import.meta.url), "utf8");
  assert.match(api, /organizationMembersMatch && request\.method === "GET"/);
  assert.match(api, /organizationMembersMatch && request\.method === "PATCH"/);
  assert.match(api, /organizationAuditMatch && request\.method === "GET"/);
  assert.doesNotMatch(api, /organizationMembersMatch && request\.method === "DELETE"/);
  assert.match(service, /status IN \('active','suspended'\)/);
  assert.match(service, /target\.status === "revoked"/);
});
