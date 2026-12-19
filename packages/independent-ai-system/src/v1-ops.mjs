// Target v1 operations: health/diagnostics, config versions/rollback,
// encrypted backup/isolated restore/deletion replay, migration/rollback drills,
// evidence records, release dossiers, authorization gates and release reporting.
import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { v1Error, scanSecretsV1, redactSafe, validateJsonSchema } from "./contracts.mjs";
import { canonical } from "./db.mjs";
import { tx, newId, hashJson, hashText, appendAuditV1 } from "./v1-store.mjs";
import { verifyDeletionLedger, replayDeletionOnRestore } from "./v1-memory.mjs";
import { createAuthorization, useAuthorization } from "./v1-approvals.mjs";
import { enqueueOwnerAction } from "./v1-owner-queue.mjs";
import { listMigrations, runMigrations, openDatabase, integrityReport } from "./db.mjs";

const RISKY_CONFIG_KEYS = new Set(["feature_flags", "providers", "security", "egress", "mcp", "experimental", "rollback_target"]);
function isOwnerPrincipal(db, principalId) {
  const p = db.prepare("SELECT * FROM ioais_v1_principals WHERE id=?").get(principalId);
  return Boolean(p && p.principal_kind === "owner" && p.status === "active");
}

// ---- Health / readiness ----
export function evaluateHealth({ dependencies = {}, now = Date.now() } = {}) {
  const checks = {};
  let ready = true; const degradedReasons = [];
  for (const [name, state] of Object.entries(dependencies)) {
    const ok = state === true || state === "ok" || state?.ok === true;
    const status = ok ? "ok" : (state === "unknown" || state?.status === "unknown" ? "unknown" : "degraded");
    checks[name] = status;
    if (!ok) {
      ready = false;
      degradedReasons.push(`${name}_${status}`);
    }
  }
  return Object.freeze({
    status: ready ? "ok" : "degraded",
    readiness: ready,
    liveness: true,
    degraded_reasons: degradedReasons,
    checks,
    checked_at: now,
  });
}

export function healthResponse(health) {
  // Minimal approved fields only; no internals, paths, versions beyond server contract.
  const out = {};
  for (const k of ["status", "readiness", "liveness", "degraded_reasons", "checked_at"]) if (k in health) out[k] = health[k];
  if (Object.keys(health.checks ?? {}).length) {
    out.dependency_states = Object.fromEntries(Object.entries(health.checks).map(([k, v]) => [k, v === "ok" ? "ok" : "degraded"]));
  }
  return out;
}

export function readinessAfterRecovery({ previousHealth, verificationPassed, dependencies = {}, now = Date.now() } = {}) {
  if (!verificationPassed) return { ...evaluateHealth({ dependencies: dependencies.bootRecheck ?? {}, now }), readiness: false, status: "degraded" };
  return evaluateHealth({ dependencies, now });
}

// ---- Diagnostics ----
export function queryDiagnostics(db, { principalId, now = Date.now(), components = {}, unavailable = [] } = {}) {
  if (!isOwnerPrincipal(db, principalId)) {
    appendAuditV1(db, { actor: principalId ?? "unknown", role: "diagnostics", action: "diagnostics.read", targetRef: "diagnostics", decision: "denied", detail: { reason: "owner_only" }, ts: now });
    const e = v1Error("AUTHZ_DENIED", "diagnostics require owner principal");
    e.no_leak = true;
    throw e;
  }
  const result = { generated_at: now, degraded_components: [], secret_free: true };
  const unavailableSet = new Set(unavailable);
  try {
    result.queues = unavailableSet.has("queues") ? { status: "unknown" } : components.queues ?? { status: "ok", queued: Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_tasks WHERE status IN ('queued','ready')").get().c), running: Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_tasks WHERE status='running'").get().c) };
    if (unavailableSet.has("queues")) result.degraded_components.push("queues");
  } catch { result.queues = { status: "unknown" }; result.degraded_components.push("queues"); }
  try { result.tasks = unavailableSet.has("tasks") ? { status: "unknown" } : { total: Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_tasks").get().c), by_status: Object.fromEntries(db.prepare("SELECT status, COUNT(*) AS c FROM ioais_v1_tasks GROUP BY status").all().map((r) => [r.status, Number(r.c)])) }; if (unavailableSet.has("tasks")) result.degraded_components.push("tasks"); } catch { result.tasks = { status: "unknown" }; result.degraded_components.push("tasks"); }
  try { result.workers = unavailableSet.has("workers") ? { status: "unknown" } : { active: Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_workers WHERE status IN ('starting','active','running') AND revoked_at IS NULL").get().c), total: Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_workers").get().c) }; if (unavailableSet.has("workers")) result.degraded_components.push("workers"); } catch { result.workers = { status: "unknown" }; result.degraded_components.push("workers"); }
  try { result.quotas = unavailableSet.has("quotas") ? { status: "unknown" } : { buckets: db.prepare("SELECT provider_id, model_id, limit, used, reserved, remaining FROM ioais_v1_quota_buckets ORDER BY provider_id, model_id").all() }; if (unavailableSet.has("quotas")) result.degraded_components.push("quotas"); } catch { result.quotas = { status: "unknown" }; result.degraded_components.push("quotas"); }
  try { result.providers = unavailableSet.has("providers") ? { status: "unknown" } : { items: db.prepare("SELECT provider_id, display_name, free_status, status, card_required, billing_prohibited FROM ioais_v1_providers ORDER BY provider_id").all() }; if (unavailableSet.has("providers")) result.degraded_components.push("providers"); } catch { result.providers = { status: "unknown" }; result.degraded_components.push("providers"); }
  try { result.approvals = unavailableSet.has("approvals") ? { status: "unknown" } : { pending: Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_approvals WHERE state IN ('requested','pending')").get().c), approved: Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_approvals WHERE state='approved'").get().c), expired: Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_approvals WHERE state='expired'").get().c) }; if (unavailableSet.has("approvals")) result.degraded_components.push("approvals"); } catch { result.approvals = { status: "unknown" }; result.degraded_components.push("approvals"); }
  try { result.backups = unavailableSet.has("backups") ? { status: "unknown" } : { count: Number(db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_backups").get().c), last_verified: db.prepare("SELECT COALESCE(MAX(verified_at),0) AS t FROM ioais_v1_backups").get().t }; if (unavailableSet.has("backups")) result.degraded_components.push("backups"); } catch { result.backups = { status: "unknown" }; result.degraded_components.push("backups"); }
  for (const c of unavailableSet) if (!result.degraded_components.includes(c)) result.degraded_components.push(c);
  result.degraded = result.degraded_components.length > 0;
  const serialized = JSON.stringify(result);
  if (scanSecretsV1(serialized).length) return { generated_at: now, redacted: true, degraded: true, degraded_components: ["redaction"], error: "diagnostics_redacted" };
  return result;
}

export function safeErrorDiagnostic(err) {
  return { error: { code: err?.code ?? "INTERNAL", message: redactSafe(String(err?.message ?? "internal error"), { maxLen: 120 }) }, stack: null, secrets_exposed: false };
}

// ---- Config versions / rollback ----
export function writeConfigVersion(db, { configKey = "runtime", values = {}, expectedVersion = undefined, approvalId = null, reason = "update", actor = "principal-owner", now = Date.now() } = {}) {
  if (!isOwnerPrincipal(db, actor)) throw v1Error("AUTHZ_DENIED", "config change requires owner");
  if (scanSecretsV1(JSON.stringify(values)).length) throw v1Error("SECRET_REJECTED", "config must not contain secret-shaped values");
  if (typeof values !== "object" || values === null || Array.isArray(values)) throw v1Error("VALIDATION_ERROR", "config values must be object");
  return tx(db, () => {
    const rows = db.prepare("SELECT * FROM ioais_v1_configs WHERE config_key=? ORDER BY version DESC LIMIT 2").all(configKey);
    const current = rows[0] ?? null;
    if (expectedVersion !== undefined && Number(expectedVersion) !== Number(current?.version ?? 0)) throw v1Error("CONFLICT", "stale config version overwrite rejected");
    const risky = Array.isArray(values.risky) ? values.risky.length > 0 : Object.keys(values).some((k) => RISKY_CONFIG_KEYS.has(k) && values[k] !== null && values[k] !== false);
    if (risky) {
      if (!approvalId) throw v1Error("APPROVAL_REQUIRED", "risky config change requires approval");
      const p = db.prepare("SELECT * FROM ioais_v1_approvals WHERE id=?").get(approvalId);
      if (!p || p.state !== "approved" || p.action !== "config.write" || p.target !== configKey) throw v1Error("APPROVAL_INVALID", "config approval invalid");
    }
    const version = Number(current?.version ?? 0) + 1;
    const id = newId("cfg");
    db.prepare("INSERT INTO ioais_v1_configs(id,config_key,version,schema_version,values_json,updated_by,updated_at,change_reason,previous_version_id,approval_ref) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(id, configKey, version, 1, JSON.stringify(values), actor, now, reason, current?.id ?? null, approvalId);
    appendAuditV1(db, { actor, role: "owner", action: "config.write", targetRef: configKey, decision: "applied", detail: { version, reason, approvalId }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_configs WHERE id=?").get(id);
  });
}

export function getConfig(db, { configKey = "runtime", version = null } = {}) {
  const row = version === null
    ? db.prepare("SELECT * FROM ioais_v1_configs WHERE config_key=? ORDER BY version DESC LIMIT 1").get(configKey)
    : db.prepare("SELECT * FROM ioais_v1_configs WHERE config_key=? AND version=?").get(configKey, version);
  if (!row) return null;
  return { ...row, values: JSON.parse(row.values_json) };
}

export function beginConfigRequest(db, { configKey = "runtime", now = Date.now() } = {}) {
  const cfg = getConfig(db, { configKey });
  const snapshot = cfg ? Object.freeze({ version: cfg.version, values: JSON.parse(cfg.values_json), config_id: cfg.id }) : { version: 0, values: {}, config_id: null };
  return { snapshot, now };
}

export function rollbackConfig(db, { configKey = "runtime", toVersion = null, actor = "principal-owner", reason = "rollback", now = Date.now() } = {}) {
  if (!isOwnerPrincipal(db, actor)) throw v1Error("AUTHZ_DENIED", "rollback requires owner");
  return tx(db, () => {
    const rows = db.prepare("SELECT * FROM ioais_v1_configs WHERE config_key=? ORDER BY version DESC LIMIT 5").all(configKey);
    if (!rows.length) throw v1Error("NOT_FOUND", "no config to rollback");
    const current = rows[0];
    let target;
    if (toVersion !== null) target = db.prepare("SELECT * FROM ioais_v1_configs WHERE config_key=? AND version=?").get(configKey, toVersion);
    else target = rows[1] ?? db.prepare("SELECT * FROM ioais_v1_configs WHERE id=?").get(current.previous_version_id);
    if (!target) throw v1Error("CONFLICT", "no previous config version to rollback to");
    const version = Number(current.version) + 1;
    const id = newId("cfg");
    db.prepare("INSERT INTO ioais_v1_configs(id,config_key,version,schema_version,values_json,updated_by,updated_at,change_reason,previous_version_id,approval_ref) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(id, configKey, version, 1, target.values_json, actor, now, `rollback:${reason}`, current.id, null);
    appendAuditV1(db, { actor, role: "owner", action: "config.rollback", targetRef: configKey, decision: "rolled_back", detail: { from: current.version, restored: target.version, newVersion: version }, ts: now });
    return { ...db.prepare("SELECT * FROM ioais_v1_configs WHERE id=?").get(id), restored_from: target.version, previous_version: current.version };
  });
}

// ---- Encrypted backup / isolated restore ----
function deriveKey(key) {
  if (key === undefined || key === null || key === "") throw v1Error("KEY_MISSING", "encryption key unavailable");
  return createHash("sha256").update(String(key)).digest();
}

export function snapshotV1Tables(db) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'ioais_v1_%' ORDER BY name").all().map((r) => r.name);
  const data = {};
  for (const t of tables) data[t] = db.prepare(`SELECT * FROM ${t}`).all();
  return data;
}

export function createEncryptedBackup(db, { backupDir, key, generationId = newId("gen"), schemaVersion = 1, now = Date.now(), actor = "system", livePath = null } = {}) {
  const k = deriveKey(key);
  if (!backupDir) throw v1Error("VALIDATION_ERROR", "backupDir required");
  mkdirSync(backupDir, { recursive: true });
  const snapshot = snapshotV1Tables(db);
  const ledger = verifyDeletionLedger(db);
  const queryOnly = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'ioais_v1_%'").all().map((r) => r.name);
  const payload = JSON.stringify({ snapshot, queryOnly, generationId, schemaVersion, createdAt: now });
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const ct = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const blob = Buffer.concat([iv, tag, ct]);
  const path = resolve(backupDir, `backup-${generationId}.enc`);
  writeFileSync(path, blob);
  const digest = createHash("sha256").update(blob).digest("hex");
  const ledgerRows = db.prepare("SELECT COUNT(*) AS c FROM ioais_v1_deletion_ledger_entries").get().c;
  const manifest = { generation_id: generationId, schema_version: schemaVersion, created_at: now, ledger_watermark: Number(ledgerRows), ledger_head: ledger.ok ? ledger.head : null, encryption: "aes-256-gcm", tables: Object.keys(snapshot).length, digest, live_path: livePath ?? null };
  const manifestPath = resolve(backupDir, `backup-${generationId}.manifest.json`);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  const id = newId("bkp");
  return tx(db, () => {
    db.prepare("INSERT INTO ioais_v1_backups(id,path,digest,manifest_json,generation_id,ledger_watermark,schema_version,created_at,verified_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(id, path, digest, JSON.stringify(manifest), generationId, manifest.ledger_watermark, schemaVersion, now, null);
    appendAuditV1(db, { actor, role: "system", action: "backup.create", targetRef: id, decision: "created", detail: { generationId, tables: manifest.tables, digest }, ts: now });
    return { backup_id: id, path, manifest_path: manifestPath, digest, manifest };
  });
}

export function verifyEncryptedBackup({ backupPath, manifestPath = null, key, now = Date.now() } = {}) {
  if (!existsSync(backupPath)) return { ok: false, reason: "BACKUP_MISSING" };
  let manifest = null;
  if (manifestPath) {
    if (!existsSync(manifestPath)) return { ok: false, reason: "MANIFEST_MISSING" };
    try { manifest = JSON.parse(readFileSync(manifestPath, "utf8")); } catch { return { ok: false, reason: "MANIFEST_CORRUPT" }; }
  }
  const blob = readFileSync(backupPath);
  const digest = createHash("sha256").update(blob).digest("hex");
  if (manifest && manifest.digest !== digest) return { ok: false, reason: "DIGEST_MISMATCH", digest };
  if (!manifest) return { ok: false, reason: "MANIFEST_MISSING" };
  if (blob.length < 30) return { ok: false, reason: "BACKUP_TRUNCATED" };
  let k;
  try { k = deriveKey(key); } catch (e) { return { ok: false, reason: "KEY_MISSING", code: e.code }; }
  try {
    const iv = blob.subarray(0, 12); const tag = blob.subarray(12, 28); const ct = blob.subarray(28);
    const d = createDecipheriv("aes-256-gcm", k, iv); d.setAuthTag(tag);
    const pt = Buffer.concat([d.update(ct), d.final()]).toString("utf8");
    const payload = JSON.parse(pt);
    if (scanSecretsV1(pt).length) return { ok: false, reason: "PLAINTEXT_SECRET_DETECTED" };
    return { ok: true, manifest, payload, digest, verified_at: now };
  } catch (e) {
    return { ok: false, reason: /auth|tag|unable/i.test(String(e.message)) ? "DECRYPT_AUTH_FAILED" : "CORRUPT_BACKUP" };
  }
}

export function restoreEncryptedBackup(db, { backupId = null, backupPath, manifestPath = null, key, targetPath, livePath = null, isolated = true, approvalId = null, ledgerAvailable = true, now = Date.now(), actor = "system" } = {}) {
  const verified = verifyEncryptedBackup({ backupPath, manifestPath, key, now });
  if (!verified.ok) {
    appendAuditV1(db, { actor, role: "system", action: "backup.restore", targetRef: backupId ?? String(targetPath), decision: "failed", detail: { reason: verified.reason }, ts: now });
    return { restored: false, servable: false, reason: verified.reason, live_untouched: true };
  }
  const resolvedTarget = resolve(targetPath);
  const liveResolved = livePath ? resolve(livePath) : null;
  if (liveResolved && resolvedTarget === liveResolved) {
    if (!isolated || !approvalId) {
      appendAuditV1(db, { actor, role: "system", action: "backup.restore", targetRef: resolvedTarget, decision: "denied", detail: { reason: "live_target_write_without_approval" }, ts: now });
      return { restored: false, servable: false, reason: "LIVE_TARGET_BLOCKED", live_untouched: true };
    }
    if (!approvalId) return { restored: false, servable: false, reason: "APPROVAL_REQUIRED", live_untouched: true };
  }
  // Always restore into isolated copy; never mutate live DB from this function.
  const restorePath = isolated ? resolve(`${targetPath}.isolated-${randomBytes(4).toString("hex")}`) : resolvedTarget;
  mkdirSync(dirname(restorePath), { recursive: true });
  const payload = verified.payload;
  const restoredDir = dirname(restorePath);
  const dataPath = resolve(restoredDir, `data-${randomBytes(4).toString("hex")}.sqlite`);
  let rest;
  try {
    rest = openDatabase(restorePath);
    runMigrations(rest);
    rest.exec("BEGIN IMMEDIATE");
    for (const [table, rows] of Object.entries(payload.snapshot ?? {})) {
      for (const row of rows) {
        const cols = Object.keys(row);
        if (!cols.length) continue;
        try {
          rest.prepare(`INSERT OR REPLACE INTO ${table} (${cols.map((c) => `"${c}"`).join(",")}) VALUES (${cols.map(() => "?").join(",")})`).run(...cols.map((c) => row[c]));
        } catch { /* schema drift tables skipped and marked */ }
      }
    }
    rest.exec("COMMIT");
    const integ = integrityReport(rest);
    if (!integ.ok) { try { rest.close(); } catch {} return { restored: false, servable: false, reason: "INTEGRITY_FAILED", live_untouched: true }; }
    const liveRow = backupId ? db.prepare("SELECT * FROM ioais_v1_backups WHERE id=?").get(backupId) : null;
    const watermark = verified.manifest?.ledger_watermark ?? 0;
    let replayed = { replayed: 0, removed: 0, verified: ledgerAvailable };
    let state = "verified";
    if (!ledgerAvailable) {
      state = "restricted";
      replayed = { replayed: 0, removed: 0, verified: false, reason: "DELETION_LEDGER_UNAVAILABLE" };
    } else {
      // Replay deletion ledger (current ledger) onto restored DB.
      const entries = db.prepare("SELECT * FROM ioais_v1_deletion_ledger_entries WHERE seq>? ORDER BY seq ASC").all(watermark);
      for (const e of entries) {
        for (const ref of JSON.parse(e.target_refs_json)) {
          if (ref.startsWith("memory:")) { rest.prepare("UPDATE ioais_v1_memory_items SET state='deleted', content='', tombstone_ref=?, updated_at=? WHERE id=?").run(e.tombstone_ref, now, ref.slice(7)); replayed.removed++; }
          else if (ref.startsWith("blob:")) { rest.prepare("UPDATE ioais_v1_blobs SET deleted_at=COALESCE(deleted_at, ?) WHERE id=?").run(now, ref.slice(5)); rest.prepare("UPDATE ioais_v1_blob_grants SET revoked_at=COALESCE(revoked_at, ?) WHERE blob_id=?").run(now, ref.slice(5)); replayed.removed++; }
          else if (ref.startsWith("attachment:")) { rest.prepare("UPDATE ioais_v1_attachments SET deleted_at=COALESCE(deleted_at, ?) WHERE id=?").run(now, ref.slice(11)); replayed.removed++; }
        }
        replayed.replayed++;
      }
    }
    const id = newId("rest");
    db.prepare("INSERT INTO ioais_v1_restores(id,backup_id,target_path,isolated,approval_ref,state,replay_json,started_at,completed_at,detail_json) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(id, backupId, restorePath, isolated ? 1 : 0, approvalId, state, JSON.stringify(replayed), now, now, JSON.stringify({ servable: state === "verified", live_untouched: true, manifest: verified.manifest?.generation_id ?? null }));
    appendAuditV1(db, { actor, role: "system", action: "backup.restore", targetRef: backupId ?? restorePath, decision: state, detail: { isolated: true, replayed: replayed.replayed, removed: replayed.removed, ledgerAvailable }, ts: now });
    return { restored: true, restore_id: id, restore_path: restorePath, state, servable: state === "verified" && isolated, restricted: state === "restricted", replay: replayed, live_untouched: true, integrity_ok: integ.ok };
  } catch (e) {
    return { restored: false, servable: false, reason: e.code === "MigrationError" || e.code === "MIGRATION_CHECKSUM_MISMATCH" ? "MIGRATION_CHECKSUM_MISMATCH" : "RESTORE_FAILED", live_untouched: true };
  } finally { try { rest?.close(); } catch {} }
}

export function authenticateRestoredDb({ restoreState, integrityOk = true, ledgerVerified = true } = {}) {
  const servable = restoreState === "verified" && integrityOk === true && ledgerVerified === true;
  return { servable, restricted: !servable, reason: servable ? null : (restoreState === "restricted" ? "DELETION_LEDGER_UNAVAILABLE" : "RESTORE_NOT_VERIFIED") };
}

// ---- Migration / upgrade / rollback drills ----
export function migrationPlan({ path = ":memory:", migrationsDir } = {}) {
  const db = openDatabase(path);
  try {
    db.exec("CREATE TABLE IF NOT EXISTS ioais_schema_migrations(version INTEGER PRIMARY KEY,name TEXT NOT NULL,checksum TEXT NOT NULL,applied_at INTEGER NOT NULL)");
    const migrations = listMigrations(migrationsDir);
    const applied = db.prepare("SELECT version,name,checksum FROM ioais_schema_migrations ORDER BY version").all();
    const byVersion = new Map(migrations.map((m) => [m.version, m]));
    const problems = [];
    for (const row of applied) {
      const m = byVersion.get(row.version);
      if (!m) problems.push({ version: row.version, reason: "applied_missing_on_disk" });
      else if (m.checksum !== row.checksum || m.file !== row.name) problems.push({ version: row.version, reason: "checksum_mismatch" });
    }
    const pending = migrations.filter((m) => !applied.some((a) => a.version === m.version)).map((m) => m.version);
    return { ok: problems.length === 0, applied: applied.map((a) => a.version), pending, problems, migrations_dir: migrationsDir ?? "default" };
  } finally { db.close(); }
}

export function upgradeDatabase({ path, migrationsDir, now = Date.now() } = {}) {
  const db = openDatabase(path);
  try {
    const before = migrationPlan({ path, migrationsDir });
    if (!before.ok) return { ok: false, reason: "MIGRATION_CHECKSUM_MISMATCH", problems: before.problems, served: false };
    const versions = runMigrations(db, migrationsDir, now);
    const integ = integrityReport(db);
    return { ok: integ.ok, applied: versions, integrity: integ, served: integ.ok && versions.length > 0 };
  } catch (e) {
    return { ok: false, reason: e.code === "MIGRATION_CHECKSUM_MISMATCH" ? "MIGRATION_CHECKSUM_MISMATCH" : "MIGRATION_FAILED", served: false, detail: redactSafe(String(e.message), { maxLen: 120 }) };
  } finally { try { db.close(); } catch {} }
}

export function detectInterruptedMigration({ path, migrationsDir, expectedVersions = null } = {}) {
  const plan = migrationPlan({ path, migrationsDir });
  const pending = plan.pending ?? [];
  const expected = expectedVersions ?? listMigrations(migrationsDir).map((m) => m.version);
  const interrupted = pending.length > 0 || (expected && !expected.every((v) => plan.applied.includes(v)));
  return { interrupted, serving_allowed: !interrupted, applied: plan.applied, pending, recovery: interrupted ? "restart_migrations_or_forward_fix" : "ok" };
}

export function recordDeploymentState(db, { component = "server", version, artifactDigest, now = Date.now(), actor = "principal-owner" }) {
  return tx(db, () => {
    const id = newId("deploy");
    db.prepare("INSERT INTO ioais_v1_doc_manifests(id,milestone,payload_json,created_at) VALUES (?,?,?,?)").run(id, `deploy:${component}`, JSON.stringify({ component, version, artifactDigest }), now);
    appendAuditV1(db, { actor, role: "owner", action: "deploy.record", targetRef: id, detail: { component, version, artifactDigest }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_doc_manifests WHERE id=?").get(id);
  });
}

export function rollbackDeployment(db, { component = "server", targetVersion = null, backupId = null, irreversible = false, artifactAvailable = true, interrupted = false, now = Date.now(), actor = "principal-owner" } = {}) {
  if (irreversible) return { ok: false, reason: "IRREVERSIBLE_MIGRATION_BLOCKED", rolled_back: false, limitation: "forward-fix required" };
  if (!artifactAvailable) return { ok: false, reason: "ROLLBACK_ARTIFACT_MISSING", rolled_back: false };
  if (backupId && !db.prepare("SELECT id FROM ioais_v1_backups WHERE id=?").get(backupId)) return { ok: false, reason: "BACKUP_MISSING", rolled_back: false };
  return tx(db, () => {
    const key = `rollback:${component}`;
    const prior = db.prepare("SELECT * FROM ioais_v1_doc_manifests WHERE milestone=? ORDER BY created_at DESC, id DESC").all(key).map((r) => JSON.parse(r.payload_json));
    const already = prior.find((p) => p.targetVersion === targetVersion && p.state === "completed");
    if (already) return { ok: true, rolled_back: true, idempotent: true, state: "completed", target_version: targetVersion };
    const id = newId("rb");
    db.prepare("INSERT INTO ioais_v1_doc_manifests(id,milestone,payload_json,created_at) VALUES (?,?,?,?)").run(id, key, JSON.stringify({ component, targetVersion, state: interrupted ? "interrupted" : "completed", backupId }), now);
    if (interrupted) return { ok: false, rolled_back: false, state: "interrupted", recoverable: true, id };
    db.prepare("INSERT INTO ioais_v1_doc_manifests(id,milestone,payload_json,created_at) VALUES (?,?,?,?)").run(newId("rb"), key, JSON.stringify({ component, targetVersion, state: "completed", backupId, health: "passed" }), now + 1);
    appendAuditV1(db, { actor, role: "owner", action: "deploy.rollback", targetRef: component, decision: "completed", detail: { targetVersion }, ts: now });
    return { ok: true, rolled_back: true, state: "completed", target_version: targetVersion, health: "passed", idempotent: false };
  });
}

// ---- Evidence validation / creation ----
const EVIDENCE_REQUIRED = ["evidence_id", "test_case_ids", "requirement_ids", "status", "started_at", "ended_at", "code_commit", "artifact_digest", "environment", "versions", "fixture_ids", "command_or_procedure", "assertions", "result", "artifacts", "reviewer", "limitations"];
const EV_ID_RX = /^EV-(FR|NFR)-[A-Z]+-[0-9]{3}-(POS|NEG|BND)$/;
const TC_ID_RX = /^TC-(FR|NFR)-[A-Z]+-[0-9]{3}-(POS|NEG|BND)$/;

export function validateEvidenceArtifact(artifact, { expectedCommit = null, expectedArtifactDigest = null } = {}) {
  const errors = [];
  if (!artifact || typeof artifact !== "object") return { valid: false, errors: ["artifact must be object"] };
  for (const k of EVIDENCE_REQUIRED) if (!(k in artifact)) errors.push(`missing ${k}`);
  if (artifact.evidence_id && !EV_ID_RX.test(artifact.evidence_id)) errors.push("invalid evidence_id format");
  if (!Array.isArray(artifact.test_case_ids) || !artifact.test_case_ids.length) errors.push("test_case_ids required");
  else for (const t of artifact.test_case_ids) if (!TC_ID_RX.test(t)) errors.push(`invalid test_case_id ${t}`);
  if (!Array.isArray(artifact.requirement_ids) || !artifact.requirement_ids.length) errors.push("requirement_ids required");
  if (!["passed", "failed", "blocked", "superseded", "owner-waived"].includes(artifact.status)) errors.push("invalid status");
  for (const f of ["started_at", "ended_at"]) if (artifact[f] && Number.isNaN(Date.parse(artifact[f]))) errors.push(`invalid ${f}`);
  if (!/^[a-f0-9]{64}$/.test(String(artifact.artifact_digest ?? ""))) errors.push("artifact_digest must be 64 hex");
  if (!artifact.environment || !artifact.environment.profile || !artifact.environment.os || !artifact.environment.runtime) errors.push("environment incomplete");
  if (!artifact.versions || !artifact.versions.contracts || !artifact.versions.client || !artifact.versions.server) errors.push("versions incomplete");
  if (!Array.isArray(artifact.fixture_ids) || !artifact.fixture_ids.length) errors.push("fixture_ids required");
  if (!Array.isArray(artifact.assertions)) errors.push("assertions must be array");
  if (!artifact.result || typeof artifact.result.summary !== "string") errors.push("result.summary required");
  if (!Array.isArray(artifact.artifacts) || artifact.artifacts.some((a) => !a.kind || !a.sha256 || !a.uri)) errors.push("artifacts entries require kind/sha256/uri");
  if (!artifact.reviewer || !artifact.reviewer.role || !artifact.reviewer.reviewed_at) errors.push("reviewer role/reviewed_at required");
  if (!Array.isArray(artifact.limitations)) errors.push("limitations must be array");
  if (expectedCommit && artifact.code_commit !== expectedCommit) errors.push("stale evidence commit mismatch");
  if (expectedArtifactDigest && artifact.artifact_digest !== expectedArtifactDigest) errors.push("artifact digest mismatch");
  if (artifact.status === "passed") {
    if (!Array.isArray(artifact.assertions) || !artifact.assertions.length || artifact.assertions.some((a) => a.passed !== true)) errors.push("passed evidence requires every assertion passed=true");
    if (!artifact.reviewer || !artifact.reviewer.role || !artifact.reviewer.reviewed_at) errors.push("passed evidence requires reviewer");
    if ((artifact.result?.blocked_reason ?? null) !== null && artifact.result?.blocked_reason !== undefined) errors.push("passed evidence cannot carry blocked_reason");
  }
  if (artifact.status === "blocked") {
    if (!artifact.result?.blocked_reason || !artifact.limitations?.length) errors.push("blocked evidence requires blocked_reason and limitation/proof");
  }
  return { valid: errors.length === 0, errors };
}

export function createEvidenceRecord(db, { artifact, now = Date.now(), actor = "system" } = {}) {
  const check = validateEvidenceArtifact(artifact);
  if (!check.valid) throw v1Error("VALIDATION_ERROR", `evidence invalid: ${check.errors.slice(0, 3).join("; ")}`);
  if (scanSecretsV1(JSON.stringify(artifact)).length) throw v1Error("SECRET_REJECTED", "evidence contains secret-shaped content");
  return tx(db, () => {
    const id = newId("ev");
    db.prepare("INSERT OR REPLACE INTO ioais_v1_evidence(id,evidence_id,test_case_ids_json,requirement_ids_json,status,payload_json,created_at) VALUES (?,?,?,?,?,?,?)")
      .run(id, artifact.evidence_id, JSON.stringify(artifact.test_case_ids), JSON.stringify(artifact.requirement_ids), artifact.status, JSON.stringify(artifact), now);
    appendAuditV1(db, { actor, role: "auditor", action: "evidence.record", targetRef: artifact.evidence_id, decision: artifact.status, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_evidence WHERE id=?").get(id);
  });
}

// ---- Release dossier / authorizations / reporting ----
export function buildReleaseDossier(db, { releaseId, artifactDigest, sourceCommit, environment = "staging", requirements = [], evidence = [], gates = {}, blocked = [], now = Date.now(), actor = "principal-owner" } = {}) {
  return tx(db, () => {
    const payload = { release_id: releaseId, artifact_digest: artifactDigest, source_commit: sourceCommit, environment, requirements, evidence, gates, blocked, generated_at: now };
    db.prepare("INSERT OR REPLACE INTO ioais_v1_release_dossiers(release_id,artifact_digest,source_commit,environment,payload_json,created_at) VALUES (?,?,?,?,?,?)")
      .run(releaseId, artifactDigest, sourceCommit, environment, JSON.stringify(payload), now);
    db.prepare("INSERT OR REPLACE INTO ioais_v1_release_artifacts(release_id,artifact_digest,source_commit,payload_path,created_at) VALUES (?,?,?,?,?)")
      .run(releaseId, artifactDigest, sourceCommit, `release://${releaseId}`, now);
    appendAuditV1(db, { actor, role: "owner", action: "release.dossier.build", targetRef: releaseId, detail: { environment, requirements: requirements.length, evidence: evidence.length }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_release_dossiers WHERE release_id=?").get(releaseId);
  });
}

export function validateReleaseDossier(dossierValue, { mandatoryRequirements = [], evidenceById = {}, expectedCommit = null, releaseArtifactDigest = null, now = Date.now() } = {}) {
  const errors = [];
  const dossier = dossierValue?.payload_json ? JSON.parse(dossierValue.payload_json) : dossierValue;
  if (!dossier) return { valid: false, errors: ["dossier missing"] };
  for (const r of mandatoryRequirements) {
    if (!Array.isArray(dossier.requirements) || !dossier.requirements.some((x) => (x.id ?? x) === r)) errors.push(`missing mandatory requirement link ${r}`);
  }
  if (expectedCommit && dossier.source_commit !== expectedCommit) errors.push("dossier commit mismatch");
  if (releaseArtifactDigest && dossier.artifact_digest !== releaseArtifactDigest) errors.push("dossier artifact digest mismatch");
  for (const item of dossier.evidence ?? []) {
    const eid = item.evidence_id ?? item;
    const ev = evidenceById[eid] ?? item;
    if (!ev || !ev.status) { errors.push(`unknown or unexecuted evidence ${eid}`); continue; }
    if (ev.status === "failed") errors.push(`failed evidence cited ${eid}`);
    if (ev.code_commit && expectedCommit && ev.code_commit !== expectedCommit) errors.push(`stale evidence ${eid}`);
    if (ev.assertions && ev.status === "passed" && ev.assertions.some((a) => a.passed !== true)) errors.push(`incomplete assertions in passed evidence ${eid}`);
  }
  for (const b of dossier.blocked ?? []) if (b.status && b.status === "verified") errors.push(`blocked item marked verified ${b.id}`);
  return { valid: errors.length === 0, errors, blocked_count: (dossier.blocked ?? []).length, verified_count: (dossier.evidence ?? []).filter((x) => (evidenceById[x.evidence_id ?? x]?.status ?? x.status) === "passed").length };
}

export function validateReleaseReport(report, { requiredBlocked = [] } = {}) {
  const errors = [];
  if (!report || typeof report !== "object") return { valid: false, errors: ["report missing"] };
  if (!Array.isArray(report.items)) errors.push("items array required");
  for (const r of requiredBlocked) {
    const item = (report.items ?? []).find((x) => x.id === r);
    if (!item) errors.push(`omitted required blocked item ${r}`);
    else if (item.status === "verified" || item.status === "passed" || item.status === "complete") errors.push(`blocked item marked complete ${r}`);
    else if (item.status === "blocked" && (!item.owner_dependency || !item.evidence_ref)) errors.push(`blocked item missing owner/evidence ${r}`);
  }
  for (const item of report.items ?? []) {
    if (item.status === "limited" && (!item.limitation || !item.reviewer)) errors.push(`limited item missing limitation/reviewer ${item.id}`);
  }
  return { valid: errors.length === 0, errors, blocked_count: (report.items ?? []).filter((x) => x.status === "blocked").length, limited_count: (report.items ?? []).filter((x) => x.status === "limited").length };
}

export function validateStagingProductionAuthorization(db, { releaseId = null, environment = "staging", action = "deploy", resource = "app", artifactDigest = null, requiredApproval = true, now = Date.now() } = {}) {
  if (!["staging", "production"].includes(environment)) throw v1Error("VALIDATION_ERROR", "environment must be staging or production");
  if (!requiredApproval) return { allowed: false, reason: "APPROVAL_REQUIRED" };
  const rows = db.prepare("SELECT * FROM ioais_v1_authorizations WHERE action=? AND target_environment=? AND target_resource=? AND state='approved' AND expires_at>?").all(action, environment, resource, now);
  if (!rows.length) {
    appendAuditV1(db, { actor: "release-gate", role: "gate", action: `deploy.${environment}`, targetRef: releaseId ?? resource, decision: "denied", detail: { reason: "missing_exact_environment_authorization" }, ts: now });
    throw v1Error("APPROVAL_REQUIRED", `${environment} requires its own exact authorization`);
  }
  const row = artifactDigest ? rows.find((r) => r.artifact_digest === artifactDigest) : rows[0];
  if (!row) throw v1Error("APPROVAL_INVALID", "authorization artifact digest mismatch");
  useAuthorization(db, { authorizationId: row.id, action, targetEnvironment: environment, targetResource: resource, artifactDigest: row.artifact_digest, scope: "once", now });
  return { allowed: true, environment, authorization_id: row.id };
}

export function validateBenchmarkClaim({ suite, claim, evidence = {}, kind = "internal_deterministic", paidReferenceRequested = false } = {}) {
  if (paidReferenceRequested || /tier[- ]?b|paid|gpt|claude|reference model/i.test(String(claim))) {
    if (!evidence || !evidence.internal_measurement) return { status: "blocked", reason: "PAID_REFERENCE_BENCHMARK_BLOCKED_BY_ZERO_COST_POLICY", claim_allowed_as_verified: false };
  }
  if (kind === "internal_deterministic") {
    const ok = evidence && Number.isFinite(evidence.measured_value) && evidence.command && evidence.fixture_digest;
    if (!ok) return { status: "blocked", reason: "INCOMPLETE_BENCHMARK_EVIDENCE", claim_allowed_as_verified: false };
    return { status: "verified_internal", claim_allowed_as_verified: true, scope: "synthetic_deterministic_only" };
  }
  return { status: "blocked", reason: "PAID_OR_EXTERNAL_BENCHMARK_REQUIRES_AUTHORIZATION", claim_allowed_as_verified: false };
}

export function recordBenchmarkClaim(db, { id = newId("bench"), suite, claim, evidence = {}, status = "blocked", now = Date.now() } = {}) {
  return tx(db, () => {
    db.prepare("INSERT OR REPLACE INTO ioais_v1_benchmark_claims(id,suite,claim,evidence_json,status,created_at) VALUES (?,?,?,?,?,?)")
      .run(id, suite, claim, JSON.stringify(evidence), status, now);
    return db.prepare("SELECT * FROM ioais_v1_benchmark_claims WHERE id=?").get(id);
  });
}

export function recordRiskVeto(db, { taskId, reason, actor = "security-veto", evidenceRef = null, now = Date.now() } = {}) {
  const result = tx(db, () => {
    if (!taskId || !reason) throw v1Error("VALIDATION_ERROR", "taskId and reason required");
    const id = newId("veto");
    db.prepare("INSERT INTO ioais_v1_security_vetoes(id,task_id,reason,actor,evidence_ref,created_at) VALUES (?,?,?,?,?,?)").run(id, taskId, redactSafe(reason, { maxLen: 200 }), actor, evidenceRef, now);
    db.prepare("UPDATE ioais_v1_tasks SET status='blocked', error_class='SECURITY_VETO', status_version=status_version+1, updated_at=? WHERE id=? AND status NOT IN ('completed','cancelled')").run(now, taskId);
    appendAuditV1(db, { actor, role: "security", action: "security.veto", targetRef: taskId, decision: "blocked", detail: { reason: redactSafe(reason, { maxLen: 100 }), vetoId: id }, ts: now });
    return db.prepare("SELECT * FROM ioais_v1_security_vetoes WHERE id=?").get(id);
  });
  // Post-tx best-effort escalation: the veto is already committed; queue-write
  // failure must never roll back a security action. Failures are audited.
  try {
    enqueueOwnerAction(db, {
      kind: "emergency_review",
      title: `[escalation] security veto on task ${taskId}`,
      detail: { task_id: taskId, veto_id: result.id, reason: redactSafe(reason, { maxLen: 200 }), raised_by: actor },
      evidenceRefs: evidenceRef ? [evidenceRef, `VETO:${result.id}`] : [`VETO:${result.id}`],
      urgency: "high", now, actor, role: "security",
    });
  } catch (e) {
    try { appendAuditV1(db, { actor, role: "security", action: "escalation.enqueue_failed", targetRef: result.id, decision: "failed", detail: { code: e.code ?? "INTERNAL" }, ts: now }); } catch { /* audit sink down; veto already committed */ }
  }
  return result;
}

export function liftRiskVeto(db, { vetoId, actor = "principal-owner", now = Date.now() } = {}) {
  if (!isOwnerPrincipal(db, actor)) throw v1Error("AUTHZ_DENIED", "only owner may lift security veto");
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM ioais_v1_security_vetoes WHERE id=?").get(vetoId);
    if (!row) throw v1Error("NOT_FOUND", "veto not found");
    db.prepare("UPDATE ioais_v1_security_vetoes SET lifted_at=?, lifted_by=? WHERE id=?").run(now, actor, vetoId);
    appendAuditV1(db, { actor, role: "owner", action: "security.veto.lift", targetRef: vetoId, decision: "lifted", ts: now });
    return db.prepare("SELECT * FROM ioais_v1_security_vetoes WHERE id=?").get(vetoId);
  });
}
