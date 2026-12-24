import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import ts from "typescript";

const loadService = async (authorized = true, role = "owner") => {
  let source = await readFile(new URL("../src/operations/organization-invitation-service.ts", import.meta.url), "utf8");
  source = source.replace(
    'import { authorizeOrganizationPermission } from "./organization-membership-service";',
    "const authorizeOrganizationPermission = async () => { return " + (authorized ? JSON.stringify({ role }) : "null") + "; };"
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeDb = (firstRow = null, batchChanges = [1, 1, 1]) => {
  const statements = [];
  return {
    statements,
    DB: {
      prepare(sql) {
        const statement = { sql, values: [] };
        statements.push(statement);
        return {
          bind(...values) { statement.values = values; return this; },
          async first() { return firstRow; },
          async all() { return { results: [] }; }
        };
      },
      async batch(items) {
        return items.map((_, index) => ({ meta: { changes: batchChanges[index] ?? 0 } }));
      }
    }
  };
};

test("invitation creation stores only SHA-256 hashes and never grants the owner role", async () => {
  const { createOrganizationInvitation } = await loadService();
  const db = makeDb();
  const result = await createOrganizationInvitation(db, {
    organizationId: "org-xuq-central-001", actorSubject: "access-owner-sub",
    inviteeEmail: " New.Member@Example.com ", role: "viewer", expiresInHours: 48
  });
  assert.equal(result.role, "viewer");
  assert.equal(result.token.length, 64);
  assert.equal(db.statements.length, 2);
  const insert = db.statements[0];
  assert.match(insert.sql, /invitee_email_sha256, token_sha256/);
  assert.ok(!insert.values.includes("New.Member@Example.com"));
  assert.equal(insert.values[2].length, 64);
  assert.equal(insert.values[3].length, 64);
  assert.ok(Date.parse(result.expiresAt) > Date.now());
});

test("invitation creation fails closed without organization administrator permission", async () => {
  const { createOrganizationInvitation } = await loadService(false);
  const db = makeDb();
  await assert.rejects(() => createOrganizationInvitation(db, {
    organizationId: "org-xuq-central-001", actorSubject: "viewer-sub",
    inviteeEmail: "member@example.com", role: "viewer"
  }), /organization_permission_denied/);
  assert.equal(db.statements.length, 0);
});


test("administrators cannot invite another administrator", async () => {
  const { createOrganizationInvitation } = await loadService(true, "administrator");
  const db = makeDb();
  await assert.rejects(() => createOrganizationInvitation(db, {
    organizationId: "org-xuq-central-001", actorSubject: "admin-sub",
    inviteeEmail: "new-admin@example.com", role: "administrator"
  }), /organization_invitation_role_forbidden/);
  assert.equal(db.statements.length, 0);
});

test("invitation acceptance binds the token to the signed-in email and subject and consumes it atomically", async () => {
  const { acceptOrganizationInvitation } = await loadService();
  const db = makeDb({ id: "invite-1", organization_id: "org-xuq-central-001", role: "operator" }, [1, 1, 1]);
  const result = await acceptOrganizationInvitation(db, {
    token: "a".repeat(64), authenticatedSubject: "access-member-sub",
    authenticatedEmail: " Member@Example.com "
  });
  assert.deepEqual(result, { organizationId: "org-xuq-central-001", role: "operator" });
  assert.equal(db.statements.length, 4);
  assert.match(db.statements[1].sql, /status = 'pending'/);
  assert.match(db.statements[0].sql, /julianday\(i\.expires_at\) > julianday\('now'\)/);
  assert.match(db.statements[1].sql, /julianday\(expires_at\) > julianday\('now'\)/);
  assert.match(db.statements[0].sql, /token_sha256/);
  assert.match(db.statements[2].sql, /INSERT INTO organization_memberships/);
  assert.match(db.statements[2].sql, /ON CONFLICT\(organization_id, subject_id\) DO UPDATE SET/);
  assert.match(db.statements[2].sql, /existing\.role = 'owner'/);
  assert.match(db.statements[2].sql, /existing\.status <> 'active'/);
  assert.equal(db.statements[2].values[4], "access-member-sub");
  assert.match(db.statements[3].sql, /organization\.invitation\.accepted/);
  assert.match(db.statements[3].sql, /organization_memberships/);
  assert.match(db.statements[3].sql, /ELSE NULL END/);
});

test("invitation acceptance rejects missing, malformed, or nonmatching identity data", async () => {
  const { acceptOrganizationInvitation } = await loadService();
  const db = makeDb();
  await assert.rejects(() => acceptOrganizationInvitation(db, {
    token: "short", authenticatedSubject: "sub", authenticatedEmail: "member@example.com"
  }), /organization_invitation_invalid/);
  await assert.rejects(() => acceptOrganizationInvitation(db, {
    token: "a".repeat(64), authenticatedSubject: "sub", authenticatedEmail: "not-an-email"
  }), /organization_invitation_email_mismatch/);
  await assert.rejects(() => acceptOrganizationInvitation(db, {
    token: "a".repeat(65), authenticatedSubject: "sub", authenticatedEmail: "member@example.com"
  }), /organization_invitation_invalid/);
  assert.equal(db.statements.length, 0);
});

test("invitation acceptance rejects a previously consumed or missing invitation", async () => {
  const { acceptOrganizationInvitation } = await loadService();
  const db = makeDb(null);
  await assert.rejects(() => acceptOrganizationInvitation(db, {
    token: "a".repeat(64), authenticatedSubject: "sub", authenticatedEmail: "member@example.com"
  }), /organization_invitation_invalid_or_expired/);
  assert.equal(db.statements.length, 1);
});


const makeSqliteInvitationDb = (existingMembership = null) => {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE organizations (id TEXT PRIMARY KEY, status TEXT NOT NULL);
    CREATE TABLE organization_memberships (
      organization_id TEXT NOT NULL REFERENCES organizations(id),
      subject_id TEXT NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL,
      invited_by_subject TEXT,
      joined_at TEXT,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (organization_id, subject_id)
    );
    CREATE TABLE organization_invitations (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id),
      role TEXT NOT NULL,
      invited_by_subject TEXT NOT NULL,
      status TEXT NOT NULL,
      token_sha256 TEXT NOT NULL,
      invitee_email_sha256 TEXT NOT NULL,
      accepted_by_subject TEXT,
      accepted_at TEXT,
      updated_at TEXT,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE organization_audit_events (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id),
      actor_subject TEXT NOT NULL,
      event_type TEXT NOT NULL,
      details_json TEXT NOT NULL
    );
    INSERT INTO organizations (id, status) VALUES ('org-xuq-central-001', 'active');
  `);
  if (existingMembership) {
    database.prepare(
      "INSERT INTO organization_memberships (organization_id, subject_id, role, status, invited_by_subject, joined_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run("org-xuq-central-001", "access-member-sub", existingMembership.role, existingMembership.status, "owner-sub", "2026-12-01T00:00:00Z");
  }
  const token = "a".repeat(64);
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const emailHash = createHash("sha256").update("member@example.com").digest("hex");
  database.prepare(
    "INSERT INTO organization_invitations (id, organization_id, role, invited_by_subject, status, token_sha256, invitee_email_sha256, expires_at) VALUES (?, ?, ?, ?, 'pending', ?, ?, '2099-01-01T00:00:00Z')"
  ).run("invite-sqlite-1", "org-xuq-central-001", "viewer", "owner-sub", tokenHash, emailHash);

  const DB = {
    prepare(sql) {
      let values = [];
      return {
        sql,
        get values() { return values; },
        bind(...args) { values = args; return this; },
        async first() { return database.prepare(sql).get(...values) ?? null; },
        async run() {
          const result = database.prepare(sql).run(...values);
          return { meta: { changes: Number(result.changes) } };
        }
      };
    },
    async batch(statements) {
      database.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map((statement) => {
          const result = database.prepare(statement.sql).run(...statement.values);
          return { meta: { changes: Number(result.changes) } };
        });
        database.exec("COMMIT");
        return results;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    }
  };
  return { DB, database, token };
};

test("invitation acceptance upgrades an existing active Cloudflare member and commits one audit event", async () => {
  const { acceptOrganizationInvitation } = await loadService();
  const fixture = makeSqliteInvitationDb({ role: "operator", status: "active" });
  try {
    const result = await acceptOrganizationInvitation(fixture, {
      token: fixture.token,
      authenticatedSubject: "access-member-sub",
      authenticatedEmail: "Member@Example.com"
    });
    assert.deepEqual(result, { organizationId: "org-xuq-central-001", role: "viewer" });
    const updatedMember = fixture.database.prepare("SELECT role, status FROM organization_memberships WHERE subject_id = ?").get("access-member-sub");
    assert.deepEqual({ ...updatedMember }, { role: "viewer", status: "active" });
    assert.equal(fixture.database.prepare("SELECT COUNT(*) AS count FROM organization_audit_events").get().count, 1);
    await assert.rejects(() => acceptOrganizationInvitation(fixture, {
      token: fixture.token,
      authenticatedSubject: "access-member-sub",
      authenticatedEmail: "member@example.com"
    }), /organization_invitation_invalid_or_expired/);
    assert.equal(fixture.database.prepare("SELECT COUNT(*) AS count FROM organization_audit_events").get().count, 1);
  } finally {
    fixture.database.close();
  }
});

test("invitation acceptance cannot demote an owner or reactivate a suspended member and rolls back atomically", async () => {
  const { acceptOrganizationInvitation } = await loadService();
  for (const existing of [
    { role: "owner", status: "active" },
    { role: "operator", status: "suspended" }
  ]) {
    const fixture = makeSqliteInvitationDb(existing);
    try {
      await assert.rejects(() => acceptOrganizationInvitation(fixture, {
        token: fixture.token,
        authenticatedSubject: "access-member-sub",
        authenticatedEmail: "member@example.com"
      }));
      assert.equal(
        fixture.database.prepare("SELECT status FROM organization_invitations WHERE id = ?").get("invite-sqlite-1").status,
        "pending"
      );
      const unchangedMember = fixture.database.prepare("SELECT role, status FROM organization_memberships WHERE subject_id = ?").get("access-member-sub");
      assert.deepEqual({ ...unchangedMember }, existing);
      assert.equal(fixture.database.prepare("SELECT COUNT(*) AS count FROM organization_audit_events").get().count, 0);
    } finally {
      fixture.database.close();
    }
  }
});

test("invitation API uses the verified Access email claim and never accepts a browser-supplied subject", async () => {
  const [api, worker] = await Promise.all([
    readFile(new URL("../src/api.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/index.ts", import.meta.url), "utf8")
  ]);
  assert.match(api, /handleApi\(request: Request, env: Env, ownerId: string, authenticatedEmail\?: string, authenticatedActorSubject = ownerId, authenticatedRole: WorkspaceRole = "owner"\)/);
  assert.match(worker, /handleApi\(request, env, identity\.workspaceId, identity\.email, identity\.actorSubject, identity\.role\)/);
  assert.match(api, /authenticatedSubject: actorSubject/);
  assert.match(api, /authenticatedEmail/);
  assert.match(api, /token: typeof body\.token === "string" \? body\.token : ""/);
  assert.doesNotMatch(api, /token: cleanText\(body\.token/);
  assert.match(api, /organization-invitations\/accept/);
  assert.match(api, /organization_invitation_role_forbidden/);
  assert.match(api, /Only an organization owner may invite administrators/);
});
