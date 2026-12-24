import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";

const loadService = async (actorRole = "administrator") => {
  const source = await readFile(new URL("../src/operations/organization-invitation-service.ts", import.meta.url), "utf8");
  const injected = source.replace(
    'import { authorizeOrganizationPermission } from "./organization-membership-service";',
    'const authorizeOrganizationPermission = async () => ({ role: "' + actorRole + '" });'
  );
  const compiled = ts.transpileModule(injected, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const setup = async (beforeBatch) => {
  const db = new DatabaseSync(":memory:");
  const migration = await readFile(new URL("../migrations/0027_organization_tenant_identity.sql", import.meta.url), "utf8");
  db.exec(migration);
  const org = "organization-invite-race-0001";
  db.prepare("INSERT INTO organizations (id, display_name, status, created_by_subject) VALUES (?, 'XûQ', 'active', 'owner-subject')").run(org);
  db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'owner-subject', 'owner', 'active', CURRENT_TIMESTAMP)").run(org);
  db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, 'admin-subject', 'administrator', 'active', CURRENT_TIMESTAMP)").run(org);
  const DB = {
    prepare(sql) {
      const statement = { sql, values: [] };
      statement.bind = (...values) => { statement.values = values; return statement; };
      statement.first = async () => db.prepare(sql).get(...statement.values);
      statement.all = async () => ({ results: db.prepare(sql).all(...statement.values) });
      statement.run = async () => ({ meta: { changes: Number(db.prepare(sql).run(...statement.values).changes) } });
      return statement;
    },
    async batch(statements) {
      if (beforeBatch) beforeBatch(db, org);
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
  };
  return { db, org, DB };
};

test("invitation creation revalidates active administrator membership inside the write batch", async () => {
  const { createOrganizationInvitation } = await loadService();
  const { db, org, DB } = await setup((database, organizationId) => {
    database.prepare("UPDATE organization_memberships SET status = 'suspended' WHERE organization_id = ? AND subject_id = 'admin-subject'").run(organizationId);
  });
  try {
    await assert.rejects(() => createOrganizationInvitation({ DB }, {
      organizationId: org, actorSubject: "admin-subject", inviteeEmail: "new.member@example.com", role: "viewer"
    }), /organization_invitation_create_failed/);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM organization_invitations WHERE organization_id = ?").get(org).count, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM organization_audit_events WHERE organization_id = ?").get(org).count, 0);
  } finally {
    db.close();
  }
});

test("invitation creation revalidates owner privilege before granting administrator access", async () => {
  const { createOrganizationInvitation } = await loadService("owner");
  const { db, org, DB } = await setup((database, organizationId) => {
    database.prepare("UPDATE organization_memberships SET role = 'administrator' WHERE organization_id = ? AND subject_id = 'admin-subject'").run(organizationId);
  });
  try {
    await assert.rejects(() => createOrganizationInvitation({ DB }, {
      organizationId: org, actorSubject: "admin-subject", inviteeEmail: "new.admin@example.com", role: "administrator"
    }), /organization_invitation_create_failed/);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM organization_invitations WHERE organization_id = ?").get(org).count, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM organization_audit_events WHERE organization_id = ?").get(org).count, 0);
  } finally {
    db.close();
  }
});

test("invitation revocation revalidates active administrator membership inside the write batch", async () => {
  const { revokeOrganizationInvitation } = await loadService();
  const { db, org, DB } = await setup((database, organizationId) => {
    database.prepare("UPDATE organization_memberships SET status = 'suspended' WHERE organization_id = ? AND subject_id = 'admin-subject'").run(organizationId);
  });
  try {
    db.prepare("INSERT INTO organization_invitations (id, organization_id, invitee_email_sha256, token_sha256, role, status, invited_by_subject, expires_at) VALUES ('invitation-race-0001', ?, ?, ?, 'viewer', 'pending', 'owner-subject', ?)").run(
      org, "a".repeat(64), "b".repeat(64), new Date(Date.now() + 60 * 60 * 1000).toISOString()
    );
    const revoked = await revokeOrganizationInvitation({ DB }, {
      organizationId: org, invitationId: "invitation-race-0001", actorSubject: "admin-subject"
    });
    assert.equal(revoked, false);
    assert.equal(db.prepare("SELECT status FROM organization_invitations WHERE id = 'invitation-race-0001'").get().status, "pending");
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM organization_audit_events WHERE organization_id = ?").get(org).count, 0);
  } finally {
    db.close();
  }
});
