import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

const migration = await readFile(new URL("../migrations/0027_organization_tenant_identity.sql", import.meta.url), "utf8");
const source = await readFile(new URL("../src/operations/organization-bootstrap-service.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
}).outputText;
const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));

test("migration atomically creates the canonical workspace, initial owner, and audit event", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(migration);
  db.prepare("INSERT INTO organizations (id, display_name, status, created_by_subject) VALUES (?, ?, 'active', ?)").run(
    "xuq-central-command-center", "XûQ Central Command Center", "github:342948820"
  );
  const membership = db.prepare("SELECT role, status FROM organization_memberships WHERE organization_id = ? AND subject_id = ?").get(
    "xuq-central-command-center", "github:342948820"
  );
  const audit = db.prepare("SELECT event_type, actor_subject FROM organization_audit_events WHERE organization_id = ?").get(
    "xuq-central-command-center"
  );
  assert.deepEqual({ ...membership }, { role: "owner", status: "active" });
  assert.deepEqual({ ...audit }, {
    event_type: "organization.workspace.bootstrapped",
    actor_subject: "github:342948820"
  });
  db.close();
});

test("bootstrap rejects Cloudflare Access subjects without querying D1", async () => {
  let queried = false;
  const env = { DB: { prepare() { queried = true; throw new Error("unexpected query"); } } };
  assert.deepEqual(
    await service.bootstrapXuqOrganization(env, "access-subject-123", "operator"),
    { status: "not_authorized" }
  );
  assert.equal(queried, false);
});

test("bootstrap rejects a GitHub subject unless the authenticated role is owner", async () => {
  let queried = false;
  const env = { DB: { prepare() { queried = true; throw new Error("unexpected query"); } } };
  assert.deepEqual(
    await service.bootstrapXuqOrganization(env, "github:342948820", "administrator"),
    { status: "not_authorized" }
  );
  assert.equal(queried, false);
});

test("bootstrap rejects email addresses and malformed GitHub subjects", async () => {
  let queried = false;
  const env = { DB: { prepare() { queried = true; throw new Error("unexpected query"); } } };
  assert.deepEqual(await service.bootstrapXuqOrganization(env, "owner@example.com", "owner"), { status: "not_authorized" });
  assert.deepEqual(await service.bootstrapXuqOrganization(env, "github:not-a-number", "owner"), { status: "not_authorized" });
  assert.equal(queried, false);
});

test("verified GitHub Organization Owner can create the canonical workspace exactly once", async () => {
  const statements = [];
  let inserted = false;
  const env = {
    DB: {
      prepare(sql) {
        return {
          bind(...values) {
            statements.push({ sql, values });
            return {
              async first() { return inserted ? { id: "xuq-central-command-center" } : null; },
              async run() { inserted = true; return { meta: { changes: 1 } }; }
            };
          }
        };
      }
    }
  };
  assert.deepEqual(await service.bootstrapXuqOrganization(env, "github:342948820", "owner"), {
    status: "created",
    organization_id: "xuq-central-command-center"
  });
  assert.equal(statements.length, 2);
  assert.equal(statements[1].values[0], "xuq-central-command-center");
  assert.equal(statements[1].values[2], "github:342948820");
});

test("bootstrap returns already_initialized without attempting a second insert", async () => {
  let inserts = 0;
  const env = {
    DB: {
      prepare(sql) {
        return {
          bind() {
            return {
              async first() { return { id: "xuq-central-command-center" }; },
              async run() { inserts += 1; return { meta: { changes: 1 } }; }
            };
          }
        };
      }
    }
  };
  assert.deepEqual(await service.bootstrapXuqOrganization(env, "github:342948820", "owner"), { status: "already_initialized" });
  assert.equal(inserts, 0);
});

test("Organization UI exposes an explicit bootstrap action and never invokes it automatically", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(html, /id="organization-bootstrap-panel"[^>]*hidden/);
  assert.match(html, /id="organization-bootstrap-button"/);
  assert.match(app, /if \(!memberships\.length\) \{[\s\S]*?organization-bootstrap-panel"\)\.hidden = false/);
  assert.match(app, /window\.confirm\([\s\S]*?Initialize the single private XûQ Central Command Center workspace/);
  assert.match(app, /api\("\/api\/organization\/bootstrap", \{ method: "POST"/);
  assert.doesNotMatch(app, /api\("\/api\/organization\/bootstrap"\)/);
});
