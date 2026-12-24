import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/organization-membership-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = (row) => {
  const calls = [];
  return {
    calls,
    DB: {
      prepare(sql) {
        calls.push({ sql, values: [] });
        const call = calls[calls.length - 1];
        return {
          bind(...values) { call.values = values; return this; },
          async first() { return row; }
        };
      }
    }
  };
};

test("organization membership resolution trusts only the supplied authenticated subject and active tenant membership", async () => {
  const { resolveActiveOrganizationMembership } = await loadService();
  const env = makeEnv({
    organization_id: "org-xuq-001", organization_name: "XûQ",
    organization_status: "active", subject_id: "access-sub-owner",
    role: "owner", membership_status: "active"
  });
  const result = await resolveActiveOrganizationMembership(env, "org-xuq-001", "access-sub-owner");
  assert.equal(result?.role, "owner");
  assert.deepEqual(env.calls[0].values, ["org-xuq-001", "access-sub-owner"]);
  assert.match(env.calls[0].sql, /m\.subject_id = \?/);
});

test("missing, suspended, revoked, invited, unknown-role, and suspended-tenant memberships fail closed", async () => {
  const { resolveActiveOrganizationMembership } = await loadService();
  for (const row of [
    null,
    { organization_id: "org", organization_name: "X", organization_status: "active", subject_id: "sub", role: "viewer", membership_status: "invited" },
    { organization_id: "org", organization_name: "X", organization_status: "active", subject_id: "sub", role: "viewer", membership_status: "suspended" },
    { organization_id: "org", organization_name: "X", organization_status: "active", subject_id: "sub", role: "viewer", membership_status: "revoked" },
    { organization_id: "org", organization_name: "X", organization_status: "suspended", subject_id: "sub", role: "owner", membership_status: "active" },
    { organization_id: "org", organization_name: "X", organization_status: "active", subject_id: "sub", role: "superuser", membership_status: "active" }
  ]) {
    assert.equal(await resolveActiveOrganizationMembership(makeEnv(row), "org", "sub"), null);
  }
});

test("organization role permissions enforce least privilege", async () => {
  const { organizationRoleAllows } = await loadService();
  assert.equal(organizationRoleAllows("owner", "organization:own"), true);
  assert.equal(organizationRoleAllows("administrator", "organization:administer"), true);
  assert.equal(organizationRoleAllows("administrator", "organization:own"), false);
  assert.equal(organizationRoleAllows("operator", "organization:operate"), true);
  assert.equal(organizationRoleAllows("operator", "organization:administer"), false);
  assert.equal(organizationRoleAllows("viewer", "organization:read"), true);
  assert.equal(organizationRoleAllows("viewer", "organization:operate"), false);
});

test("permission authorization returns no membership when the requested permission is absent", async () => {
  const { authorizeOrganizationPermission } = await loadService();
  const row = { organization_id: "org", organization_name: "XûQ", organization_status: "active", subject_id: "sub", role: "viewer", membership_status: "active" };
  assert.equal(await authorizeOrganizationPermission(makeEnv(row), "org", "sub", "organization:administer"), null);
  assert.equal((await authorizeOrganizationPermission(makeEnv(row), "org", "sub", "organization:read"))?.role, "viewer");
});

test("organization membership resolver does not accept client-controlled identity or inactive state", async () => {
  const source = await readFile(new URL("../src/operations/organization-membership-service.ts", import.meta.url), "utf8");
  assert.match(source, /authenticatedSubjectId/);
  assert.match(source, /m\.subject_id = \?/);
  assert.match(source, /organization_status !== "active"/);
  assert.match(source, /membership_status !== "active"/);
  assert.match(source, /Object\.hasOwn\(ROLE_PERMISSIONS, row\.role\)/);
});


test("tenant discovery returns every active membership for the authenticated subject without trusting client identity", async () => {
  const { listActiveOrganizationMemberships } = await loadService();
  const calls = [];
  const rows = [
    { organization_id: "org-a", organization_name: "Alpha", organization_status: "active", subject_id: "verified-sub", role: "owner", membership_status: "active" },
    { organization_id: "org-b", organization_name: "Beta", organization_status: "active", subject_id: "verified-sub", role: "viewer", membership_status: "active" },
    { organization_id: "org-c", organization_name: "Suspended", organization_status: "suspended", subject_id: "verified-sub", role: "operator", membership_status: "active" },
    { organization_id: "org-d", organization_name: "Revoked", organization_status: "active", subject_id: "verified-sub", role: "operator", membership_status: "revoked" },
    { organization_id: "org-e", organization_name: "Unknown role", organization_status: "active", subject_id: "verified-sub", role: "superuser", membership_status: "active" }
  ];
  const env = { DB: { prepare(sql) {
    const call = { sql, values: [] }; calls.push(call);
    return { bind(...values) { call.values = values; return this; }, async all() { return { results: rows }; } };
  } } };
  const memberships = await listActiveOrganizationMemberships(env, "verified-sub");
  assert.deepEqual(memberships.map((item) => item.organization_id), ["org-a", "org-b"]);
  assert.deepEqual(calls[0].values, ["verified-sub"]);
  assert.match(calls[0].sql, /m\.subject_id = \?/);
  assert.match(calls[0].sql, /o\.status = 'active'/);
  assert.match(calls[0].sql, /m\.status = 'active'/);
});

test("unique tenant resolver never silently selects one of multiple active memberships", async () => {
  const { resolveUniqueActiveOrganizationMembership } = await loadService();
  const rows = [
    { organization_id: "org-a", organization_name: "Alpha", organization_status: "active", subject_id: "verified-sub", role: "owner", membership_status: "active" },
    { organization_id: "org-b", organization_name: "Beta", organization_status: "active", subject_id: "verified-sub", role: "viewer", membership_status: "active" }
  ];
  const calls = [];
  const env = { DB: { prepare(sql) {
    const call = { sql, values: [] }; calls.push(call);
    return { bind(...values) { call.values = values; return this; }, async all() { return { results: rows }; } };
  } } };
  assert.equal(await resolveUniqueActiveOrganizationMembership(env, "verified-sub"), null);
  assert.deepEqual(calls[0].values, ["verified-sub"]);
  assert.match(calls[0].sql, /LIMIT 2/);
});

test("unique tenant resolver returns the sole active membership and rejects invalid subjects without querying", async () => {
  const { resolveUniqueActiveOrganizationMembership } = await loadService();
  const row = { organization_id: "org-a", organization_name: "Alpha", organization_status: "active", subject_id: "verified-sub", role: "owner", membership_status: "active" };
  let calls = 0;
  const env = { DB: { prepare() { calls++; return { bind() { return this; }, async all() { return { results: [row] }; } }; } } };
  assert.equal((await resolveUniqueActiveOrganizationMembership(env, "verified-sub"))?.organization_id, "org-a");
  assert.equal(await resolveUniqueActiveOrganizationMembership(env, ""), null);
  assert.equal(calls, 1);
});
