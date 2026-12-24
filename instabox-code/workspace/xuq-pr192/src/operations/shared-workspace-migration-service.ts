import type { Env } from "../types";

const WORKSPACE_ID = "xuq-central-command-center";
const LEGACY_PARTITIONS = [
  { id: "7752c0c5-b541-5312-8390-12f1fbeec116", label: "legacy-project-partition-2026-12-02" },
  { id: "cefa0d78-f9f8-55a4-a036-a011064e4502", label: "primary-workspace-partition-2026-12-06" }
] as const;

const EXPECTED_PARTITION_A: Record<string, number> = {};
const EXPECTED_PARTITION_B: Record<string, number> = {
  admin_account_profiles: 1,
  admin_memberships: 1,
  admin_notification_preferences: 1,
  admin_preferences: 1,
  ai_provider_policy: 1,
  central_agent_profiles: 1,
  mcp_policy: 1
};
const EXPECTED_CANONICAL_BASELINE: Record<string, number> = {
  admin_account_profiles: 1,
  admin_memberships: 1,
  admin_notification_preferences: 1,
  admin_preferences: 1,
  ai_provider_policy: 1,
  central_agent_profiles: 1,
  mcp_policy: 1
};

const OWNER_SCOPED_TABLES = [
  "action_approval_events","action_approvals","admin_account_profiles","admin_audit_events","admin_memberships",
  "admin_notification_preferences","admin_preferences","agent_assignments","agent_events","agent_permission_grants","agent_profiles","agent_recovery_cases","agent_trust_assessments","agent_versions",
  "ai_model_profiles","ai_office_events","ai_office_handoffs","ai_office_memberships","ai_office_resources",
  "ai_offices","ai_provider_connections","ai_provider_credentials","ai_provider_events","ai_provider_policy",
  "ai_routing_profiles","analytics_snapshots","audit_events","automation_events",
  "automation_run_steps","automation_runs","automation_triggers","automation_versions","automation_workflows",
  "backup_restore_receipts","central_agent_events","central_agent_intakes","central_agent_profiles",
  "conversation_events","conversation_participants","conversations","github_installation_states",
  "knowledge_documents","knowledge_events","knowledge_search_index_documents","knowledge_search_tokens",
  "knowledge_versions","mcp_events","mcp_policy","mcp_server_credentials","mcp_servers","mcp_tools","messages",
  "monitoring_incident_events","monitoring_incidents","orchestration_events","orchestration_plan_steps",
  "orchestration_plans","project_dependencies","projects","provider_connections","provider_credentials","provider_sync_state",
  "resource_inventory","task_comments","task_dependencies","task_events","task_run_events","task_runs",
  "task_templates","tasks"
] as const;

interface TableCounts {
  table: string;
  legacyRows: number;
  partitionARows: number;
  partitionBRows: number;
  canonicalRows: number;
  unexpectedRows: number;
}

interface ProjectRow {
  id: string;
  name: string;
  kind: string;
  parent_id: string | null;
  status: string;
  sort_order: number;
  owner_id: string;
}

export interface SharedWorkspaceMigrationPreview {
  status: "ready" | "complete" | "blocked" | "schema_pending";
  workspaceId: string;
  fingerprint: string | null;
  safeToApply: boolean;
  projectCount: number;
  historicalProjectBaselineCount: number;
  historicalProjectBaselineValid: boolean;
  projectDeletionAuditCount: number;
  duplicateNameGroups: Array<{ name: string; count: number }>;
  controlPlaneRows: number;
  legacyRows: number;
  canonicalRows: number;
  unexpectedRows: number;
  shortcutCount: number;
  resourceInventoryRows: number;
  tableCounts: TableCounts[];
  projects: ProjectRow[];
  notes: string[];
}

const count = (value: unknown): number => Number(value ?? 0);

const fingerprint = async (value: unknown): Promise<string> => {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
};

const buildMigrationGuardStatements = (env: Env, before: SharedWorkspaceMigrationPreview, actorSubject: string) => {
  const globalGuard = env.DB.prepare(`
    WITH expected_projects AS (
      SELECT
        json_extract(value, '$.id') AS id,
        json_extract(value, '$.name') AS name,
        json_extract(value, '$.kind') AS kind,
        json_extract(value, '$.parent_id') AS parent_id,
        json_extract(value, '$.status') AS status,
        CAST(json_extract(value, '$.sort_order') AS INTEGER) AS sort_order,
        json_extract(value, '$.owner_id') AS owner_id
      FROM json_each(?)
    )
    INSERT INTO organization_legacy_owner_partitions
      (legacy_owner_id, organization_id, source_label, row_counts_json)
    SELECT ?, ?, CASE WHEN (
      (SELECT COUNT(*) FROM organization_legacy_owner_partitions WHERE organization_id = ?) = 0
      AND EXISTS (SELECT 1 FROM organizations WHERE id = ? AND status = 'active')
      AND EXISTS (SELECT 1 FROM organization_memberships WHERE organization_id = ? AND subject_id = ? AND role = 'owner' AND status = 'active')
      AND NOT EXISTS (
        SELECT id, name, kind, parent_id, status, sort_order, owner_id
        FROM projects WHERE owner_id IN ('${LEGACY_PARTITIONS[0].id}', '${LEGACY_PARTITIONS[1].id}')
        EXCEPT
        SELECT id, name, kind, parent_id, status, sort_order, owner_id FROM expected_projects
      )
      AND NOT EXISTS (
        SELECT id, name, kind, parent_id, status, sort_order, owner_id FROM expected_projects
        EXCEPT
        SELECT id, name, kind, parent_id, status, sort_order, owner_id
        FROM projects WHERE owner_id IN ('${LEGACY_PARTITIONS[0].id}', '${LEGACY_PARTITIONS[1].id}')
      )
      AND (SELECT COUNT(*) FROM shortcuts) = 0
      AND (SELECT COUNT(*) FROM resource_inventory) = 0
      AND NOT EXISTS (SELECT 1 FROM api_rate_limit_buckets WHERE owner_id IN ('${LEGACY_PARTITIONS[0].id}', '${LEGACY_PARTITIONS[1].id}'))
      AND NOT EXISTS (SELECT 1 FROM api_rate_limit_buckets WHERE owner_id <> '${WORKSPACE_ID}')
    ) THEN ? ELSE NULL END, ?
  `).bind(
    JSON.stringify(before.projects),
    LEGACY_PARTITIONS[0].id,
    WORKSPACE_ID,
    WORKSPACE_ID,
    WORKSPACE_ID,
    WORKSPACE_ID,
    actorSubject,
    LEGACY_PARTITIONS[0].label,
    JSON.stringify(Object.fromEntries(before.tableCounts.map((item) => [item.table, item.partitionARows])))
  );

  // Keep each guard statement below D1's expression-tree depth limit. If any
  // count differs, it attempts to reinsert the first marker and the primary-key
  // constraint aborts the entire D1 batch, rolling back all writes.
  const countGuards = [];
  for (let offset = 0; offset < before.tableCounts.length; offset += 10) {
    const chunk = before.tableCounts.slice(offset, offset + 10);
    const mismatches = chunk.map((item) => {
      const expected = (value: number): string =>
        Number.isSafeInteger(value) && value >= 0 ? String(value) : "NULL";
      return [
        `(SELECT COUNT(*) FROM ${item.table} WHERE owner_id = '${LEGACY_PARTITIONS[0].id}') <> ${expected(item.partitionARows)}`,
        `(SELECT COUNT(*) FROM ${item.table} WHERE owner_id = '${LEGACY_PARTITIONS[1].id}') <> ${expected(item.partitionBRows)}`,
        `(SELECT COUNT(*) FROM ${item.table} WHERE owner_id = '${WORKSPACE_ID}') <> ${expected(item.canonicalRows)}`,
        `(SELECT COUNT(*) FROM ${item.table} WHERE owner_id NOT IN ('${LEGACY_PARTITIONS[0].id}', '${LEGACY_PARTITIONS[1].id}', '${WORKSPACE_ID}')) <> ${expected(item.unexpectedRows)}`
      ].join(" OR ");
    }).join(" OR ");
    countGuards.push(env.DB.prepare(`
      INSERT INTO organization_legacy_owner_partitions
        (legacy_owner_id, organization_id, source_label, row_counts_json)
      SELECT legacy_owner_id, organization_id, source_label, row_counts_json
      FROM organization_legacy_owner_partitions
      WHERE legacy_owner_id = ? AND (${mismatches})
    `).bind(LEGACY_PARTITIONS[0].id));
  }
  return [globalGuard, ...countGuards];
};

export async function getSharedWorkspaceMigrationPreview(env: Env): Promise<SharedWorkspaceMigrationPreview> {
  try {
    const countStatements = OWNER_SCOPED_TABLES.map((table) => env.DB.prepare(
      `SELECT
        SUM(CASE WHEN owner_id IN (?, ?) THEN 1 ELSE 0 END) AS legacy_rows,
        SUM(CASE WHEN owner_id = ? THEN 1 ELSE 0 END) AS partition_a_rows,
        SUM(CASE WHEN owner_id = ? THEN 1 ELSE 0 END) AS partition_b_rows,
        SUM(CASE WHEN owner_id = ? THEN 1 ELSE 0 END) AS canonical_rows,
        SUM(CASE WHEN owner_id NOT IN (?, ?, ?) THEN 1 ELSE 0 END) AS unexpected_rows
       FROM ${table}`
    ).bind(
      LEGACY_PARTITIONS[0].id,
      LEGACY_PARTITIONS[1].id,
      LEGACY_PARTITIONS[0].id,
      LEGACY_PARTITIONS[1].id,
      WORKSPACE_ID,
      LEGACY_PARTITIONS[0].id,
      LEGACY_PARTITIONS[1].id,
      WORKSPACE_ID
    ));

    const statements = [
      ...countStatements,
      env.DB.prepare(
        "SELECT id, name, kind, parent_id, status, sort_order, owner_id FROM projects WHERE owner_id IN (?, ?, ?) ORDER BY owner_id, sort_order, name"
      ).bind(LEGACY_PARTITIONS[0].id, LEGACY_PARTITIONS[1].id, WORKSPACE_ID),
      env.DB.prepare(
        "SELECT name, COUNT(*) AS count FROM projects WHERE owner_id IN (?, ?, ?) GROUP BY name HAVING COUNT(*) > 1 ORDER BY name"
      ).bind(LEGACY_PARTITIONS[0].id, LEGACY_PARTITIONS[1].id, WORKSPACE_ID),
      env.DB.prepare("SELECT COUNT(*) AS count FROM shortcuts"),
      env.DB.prepare(
        "SELECT COUNT(*) AS count FROM organization_legacy_owner_partitions WHERE organization_id = ?"
      ).bind(WORKSPACE_ID),
      env.DB.prepare(
        "SELECT legacy_owner_id, row_counts_json, migrated_at FROM organization_legacy_owner_partitions WHERE organization_id = ? ORDER BY source_label"
      ).bind(WORKSPACE_ID),
      env.DB.prepare(
        "SELECT COUNT(DISTINCT audit.target_id) AS count FROM admin_audit_events audit WHERE audit.owner_id = ? AND audit.event_type = 'project.deleted' AND audit.target_type = 'project' AND audit.created_at >= (SELECT MAX(migrated_at) FROM organization_legacy_owner_partitions WHERE organization_id = ?) AND NOT EXISTS (SELECT 1 FROM projects current WHERE current.id = audit.target_id AND current.owner_id = audit.owner_id)"
      ).bind(WORKSPACE_ID, WORKSPACE_ID),
      env.DB.prepare("SELECT id, status FROM organizations WHERE id = ? LIMIT 1").bind(WORKSPACE_ID)
    ];

    const results = await env.DB.batch(statements);
    const tableCounts: TableCounts[] = OWNER_SCOPED_TABLES.map((table, index) => {
      const row = results[index]?.results?.[0] as Record<string, unknown> | undefined;
      return {
        table,
        legacyRows: count(row?.legacy_rows),
        partitionARows: count(row?.partition_a_rows),
        partitionBRows: count(row?.partition_b_rows),
        canonicalRows: count(row?.canonical_rows),
        unexpectedRows: count(row?.unexpected_rows)
      };
    });

    const projects = (results[OWNER_SCOPED_TABLES.length]?.results ?? []) as unknown as ProjectRow[];
    const duplicateNameGroups = (results[OWNER_SCOPED_TABLES.length + 1]?.results ?? []) as unknown as Array<{ name: string; count: number }>;
    const shortcutRow = results[OWNER_SCOPED_TABLES.length + 2]?.results?.[0] as { count?: unknown } | undefined;
    const markerRow = results[OWNER_SCOPED_TABLES.length + 3]?.results?.[0] as { count?: unknown } | undefined;
    const shortcutCount = count(shortcutRow?.count);
    const completedPartitions = count(markerRow?.count);
    const partitionMetadata = (results[OWNER_SCOPED_TABLES.length + 4]?.results ?? []) as Array<{ legacy_owner_id?: string; row_counts_json?: string; migrated_at?: string }>;
    const parsedProjectBaselines = partitionMetadata.map((marker) => {
      try {
        const rowCounts = JSON.parse(marker.row_counts_json ?? "{}") as Record<string, unknown>;
        const projects = rowCounts.projects;
        return Number.isSafeInteger(projects) && Number(projects) >= 0 ? Number(projects) : null;
      } catch {
        return null;
      }
    });
    const expectedPartitionIds = new Set(LEGACY_PARTITIONS.map((partition) => partition.id));
    const actualPartitionIds = new Set(partitionMetadata.map((marker) => marker.legacy_owner_id));
    const historicalProjectBaselineValid = partitionMetadata.length === LEGACY_PARTITIONS.length &&
      actualPartitionIds.size === LEGACY_PARTITIONS.length &&
      [...expectedPartitionIds].every((id) => actualPartitionIds.has(id)) &&
      parsedProjectBaselines.every((value) => value !== null);
    const historicalProjectBaselineCount = parsedProjectBaselines.reduce<number>(
      (total, value) => total + (value ?? 0), 0
    );
    const deletionAuditRow = results[OWNER_SCOPED_TABLES.length + 5]?.results?.[0] as { count?: unknown } | undefined;
    const projectDeletionAuditCount = count(deletionAuditRow?.count);
    const organization = results[OWNER_SCOPED_TABLES.length + 6]?.results?.[0] as { id?: string; status?: string } | undefined;

    const rateLimitOwnership = await env.DB.prepare(
      "SELECT SUM(CASE WHEN owner_id IN (?, ?) THEN 1 ELSE 0 END) AS legacy_rows, SUM(CASE WHEN owner_id <> ? THEN 1 ELSE 0 END) AS unexpected_rows FROM api_rate_limit_buckets"
    ).bind(LEGACY_PARTITIONS[0].id, LEGACY_PARTITIONS[1].id, WORKSPACE_ID)
      .first<{ legacy_rows: number; unexpected_rows: number }>();
    const rateLimitLegacyRows = count(rateLimitOwnership?.legacy_rows);
    const rateLimitUnexpectedRows = count(rateLimitOwnership?.unexpected_rows);

    const legacyRows = tableCounts.reduce((sum, item) => sum + item.legacyRows, 0);
    const canonicalRows = tableCounts.reduce((sum, item) => sum + item.canonicalRows, 0);
    const unexpectedRows = tableCounts.reduce((sum, item) => sum + item.unexpectedRows, 0);
    const projectTable = tableCounts.find((item) => item.table === "projects");
    const projectCount = (projectTable?.legacyRows ?? 0) + (projectTable?.canonicalRows ?? 0);
    const controlPlaneRows = Object.keys(EXPECTED_CANONICAL_BASELINE)
      .filter((table) => table !== "projects")
      .reduce((sum, table) => {
        const item = tableCounts.find((candidate) => candidate.table === table);
        return sum + (item?.legacyRows ?? 0) + (item?.canonicalRows ?? 0);
      }, 0);
    const resourceInventoryRows = tableCounts.find((item) => item.table === "resource_inventory")?.legacyRows ?? 0;
    const notes: string[] = [];

    if (!organization || organization.status !== "active") notes.push("The canonical organization workspace is not active.");
    if (completedPartitions === 2) notes.push("Both legacy owner partitions have already been consolidated.");
    if (completedPartitions !== 0 && completedPartitions !== 2) notes.push("A partial migration marker exists; automatic migration is blocked.");
    if (canonicalRows > 0 && completedPartitions === 0) notes.push("The canonical workspace already contains owner-scoped records; review is required before consolidation.");
    if (unexpectedRows > 0) notes.push("Additional owner partitions exist beyond the two audited sources.");
    if (completedPartitions !== 2 && (controlPlaneRows !== 7 || projects.length !== projectCount ||
        projects.some((project) => project.status !== "active"))) {
      notes.push("Production control-plane records or source project inventory failed integrity checks; refresh the migration review before proceeding.");
    }
    if (rateLimitLegacyRows > 0 || rateLimitUnexpectedRows > 0) {
      notes.push("API rate-limit buckets contain non-canonical owner rows and require a refreshed review.");
    }
    if (shortcutCount !== 0 || resourceInventoryRows !== 0) {
      notes.push("Shortcut or resource inventory rows are present and require a refreshed migration review.");
    }
    const unaccountedProjectDeletions = Math.max(0, historicalProjectBaselineCount - projectCount - projectDeletionAuditCount);
    if (completedPartitions === 2 && !historicalProjectBaselineValid) {
      notes.push("Historical project baseline metadata is incomplete or invalid; migration completion cannot be verified.");
    }
    if (completedPartitions === 2 && unaccountedProjectDeletions > 0) {
      notes.push(`The consolidated project inventory is below its recorded baseline by ${unaccountedProjectDeletions} project(s) without matching project-deletion audit evidence.`);
    }

    const canonicalBaselinePreserved = tableCounts.every((item) =>
      item.canonicalRows >= (EXPECTED_CANONICAL_BASELINE[item.table] ?? 0)
    );
    const migrationComplete = Boolean(
      completedPartitions === 2 &&
      historicalProjectBaselineValid &&
      legacyRows === 0 &&
      canonicalRows >= controlPlaneRows &&
      unexpectedRows === 0 &&
      canonicalBaselinePreserved &&
      controlPlaneRows === 7 &&
      projects.length === projectCount &&
      unaccountedProjectDeletions === 0
    );
    if (completedPartitions === 2 && !migrationComplete) {
      if (projects.length !== projectCount) {
        notes.push("Project inventory count does not match its owner-scoped project rows.");
      }
      if (controlPlaneRows !== 7) {
        notes.push(`The consolidated workspace must preserve 7 control-plane records; ${controlPlaneRows} are currently present.`);
      }
      if (legacyRows !== 0) notes.push(`${legacyRows} owner-scoped records remain in legacy partitions.`);
      if (unexpectedRows !== 0) notes.push(`${unexpectedRows} owner-scoped records belong to unexpected owner partitions.`);
      const mismatchedTables = tableCounts
        .filter((item) => item.canonicalRows < (EXPECTED_CANONICAL_BASELINE[item.table] ?? 0))
        .map((item) => `${item.table}: expected at least ${EXPECTED_CANONICAL_BASELINE[item.table]}, found ${item.canonicalRows}`);
      if (mismatchedTables.length) notes.push(`Canonical baseline table counts do not verify: ${mismatchedTables.join("; ")}.`);
      if (projects.some((project) => project.status !== "active")) {
        notes.push("One or more preserved project records are not active.");
      }
      notes.push("Application access remains locked until every preserved record and owner-partition check verifies.");
    }

    const safeToApply = Boolean(
      organization?.id === WORKSPACE_ID &&
      organization.status === "active" &&
      completedPartitions === 0 &&
      legacyRows === projectCount + controlPlaneRows &&
      canonicalRows === 0 &&
      unexpectedRows === 0 &&
      projects.length === projectCount &&
      tableCounts.every((item) => item.table === "projects" || (
        item.partitionARows === (EXPECTED_PARTITION_A[item.table] ?? 0) &&
        item.partitionBRows === (EXPECTED_PARTITION_B[item.table] ?? 0)
      )) &&
      projects.every((project) => project.status === "active") &&
      controlPlaneRows === 7 &&
      shortcutCount === 0 &&
      resourceInventoryRows === 0 &&
      rateLimitLegacyRows === 0 &&
      rateLimitUnexpectedRows === 0
    );

    const status: SharedWorkspaceMigrationPreview["status"] =
      migrationComplete ? "complete" :
      safeToApply ? "ready" : "blocked";

    const fingerprintValue = {
      workspaceId: WORKSPACE_ID,
      tableCounts,
      projects,
      duplicateNameGroups,
      historicalProjectBaselineCount,
      historicalProjectBaselineValid,
      projectDeletionAuditCount,
      shortcutCount,
      completedPartitions,
      rateLimitLegacyRows,
      rateLimitUnexpectedRows
    };

    return {
      status,
      workspaceId: WORKSPACE_ID,
      fingerprint: await fingerprint(fingerprintValue),
      safeToApply,
      projectCount,
      historicalProjectBaselineCount,
      historicalProjectBaselineValid,
      projectDeletionAuditCount,
      duplicateNameGroups,
      controlPlaneRows,
      legacyRows,
      canonicalRows,
      unexpectedRows,
      shortcutCount,
      resourceInventoryRows,
      tableCounts,
      projects,
      notes
    };
  } catch {
    return {
      status: "schema_pending",
      workspaceId: WORKSPACE_ID,
      fingerprint: null,
      safeToApply: false,
      projectCount: 0,
      historicalProjectBaselineCount: 0,
      historicalProjectBaselineValid: false,
      projectDeletionAuditCount: 0,
      duplicateNameGroups: [],
      controlPlaneRows: 0,
      legacyRows: 0,
      canonicalRows: 0,
      unexpectedRows: 0,
      shortcutCount: 0,
      resourceInventoryRows: 0,
      tableCounts: [],
      projects: [],
      notes: ["Required organization or migration tables are not available."]
    };
  }
}

export async function applySharedWorkspaceMigration(
  env: Env,
  actorSubject: string,
  submittedFingerprint: string,
  confirmation: string
): Promise<{ applied: boolean; preview: SharedWorkspaceMigrationPreview; error?: string }> {
  if (!actorSubject || confirmation !== "CONSOLIDATE_SHARED_WORKSPACE_DATA") {
    return {
      applied: false,
      preview: await getSharedWorkspaceMigrationPreview(env),
      error: "explicit_confirmation_required"
    };
  }

  const before = await getSharedWorkspaceMigrationPreview(env);
  if (!before.safeToApply || !before.fingerprint || before.fingerprint !== submittedFingerprint) {
    return { applied: false, preview: before, error: "migration_preview_changed_or_not_safe" };
  }

  const statements = [
    ...buildMigrationGuardStatements(env, before, actorSubject),
    ...LEGACY_PARTITIONS.slice(1).map((partition) => env.DB.prepare(
      "INSERT INTO organization_legacy_owner_partitions (legacy_owner_id, organization_id, source_label, row_counts_json) VALUES (?, ?, ?, ?)"
    ).bind(
      partition.id,
      WORKSPACE_ID,
      partition.label,
      JSON.stringify(Object.fromEntries(before.tableCounts.map((item) => [item.table, item.partitionBRows])))
    )),
    // admin_memberships protects owner_id as immutable identity. Suspend only
    // that trigger inside this atomic batch, restore its exact definition before
    // commit, and let any failure roll the trigger change and data writes back.
    env.DB.prepare("DROP TRIGGER IF EXISTS admin_memberships_owner_identity_immutable"),
    ...OWNER_SCOPED_TABLES.map((table) => env.DB.prepare(
      `UPDATE ${table} SET owner_id = ? WHERE owner_id IN (?, ?)`
    ).bind(WORKSPACE_ID, LEGACY_PARTITIONS[0].id, LEGACY_PARTITIONS[1].id)),
    env.DB.prepare(`
      CREATE TRIGGER IF NOT EXISTS admin_memberships_owner_identity_immutable
      BEFORE UPDATE OF owner_id, subject_id, created_by ON admin_memberships
      WHEN NEW.owner_id <> OLD.owner_id OR NEW.subject_id <> OLD.subject_id OR NEW.created_by <> OLD.created_by
      BEGIN
        SELECT RAISE(ABORT, 'administrative membership identity is immutable');
      END
    `),
    env.DB.prepare(
      "INSERT INTO organization_audit_events (id, organization_id, actor_subject, event_type, details_json) VALUES (?, ?, ?, 'organization.legacy_owner_partitions.consolidated', ?)"
    ).bind(
      crypto.randomUUID(),
      WORKSPACE_ID,
      actorSubject,
      JSON.stringify({ projectCount: before.projectCount, controlPlaneRows: before.controlPlaneRows, duplicateNameGroups: before.duplicateNameGroups.length })
    )
  ];

  try {
    await env.DB.batch(statements);
  } catch {
    return {
      applied: false,
      preview: await getSharedWorkspaceMigrationPreview(env),
      error: "migration_transaction_failed_no_rows_were_committed"
    };
  }

  const after = await getSharedWorkspaceMigrationPreview(env);
  if (after.status !== "complete" || after.legacyRows !== 0 || after.canonicalRows !== before.projectCount + before.controlPlaneRows) {
    return { applied: true, preview: after, error: "post_migration_verification_failed_review_required" };
  }

  return { applied: true, preview: after };
}
