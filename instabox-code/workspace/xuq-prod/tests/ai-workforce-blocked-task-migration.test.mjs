import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("AI Workforce migration rejects assignment inserts for blocked tasks at the database boundary", async () => {
  const sql = await readFile(new URL("../migrations/0043_agent_assignment_blocked_task_guard.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TRIGGER IF NOT EXISTS agent_assignments_reject_blocked_task/);
  assert.match(sql, /BEFORE INSERT ON agent_assignments/);
  assert.match(sql, /t\.id = NEW\.task_id/);
  assert.match(sql, /t\.owner_id = NEW\.owner_id/);
  assert.match(sql, /t\.status = 'blocked'/);
  assert.match(sql, /RAISE\(ABORT, 'agent assignment task is blocked'\)/);
});
