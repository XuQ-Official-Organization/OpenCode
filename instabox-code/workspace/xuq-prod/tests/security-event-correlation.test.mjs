import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

import { writeFile as __writeTempModule, unlink as __unlinkTempModule } from "node:fs/promises";
import { join as __tempModuleJoin } from "node:path";
import { tmpdir as __tempModuleDir } from "node:os";
import { pathToFileURL as __tempModuleURL } from "node:url";

let __tempModuleSeq = 0;

const __importCompiledModule = async (name, counter, compiled) => {
  const file = __tempModuleJoin(__tempModuleDir(), `xuq-test-${name}-${++__tempModuleSeq}-${process.pid}.mjs`);
  await __writeTempModule(file, compiled, "utf8");
  try {
    return await import(__tempModuleURL(file).href);
  } finally {
    __unlinkTempModule(file).catch(() => {});
  }
};


test("security event correlation groups failed and denied audit events within an owner-scoped bounded window", async () => {
  const source = await readFile(new URL("../src/operations/security-event-correlation-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
  let captured;
  const rows = [{
    action: "provider.connection.health_check", target_type: "provider_connection",
    target_id: "connection-1", provider_key: "cloudflare", result: "failed",
    event_count: 4, actor_count: 2, first_seen_at: "2026-12-10 00:00:00",
    last_seen_at: "2026-12-10 03:00:00"
  }];
  const env = { DB: { prepare(sql) { return { bind(...values) {
    captured = { sql, values };
    return { all: async () => ({ results: rows }) };
  } }; } } };
  const result = await service.listCorrelatedSecurityEvents(env, "workspace-1", 24, 3);
  assert.deepEqual(result, rows);
  assert.match(captured.sql, /FROM audit_events WHERE owner_id = \?/);
  assert.match(captured.sql, /result IN \('failed','denied'\)/);
  assert.match(captured.sql, /GROUP BY action, target_type, target_id, provider_key, result/);
  assert.match(captured.sql, /HAVING COUNT\(\*\) >= \?/);
  assert.deepEqual(captured.values, ["workspace-1", "-24 hours", 3]);
});

test("security event correlation clamps query service bounds", async () => {
  const source = await readFile(new URL("../src/operations/security-event-correlation-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const service = await __importCompiledModule("security-event-correlation", 0, compiled);
  let values;
  const env = { DB: { prepare() { return { bind(...args) { values = args; return { all: async () => ({ results: [] }) }; } }; } } };
  await service.listCorrelatedSecurityEvents(env, "workspace-2", 999, 0);
  assert.deepEqual(values, ["workspace-2", "-168 hours", 2]);
});

test("security event correlation API validates parameters and returns owner-scoped grouped signals", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const route = api.slice(api.indexOf('path === "/api/security/events"'), api.indexOf('path === "/api/security/credential-vault-status"'));
  assert.match(route, /window_hours/);
  assert.match(route, /minimum_events/);
  assert.match(route, /listCorrelatedSecurityEvents\(env, ownerId/);
  assert.match(route, /requestedHours < 1/);
  assert.match(route, /requestedMinimum < 2/);
});


test("security incidents are promoted only from a currently correlated owner-scoped audit group", async () => {
  const service = await readFile(new URL("../src/operations/monitoring-incident-service.ts", import.meta.url), "utf8");
  assert.match(service, /listCorrelatedSecurityEvents\(env, ownerId, input\.window_hours, input\.minimum_events\)/);
  assert.match(service, /event\.action === input\.action/);
  assert.match(service, /event\.target_type === input\.target_type/);
  assert.match(service, /event\.target_id === input\.target_id/);
  assert.match(service, /event\.provider_key === input\.provider_key/);
  assert.match(service, /event\.result === input\.result/);
  assert.match(service, /security_incident_source_not_correlated/);
  assert.match(service, /ON CONFLICT\(owner_id, issue_code\) WHERE status IN \('open','acknowledged'\)/);
  assert.match(service, /env\.DB\.batch\(\[/);
  assert.match(service, /security\.incident\.correlated/);
  assert.match(service, /FROM monitoring_incidents WHERE owner_id = \? AND issue_code LIKE 'security:%'/);
});

test("Security UI can open and update incidents without executing containment", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(app, /api\("\/api\/security\/incidents"/);
  assert.match(app, /data-security-create-incident/);
  assert.match(app, /data-security-incident-status/);
  assert.match(app, /method: "PATCH", body: JSON\.stringify\(\{ status: button\.dataset\.securityIncidentStatus \}\)/);
  assert.match(html, /id="security-incidents"/);
  assert.match(html, /they do not execute containment actions/i);
});


test("Security incident API revalidates correlated evidence and uses owner-scoped append-only incident records", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const route = api.slice(api.indexOf('path === "/api/security/incidents"'), api.indexOf('path === "/api/security/credential-vault-status"'));
  assert.match(route, /isSameOriginJson\(request, url\)/);
  assert.match(route, /createSecurityIncidentFromCorrelatedEvent\(env, ownerId, actorSubject/);
  assert.match(route, /return json\(\{ incident \}, 201\)/);
  assert.match(route, /securityIncidentMatch/);
  assert.match(route, /WHERE id = \? AND owner_id = \? AND issue_code LIKE 'security:%'/);
  assert.match(route, /updateMonitoringIncident\(env, ownerId, actorSubject/);
  assert.match(route, /listMonitoringIncidentEvents\(env, ownerId/);
  assert.match(route, /Incident and append-only evidence remain authoritative/);
});


test("security incident assignment validates active workspace membership and records immutable history", async () => {
  const service = await readFile(new URL("../src/operations/monitoring-incident-service.ts", import.meta.url), "utf8");
  const migration = await readFile(new URL("../migrations/0038_security_incident_assignment.sql", import.meta.url), "utf8");
  assert.match(service, /JOIN organizations o ON o\.id = m\.organization_id AND o\.status = 'active'/);
  assert.match(service, /security_incident_assignee_not_active/);
  assert.match(service, /UPDATE monitoring_incidents SET assigned_to_subject = \?/);
  assert.match(service, /security\.incident\.assigned/);
  assert.match(service, /security\.incident\.note\.added/);
  assert.match(service, /security_incident_note_invalid/);
  assert.match(migration, /security_incident_assignee_active_insert/);
  assert.match(migration, /security_incident_assignee_active_update/);
  assert.match(migration, /organization_memberships/);
});

test("Security incident UI supports assignment, append-only investigation notes and history", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(app, /\/assign/);
  assert.match(app, /\/notes/);
  assert.match(app, /data-security-assignee/);
  assert.match(app, /data-security-add-note/);
  assert.match(app, /data-security-incident-history/);
  assert.match(html, /Assignments require active workspace membership/);
});
