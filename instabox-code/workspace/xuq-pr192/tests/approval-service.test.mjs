import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const loadService = async () => {
  const source = await readFile(new URL("../src/operations/approval-service.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

const fakeEnv = (options = {}) => {
  const calls = [];
  const env = {
    DB: {
      prepare(sql) {
        const statement = {
          sql,
          values: [],
          bind(...values) { this.values = values; return this; },
          async run() { calls.push({ sql: this.sql, values: this.values }); return { meta: { changes: options.changes ?? 1 } }; },
          async first() {
            calls.push({ sql: this.sql, values: this.values });
            if (/FROM action_approvals/.test(this.sql)) return options.row ?? null;
            if (this.sql.startsWith("SELECT 1 AS allowed FROM organization_memberships")) {
              const activeOwnerId = options.activeOwnerId ?? this.values[0];
              return this.values[1] === activeOwnerId ? { allowed: 1 } : null;
            }
            return null;
          }
        };
        return statement;
      }
    }
  };
  return { env, calls };
};

test("approval requests are owner-scoped, bounded, pending by default, and expire after the secure default window", async () => {
  const service = await loadService();
  const { env, calls } = fakeEnv();
  const id = await service.createActionApproval(env, {
    ownerId: " owner-1 ",
    requesterId: " agent-1 ",
    action: "worker.deploy",
    targetType: "worker",
    targetId: "worker-1",
    providerKey: "cloudflare",
    riskLevel: "production",
    environment: "production",
    justification: "Approved release window",
    now: 1_800_000_000_000
  });
  assert.ok(id);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /INSERT INTO action_approvals/);
  assert.match(calls[0].sql, /'pending'/);
  assert.equal(calls[0].values[1], "owner-1");
  assert.equal(calls[0].values[2], "agent-1");
  assert.equal(Date.parse(calls[0].values.at(-1)) - Date.parse(calls[0].values.at(-2)), 900_000);
});

test("approval request TTL is configurable but clamped to the one-minute to one-day safety window", async () => {
  const service = await loadService();
  const base = {
    ownerId: "owner-1", requesterId: "owner-1", action: "worker.deploy",
    targetType: "worker", targetId: "worker-1", riskLevel: "production", environment: "production",
    now: 1_800_000_000_000
  };
  const short = fakeEnv();
  await service.createActionApproval(short.env, { ...base, ttlMs: 1 });
  assert.equal(Date.parse(short.calls[0].values.at(-1)) - base.now, 60_000);

  const long = fakeEnv();
  await service.createActionApproval(long.env, { ...base, ttlMs: 999_999_999 });
  assert.equal(Date.parse(long.calls[0].values.at(-1)) - base.now, 86_400_000);

  const normal = fakeEnv();
  await service.createActionApproval(normal.env, base);
  assert.equal(Date.parse(normal.calls[0].values.at(-1)) - base.now, 900_000);
});

test("approval request validation rejects missing identity and unsupported risk or environment", async () => {
  const service = await loadService();
  const { env, calls } = fakeEnv();
  const base = {
    ownerId: "owner-1", requesterId: "agent-1", action: "worker.deploy",
    targetType: "worker", targetId: "worker-1", riskLevel: "production", environment: "production"
  };
  await assert.rejects(() => service.createActionApproval(env, { ...base, ownerId: "" }), /approval_request_invalid/);
  await assert.rejects(() => service.createActionApproval(env, { ...base, riskLevel: "unknown" }), /approval_request_invalid/);
  await assert.rejects(() => service.createActionApproval(env, { ...base, environment: "unknown" }), /approval_request_invalid/);
  assert.equal(calls.length, 0);
});

test("only the authenticated owner can decide an approval and decisions are conditional on pending state", async () => {
  const service = await loadService();
  const { env, calls } = fakeEnv();
  assert.equal(await service.decideActionApproval(env, {
    ownerId: "owner-1", approverId: "other-user", approvalId: "approval-1", decision: "approved"
  }), false);
  assert.equal(calls.length, 1);
  assert.equal(await service.decideActionApproval(env, {
    ownerId: "owner-1", approverId: "owner-1", approvalId: "approval-1", decision: "approved",
    now: 1_800_000_000_000, ttlMs: 3_600_000
  }), true);
  assert.match(calls[2].sql, /status = 'pending'/);
  assert.match(calls[2].sql, /requester_id <> \?/);
  assert.match(calls[2].sql, /risk_level = 'reversible' AND environment IN \('development', 'other'\)/);
  assert.equal(calls[2].values[0], "approved");
  assert.equal(calls[2].values[1], "owner-1");
  assert.equal(calls[2].values.at(-1), "owner-1");
});

test("high-risk and production approvals require a different active workspace Owner", async () => {
  const service = await loadService();
  const rejected = fakeEnv({ changes: 0 });
  assert.equal(await service.decideActionApproval(rejected.env, {
    ownerId: "owner-1", approverId: "owner-1", approvalId: "approval-high-risk",
    decision: "approved", now: 1_800_000_000_000
  }), false);
  const decision = rejected.calls.at(-1);
  assert.match(decision.sql, /requester_id <> \?/);
  assert.equal(decision.values.at(-1), "owner-1");

  const developmentReversible = fakeEnv({ changes: 1 });
  assert.equal(await service.decideActionApproval(developmentReversible.env, {
    ownerId: "owner-1", approverId: "owner-1", approvalId: "approval-reversible",
    decision: "approved", now: 1_800_000_000_000
  }), true);
  assert.match(developmentReversible.calls.at(-1).sql, /environment IN \('development', 'other'\)/);
});

test("usable approvals require the requester identity and a distinct active Owner approver", async () => {
  const service = await loadService();
  const row = {
    id: "approval-1", owner_id: "owner-1", requester_id: "agent-1", approver_id: "owner-2",
    action: "worker.deploy", target_type: "worker", target_id: "worker-1", risk_level: "production", environment: "production",
    decided_at: "2026-12-04T10:00:00.000Z", expires_at: "2026-12-04T11:00:00.000Z", consumed_at: null
  };
  const inactiveApprover = fakeEnv({ row, activeOwnerId: "different-owner" });
  assert.equal(await service.getUsableActionApproval(inactiveApprover.env, {
    ownerId: "owner-1", actorId: "agent-1",
    approvalId: "approval-1", action: "worker.deploy", targetType: "worker", targetId: "worker-1",
    riskLevel: "production", environment: "production"
  }), null);

  const activeEnv = fakeEnv({ row, activeOwnerId: "owner-2" });
  const result = await service.getUsableActionApproval(activeEnv.env, {
    ownerId: "owner-1", actorId: "agent-1",
    approvalId: "approval-1", action: "worker.deploy", targetType: "worker", targetId: "worker-1",
    riskLevel: "production", environment: "production",
    now: Date.parse("2026-12-04T10:30:00.000Z")
  });
  assert.equal(result.ownerId, "owner-1");
  assert.equal(result.actorId, "agent-1");
  assert.equal(result.approverId, "owner-2");
  assert.equal(result.action, "worker.deploy");
  assert.equal(result.targetType, "worker");
  assert.equal(result.targetId, "worker-1");
  assert.equal(result.risk, "production");
  assert.equal(result.environment, "production");
  assert.match(activeEnv.calls[0].sql, /approver_id <> requester_id/);
  assert.match(activeEnv.calls[0].sql, /target_type = \? AND target_id = \? AND risk_level = \? AND environment = \?/);
  assert.equal(result.consumedAt, null);
  assert.match(activeEnv.calls[0].sql, /consumed_at IS NULL AND expires_at > \?/);
});

test("approval consumption is a single conditional replay-safe update", async () => {
  const service = await loadService();
  const { env, calls } = fakeEnv({ changes: 1 });
  const input = {
    ownerId: "owner-1", actorId: "agent-1", approverId: "owner-1",
    approvalId: "approval-1", action: "worker.deploy", targetId: "worker-1",
    riskLevel: "production", environment: "production",
    now: 1_800_000_000_000
  };
  assert.equal(await service.consumeActionApproval(env, { ...input, approverId: "other-user" }), false);
  assert.equal(calls.length, 1);
  assert.equal(await service.consumeActionApproval(env, input), true);
  assert.match(calls[2].sql, /status = 'approved'/);
  assert.match(calls[2].sql, /risk_level = \? AND environment = \?/);
  assert.match(calls[2].sql, /consumed_at IS NULL AND expires_at > \?/);
  assert.equal(calls[2].values[1], "agent-1");
  const replay = fakeEnv({ changes: 0 });
  assert.equal(await service.consumeActionApproval(replay.env, input), false);
});

test("approval migration enforces immutable identity, valid transitions and append-only events", async () => {
  const sql = await readFile(new URL("../migrations/0006_action_approval_foundation.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS action_approvals/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS action_approval_events/);
  assert.match(sql, /action_approvals_immutable_fields/);
  assert.match(sql, /action_approvals_valid_transition/);
  assert.match(sql, /action_approvals_event_insert/);
  assert.match(sql, /action_approvals_event_update/);
  assert.match(sql, /action_approval_events_no_update/);
  assert.match(sql, /action_approval_events_no_delete/);
  assert.match(sql, /status = 'consumed' AND consumed_at IS NOT NULL AND consumed_by IS NOT NULL/);
});


test("Approval Center APIs are owner-scoped and decisions are limited to the authenticated owner", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /path === "\/api\/approvals"/);
  assert.match(api, /FROM action_approvals WHERE owner_id = \?/);
  assert.match(api, /FROM action_approval_events WHERE owner_id = \?/);
  assert.match(api, /requesterId: actorSubject/);
  assert.match(api, /approverId: actorSubject/);
  assert.match(api, /approvalDecisionMatch/);
  assert.match(api, /isSameOriginJson\(request, url\)/);
});

test("Approval Center is available on desktop and Android and clearly separates approval from execution", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(html, /data-view="approvals"/);
  assert.match(html, /id="approvals-section"/);
  assert.match(html, /id="approval-request-dialog"/);
  assert.match(html, /Approval does not execute the action/);
  assert.match(app, /api\("\/api\/approvals"\)/);
  assert.match(app, /api\("\/api\/approval-events"\)/);
  assert.match(app, /data-approval-decision/);
  assert.match(app, /loadApprovals\(\)/);
  assert.match(css, /grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
});
