import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/incident-recovery-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const makeEnv = ({ batchChanges = [1], firstRows = [], groupRows = [], recordRows = [] } = {}) => {
  const calls = [];
  let firstIndex = 0;
  let allIndex = 0;
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() { calls.push({ kind: "first", sql: this.sql, values: this.values }); return firstRows[firstIndex++] ?? null; },
          async all() {
            calls.push({ kind: "all", sql: this.sql, values: this.values });
            const rows = allIndex === 0 ? recordRows : groupRows;
            allIndex += 1;
            return { results: rows };
          },
          async run() { calls.push({ kind: "run", sql: this.sql, values: this.values }); return { meta: { changes: 1 } }; }
        };
        return statement;
      },
      async batch(statements) {
        for (const statement of statements) calls.push({ kind: "batch", sql: statement.sql, values: statement.values });
        return batchChanges.map((changes) => ({ meta: { changes } }));
      }
    }
  };
  return { env, calls };
};

test("migration 0078 defines the owner-scoped coordination register with append-only history", async () => {
  const sql = await readFile(new URL("../migrations/0078_incident_recovery_coordination.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS incident_recovery_coordination/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS incident_recovery_coordination_events/);
  assert.match(sql, /recovery_phase TEXT NOT NULL DEFAULT 'assessment' CHECK\(recovery_phase IN \('assessment','stabilization','recovery','validation','closed'\)\)/);
  assert.match(sql, /incident_recovery_coordination_identity_immutable/);
  assert.match(sql, /incident_recovery_coordination_events_owner_insert/);
  assert.match(sql, /incident_recovery_coordination_events_no_update/);
  assert.match(sql, /incident_recovery_coordination_events_no_delete/);
});

test("coordination creation validates incident ref, title, assignee and notes", async () => {
  const service = await loadService();
  const record = { id: "irc-1", owner_id: "owner-a", incident_ref: "INC-2026-001", recovery_phase: "assessment" };
  await assert.rejects(() => service.createIncidentRecoveryRecord(makeEnv().env, "owner-a", "actor-a", { incidentRef: "  ", coordinationTitle: "T" }), /incident_recovery_ref_invalid/);
  await assert.rejects(() => service.createIncidentRecoveryRecord(makeEnv().env, "owner-a", "actor-a", { incidentRef: "r", coordinationTitle: "  " }), /incident_recovery_title_invalid/);
  await assert.rejects(() => service.createIncidentRecoveryRecord(makeEnv().env, "owner-a", "actor-a", { incidentRef: "r", coordinationTitle: "T", assignedTo: "a".repeat(121) }), /incident_recovery_assignee_invalid/);
  await assert.rejects(() => service.createIncidentRecoveryRecord(makeEnv().env, "owner-a", "actor-a", { incidentRef: "r", coordinationTitle: "T", notes: "n".repeat(1001) }), /incident_recovery_notes_invalid/);
  const { env, calls } = makeEnv({ batchChanges: [1], firstRows: [record] });
  const created = await service.createIncidentRecoveryRecord(env, "owner-a", "actor-a", { incidentRef: "INC-2026-001", coordinationTitle: "Coordinate D1 restore", assignedTo: "on-call" });
  assert.equal(created.id, "irc-1");
  const inserts = calls.filter((call) => call.kind === "batch");
  assert.match(inserts[0].sql, /INSERT INTO incident_recovery_coordination/);
  assert.equal(inserts[0].values[1], "owner-a");
  assert.match(inserts[1].sql, /'incident_recovery\.created'/);
});

test("failed creation surfaces a stable conflict code", async () => {
  const service = await loadService();
  const { env } = makeEnv({ batchChanges: [0], firstRows: [null] });
  await assert.rejects(
    () => service.createIncidentRecoveryRecord(env, "owner-a", "actor-a", { incidentRef: "r", coordinationTitle: "T" }),
    /incident_recovery_create_failed/
  );
});

test("register overview aggregates owner-scoped phase counts, filters and clamps limits", async () => {
  const service = await loadService();
  const records = [{ id: "irc-1", incident_ref: "INC-1", recovery_phase: "assessment" }];
  const groups = [{ recovery_phase: "assessment", count: 2 }, { recovery_phase: "closed", count: 1 }];
  const { env, calls } = makeEnv({ recordRows: records, groupRows: groups });
  const overview = await service.listIncidentRecoveryRecords(env, "owner-a", { phase: "closed", incidentRef: "INC-1", limit: 9999 });
  assert.equal(overview.counts.total, 3);
  assert.equal(overview.counts.by_phase.assessment, 2);
  assert.equal(overview.counts.by_phase.closed, 1);
  assert.deepEqual(overview.records, records);
  const listCall = calls.find((call) => call.kind === "all" && /FROM incident_recovery_coordination WHERE/.test(call.sql));
  assert.ok(listCall);
  assert.ok(listCall.sql.includes("recovery_phase = ?"));
  assert.ok(listCall.sql.includes("incident_ref = ?"));
  assert.equal(listCall.values[listCall.values.length - 1], 200, "limit clamps to 200");
  assert.equal(listCall.values[0], "owner-a");
});

test("phase transitions use compare-and-swap with an append-only event", async () => {
  const service = await loadService();
  const { env, calls } = makeEnv({
    firstRows: [{ id: "irc-1", recovery_phase: "assessment" }, { id: "irc-1", recovery_phase: "stabilization" }],
    batchChanges: [1, 1]
  });
  const updated = await service.updateIncidentRecoveryPhase(env, "owner-a", "actor-a", "irc-1", { phase: "stabilization" });
  assert.equal(updated.recovery_phase, "stabilization");
  const update = calls.find((call) => call.sql.startsWith("UPDATE incident_recovery_coordination"));
  assert.deepEqual(update.values, ["stabilization", "actor-a", "irc-1", "owner-a", "assessment"], "CAS pins the prior phase");
  const event = calls.find((call) => /INSERT INTO incident_recovery_coordination_events/.test(call.sql));
  assert.ok(event);
  assert.match(String(event.values[4]), /"from":"assessment"/);
  await assert.rejects(
    () => service.updateIncidentRecoveryPhase(env, "owner-a", "actor-a", "irc-1", { phase: "ignored" }),
    /incident_recovery_phase_invalid/
  );
  const conflictEnv = makeEnv({ firstRows: [{ id: "irc-1", recovery_phase: "assessment" }], batchChanges: [0, 0] });
  await assert.rejects(
    () => service.updateIncidentRecoveryPhase(conflictEnv.env, "owner-a", "actor-a", "irc-1", { phase: "recovery" }),
    /incident_recovery_update_conflict/
  );
  const sameEnv = makeEnv({ firstRows: [{ id: "irc-1", recovery_phase: "assessment" }, { id: "irc-1", recovery_phase: "assessment" }] });
  const same = await service.updateIncidentRecoveryPhase(sameEnv.env, "owner-a", "actor-a", "irc-1", { phase: "assessment" });
  assert.equal(same.recovery_phase, "assessment", "same-phase updates are idempotent no-ops");
  const missingEnv = makeEnv({ firstRows: [null] });
  assert.equal(await service.updateIncidentRecoveryPhase(missingEnv.env, "owner-a", "actor-a", "irc-x", { phase: "closed" }), null);
});

test("incident recovery routes, policy and UI wiring stay connected end to end", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const policy = await readFile(new URL("../src/security/workspace-route-policy.ts", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundled = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.equal(bundled, app, "bundled text module must stay byte-identical");
  assert.ok(api.includes('path === "/api/incident-recovery-coordination" && request.method === "GET"'));
  assert.ok(api.includes('path === "/api/incident-recovery-coordination" && request.method === "POST"'));
  assert.ok(api.includes('path.match(/^\\/api\\/incident-recovery-coordination\\/([\\w-]+)\\/events$/)'));
  assert.ok(api.includes('path.match(/^\\/api\\/incident-recovery-coordination\\/([\\w-]+)$/)'));
  assert.ok(api.includes("createIncidentRecoveryRecord(env, ownerId, actorSubject"));
  assert.ok(api.includes("updateIncidentRecoveryPhase(env, ownerId, actorSubject"));
  assert.ok(policy.includes('["POST", /^\\/api\\/incident-recovery-coordination$/]'));
  assert.ok(policy.includes('["PATCH", /^\\/api\\/incident-recovery-coordination\\/[\\w-]+$/]'));
  assert.ok(html.includes('id="incident-recovery-form"'));
  assert.ok(html.includes('id="incident-recovery-list"'));
  assert.ok(app.includes("loadIncidentRecoveryCoordination()"));
  assert.ok(app.includes("data-incident-recovery-phase"));
  assert.ok(app.includes('api("/api/incident-recovery-coordination"'));
  assert.ok(app.includes("escapeHtml(String(item.coordination_title"));
});