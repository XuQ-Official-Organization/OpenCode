import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, openDatabase, runMigrations, integrityReport, MIGRATIONS_DIR } from "../src/db.mjs";
import { appendAudit, verifyChain } from "../src/audit.mjs";
import { grant, can, requirePermission, rolesOf } from "../src/rbac.mjs";
import { ensureKeyPair, signCheckpoint, verifyCheckpoint } from "../src/checkpoints.mjs";
import { openLedger, recordDeletion, verifyLedger, markPurged } from "../src/ledger.mjs";
import { createBackup, restoreWithReplay } from "../src/backup.mjs";

function tmp() { return mkdtempSync(join(tmpdir(), "ioais-p2-")); }

test("migrations apply full DDL; FK enforced; integrity ok", () => {
  const d = tmp();
  const s = openStore({ primaryPath: join(d, "primary.db") });
  const tables = s.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'ioais_%' ORDER BY name").all().map((r) => r.name);
  for (const t of ["ioais_tasks", "ioais_verifications", "ioais_memory_items", "ioais_identities", "ioais_memberships", "ioais_technology_registry", "ioais_audit_log", "ioais_checkpoints"])
    assert.ok(tables.includes(t), `missing ${t}`);
  assert.throws(() => s.db.prepare("INSERT INTO ioais_memberships(identity_id,role,scope,created_at) VALUES ('ghost','owner','global',1)").run(), /FOREIGN KEY/);
  assert.equal(integrityReport(s.db).ok, true);
  s.close(); rmSync(d, { recursive: true, force: true });
});

test("migration checksum mismatch halts startup", () => {
  const d = tmp();
  const mig = join(d, "migrations"); mkdirSync(mig);
  writeFileSync(join(mig, "0001_core.sql"), "CREATE TABLE t1(id INTEGER PRIMARY KEY);");
  const db = openDatabase(join(d, "a.db"));
  runMigrations(db, mig);
  writeFileSync(join(mig, "0001_core.sql"), "CREATE TABLE t1(id INTEGER PRIMARY KEY, x TEXT); CREATE TABLE evil(id INTEGER);");
  assert.throws(() => runMigrations(db, mig), /checksum mismatch/);
  db.close(); rmSync(d, { recursive: true, force: true });
});

test("RBAC: owner *, viewer read-only, worker cannot authorize completion", () => {
  const d = tmp();
  const s = openStore({ primaryPath: join(d, "primary.db") });
  const ins = (id, kind) => s.db.prepare("INSERT INTO ioais_identities VALUES (?,?,?,?,?)").run(id, kind, id, "active", Date.now());
  ins("owner1", "human"); ins("view1", "human"); ins("work1", "workload");
  grant(s.db, { identityId: "owner1", role: "owner" });
  grant(s.db, { identityId: "view1", role: "viewer" });
  grant(s.db, { identityId: "work1", role: "worker" });
  assert.equal(can(s.db, "owner1", "anything.at.all"), true);
  assert.equal(can(s.db, "view1", "task.read"), true);
  assert.equal(can(s.db, "view1", "task.enqueue"), false);
  assert.equal(can(s.db, "work1", "completion.authorize"), false);
  assert.throws(() => requirePermission(s.db, "work1", "completion.authorize"), /lacks permission/);
  assert.deepEqual(rolesOf(s.db, "work1"), ["worker"]);
  s.close(); rmSync(d, { recursive: true, force: true });
});

test("audit hash-chain verifies and detects tampering", () => {
  const d = tmp();
  const s = openStore({ primaryPath: join(d, "primary.db") });
  appendAudit(s.db, { actor: "owner1", role: "owner", action: "boot", ts: 1000 });
  appendAudit(s.db, { actor: "sched", role: "scheduler", action: "enqueue", targetRef: "t-1", detail: { x: 1 }, ts: 2000 });
  assert.equal(verifyChain(s.db).ok, true);
  s.db.prepare("UPDATE ioais_audit_log SET actor='mallory' WHERE seq=1").run();
  const v = verifyChain(s.db);
  assert.equal(v.ok, false);
  s.close(); rmSync(d, { recursive: true, force: true });
});

test("Ed25519 checkpoint sign/verify; key file is 0600", () => {
  const d = tmp();
  const s = openStore({ primaryPath: join(d, "primary.db") });
  appendAudit(s.db, { actor: "owner1", role: "owner", action: "boot", ts: 1000 });
  const keys = ensureKeyPair(join(d, "keys"));
  const cp = signCheckpoint(s.db, keys, { id: "cp1", now: 5000 });
  const row = s.db.prepare("SELECT * FROM ioais_checkpoints WHERE id='cp1'").get();
  assert.equal(verifyCheckpoint(row, keys.publicKey), true);
  const { mode } = statSync(join(d, "keys", "checkpoint_ed25519_private.pem"));
  assert.equal(mode & 0o777, 0o600);
  s.close(); rmSync(d, { recursive: true, force: true });
});

test("deletion ledger: record, verify chain, purge marking", () => {
  const d = tmp();
  const ledger = openLedger(join(d, "ledger", "ioais_deletion_ledger.db"));
  recordDeletion(ledger, { deletionRequestId: "del-1", memoryId: "mem-1", revisionIds: ["r1"], actor: "owner1", backupBoundaryGeneration: "gen-0", now: 1000 });
  assert.equal(verifyLedger(ledger).ok, true);
  markPurged(ledger, "del-1", 2000);
  const row = ledger.db.prepare("SELECT purge_status FROM deletion_ledger WHERE deletion_request_id='del-1'").get();
  assert.equal(row.purge_status, "purged_active");
  ledger.close(); rmSync(d, { recursive: true, force: true });
});

test("backup/restore: old backup replays deletion before serving; ledger loss fails closed", () => {
  const d = tmp();
  const primaryPath = join(d, "primary.db");
  const ledger = openLedger(join(d, "ledger", "ioais_deletion_ledger.db"));
  const s = openStore({ primaryPath });
  s.db.prepare("INSERT INTO ioais_memory_items(id,kind,title,body,sensitivity_class,created_at,updated_at) VALUES ('mem-1','note','Secret note','body-to-delete','INTERNAL',1,1)").run();
  const backupPath = join(d, "backups", "gen-1.db");
  createBackup(s, ledger, { generationId: "gen-1", outPath: backupPath, now: 1000 });
  // delete after backup
  recordDeletion(ledger, { deletionRequestId: "del-1", memoryId: "mem-1", revisionIds: [], actor: "owner1", backupBoundaryGeneration: "gen-1", now: 2000 });
  s.db.prepare("UPDATE ioais_memory_items SET tombstoned_at=2000, body='' WHERE id='mem-1'").run();
  s.close();
  const targetPath = join(d, "restored", "primary.db");
  const res = restoreWithReplay({ backupPath, ledger, targetPath, generationId: "gen-1" });
  assert.equal(res.servable, true);
  assert.deepEqual(res.replayed, ["del-1"]);
  const restored = openStore({ primaryPath: targetPath });
  const row = restored.db.prepare("SELECT tombstoned_at, body FROM ioais_memory_items WHERE id='mem-1'").get();
  assert.equal(row.body, "");
  assert.ok(row.tombstoned_at);
  restored.close();
  // ledger unavailable ⇒ restricted
  const bad = restoreWithReplay({ backupPath, ledger: null, targetPath: join(d, "r2", "x.db"), generationId: "gen-1" });
  assert.equal(bad.servable, false);
  assert.equal(bad.reason, "DELETION_LEDGER_UNAVAILABLE");
  ledger.close(); rmSync(d, { recursive: true, force: true });
});

test("partial unique index: at most one active verification per task", () => {
  const d = tmp();
  const s = openStore({ primaryPath: join(d, "primary.db") });
  const now = Date.now();
  s.db.prepare("INSERT INTO ioais_tasks(id,idempotency_key,title,role,capability,status,criteria_json,data_class,verification_class,created_at,updated_at) VALUES ('t1','k1','T','r','c','AWAITING_VERIFICATION','[]','INTERNAL','standard',?,?)").run(now, now);
  s.db.prepare("INSERT INTO ioais_task_attempts(id,task_id,attempt_no,worker_id,lease_id,fencing_epoch,started_at) VALUES ('a1','t1',1,'w1','l1',1,?)").run(now);
  const ins = "INSERT INTO ioais_verifications(id,task_id,attempt_id,status,required_independence,created_at) VALUES (?,?,?,'pending','INDEPENDENT',?)";
  s.db.prepare(ins).run("v1", "t1", "a1", now);
  assert.throws(() => s.db.prepare(ins).run("v2", "t1", "a1", now), /UNIQUE/);
  s.close(); rmSync(d, { recursive: true, force: true });
});
