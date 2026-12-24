import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";

test("organization invitation acceptance lookup uses valid SQLite expiry syntax and rejects expired or suspended invitations", async () => {
  const service = await readFile(new URL("../src/operations/organization-invitation-service.ts", import.meta.url), "utf8");
  const migration = await readFile(new URL("../migrations/0027_organization_tenant_identity.sql", import.meta.url), "utf8");
  const match = service.match(/const invitation = await env\.DB\.prepare\(\s*"([^"]+)"\s*\)/);
  assert.ok(match, "acceptance lookup SQL must remain discoverable in the invitation service");
  const lookupSql = match[1];

  const db = new DatabaseSync(":memory:");
  try {
    db.exec(migration);
    const now = Date.now();
    const future = new Date(now + 60 * 60 * 1000).toISOString();
    const past = new Date(now - 60 * 60 * 1000).toISOString();
    for (const [id, status] of [
      ["organization-active-0001", "active"],
      ["organization-suspended-01", "suspended"]
    ]) {
      db.prepare("INSERT INTO organizations (id, display_name, status, created_by_subject) VALUES (?, ?, ?, ?)").run(id, id, status, "owner-subject");
    }

    const insert = db.prepare("INSERT INTO organization_invitations (id, organization_id, invitee_email_sha256, token_sha256, role, status, invited_by_subject, expires_at) VALUES (?, ?, ?, ?, 'viewer', 'pending', ?, ?)");
    insert.run("invite-active-000001", "organization-active-0001", "a".repeat(64), "1".repeat(64), "owner-subject", future);
    insert.run("invite-expired-00001", "organization-active-0001", "b".repeat(64), "2".repeat(64), "owner-subject", past);
    insert.run("invite-suspended-001", "organization-suspended-01", "c".repeat(64), "3".repeat(64), "owner-subject", future);

    const active = db.prepare(lookupSql).get("1".repeat(64), "a".repeat(64));
    assert.equal(active?.id, "invite-active-000001");
    assert.equal(db.prepare(lookupSql).get("2".repeat(64), "b".repeat(64)), undefined);
    assert.equal(db.prepare(lookupSql).get("3".repeat(64), "c".repeat(64)), undefined);
  } finally {
    db.close();
  }
});


test("invitation acceptance executes the complete D1 batch against the organization migration", async () => {
  const service = await readFile(new URL("../src/operations/organization-invitation-service.ts", import.meta.url), "utf8");
  const migration = await readFile(new URL("../migrations/0027_organization_tenant_identity.sql", import.meta.url), "utf8");
  const source = service.replace(
    'import { authorizeOrganizationPermission } from "./organization-membership-service";',
    "const authorizeOrganizationPermission = async () => null;"
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const { acceptOrganizationInvitation } = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(migration);
    db.prepare("INSERT INTO organizations (id, display_name, status, created_by_subject) VALUES (?, ?, 'active', ?)").run(
      "organization-accept-0001", "XûQ", "owner-subject"
    );
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, ?, 'owner', 'active', CURRENT_TIMESTAMP)").run(
      "organization-accept-0001", "owner-subject"
    );

    const token = "d".repeat(64);
    const email = "new.member@example.com";
    const hash = async (value) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))).toString("hex");
    const [tokenHash, emailHash] = await Promise.all([hash(token), hash(email)]);
    db.prepare("INSERT INTO organization_invitations (id, organization_id, invitee_email_sha256, token_sha256, role, status, invited_by_subject, expires_at) VALUES (?, ?, ?, ?, 'operator', 'pending', ?, ?)").run(
      "invitation-accept-0001", "organization-accept-0001", emailHash, tokenHash, "owner-subject", new Date(Date.now() + 60 * 60 * 1000).toISOString()
    );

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

    const result = await acceptOrganizationInvitation({ DB }, {
      token, authenticatedSubject: "new-member-subject", authenticatedEmail: email
    });
    assert.deepEqual(result, { organizationId: "organization-accept-0001", role: "operator" });
    assert.equal(db.prepare("SELECT status FROM organization_invitations WHERE id = ?").get("invitation-accept-0001").status, "accepted");
    assert.equal(db.prepare("SELECT role FROM organization_memberships WHERE organization_id = ? AND subject_id = ?").get(
      "organization-accept-0001", "new-member-subject"
    ).role, "operator");
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM organization_audit_events WHERE organization_id = ? AND actor_subject = ? AND event_type = 'organization.invitation.accepted'").get(
      "organization-accept-0001", "new-member-subject"
    ).count, 1);
    await assert.rejects(() => acceptOrganizationInvitation({ DB }, {
      token, authenticatedSubject: "new-member-subject", authenticatedEmail: email
    }), /organization_invitation_invalid_or_expired/);
  } finally {
    db.close();
  }
});


test("failed invitation membership insertion rolls back token consumption and audit creation", async () => {
  const service = await readFile(new URL("../src/operations/organization-invitation-service.ts", import.meta.url), "utf8");
  const migration = await readFile(new URL("../migrations/0027_organization_tenant_identity.sql", import.meta.url), "utf8");
  const source = service.replace(
    'import { authorizeOrganizationPermission } from "./organization-membership-service";',
    "const authorizeOrganizationPermission = async () => null;"
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const { acceptOrganizationInvitation } = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(migration);
    db.prepare("INSERT INTO organizations (id, display_name, status, created_by_subject) VALUES (?, ?, 'active', ?)").run(
      "organization-rollback-0001", "XûQ", "owner-subject"
    );
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, ?, 'owner', 'active', CURRENT_TIMESTAMP)").run(
      "organization-rollback-0001", "owner-subject"
    );
    db.prepare("INSERT INTO organization_memberships (organization_id, subject_id, role, status, joined_at) VALUES (?, ?, 'viewer', 'active', CURRENT_TIMESTAMP)").run(
      "organization-rollback-0001", "existing-member-subject"
    );

    const token = "e".repeat(64);
    const email = "existing.member@example.com";
    const hash = async (value) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))).toString("hex");
    const [tokenHash, emailHash] = await Promise.all([hash(token), hash(email)]);
    db.prepare("INSERT INTO organization_invitations (id, organization_id, invitee_email_sha256, token_sha256, role, status, invited_by_subject, expires_at) VALUES (?, ?, ?, ?, 'operator', 'pending', ?, ?)").run(
      "invitation-rollback-0001", "organization-rollback-0001", emailHash, tokenHash, "owner-subject", new Date(Date.now() + 60 * 60 * 1000).toISOString()
    );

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

    await assert.rejects(() => acceptOrganizationInvitation({ DB }, {
      token, authenticatedSubject: "existing-member-subject", authenticatedEmail: email
    }));
    assert.equal(db.prepare("SELECT status FROM organization_invitations WHERE id = ?").get("invitation-rollback-0001").status, "pending");
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM organization_audit_events WHERE organization_id = ? AND event_type = 'organization.invitation.accepted'").get(
      "organization-rollback-0001"
    ).count, 0);
  } finally {
    db.close();
  }
});
