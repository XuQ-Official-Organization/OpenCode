import type { Env } from "../types";
import { getUsableActionApproval } from "./approval-service";
import {
  BACKUP_V2_MAX_RESTORE_RECORDS,
  BACKUP_V2_RESTORE_INSERT_CHUNK_SIZE,
  fingerprintBackupV2Envelope,
  validateBackupV2Envelope
} from "./backup-v2-validation";

type Row = Record<string, unknown>;
type SqlValue = string | number | null;

export interface BackupV2RestoreResult {
  source_sha256: string;
  idempotency_key: string;
  total_records: number;
  restored: Record<string, number>;
  owner_settings_considered: Record<string, number>;
  new_ids_generated: number;
  replayed: boolean;
}

const rowsFor = (datasets: Record<string, Row[]>, name: string): Row[] => datasets[name] ?? [];

const stringValue = (row: Row, key: string, fallback = ""): string =>
  typeof row[key] === "string" ? row[key] as string : fallback;

const nullableStringValue = (row: Row, key: string): string | null =>
  typeof row[key] === "string" ? row[key] as string : null;

const numberValue = (row: Row, key: string, fallback = 0): number =>
  typeof row[key] === "number" && Number.isSafeInteger(row[key]) ? row[key] as number : fallback;

function appendInsertStatements(
  env: Env,
  statements: D1PreparedStatement[],
  table: string,
  columns: string[],
  rows: Row[],
  valuesForRow: (row: Row) => SqlValue[],
  restoreGate: { ownerId: string; idempotencyKey: string; sourceSha256: string },
  ignoreConflicts = false
): void {
  for (let offset = 0; offset < rows.length; offset += BACKUP_V2_RESTORE_INSERT_CHUNK_SIZE) {
    const chunk = rows.slice(offset, offset + BACKUP_V2_RESTORE_INSERT_CHUNK_SIZE);
    const rowSelects = chunk.map(() =>
      "SELECT " + columns.map((column) => "? AS " + column).join(", ")
    ).join(" UNION ALL ");
    const sql = `INSERT ${ignoreConflicts ? "OR IGNORE " : ""}INTO ${table} (${columns.join(", ")}) SELECT ${columns.join(", ")} FROM (${rowSelects}) WHERE EXISTS (SELECT 1 FROM backup_restore_receipts WHERE owner_id = ? AND idempotency_key = ? AND source_sha256 = ?)`;
    statements.push(env.DB.prepare(sql).bind(
      ...chunk.flatMap(valuesForRow), restoreGate.ownerId, restoreGate.idempotencyKey, restoreGate.sourceSha256
    ));
  }
}

function makeIdMaps(datasets: Record<string, Row[]>): Record<string, Map<string, string>> {
  const maps: Record<string, Map<string, string>> = {};
  for (const name of ["projects", "shortcuts", "tasks", "agent_profiles", "knowledge_documents", "task_templates"]) {
    const map = new Map<string, string>();
    for (const row of rowsFor(datasets, name)) map.set(String(row.id), crypto.randomUUID());
    maps[name] = map;
  }
  return maps;
}

function remapRequired(map: Map<string, string>, sourceId: unknown, relation: string): string {
  const mapped = typeof sourceId === "string" ? map.get(sourceId) : undefined;
  if (!mapped) throw new Error("backup_restore_reference_missing:" + relation);
  return mapped;
}

function buildRestoreStatements(
  env: Env,
  ownerId: string,
  actorId: string,
  idempotencyKey: string,
  sourceSha256: string,
  datasets: Record<string, Row[]>,
  idMaps: Record<string, Map<string, string>>,
  result: BackupV2RestoreResult,
  approval: { id: string; approverId: string; nowIso: string }
): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = [];
  const restoreGate = { ownerId, idempotencyKey, sourceSha256 };
  statements.push(env.DB.prepare(
    "UPDATE action_approvals SET status = 'consumed', consumed_at = ?, consumed_by = ? WHERE id = ? AND owner_id = ? AND requester_id = ? AND approver_id = ? AND action = 'backup.restore' AND target_type = 'backup' AND target_id = ? AND risk_level = 'production' AND environment = 'production' AND status = 'approved' AND consumed_at IS NULL AND expires_at > ? AND EXISTS (SELECT 1 FROM organization_memberships WHERE organization_id = ? AND subject_id = ? AND role = 'owner' AND status = 'active')"
  ).bind(
    approval.nowIso, actorId, approval.id, ownerId, actorId, approval.approverId,
    sourceSha256, approval.nowIso, ownerId, approval.approverId
  ));
  statements.push(env.DB.prepare(
    "INSERT INTO backup_restore_receipts (id, owner_id, idempotency_key, source_sha256, result_json) SELECT ?, ?, ?, ?, ? WHERE changes() = 1 AND EXISTS (SELECT 1 FROM action_approvals WHERE id = ? AND owner_id = ? AND requester_id = ? AND approver_id = ? AND action = 'backup.restore' AND target_type = 'backup' AND target_id = ? AND risk_level = 'production' AND environment = 'production' AND status = 'consumed' AND consumed_by = ? AND consumed_at = ?)"
  ).bind(
    crypto.randomUUID(), ownerId, idempotencyKey, sourceSha256, JSON.stringify({ ...result, replayed: false }),
    approval.id, ownerId, actorId, approval.approverId, sourceSha256, actorId, approval.nowIso
  ));
  const projects = idMaps.projects!;
  const shortcuts = idMaps.shortcuts!;
  const tasks = idMaps.tasks!;
  const agents = idMaps.agent_profiles!;
  const knowledge = idMaps.knowledge_documents!;
  const templates = idMaps.task_templates!;

  appendInsertStatements(env, statements, "projects",
    ["id", "owner_id", "name", "description", "notes", "icon", "color", "sort_order", "kind", "parent_id", "status"],
    rowsFor(datasets, "projects"),
    (row) => [
      remapRequired(projects, row.id, "projects.id"), ownerId,
      stringValue(row, "name"), stringValue(row, "description"), stringValue(row, "notes"),
      stringValue(row, "icon", "◇"), stringValue(row, "color", "#8b7cf6"),
      numberValue(row, "sort_order"), stringValue(row, "kind", "project"),
      row.parent_id === null || row.parent_id === undefined ? null : remapRequired(projects, row.parent_id, "projects.parent_id"),
      stringValue(row, "status", "active")
    ], restoreGate);

  appendInsertStatements(env, statements, "shortcuts",
    ["id", "project_id", "title", "url", "category", "description", "favorite", "sort_order", "environment", "provider"],
    rowsFor(datasets, "shortcuts"),
    (row) => [
      remapRequired(shortcuts, row.id, "shortcuts.id"),
      remapRequired(projects, row.project_id, "shortcuts.project_id"),
      stringValue(row, "title"), stringValue(row, "url"), stringValue(row, "category", "Other"),
      stringValue(row, "description"), numberValue(row, "favorite"), numberValue(row, "sort_order"),
      stringValue(row, "environment", "other"), stringValue(row, "provider")
    ], restoreGate);

  appendInsertStatements(env, statements, "tasks",
    ["id", "owner_id", "workspace_id", "title", "description", "status", "priority", "due_at", "sort_order"],
    rowsFor(datasets, "tasks"),
    (row) => [
      remapRequired(tasks, row.id, "tasks.id"), ownerId,
      row.workspace_id === null || row.workspace_id === undefined ? null : remapRequired(projects, row.workspace_id, "tasks.workspace_id"),
      stringValue(row, "title"), stringValue(row, "description"), "inbox",
      stringValue(row, "priority", "normal"), nullableStringValue(row, "due_at"), numberValue(row, "sort_order")
    ], restoreGate);

  appendInsertStatements(env, statements, "agent_profiles",
    ["id", "owner_id", "display_name", "role", "description", "agent_type", "status", "provider_key", "model_key", "capabilities_json", "operating_mode"],
    rowsFor(datasets, "agent_profiles"),
    (row) => [
      remapRequired(agents, row.id, "agent_profiles.id"), ownerId,
      stringValue(row, "display_name"), stringValue(row, "role"), stringValue(row, "description"),
      stringValue(row, "agent_type", "ai"), "draft", nullableStringValue(row, "provider_key"),
      nullableStringValue(row, "model_key"), stringValue(row, "capabilities_json", "[]"), "manual_only"
    ], restoreGate);

  appendInsertStatements(env, statements, "knowledge_documents",
    ["id", "owner_id", "title", "description", "content", "source_type", "source_url", "status", "tags_json", "current_version"],
    rowsFor(datasets, "knowledge_documents"),
    (row) => [
      remapRequired(knowledge, row.id, "knowledge_documents.id"), ownerId,
      stringValue(row, "title"), stringValue(row, "description"), stringValue(row, "content"),
      stringValue(row, "source_type", "note"), nullableStringValue(row, "source_url"),
      "draft", stringValue(row, "tags_json", "[]"), 1
    ], restoreGate);

  appendInsertStatements(env, statements, "task_templates",
    ["id", "owner_id", "title", "description", "priority", "due_offset_days", "created_from_task_id"],
    rowsFor(datasets, "task_templates"),
    (row) => [
      remapRequired(templates, row.id, "task_templates.id"), ownerId,
      stringValue(row, "title"), stringValue(row, "description"), stringValue(row, "priority", "normal"),
      typeof row.due_offset_days === "number" ? row.due_offset_days : null, null
    ], restoreGate);

  appendInsertStatements(env, statements, "admin_account_profiles",
    ["owner_id", "organization_display_name", "contact_label", "timezone"],
    rowsFor(datasets, "admin_account_profiles"),
    (row) => [ownerId, stringValue(row, "organization_display_name"), stringValue(row, "contact_label"), stringValue(row, "timezone")],
    restoreGate, true);
  appendInsertStatements(env, statements, "admin_preferences",
    ["owner_id", "theme", "density", "date_format", "default_landing_view"],
    rowsFor(datasets, "admin_preferences"),
    (row) => [ownerId, stringValue(row, "theme"), stringValue(row, "density"), stringValue(row, "date_format"), stringValue(row, "default_landing_view")],
    restoreGate, true);
  appendInsertStatements(env, statements, "admin_notification_preferences",
    ["owner_id", "in_app_tasks", "in_app_approvals", "in_app_security", "in_app_automation"],
    rowsFor(datasets, "admin_notification_preferences"),
    (row) => [
      ownerId, numberValue(row, "in_app_tasks"), numberValue(row, "in_app_approvals"),
      numberValue(row, "in_app_security"), numberValue(row, "in_app_automation")
    ],
    restoreGate, true);
  statements.push(env.DB.prepare(
    "INSERT OR IGNORE INTO admin_memberships (owner_id, subject_id, role, status, created_by) SELECT ?, ?, 'owner', 'active', ? WHERE EXISTS (SELECT 1 FROM backup_restore_receipts WHERE owner_id = ? AND idempotency_key = ? AND source_sha256 = ?)"
  ).bind(ownerId, actorId, actorId, ownerId, idempotencyKey, sourceSha256));

  statements.push(env.DB.prepare(
    "INSERT INTO admin_audit_events (id, owner_id, actor_id, event_type, target_type, target_id, details_json) SELECT ?, ?, ?, 'backup.v2.restored', 'backup', ?, ? WHERE EXISTS (SELECT 1 FROM backup_restore_receipts WHERE owner_id = ? AND idempotency_key = ? AND source_sha256 = ?)"
  ).bind(crypto.randomUUID(), ownerId, actorId, sourceSha256, JSON.stringify({
    idempotency_key: idempotencyKey,
    total_records: result.total_records,
    restored: result.restored,
    new_ids_generated: result.new_ids_generated
  }), ownerId, idempotencyKey, sourceSha256));

  return statements;
}

async function findReceipt(env: Env, ownerId: string, idempotencyKey: string): Promise<{ source_sha256: string; result_json: string } | null> {
  return await env.DB.prepare(
    "SELECT source_sha256, result_json FROM backup_restore_receipts WHERE owner_id = ? AND idempotency_key = ?"
  ).bind(ownerId, idempotencyKey).first<{ source_sha256: string; result_json: string }>();
}

function replayResult(receipt: { source_sha256: string; result_json: string }, sourceSha256: string): BackupV2RestoreResult {
  if (receipt.source_sha256 !== sourceSha256) throw new Error("backup_idempotency_conflict");
  let parsed: unknown;
  try { parsed = JSON.parse(receipt.result_json); } catch { throw new Error("backup_receipt_invalid"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("backup_receipt_invalid");
  return { ...(parsed as BackupV2RestoreResult), replayed: true };
}

/**
 * Atomic additive restore engine. The API exposes it only behind the default-off
 * BACKUP_V2_RESTORE_ENABLED gate. Every invocation requires a one-use owner
 * approval bound to the exact backup fingerprint and authenticated owner actor.
 */
export async function restoreBackupV2(
  env: Env,
  ownerId: string,
  actorId: string,
  idempotencyKey: string,
  approvalId: string,
  backup: unknown
): Promise<BackupV2RestoreResult> {
  if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) throw new Error("backup_idempotency_key_invalid");
  if (!approvalId || approvalId.length > 128) throw new Error("backup_restore_approval_required");
  if (!ownerId || ownerId.length > 255 || !actorId || actorId.length > 255) throw new Error("backup_restore_identity_invalid");
  const validation = await validateBackupV2Envelope(backup);
  if (!validation.valid) throw new Error("backup_validation_failed:" + validation.errors.join(","));
  if (validation.recordCount > BACKUP_V2_MAX_RESTORE_RECORDS) throw new Error("backup_restore_record_limit_exceeded");

  const envelope = backup as {
    schema_version: number;
    compatibility: { minimum_schema_version: number; maximum_schema_version: number };
    datasets: Record<string, Row[]>;
  };
  if (envelope.schema_version !== 23 ||
      envelope.compatibility.minimum_schema_version > 23 ||
      envelope.compatibility.maximum_schema_version < 23) throw new Error("backup_restore_schema_incompatible");

  const sourceSha256 = await fingerprintBackupV2Envelope(backup);
  const existing = await findReceipt(env, ownerId, idempotencyKey);
  if (existing) return replayResult(existing, sourceSha256);

  const approvalInput = {
    ownerId,
    actorId,
    approvalId,
    action: "backup.restore",
    targetType: "backup",
    targetId: sourceSha256,
    riskLevel: "production" as const,
    environment: "production" as const
  };
  const approval = await getUsableActionApproval(env, approvalInput);
  if (!approval) throw new Error("backup_restore_approval_required");
  const approvalNowIso = new Date().toISOString();

  const datasets = envelope.datasets;
  const idMaps = makeIdMaps(datasets);
  const restored = Object.fromEntries(
    ["projects", "shortcuts", "tasks", "agent_profiles", "knowledge_documents", "task_templates"]
      .map((name) => [name, rowsFor(datasets, name).length])
  );
  const result: BackupV2RestoreResult = {
    source_sha256: sourceSha256,
    idempotency_key: idempotencyKey,
    total_records: validation.recordCount,
    restored,
    owner_settings_considered: {
      admin_account_profiles: rowsFor(datasets, "admin_account_profiles").length,
      admin_preferences: rowsFor(datasets, "admin_preferences").length,
      admin_notification_preferences: rowsFor(datasets, "admin_notification_preferences").length
    },
    new_ids_generated: Object.values(idMaps).reduce((total, map) => total + map.size, 0),
    replayed: false
  };

  const statements = buildRestoreStatements(env, ownerId, actorId, idempotencyKey, sourceSha256, datasets, idMaps, result, {
    id: approvalId, approverId: approval.approverId, nowIso: approvalNowIso
  });
  if (statements.length > 100) throw new Error("backup_restore_statement_limit_exceeded");

  try {
    await env.DB.batch(statements);
  } catch (error) {
    // Concurrent requests with the same key serialize on the unique receipt.
    // The losing batch is atomic and leaves no duplicate records behind.
    const racedReceipt = await findReceipt(env, ownerId, idempotencyKey);
    if (racedReceipt) return replayResult(racedReceipt, sourceSha256);
    throw error;
  }

  // Keep post-commit verification outside the batch-error handler: a missing
  // receipt is an approval-consumption failure, not a batch race requiring
  // another read.
  const committedReceipt = await findReceipt(env, ownerId, idempotencyKey);
  if (!committedReceipt) throw new Error("backup_restore_approval_consumed");
  if (committedReceipt.source_sha256 !== sourceSha256) throw new Error("backup_idempotency_conflict");
  return result;
}
