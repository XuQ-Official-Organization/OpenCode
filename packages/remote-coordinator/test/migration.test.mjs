import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { D1Ledger } from "../src/adapters/d1-ledger.mjs";
import { Ledger, SCHEMA_STATEMENTS } from "../src/ledger.mjs";
import { approvalFromRecord, validateTokenRequest } from "../src/broker.mjs";

// Migration regression guard: migrations/d1/0001_init.sql must apply cleanly
// on a fresh database, match the canonical SCHEMA_STATEMENTS column-for-column,
// and be sufficient by itself (no D1Ledger.init()) for the full approval flow.
// This catches migration/adapter drift that previously left approvals.scope_json
// etc. missing from the D1 migration.

const here = dirname(fileURLToPath(import.meta.url));
const MIGRATION = readFileSync(join(here, "../../../migrations/d1/0001_init.sql"), "utf8");
const T = 1_700_000_500_000;

function schemaOf(db) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
  const cols = {};
  for (const t of tables) cols[t] = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  return { tables, cols };
}

function fakeOver(db) {
  const run = (sql, params = []) => {
    const stmt = db.prepare(sql);
    if (/^\s*(SELECT|WITH)/i.test(sql)) return { results: stmt.all(...params), meta: { changes: 0 } };
    const r = stmt.run(...params);
    return { results: [], meta: { changes: Number(r.changes) } };
  };
  return {
    capabilities: [],
    async query(sql, params = []) { return run(sql, params); },
    async batch(statements) {
      db.exec("BEGIN");
      try { const out = statements.map((s) => run(s.sql, s.params ?? [])); db.exec("COMMIT"); return out; }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  };
}

test("migration: applies cleanly and matches SCHEMA_STATEMENTS column-for-column", () => {
  const migDb = new DatabaseSync(":memory:");
  migDb.exec(MIGRATION);
  const refDb = new DatabaseSync(":memory:");
  for (const s of SCHEMA_STATEMENTS) refDb.exec(s + ";");
  const a = schemaOf(migDb);
  const b = schemaOf(refDb);
  assert.deepEqual(a.tables, b.tables);
  assert.deepEqual(a.cols, b.cols);
  assert.ok(a.cols.approvals.includes("scope_json"), "approvals.scope_json present");
  assert.ok(a.cols.approvals.includes("expires_at"), "approvals.expires_at present");
  assert.ok(a.cols.approvals.includes("consumed_at"), "approvals.consumed_at present");
  assert.ok(a.cols.tasks.includes("repository_id"), "tasks.repository_id present");
  migDb.close();
  refDb.close();
});

test("migration: D1Ledger full approval + repository-binding flow on migration-only DB (no init())", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(MIGRATION);
  const l = new D1Ledger(fakeOver(db));
  // Deliberately NO l.init(): the migration file alone must be sufficient.
  await l.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "worker", arch: "arm64", now: T });
  await l.createTask({ taskId: "t1", idempotencyKey: "k1", repoOwner: "o", repoName: "r", repositoryId: 101, branch: "main", baseCommit: "abc", operation: "push" }, T);
  const v = await l.validateAndAuthorize("t1", T);
  assert.equal(v.ok, true);
  assert.equal(v.state, "PENDING_APPROVAL");
  await l.requestApproval("t1", "appr-1", "coordinator", T, { environment: "staging", expiresAt: T + 300_000 });
  await l.decideApproval("appr-1", "approved", "user", T);
  const record = await l.getApproval("appr-1");
  const { approval, scope, consumed } = approvalFromRecord(record);
  assert.equal(scope.repositoryId, 101);
  const req = { operation: "push", repoOwner: "o", repoName: "r", repositoryId: 101, branch: "main", baseCommit: "abc", environment: "staging" };
  assert.equal(validateTokenRequest({ approval, scope, request: req, now: T, consumed }).allowed, true);
  assert.equal(validateTokenRequest({ approval, scope, request: { ...req, repositoryId: 999 }, now: T, consumed }).reason, "scope-mismatch:repositoryId");
  const used = await l.consumeApproval("appr-1", T + 1);
  assert.equal(used.ok, true);
  const again = await l.consumeApproval("appr-1", T + 2);
  assert.equal(again.ok, false);
  db.close();
});

test("audit_log is append-only in both ledgers (UPDATE/DELETE rejected, INSERT works)", async () => {
  const l = new Ledger(":memory:");
  l.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "worker", arch: "arm64", now: T });
  assert.ok(l.auditEvents("worker.enroll").length >= 1);
  assert.throws(() => l.db.prepare("UPDATE audit_log SET actor='mallory'").run(), /append-only/);
  assert.throws(() => l.db.prepare("DELETE FROM audit_log").run(), /append-only/);
  l.close();

  const db = new DatabaseSync(":memory:");
  db.exec(MIGRATION);
  const d1l = new D1Ledger(fakeOver(db));
  await d1l.audit(T, "tester", "test.event", {});
  assert.throws(() => db.prepare("UPDATE audit_log SET actor='mallory'").run(), /append-only/);
  assert.throws(() => db.prepare("DELETE FROM audit_log").run(), /append-only/);
  db.close();
});
