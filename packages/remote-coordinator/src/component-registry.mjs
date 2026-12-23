// Component Registry - OC-CIEP (OpenCode Component Intelligence & Execution Platform)
// Uses node:sqlite like Ledger (DURABLE_TASK_LEDGER_SPECIFICATION patterns).
// Pure runtime-neutral: no Node.js built-ins imported here (except node:sqlite
// in this file, same as ledger.mjs does).

import { DatabaseSync } from "node:sqlite";

import { SCHEMA, SCHEMA_STATEMENTS, SCHEMA_VERSION } from "./component-schema.mjs";

export { SCHEMA_STATEMENTS, SCHEMA_VERSION } from "./component-schema.mjs";

export const COMPONENT_TYPES = new Set(["skill", "tool", "subagent"]);

// Canonical component lifecycle states.
export const COMPONENT_LIFECYCLE_STATES = new Set([
  "DRAFT", "REGISTERED", "ACTIVE", "INACTIVE", "QUARANTINED", "DEPRECATED",
]);

// Allowed lifecycle transitions per state (terminal states have empty sets).
export const COMPONENT_TRANSITIONS = Object.freeze({
  DRAFT: new Set(["REGISTERED"]),
  REGISTERED: new Set(["ACTIVE", "INACTIVE"]),
  ACTIVE: new Set(["INACTIVE", "QUARANTINED"]),
  INACTIVE: new Set(["ACTIVE"]),
  QUARANTINED: new Set([]),
  DEPRECATED: new Set([]),
});

export class ComponentRegistry {
  constructor(path = ":memory:") {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec(SCHEMA);
    // Record the current schema version if not already present.
    this.#recordSchemaVersion();
  }

  close() { this.db.close(); }

  // ---- Schema versioning and drift detection ----

  /** Record the canonical schema version if not already present (idempotent). */
  #recordSchemaVersion() {
    try {
      const row = this.db.prepare("SELECT version FROM schema_versions WHERE version=?").get(SCHEMA_VERSION);
      if (!row) {
        this.db.prepare(
          "INSERT INTO schema_versions (version, applied_at, checksum, description) VALUES (?,?,?,?)",
        ).run(SCHEMA_VERSION, Date.now(), "", "canonical schema");
      }
    } catch {
      // schema_versions table may not exist yet on very old DBs; SCHEMA above creates it.
    }
  }

  /** Return the highest recorded schema version, or null if none recorded. */
  getSchemaVersion() {
    try {
      const row = this.db.prepare("SELECT version FROM schema_versions ORDER BY applied_at DESC LIMIT 1").get();
      return row ? row.version : null;
    } catch {
      return null;
    }
  }

  /** Build a map of table name -> CREATE statement from SCHEMA_STATEMENTS. */
  #createStmtMap() {
    const map = new Map();
    for (const stmt of SCHEMA_STATEMENTS) {
      const m = stmt.match(/CREATE TABLE IF NOT EXISTS (\w+)/);
      if (m) map.set(m[1], stmt);
    }
    return map;
  }

  /** Extract expected (name, type) column pairs from a CREATE TABLE statement. */
  #canonicalColumns(createStmt) {
    const cols = [];
    const m = createStmt.match(/\(([\s\S]*)\)/);
    if (!m) return cols;
    const body = m[1];
    for (const line of body.split(",")) {
      const trimmed = line.trim();
      if (trimmed.startsWith("CREATE") || trimmed.startsWith("PRIMARY KEY") || trimmed.startsWith("FOREIGN KEY") || trimmed.startsWith("UNIQUE") || trimmed.startsWith("CHECK")) continue;
      const cm = trimmed.match(/^(\w+)\s+(\w+)/);
      if (cm) cols.push({ name: cm[1], type: cm[2] });
    }
    return cols;
  }

  /**
   * Detect schema drift: compare actual table/column structure against the
   * canonical SCHEMA_STATEMENTS. Returns { ok, drift: [] } where drift lists
   * missing tables/columns. Fail-closed: any error yields drift, not silence.
   */
  detectDrift() {
    const drift = [];
    const createStmts = this.#createStmtMap();
    try {
      const actualTables = this.db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      ).all().map((r) => r.name);
      const canonicalTables = new Set(createStmts.keys());
      for (const t of canonicalTables) {
        if (!actualTables.includes(t)) {
          drift.push({ kind: "missing-table", table: t });
          continue;
        }
        const actualCols = this.db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
        const canonicalCols = this.#canonicalColumns(createStmts.get(t));
        for (const c of canonicalCols) {
          if (!actualCols.includes(c.name)) {
            drift.push({ kind: "missing-column", table: t, column: c.name, expectedType: c.type });
          }
        }
      }
      // Check for unexpected extra tables (not fail-closed, just reported).
      for (const t of actualTables) {
        if (!canonicalTables.has(t) && t !== "schema_versions") {
          drift.push({ kind: "unexpected-table", table: t });
        }
      }
    } catch (e) {
      drift.push({ kind: "detection-error", detail: String(e?.message ?? e) });
    }
    return { ok: drift.length === 0, drift };
  }

  // ---- Component CRUD ----

  audit(at, actor, event, { taskId = null, workerId = null, epoch = null, detail = null } = {}) {
    this.db.prepare(
      "INSERT INTO audit_log (at, actor, event, task_id, worker_id, fencing_epoch, detail_json) VALUES (?,?,?,?,?,?,?)",
    ).run(at, actor, event, taskId, workerId, epoch, detail ? JSON.stringify(detail) : null);
  }

  /**
   * Register a component. Idempotent by component_id: re-registering the
   * same id returns the existing record (created=false). Validation is the
   * caller's responsibility (validateComponent) — fail-closed policy lives
   * in the validation module, never here.
   */
  enrollComponent(t) {
    if (t.componentId == null || typeof t.componentId !== "string") throw new TypeError("componentId required");
    // Derive type from componentId prefix if not explicitly provided.
    const type = t.type ?? (t.componentId.split(".")[0] || null);
    if (type == null) throw new TypeError("component type required (explicit or derivable from componentId prefix)");
    const now = Date.now();
    const cols = [
      "component_id", "type", "name", "description", "version", "source", "license", "category",
      "tags", "dependencies", "compatibility", "securityClass", "lifecycleState",
      "provenance", "contentHash", "contentType", "contentSize", "contentMetadata",
      "created_at", "updated_at",
    ];
    const vals = [
      t.componentId, type, t.name, t.description ?? null, t.version, t.source, t.license, t.category ?? null,
      JSON.stringify(t.tags ?? []), JSON.stringify(t.dependencies ?? []), JSON.stringify(t.compatibility ?? {}),
      t.securityClass ?? null, t.lifecycleState ?? "DRAFT", t.provenance ?? null,
      t.contentHash ?? null, t.contentType ?? null, t.contentSize ?? null,
      JSON.stringify(t.contentMetadata ?? {}), now, now,
    ];
    if (cols.length !== vals.length) throw new Error(`column/value count mismatch: ${cols.length} vs ${vals.length}`);
    const sql = `INSERT INTO components (${cols.join(",")}) VALUES (${vals.map(() => "?").join(",")}) ON CONFLICT(component_id) DO NOTHING`;
    return this.#tx(() => {
      const inserted = this.db.prepare(sql).run(...vals);
      const row = this.db.prepare("SELECT * FROM components WHERE component_id=?").get(t.componentId);
      if (Number(inserted.changes) === 1) {
        this.audit(now, "coordinator", "component.register", { detail: { componentId: t.componentId } });
        return { ok: true, created: true, component: row };
      }
      return { ok: true, created: false, component: row };
    });
  }

  getComponent(componentId) {
    return this.db.prepare("SELECT * FROM components WHERE component_id=?").get(componentId) ?? null;
  }

  listComponents(filter = {}) {
    let query = "SELECT * FROM components WHERE 1=1";
    const params = [];
    if (filter.type) { query += " AND type = ?"; params.push(filter.type); }
    if (filter.name) { query += " AND (name LIKE ? OR component_id LIKE ? OR description LIKE ?)"; params.push(`%${filter.name}%`, `%${filter.name}%`, `%${filter.name}%`); }
    if (filter.category) { query += " AND category = ?"; params.push(filter.category); }
    if (filter.tags && filter.tags.length) { query += " AND tags LIKE ?"; params.push(`%${filter.tags.join(",")}%`); }
    if (filter.securityClass) { query += " AND securityClass = ?"; params.push(filter.securityClass); }
    if (filter.lifecycleState) { query += " AND lifecycleState = ?"; params.push(filter.lifecycleState); }
    if (filter.provenance) { query += " AND provenance LIKE ?"; params.push(`%${filter.provenance}%`); }
    return this.db.prepare(query).all(...params);
  }

  /**
   * Transition a component's lifecycle state. Allowed transitions are a
   * policy in this module (e.g. DRAFT -> REGISTERED -> ACTIVE/INACTIVE;
   * QUARANTINED is terminal; DEPRECATED is terminal). Fail-closed: unknown
   * transitions are rejected without changing state.
   */
  transitionLifecycle(componentId, fromState, toState) {
    const allowed = COMPONENT_TRANSITIONS[fromState];
    if (!allowed || !allowed.has(toState)) {
      return { ok: false, reason: "invalid-transition" };
    }
    return this.#tx(() => {
      const r = this.db.prepare("UPDATE components SET lifecycleState=?, updated_at=? WHERE component_id=? AND lifecycleState=?")
        .run(toState, Date.now(), componentId, fromState);
      const ok = Number(r.changes) === 1;
      if (ok) this.audit(Date.now(), "coordinator", "component.lifecycle.transition", { detail: { componentId, from: fromState, to: toState } });
      return { ok, changes: Number(r.changes) };
    });
  }

  // Migration support (mirrors Ledger.applyMigration)
  applyMigration({ version, ddlText, checksum, description, appliedAt = Date.now() }) {
    if (!version || typeof version !== "string") throw new TypeError("migration version required");
    if (!ddlText || typeof ddlText !== "string") throw new TypeError("migration DDL text required");
    if (!checksum || typeof checksum !== "string") throw new TypeError("migration checksum required");
    const existing = this.db.prepare("SELECT version FROM schema_versions WHERE version=?").get(version);
    if (existing) return { ok: true, applied: false, skipped: true, version };
    try {
      return this.#tx(() => {
        this.db.exec(ddlText);
        this.db.prepare(
          "INSERT INTO schema_versions (version, applied_at, checksum, description) VALUES (?,?,?,?)",
        ).run(version, appliedAt, checksum, description);
        return { ok: true, applied: true, skipped: false, version };
      });
    } catch (e) {
      try {
        this.db.prepare(
          "INSERT INTO schema_versions (version, applied_at, checksum, description) VALUES (?,?,?,?)",
        ).run(version, appliedAt, checksum, `FAILED: ${description} (${String(e?.message ?? e)})`);
      } catch { /* best-effort failure recording */ }
      throw e;
    }
  }

  #tx(fn) {
    this.db.exec("BEGIN IMMEDIATE");
    try { const r = fn(); this.db.exec("COMMIT"); return r; }
    catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }
}
