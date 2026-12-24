import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/organization-membership-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeD1 = (db, beforeBatch) => ({
  prepare(sql) {
    const statement = { sql, values: [] };
    statement.bind = (...values) => { statement.values = values; return statement; };
    statement.first = async () => db.prepare(sql).get(...statement.values);
    statement.all = async () => ({ results: db.prepare(sql).all(...statement.values) });
    statement.run = async () => ({ meta: { changes: Number(db.prepare(sql).run(...statement.values).changes) } });
    return statement;
  },
  async batch(statements) {
    if (beforeBatch) beforeBatch();
    db.exec("BEGIN");
    try {
      const results = statements.map((statement) => ({
        meta: { changes: Number(db.prepare(statement.sql).run(...statement.values).changes) }
      }));
      db.exec("COMMIT");
      return results;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
});

const setupOrganization = (db, id = "organization-members-0001") => {
  db.prepare("INSERT INTO organizations (id, display_name, status, created_by_subject) VALUES (?, 'XûQ', 'active', ?)").run(id, "owner-subject");
  db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'owner-subject', 'owner', 'active', CURRENT_TIMESTAMP)").run(id);
  return id;
};

test("organization member listing is administrator-scoped and returns only the selected tenant", async () => {
  const { listOrganizationMembers } = await loadService();
  const db = new DatabaseSync(":memory:");
  try {
    const migration = await readFile(new URL("../migrations/0027_organization_tenant_identity.sql", import.meta.url), "utf8");
    db.exec(migration);
    const orgA = setupOrganization(db, "organization-members-A01");
    const orgB = setupOrganization(db, "organization-members-B01");
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'admin-a', 'administrator', 'active', CURRENT_TIMESTAMP)").run(orgA);
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'member-a', 'operator', 'active', CURRENT_TIMESTAMP)").run(orgA);
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'member-b', 'viewer', 'active', CURRENT_TIMESTAMP)").run(orgB);

    const DB = makeD1(db);
    const members = await listOrganizationMembers({ DB }, orgA, "admin-a");
    assert.equal(members.length, 3);
    assert.ok(members.every((member) => member.subject_id !== "member-b"));
    await assert.rejects(() => listOrganizationMembers({ DB }, orgB, "admin-a"), /organization_permission_denied/);
    await assert.rejects(() => listOrganizationMembers({ DB }, orgA, "member-a"), /organization_permission_denied/);
  } finally {
    db.close();
  }
});

test("administrators can manage operators and viewers but cannot grant or alter privileged roles", async () => {
  const { updateOrganizationMembership } = await loadService();
  const db = new DatabaseSync(":memory:");
  try {
    const migration = await readFile(new URL("../migrations/0027_organization_tenant_identity.sql", import.meta.url), "utf8");
    db.exec(migration);
    const org = setupOrganization(db, "organization-members-admin1");
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'admin-subject', 'administrator', 'active', CURRENT_TIMESTAMP)").run(org);
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'operator-subject', 'operator', 'active', CURRENT_TIMESTAMP)").run(org);
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'viewer-subject', 'viewer', 'active', CURRENT_TIMESTAMP)").run(org);
    const DB = makeD1(db);

    assert.equal(await updateOrganizationMembership({ DB }, {
      organizationId: org, actorSubjectId: "admin-subject", targetSubjectId: "operator-subject",
      role: "viewer", status: "suspended"
    }), true);
    const changed = db.prepare("SELECT role, status FROM organization_memberships WHERE organization_id = ? AND subject_id = 'operator-subject'").get(org);
    assert.equal(changed.role, "viewer");
    assert.equal(changed.status, "suspended");

    await assert.rejects(() => updateOrganizationMembership({ DB }, {
      organizationId: org, actorSubjectId: "admin-subject", targetSubjectId: "viewer-subject",
      role: "administrator", status: "active"
    }), /organization_membership_role_forbidden/);
    await assert.rejects(() => updateOrganizationMembership({ DB }, {
      organizationId: org, actorSubjectId: "admin-subject", targetSubjectId: "owner-subject",
      role: "viewer", status: "suspended"
    }), /organization_membership_role_forbidden/);

    const audit = db.prepare("SELECT actor_subject, target_subject, event_type, details_json FROM organization_audit_events WHERE organization_id = ?").get(org);
    assert.equal(audit.actor_subject, "admin-subject");
    assert.equal(audit.target_subject, "operator-subject");
    assert.equal(audit.event_type, "organization.membership.updated");
    assert.match(audit.details_json, /suspended/);
  } finally {
    db.close();
  }
});

test("only owners can grant administrator roles and last active owner cannot be demoted or suspended", async () => {
  const { updateOrganizationMembership } = await loadService();
  const migration = await readFile(new URL("../migrations/0027_organization_tenant_identity.sql", import.meta.url), "utf8");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(migration);
    const org = setupOrganization(db, "organization-members-owner1");
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'viewer-subject', 'viewer', 'active', CURRENT_TIMESTAMP)").run(org);
    const DB = makeD1(db);

    assert.equal(await updateOrganizationMembership({ DB }, {
      organizationId: org, actorSubjectId: "owner-subject", targetSubjectId: "viewer-subject",
      role: "administrator", status: "active"
    }), true);

    await assert.rejects(() => updateOrganizationMembership({ DB }, {
      organizationId: org, actorSubjectId: "owner-subject", targetSubjectId: "owner-subject",
      role: "viewer", status: "suspended"
    }), /organization_last_owner_required/);
    const owner = db.prepare("SELECT role, status FROM organization_memberships WHERE organization_id = ? AND subject_id = 'owner-subject'").get(org);
    assert.equal(owner.role, "owner");
    assert.equal(owner.status, "active");
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM organization_audit_events WHERE organization_id = ? AND target_subject = 'owner-subject'").get(org).count, 0);
  } finally {
    db.close();
  }
});

test("revoked memberships are terminal and cannot be silently reactivated", async () => {
  const { updateOrganizationMembership } = await loadService();
  const db = new DatabaseSync(":memory:");
  try {
    const migration = await readFile(new URL("../migrations/0027_organization_tenant_identity.sql", import.meta.url), "utf8");
    db.exec(migration);
    const org = setupOrganization(db, "organization-members-revoke1");
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'revoked-subject', 'viewer', 'revoked', CURRENT_TIMESTAMP)").run(org);
    const result = await updateOrganizationMembership({ DB: makeD1(db) }, {
      organizationId: org, actorSubjectId: "owner-subject", targetSubjectId: "revoked-subject",
      role: "operator", status: "active"
    });
    assert.equal(result, false);
    assert.equal(db.prepare("SELECT status FROM organization_memberships WHERE organization_id = ? AND subject_id = 'revoked-subject'").get(org).status, "revoked");
  } finally {
    db.close();
  }
});


test("membership mutation revalidates the actor inside the write transaction", async () => {
  const { updateOrganizationMembership } = await loadService();
  const db = new DatabaseSync(":memory:");
  try {
    const migration = await readFile(new URL("../migrations/0027_organization_tenant_identity.sql", import.meta.url), "utf8");
    db.exec(migration);
    const org = setupOrganization(db, "organization-members-race1");
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'admin-race', 'administrator', 'active', CURRENT_TIMESTAMP)").run(org);
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'operator-race', 'operator', 'active', CURRENT_TIMESTAMP)").run(org);

    const DB = makeD1(db, () => {
      db.prepare("UPDATE organization_memberships SET status = 'suspended' WHERE organization_id = ? AND subject_id = 'admin-race'").run(org);
    });
    const changed = await updateOrganizationMembership({ DB }, {
      organizationId: org, actorSubjectId: "admin-race", targetSubjectId: "operator-race",
      role: "viewer", status: "suspended"
    });
    assert.equal(changed, false);
    const target = db.prepare("SELECT role, status FROM organization_memberships WHERE organization_id = ? AND subject_id = 'operator-race'").get(org);
    assert.equal(target.role, "operator");
    assert.equal(target.status, "active");
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM organization_audit_events WHERE organization_id = ? AND target_subject = 'operator-race'").get(org).count, 0);
  } finally {
    db.close();
  }
});


test("tenant resolution uses only the authenticated subject and rejects missing or ambiguous active tenants", async () => {
  const { resolveUniqueActiveOrganizationMembership } = await loadService();
  const db = new DatabaseSync(":memory:");
  try {
    const migration = await readFile(new URL("../migrations/0027_organization_tenant_identity.sql", import.meta.url), "utf8");
    db.exec(migration);
    const orgA = setupOrganization(db, "organization-resolve-A01");
    const orgB = setupOrganization(db, "organization-resolve-B01");
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'single-tenant-user', 'operator', 'active', CURRENT_TIMESTAMP)").run(orgA);
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'ambiguous-user', 'viewer', 'active', CURRENT_TIMESTAMP)").run(orgA);
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'ambiguous-user', 'operator', 'active', CURRENT_TIMESTAMP)").run(orgB);
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'suspended-user', 'viewer', 'suspended', CURRENT_TIMESTAMP)").run(orgA);

    const DB = makeD1(db);
    const unique = await resolveUniqueActiveOrganizationMembership({ DB }, "single-tenant-user");
    assert.equal(unique?.organization_id, orgA);
    assert.equal(unique?.subject_id, "single-tenant-user");
    assert.equal(unique?.role, "operator");
    assert.equal(await resolveUniqueActiveOrganizationMembership({ DB }, "unknown-user"), null);
    assert.equal(await resolveUniqueActiveOrganizationMembership({ DB }, "suspended-user"), null);
    assert.equal(await resolveUniqueActiveOrganizationMembership({ DB }, "ambiguous-user"), null);
    assert.equal(await resolveUniqueActiveOrganizationMembership({ DB }, ""), null);
  } finally {
    db.close();
  }
});


test("active tenant discovery is subject-scoped and explicit selection rejects foreign or inactive tenants", async () => {
  const { listActiveOrganizationMemberships, resolveActiveOrganizationMembership } = await loadService();
  const db = new DatabaseSync(":memory:");
  try {
    const migration = await readFile(new URL("../migrations/0027_organization_tenant_identity.sql", import.meta.url), "utf8");
    db.exec(migration);
    const orgA = setupOrganization(db, "organization-discovery-A01");
    const orgB = setupOrganization(db, "organization-discovery-B01");
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'multi-tenant-user', 'operator', 'active', CURRENT_TIMESTAMP)").run(orgA);
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'multi-tenant-user', 'viewer', 'active', CURRENT_TIMESTAMP)").run(orgB);
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'multi-tenant-user', 'administrator', 'suspended', CURRENT_TIMESTAMP)").run(setupOrganization(db, "organization-discovery-C01"));

    const DB = makeD1(db);
    const memberships = await listActiveOrganizationMemberships({ DB }, "multi-tenant-user");
    assert.equal(memberships.length, 2);
    assert.deepEqual(new Set(memberships.map((item) => item.organization_id)), new Set([orgA, orgB]));
    assert.ok(memberships.every((item) => item.subject_id === "multi-tenant-user"));
    assert.deepEqual(await listActiveOrganizationMemberships({ DB }, ""), []);
    assert.equal((await resolveActiveOrganizationMembership({ DB }, orgA, "multi-tenant-user"))?.organization_id, orgA);
    assert.equal(await resolveActiveOrganizationMembership({ DB }, orgA, "foreign-user"), null);
    assert.equal(await resolveActiveOrganizationMembership({ DB }, "missing-organization", "multi-tenant-user"), null);
  } finally {
    db.close();
  }
});
