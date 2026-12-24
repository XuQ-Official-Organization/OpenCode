/**
 * Pure, side-effect-free validation for the XûQ Central Command Center v2
 * backup envelope. This module deliberately has no Env/DB/provider dependency.
 *
 * It validates envelope integrity, per-table columns, safe states, and portable
 * relationships. Restore execution is implemented separately and remains gated.
 */
export const BACKUP_V2_FORMAT = "xuq-central-command-center-backup";
export const BACKUP_V2_VERSION = 2;
export const BACKUP_V2_MAX_BYTES = 5 * 1024 * 1024;
export const BACKUP_V2_MAX_DATASETS = 40;
export const BACKUP_V2_MAX_RECORDS = 20_000;
export const BACKUP_V2_MAX_RESTORE_RECORDS = 900;
export const BACKUP_V2_RESTORE_INSERT_CHUNK_SIZE = 60;
export const BACKUP_V2_MAX_DEPTH = 16;
export const BACKUP_V2_MAX_STRING_LENGTH = 100_000;

const ENVELOPE_KEYS = new Set(["format", "version", "created_at", "source_app", "schema_version", "manifest", "datasets", "excluded", "compatibility"]);
const MANIFEST_ENTRY_KEYS = new Set(["record_count", "byte_count", "sha256"]);
const COMPATIBILITY_KEYS = new Set(["minimum_schema_version", "maximum_schema_version"]);

const PORTABLE_DATASETS = new Set([
  // Conservative data-only allowlist. Provider connections, executable
  // definitions, collaboration identities, approvals, histories and policies
  // remain excluded until they have separately reviewed restore contracts.
  "projects", "shortcuts", "tasks", "agent_profiles",
  "knowledge_documents", "task_templates",
  "admin_account_profiles", "admin_preferences", "admin_notification_preferences"
]);

const DATASET_FIELDS: Record<string, Set<string>> = {
  projects: new Set(["id", "name", "description", "notes", "icon", "color", "sort_order", "kind", "parent_id", "status"]),
  shortcuts: new Set(["id", "project_id", "title", "url", "category", "description", "favorite", "sort_order", "environment", "provider"]),
  tasks: new Set(["id", "workspace_id", "title", "description", "priority", "due_at", "sort_order", "status"]),
  agent_profiles: new Set(["id", "display_name", "role", "description", "agent_type", "status", "provider_key", "model_key", "capabilities_json", "operating_mode"]),
  knowledge_documents: new Set(["id", "title", "description", "content", "source_type", "source_url", "status", "tags_json", "current_version"]),
  task_templates: new Set(["id", "title", "description", "priority", "due_offset_days"]),
  admin_account_profiles: new Set(["organization_display_name", "contact_label", "timezone"]),
  admin_preferences: new Set(["theme", "density", "date_format", "default_landing_view"]),
  admin_notification_preferences: new Set(["in_app_tasks", "in_app_approvals", "in_app_security", "in_app_automation"])
};

const DATASET_ENUMS: Record<string, Record<string, Set<string>>> = {
  projects: { kind: new Set(["business", "project", "system"]), status: new Set(["active", "paused", "archived"]) },
  shortcuts: { environment: new Set(["production", "staging", "development", "administration", "documentation", "other"]) },
  tasks: { priority: new Set(["low", "normal", "high", "urgent"]), status: new Set(["inbox"]) },
  agent_profiles: { agent_type: new Set(["ai", "human", "system"]), status: new Set(["draft"]), operating_mode: new Set(["manual_only"]) },
  knowledge_documents: { source_type: new Set(["note", "link"]), status: new Set(["draft"]) },
  task_templates: { priority: new Set(["low", "normal", "high", "urgent"]) },
  admin_preferences: {
    theme: new Set(["system", "dark", "light"]),
    density: new Set(["comfortable", "compact"]),
    date_format: new Set(["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"]),
    default_landing_view: new Set(["all", "favorites", "recent"])
  }
};

const DATASET_REQUIRED: Record<string, Set<string>> = {
  projects: new Set(["id", "name"]),
  shortcuts: new Set(["id", "project_id", "title", "url"]),
  tasks: new Set(["id", "title", "status"]),
  agent_profiles: new Set(["id", "display_name", "role", "status", "operating_mode"]),
  knowledge_documents: new Set(["id", "title", "content", "status", "current_version"]),
  task_templates: new Set(["id", "title", "priority"]),
  admin_account_profiles: new Set(["organization_display_name", "contact_label", "timezone"]),
  admin_preferences: new Set(["theme", "density", "date_format", "default_landing_view"]),
  admin_notification_preferences: new Set(["in_app_tasks", "in_app_approvals", "in_app_security", "in_app_automation"])
};

const DATASET_STRING_LIMITS: Record<string, Record<string, number>> = {
  projects: { id: 128, name: 80, description: 4000, notes: 10000, icon: 32, color: 16, parent_id: 128 },
  shortcuts: { id: 128, project_id: 128, title: 80, url: 2048, category: 80, description: 2000, provider: 80 },
  tasks: { id: 128, workspace_id: 128, title: 120, description: 4000, due_at: 40 },
  agent_profiles: { id: 128, display_name: 100, role: 80, description: 2000, provider_key: 80, model_key: 120, capabilities_json: 4096 },
  knowledge_documents: { id: 128, title: 160, description: 2000, content: 50000, source_url: 2048, tags_json: 4096 },
  task_templates: { id: 128, title: 120, description: 4000 },
  admin_account_profiles: { organization_display_name: 120, contact_label: 120, timezone: 80 }
};

function validateDatasetRecord(dataset: string, row: Record<string, unknown>): string | null {
  const fields = DATASET_FIELDS[dataset];
  const required = DATASET_REQUIRED[dataset];
  if (Object.keys(row).some((key) => FORBIDDEN_KEY.test(key) || key.toLowerCase() === "owner_id")) return "backup_forbidden_field";
  if (!fields || !required || Object.keys(row).some((key) => !fields.has(key)) ||
      [...required].some((key) => !(key in row))) return "backup_record_fields_invalid";

  for (const [key, value] of Object.entries(row)) {
    const limit = DATASET_STRING_LIMITS[dataset]?.[key];
    if (limit !== undefined && value !== null && (typeof value !== "string" || value.length > limit)) return "backup_record_value_invalid";
    if (typeof value === "string" && FORBIDDEN_VALUE.test(value)) return "backup_forbidden_value";
    const allowed = DATASET_ENUMS[dataset]?.[key];
    if (allowed && (typeof value !== "string" || !allowed.has(value))) return "backup_record_state_unsafe";
    if (["sort_order", "favorite", "current_version", "due_offset_days", "in_app_tasks", "in_app_approvals", "in_app_security", "in_app_automation"].includes(key)) {
      if (value === null && key === "due_offset_days") continue;
      if (typeof value !== "number" || !Number.isSafeInteger(value)) return "backup_record_value_invalid";
    }
    if (["id", "project_id", "workspace_id", "parent_id"].includes(key) && value !== null &&
        (typeof value !== "string" || value.length < 1 || value.length > 128)) return "backup_record_value_invalid";
  }

  if (dataset === "shortcuts") {
    try {
      const url = new URL(String(row.url));
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return "backup_record_value_invalid";
    } catch { return "backup_record_value_invalid"; }
    if (typeof row.favorite === "number" && ![0, 1].includes(row.favorite)) return "backup_record_value_invalid";
  }
  if (dataset === "tasks" && row.status !== "inbox") return "backup_record_state_unsafe";
  if (dataset === "agent_profiles" && (row.status !== "draft" || row.operating_mode !== "manual_only")) return "backup_record_state_unsafe";
  if (dataset === "agent_profiles") {
    if (row.provider_key !== undefined && row.provider_key !== null &&
        (typeof row.provider_key !== "string" || !/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(row.provider_key))) return "backup_record_value_invalid";
    if (row.model_key !== undefined && row.model_key !== null &&
        (typeof row.model_key !== "string" || !/^[a-z0-9][a-z0-9._:/-]{0,99}$/i.test(row.model_key))) return "backup_record_value_invalid";
  }
  if (dataset === "knowledge_documents" && (row.status !== "draft" || row.current_version !== 1)) return "backup_record_state_unsafe";
  if (dataset === "task_templates" && row.due_offset_days !== undefined &&
      row.due_offset_days !== null && (Number(row.due_offset_days) < 0 || Number(row.due_offset_days) > 365)) return "backup_record_value_invalid";
  if (dataset === "admin_notification_preferences" &&
      Object.values(row).some((value) => typeof value !== "number" || ![0, 1].includes(value))) return "backup_record_value_invalid";
  if (dataset === "admin_account_profiles") {
    try { new Intl.DateTimeFormat("en", { timeZone: String(row.timezone) }); }
    catch { return "backup_record_value_invalid"; }
  }
  for (const key of ["capabilities_json", "tags_json"]) {
    if (row[key] !== undefined) {
      if (typeof row[key] !== "string") return "backup_record_value_invalid";
      try {
        const parsed: unknown = JSON.parse(row[key] as string);
        const maxItems = key === "capabilities_json" ? 20 : 20;
        const maxItemLength = key === "capabilities_json" ? 120 : 40;
        if (!Array.isArray(parsed) || parsed.length > maxItems ||
            parsed.some((item) => typeof item !== "string" || item.length > maxItemLength || FORBIDDEN_VALUE.test(item))) {
          return "backup_record_value_invalid";
        }
      } catch { return "backup_record_value_invalid"; }
    }
  }
  if (dataset === "knowledge_documents" && row.source_url !== undefined && row.source_url !== null) {
    try {
      const url = new URL(String(row.source_url));
      if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return "backup_record_value_invalid";
    } catch { return "backup_record_value_invalid"; }
  }
  if (dataset === "knowledge_documents" && row.source_type === "link" &&
      (typeof row.source_url !== "string" || row.source_url.length === 0)) return "backup_record_value_invalid";
  return null;
}

function validateDatasetRelationships(datasets: Record<string, Record<string, unknown>[]>): string[] {
  const errors: string[] = [];
  const projects = datasets.projects ?? [];
  const projectIds = new Set<string>();
  for (const row of projects) {
    const id = String(row.id);
    if (projectIds.has(id)) errors.push("backup_duplicate_id:projects");
    projectIds.add(id);
  }

  const parentMap = new Map<string, string>();
  for (const row of projects) {
    if (typeof row.parent_id !== "string" || row.parent_id.length === 0) continue;
    if (!projectIds.has(row.parent_id)) errors.push("backup_reference_missing:projects.parent_id");
    else if (row.parent_id === row.id) errors.push("backup_hierarchy_cycle:projects");
    else parentMap.set(String(row.id), row.parent_id);
  }
  for (const start of parentMap.keys()) {
    const seen = new Set<string>();
    let current: string | undefined = start;
    while (current && parentMap.has(current)) {
      if (seen.has(current)) {
        errors.push("backup_hierarchy_cycle:projects");
        break;
      }
      seen.add(current);
      current = parentMap.get(current);
    }
  }

  const shortcutIds = new Set<string>();
  for (const row of datasets.shortcuts ?? []) {
    const id = String(row.id);
    if (shortcutIds.has(id)) errors.push("backup_duplicate_id:shortcuts");
    shortcutIds.add(id);
    if (!projectIds.has(String(row.project_id))) errors.push("backup_reference_missing:shortcuts.project_id");
  }

  const taskIds = new Set<string>();
  for (const row of datasets.tasks ?? []) {
    const id = String(row.id);
    if (taskIds.has(id)) errors.push("backup_duplicate_id:tasks");
    taskIds.add(id);
    if (row.workspace_id !== null && row.workspace_id !== undefined &&
        !projectIds.has(String(row.workspace_id))) errors.push("backup_reference_missing:tasks.workspace_id");
  }

  for (const dataset of ["agent_profiles", "knowledge_documents", "task_templates", "admin_account_profiles", "admin_preferences", "admin_notification_preferences"]) {
    const ids = new Set<string>();
    for (const row of datasets[dataset] ?? []) {
      const key = typeof row.id === "string" ? row.id : JSON.stringify(row);
      if (ids.has(key)) errors.push("backup_duplicate_id:" + dataset);
      ids.add(key);
    }
  }
  return [...new Set(errors)];
}

const FORBIDDEN_KEY = /(?:secret|token|password|passwd|ciphertext|private[_-]?key|credential|session|cookie|authorization|access[_-]?key|refresh[_-]?token|api[_-]?key)/i;
const FORBIDDEN_VALUE = /(?:-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b|\bxox[baprs]-[A-Za-z0-9-]{10,}\b|\bAKIA[0-9A-Z]{16}\b|\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b|\bBearer\s+[A-Za-z0-9._~+/-]{16,}|\b(?:api[_-]?key|access[_-]?token|client[_-]?secret)\s*[:=]\s*[^\s,;]{8,})/i;

export interface BackupV2ManifestEntry {
  record_count: number;
  byte_count: number;
  sha256: string;
}

export interface BackupV2Envelope {
  format: typeof BACKUP_V2_FORMAT;
  version: typeof BACKUP_V2_VERSION;
  created_at: string;
  source_app: "XûQ Central Command Center";
  schema_version: number;
  manifest: Record<string, BackupV2ManifestEntry>;
  datasets: Record<string, Record<string, unknown>[]>;
  excluded: Array<{ category: string; reason: string }>;
  compatibility: { minimum_schema_version: number; maximum_schema_version: number };
}

export interface BackupV2ValidationResult {
  valid: boolean;
  errors: string[];
  recordCount: number;
  datasetCount: number;
  canonicalByteCount: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function canonicalize(value: unknown, depth = 0): string {
  if (depth > BACKUP_V2_MAX_DEPTH) throw new Error("backup_nesting_too_deep");
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    if (typeof value === "string" && value.length > BACKUP_V2_MAX_STRING_LENGTH) {
      throw new Error("backup_string_too_long");
    }
    return JSON.stringify(value) ?? "null";
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("backup_number_invalid");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map((item) => canonicalize(item, depth + 1)).join(",") + "]";
  }
  if (!isRecord(value)) throw new Error("backup_value_invalid");
  const keys = Object.keys(value).sort();
  return "{" + keys.map((key) => {
    if (FORBIDDEN_KEY.test(key) || key.toLowerCase() === "owner_id") {
      throw new Error("backup_forbidden_field");
    }
    return JSON.stringify(key) + ":" + canonicalize(value[key], depth + 1);
  }).join(",") + "}";
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function fingerprintBackupV2Envelope(value: unknown): Promise<string> {
  return await sha256Hex(canonicalize(value));
}

export async function createBackupV2ManifestEntry(rows: Record<string, unknown>[]): Promise<BackupV2ManifestEntry> {
  const canonical = canonicalize(rows);
  return {
    record_count: rows.length,
    byte_count: new TextEncoder().encode(canonical).byteLength,
    sha256: await sha256Hex(canonical)
  };
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Validate format, allowlisted dataset names, structural limits and integrity
 * metadata. Callers must still perform table-specific validation separately.
 */
export async function validateBackupV2Envelope(value: unknown): Promise<BackupV2ValidationResult> {
  const errors: string[] = [];
  let recordCount = 0;
  let canonicalByteCount = 0;
  let datasetCount = 0;

  if (!isRecord(value)) {
    return { valid: false, errors: ["backup_envelope_invalid"], recordCount, datasetCount, canonicalByteCount };
  }

  if (Object.keys(value).some((key) => !ENVELOPE_KEYS.has(key)) || Object.keys(value).length !== ENVELOPE_KEYS.size) errors.push("backup_envelope_fields_invalid");
  if (value.format !== BACKUP_V2_FORMAT) errors.push("backup_format_unsupported");
  if (value.version !== BACKUP_V2_VERSION) errors.push("backup_version_unsupported");
  if (value.source_app !== "XûQ Central Command Center") errors.push("backup_source_invalid");
  if (typeof value.created_at !== "string" || !Number.isFinite(Date.parse(value.created_at))) errors.push("backup_created_at_invalid");
  if (!isNonNegativeSafeInteger(value.schema_version)) errors.push("backup_schema_version_invalid");

  const compatibility = value.compatibility;
  if (!isRecord(compatibility) || Object.keys(compatibility).some((key) => !COMPATIBILITY_KEYS.has(key)) || Object.keys(compatibility).length !== COMPATIBILITY_KEYS.size ||
      !isNonNegativeSafeInteger(compatibility.minimum_schema_version) ||
      !isNonNegativeSafeInteger(compatibility.maximum_schema_version) ||
      (compatibility.minimum_schema_version as number) > (compatibility.maximum_schema_version as number)) {
    errors.push("backup_compatibility_invalid");
  } else if (isNonNegativeSafeInteger(value.schema_version) &&
      ((value.schema_version as number) < (compatibility.minimum_schema_version as number) ||
       (value.schema_version as number) > (compatibility.maximum_schema_version as number))) {
    errors.push("backup_schema_outside_compatibility");
  }

  if (!isRecord(value.datasets) || !isRecord(value.manifest)) {
    errors.push("backup_datasets_or_manifest_invalid");
    return { valid: false, errors, recordCount, datasetCount, canonicalByteCount };
  }

  const datasetNames = Object.keys(value.datasets);
  datasetCount = datasetNames.length;
  if (datasetCount === 0 || datasetCount > BACKUP_V2_MAX_DATASETS) errors.push("backup_dataset_limit_exceeded");
  if (Object.keys(value.manifest).length !== datasetCount) errors.push("backup_manifest_dataset_mismatch");

  // Enforce aggregate record limits before canonicalization or digest work.
  // This keeps an oversized parsed object from triggering unbounded CPU work.
  for (const name of datasetNames) {
    const rows = value.datasets[name];
    if (Array.isArray(rows)) recordCount += rows.length;
  }
  if (recordCount > BACKUP_V2_MAX_RECORDS) {
    errors.push("backup_record_limit_exceeded");
    return { valid: false, errors, recordCount, datasetCount, canonicalByteCount };
  }
  recordCount = 0;

  for (const name of datasetNames) {
    if (!PORTABLE_DATASETS.has(name)) {
      errors.push("backup_dataset_not_allowlisted:" + name);
      continue;
    }
    const rows = value.datasets[name];
    const manifest = value.manifest[name];
    if (!Array.isArray(rows) || !isRecord(manifest)) {
      errors.push("backup_dataset_shape_invalid:" + name);
      continue;
    }
    recordCount += rows.length;
    if (Object.keys(manifest).some((key) => !MANIFEST_ENTRY_KEYS.has(key)) || Object.keys(manifest).length !== MANIFEST_ENTRY_KEYS.size ||
        !isNonNegativeSafeInteger(manifest.record_count) ||
        !isNonNegativeSafeInteger(manifest.byte_count) ||
        typeof manifest.sha256 !== "string" ||
        !/^[a-f0-9]{64}$/.test(manifest.sha256)) {
      errors.push("backup_manifest_entry_invalid:" + name);
      continue;
    }
    if (manifest.record_count !== rows.length) errors.push("backup_record_count_mismatch:" + name);
    try {
      for (const row of rows) {
        if (!isRecord(row)) throw new Error("backup_record_invalid");
        const recordError = validateDatasetRecord(name, row);
        if (recordError) throw new Error(recordError);
      }
      const canonical = canonicalize(rows);
      const byteCount = new TextEncoder().encode(canonical).byteLength;
      canonicalByteCount += byteCount;
      if (manifest.byte_count !== byteCount) errors.push("backup_byte_count_mismatch:" + name);
      if (await sha256Hex(canonical) !== manifest.sha256) errors.push("backup_checksum_mismatch:" + name);
    } catch (error) {
      const code = error instanceof Error ? error.message : "backup_dataset_invalid";
      errors.push(code + ":" + name);
    }
  }

  if (recordCount > BACKUP_V2_MAX_RECORDS) errors.push("backup_record_limit_exceeded");
  for (const relationshipError of validateDatasetRelationships(
    Object.fromEntries(Object.entries(value.datasets).filter((entry): entry is [string, Record<string, unknown>[]] => Array.isArray(entry[1])))
  )) errors.push(relationshipError);
  if (!Array.isArray(value.excluded) || value.excluded.some((entry) =>
    !isRecord(entry) || Object.keys(entry).some((key) => key !== "category" && key !== "reason") || Object.keys(entry).length !== 2 ||
    typeof entry.category !== "string" || typeof entry.reason !== "string" ||
    entry.category.length > 120 || entry.reason.length > 500
  )) {
    errors.push("backup_excluded_metadata_invalid");
  }

  try {
    canonicalByteCount = new TextEncoder().encode(canonicalize(value)).byteLength;
    if (canonicalByteCount > BACKUP_V2_MAX_BYTES) errors.push("backup_size_limit_exceeded");
  } catch (error) {
    const code = error instanceof Error ? error.message : "backup_envelope_invalid";
    errors.push(code);
  }

  return {
    valid: errors.length === 0,
    errors,
    recordCount,
    datasetCount,
    canonicalByteCount
  };
}

export interface BackupV2RestorePreview {
  valid: boolean;
  source_sha256: string | null;
  preview_only: true;
  restore_ready: false;
  execution_enabled: false;
  target_schema_version: number;
  source_schema_version: number | null;
  total_records: number;
  restore_capacity: {
    max_records: number;
    within_limit: boolean;
    estimated_batch_statements: number;
  };
  dataset_counts: Record<string, number>;
  new_ids_required: Record<string, number>;
  owner_bound_records: Record<string, number>;
  relationships: {
    project_parent_links: number;
    shortcut_project_links: number;
    task_workspace_links: number;
  };
  excluded: Array<{ category: string; reason: string }>;
  transformations: string[];
  errors: string[];
}

/**
 * Produces a read-only restore assessment. It never allocates IDs, queries D1,
 * writes data, activates providers, or executes imported automation/MCP tools.
 */
export async function createBackupV2RestorePreview(
  value: unknown,
  targetSchemaVersion = 23
): Promise<BackupV2RestorePreview> {
  const validation = await validateBackupV2Envelope(value);
  const empty: BackupV2RestorePreview = {
    valid: false,
    source_sha256: null,
    preview_only: true,
    restore_ready: false,
    execution_enabled: false,
    target_schema_version: targetSchemaVersion,
    source_schema_version: null,
    total_records: validation.recordCount,
    restore_capacity: { max_records: BACKUP_V2_MAX_RESTORE_RECORDS, within_limit: false, estimated_batch_statements: 0 },
    dataset_counts: {},
    new_ids_required: {},
    owner_bound_records: {},
    relationships: { project_parent_links: 0, shortcut_project_links: 0, task_workspace_links: 0 },
    excluded: [],
    transformations: [],
    errors: [...validation.errors]
  };
  if (!validation.valid || !isRecord(value) || !isRecord(value.datasets)) return empty;

  const compatibility = value.compatibility;
  if (!isRecord(compatibility) ||
      !isNonNegativeSafeInteger(compatibility.minimum_schema_version) ||
      !isNonNegativeSafeInteger(compatibility.maximum_schema_version) ||
      targetSchemaVersion < compatibility.minimum_schema_version ||
      targetSchemaVersion > compatibility.maximum_schema_version) {
    return { ...empty, errors: ["backup_target_schema_incompatible"] };
  }

  const datasets = value.datasets as Record<string, Record<string, unknown>[]>;
  const datasetCounts: Record<string, number> = {};
  for (const [name, rows] of Object.entries(datasets)) datasetCounts[name] = rows.length;
  const estimatedBatchStatements = 2 + Object.values(datasetCounts)
    .reduce((total, count) => total + Math.ceil(count / BACKUP_V2_RESTORE_INSERT_CHUNK_SIZE), 0);

  const idDatasets = ["projects", "shortcuts", "tasks", "agent_profiles", "knowledge_documents", "task_templates"];
  const newIdsRequired: Record<string, number> = {};
  for (const name of idDatasets) newIdsRequired[name] = (datasets[name] ?? []).length;

  const ownerBoundRecords = {
    admin_account_profiles: (datasets.admin_account_profiles ?? []).length,
    admin_preferences: (datasets.admin_preferences ?? []).length,
    admin_notification_preferences: (datasets.admin_notification_preferences ?? []).length
  };

  const preview: BackupV2RestorePreview = {
    ...empty,
    valid: true,
    source_sha256: await fingerprintBackupV2Envelope(value),
    source_schema_version: value.schema_version as number,
    total_records: validation.recordCount,
    restore_capacity: {
      max_records: BACKUP_V2_MAX_RESTORE_RECORDS,
      within_limit: validation.recordCount <= BACKUP_V2_MAX_RESTORE_RECORDS,
      estimated_batch_statements: estimatedBatchStatements
    },
    dataset_counts: datasetCounts,
    new_ids_required: newIdsRequired,
    owner_bound_records: ownerBoundRecords,
    relationships: {
      project_parent_links: (datasets.projects ?? []).filter((row) => typeof row.parent_id === "string" && row.parent_id.length > 0).length,
      shortcut_project_links: (datasets.shortcuts ?? []).length,
      task_workspace_links: (datasets.tasks ?? []).filter((row) => typeof row.workspace_id === "string" && row.workspace_id.length > 0).length
    },
    excluded: Array.isArray(value.excluded) ? value.excluded as Array<{ category: string; reason: string }> : [],
    transformations: [
      "Generate fresh destination IDs for every imported record with an ID.",
      "Bind owner-scoped rows to the authenticated destination owner; never trust owner identifiers from the backup.",
      "Remap project parent, shortcut project, and task workspace relationships through the generated ID map.",
      "Keep tasks in inbox, agents in draft/manual-only, and knowledge documents in draft/version 1.",
      "Keep credentials, provider connections, approvals, memberships, audit history, automation execution, and external MCP execution excluded."
    ],
    errors: []
  };
  return preview;
}
