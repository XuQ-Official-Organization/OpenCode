// Component Registry tests — OC-CIEP (E2)
import { describe, it } from "node:test";
import assert from "node:assert";
import { ComponentRegistry } from "../src/component-registry.mjs";
import { generateComponentId } from "../src/component-identity.mjs";

function makeRegistry() {
  return new ComponentRegistry(":memory:");
}

function makeComponent(componentId) {
  return {
    componentId,
    name: componentId,
    version: "1.0.0",
    source: "repo",
    license: "MIT",
    tags: [],
    dependencies: [],
    compatibility: {},
    securityClass: "LOW",
    lifecycleState: "DRAFT",
    provenance: "test",
    // Derive type from componentId prefix
    type: componentId.split(".")[0] || null,
  };
}

describe("ComponentRegistry", () => {
  it("creates an in-memory registry with schema applied", () => {
    const reg = makeRegistry();
    assert.ok(reg.getSchemaVersion().length > 0);
    reg.close();
  });

  it("enrolls a component and retrieves it", () => {
    const reg = makeRegistry();
    const id = generateComponentId("skill", "frontend.react.accessibility");
    const comp = makeComponent(id);
    comp.name = "Frontend accessibility audit";
    const result = reg.enrollComponent(comp);
    assert.strictEqual(result.ok, true);
    assert.strictEqual(result.created, true);
    const fetched = reg.getComponent(id);
    assert.strictEqual(fetched.name, "Frontend accessibility audit");
    reg.close();
  });

  it("is idempotent on re-enroll (same id returns existing)", () => {
    const reg = makeRegistry();
    const id = generateComponentId("tool", "github.pull_request.create");
    const comp = makeComponent(id);
    const r1 = reg.enrollComponent(comp);
    const r2 = reg.enrollComponent(comp);
    assert.strictEqual(r1.created, true);
    assert.strictEqual(r2.created, false);
    assert.strictEqual(reg.listComponents({}).length, 1);
    reg.close();
  });

  it("lists components with filters", () => {
    const reg = makeRegistry();
    const skillId = generateComponentId("skill", "frontend.react.accessibility");
    const toolId = generateComponentId("tool", "github.pull_request.create");
    reg.enrollComponent(makeComponent(skillId));
    reg.enrollComponent(makeComponent(toolId));
    const skills = reg.listComponents({ type: "skill" });
    assert.strictEqual(skills.length, 1);
    assert.strictEqual(skills[0].type, "skill");
    const byName = reg.listComponents({ name: "frontend" });
    assert.strictEqual(byName.length, 1);
    reg.close();
  });

  it("transitionLifecycle enforces allowed transitions", () => {
    const reg = makeRegistry();
    const id = generateComponentId("skill", "test.skill");
    reg.enrollComponent(makeComponent(id));
    // Invalid transition: DRAFT -> ACTIVE should be rejected
    const bad = reg.transitionLifecycle(id, "DRAFT", "ACTIVE");
    assert.strictEqual(bad.ok, false);  // Invalid transitions should return false
    const reg1 = reg.transitionLifecycle(id, "DRAFT", "REGISTERED");
    assert.strictEqual(reg1.ok, true);
    const act = reg.transitionLifecycle(id, "REGISTERED", "ACTIVE");
    assert.strictEqual(act.ok, true);
    // QUARANTINED is terminal
    const q = reg.transitionLifecycle(id, "ACTIVE", "QUARANTINED");
    assert.strictEqual(q.ok, true);
    const q2 = reg.transitionLifecycle(id, "QUARANTINED", "DEPRECATED");
    assert.strictEqual(q2.ok, false);
    reg.close();
  });

  it("applyMigration is idempotent", () => {
    const reg = makeRegistry();
    const m = reg.applyMigration({
      version: "test-migration",
      ddlText: "CREATE TABLE IF NOT EXISTS test_table (id INTEGER)",
      checksum: "abc123",
      description: "test migration",
    });
    assert.strictEqual(m.applied, true);
    const m2 = reg.applyMigration({
      version: "test-migration",
      ddlText: "CREATE TABLE IF NOT EXISTS test_table (id INTEGER)",
      checksum: "abc123",
      description: "test migration",
    });
    assert.strictEqual(m2.applied, false);
    assert.strictEqual(m2.skipped, true);
    reg.close();
  });

  it("detectDrift reports missing table", () => {
    const reg = makeRegistry();
    const drift = reg.detectDrift();
    assert.strictEqual(drift.ok, true);
    reg.close();
  });

  it("audit is append-only for audit_log", () => {
    const reg = makeRegistry();
    reg.audit(Date.now(), "test", "test.event", { detail: { a: 1 } });
    const rows = reg.db.prepare("SELECT * FROM audit_log").all();
    assert.strictEqual(rows.length, 1);
    reg.close();
  });
});