// SQLite StorageAdapter (local profile) — migrations, integrity, transactions.
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = join(here, "..", "migrations");

export function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}
export function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
}

export class MigrationError extends Error {
  constructor(message) { super(message); this.name = "MigrationError"; this.code = "MIGRATION_CHECKSUM_MISMATCH"; }
}

export function listMigrations(dir = MIGRATIONS_DIR) {
  return readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort().map((file) => {
    const sql = readFileSync(join(dir, file), "utf8");
    return { version: Number(file.slice(0, file.indexOf("_"))), file, sql, checksum: sha256(sql) };
  });
}

export function openDatabase(path) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
  return db;
}

// Applies pending migrations in order; verifies checksums of applied ones.
// Any mismatch (or missing applied file) halts startup with MigrationError.
export function runMigrations(db, dir = MIGRATIONS_DIR, now = Date.now()) {
  db.exec("CREATE TABLE IF NOT EXISTS ioais_schema_migrations(version INTEGER PRIMARY KEY,name TEXT NOT NULL,checksum TEXT NOT NULL,applied_at INTEGER NOT NULL)");
  const migrations = listMigrations(dir);
  const byVersion = new Map(migrations.map((m) => [m.version, m]));
  const applied = db.prepare("SELECT version,name,checksum FROM ioais_schema_migrations ORDER BY version").all();
  for (const row of applied) {
    const m = byVersion.get(row.version);
    if (!m) throw new MigrationError(`applied migration ${row.version} (${row.name}) missing from disk — halting`);
    if (m.checksum !== row.checksum || m.file !== row.name)
      throw new MigrationError(`checksum mismatch for migration ${row.version} (${row.name}) — halting`);
  }
  const done = new Set(applied.map((r) => r.version));
  for (const m of migrations) {
    if (done.has(m.version)) continue;
    // Table-rebuild migrations (header "-- ioais:fk-off") need FK enforcement
    // OFF *before* BEGIN (PRAGMA foreign_keys is a no-op inside a transaction)
    // plus a foreign_key_check gate before COMMIT.
    const fkOff = /--\s*ioais:fk-off/.test(m.sql);
    if (fkOff) { db.exec("PRAGMA foreign_keys=OFF"); db.exec("PRAGMA legacy_alter_table=ON"); }
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(m.sql);
      if (fkOff) {
        const violations = db.prepare("PRAGMA foreign_key_check").all();
        if (violations.length) throw new Error(`foreign_key_check failed after migration ${m.version} (${m.file}): ${violations.length} violation(s)`);
      }
      db.prepare("INSERT INTO ioais_schema_migrations(version,name,checksum,applied_at) VALUES (?,?,?,?)")
        .run(m.version, m.file, m.checksum, now);
      db.exec("COMMIT");
    } catch (e) { try { db.exec("ROLLBACK"); } catch {} throw e; }
    finally {
      if (fkOff) {
        try { db.exec("PRAGMA legacy_alter_table=OFF"); } catch {}
        try { db.exec("PRAGMA foreign_keys=ON"); } catch {}
      }
    }
  }
  return migrations.map((m) => m.version);
}

export function integrityReport(db) {
  const integrity = db.prepare("PRAGMA integrity_check").get();
  const fk = db.prepare("PRAGMA foreign_key_check").all();
  const ok = Object.values(integrity)[0] === "ok" && fk.length === 0;
  return { ok, integrity: Object.values(integrity)[0], foreignKeyViolations: fk.length };
}

export function openStore({ primaryPath, migrationsDir } = {}) {
  if (!primaryPath) throw new Error("primaryPath required");
  const db = openDatabase(primaryPath);
  runMigrations(db, migrationsDir);
  const report = integrityReport(db);
  if (!report.ok) throw new Error(`integrity check failed: ${JSON.stringify(report)}`);
  return { db, primaryPath, close: () => db.close() };
}

export function fileExists(p) { return existsSync(p); }
