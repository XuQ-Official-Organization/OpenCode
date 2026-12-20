import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, symlinkSync, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { snapshotSqlite } from "../src/backup.mjs";

test("snapshotSqlite refuses source/destination identity without deleting source", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "coord-snapshot-safe-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "ledger.db");
  const db = new DatabaseSync(source);
  db.exec("CREATE TABLE sample (id INTEGER PRIMARY KEY)");
  db.close();
  const before = readFileSync(source);
  assert.throws(() => snapshotSqlite(source, source), /must be different paths/);
  assert.deepEqual(readFileSync(source), before);
});

test("snapshotSqlite refuses an existing destination without deleting it", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "coord-snapshot-safe-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "ledger.db");
  const destination = join(dir, "snapshot.db");
  const db = new DatabaseSync(source);
  db.exec("CREATE TABLE sample (id INTEGER PRIMARY KEY)");
  db.close();
  writeFileSync(destination, "preserve-existing-destination");
  assert.throws(() => snapshotSqlite(source, destination), /already exists/);
  assert.equal(readFileSync(destination, "utf8"), "preserve-existing-destination");
});

test("snapshotSqlite refuses destination paths traversing a symlinked directory", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "coord-snapshot-safe-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "ledger.db");
  const realDir = join(dir, "real-dest");
  const linkedDir = join(dir, "linked-dest");
  mkdirSync(realDir);
  symlinkSync(realDir, linkedDir, "dir");
  const db = new DatabaseSync(source);
  db.exec("CREATE TABLE sample (id INTEGER PRIMARY KEY)");
  db.close();
  assert.throws(
    () => snapshotSqlite(source, join(linkedDir, "snapshot.db")),
    /symbolic-link directories/,
  );
  assert.equal(readFileSync(source).length > 0, true);
  assert.deepEqual(requireDirectoryContents(realDir), []);
});

function requireDirectoryContents(path) {
  return (awaitlessReaddirSync(path));
}

function awaitlessReaddirSync(path) {
  // Keep this helper synchronous so the test has no external runtime dependency.
  return readdirSync(path);
}
