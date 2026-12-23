// Component Identity tests — OC-CIEP (E2)
import { describe, it } from "node:test";
import assert from "node:assert";
import {
  validateComponentId,
  generateComponentId,
  COMPONENT_ID_PATTERN,
} from "../src/component-identity.mjs";

describe("validateComponentId", () => {
  it("accepts valid skill id", () => {
    assert.strictEqual(validateComponentId("skill.frontend.react.accessibility"), true);
  });
  it("accepts valid tool id", () => {
    assert.strictEqual(validateComponentId("tool.github.pull_request.create"), true);
  });
  it("accepts valid subagent id", () => {
    assert.strictEqual(validateComponentId("subagent.security.application.review"), true);
  });
  it("accepts single-segment id with type prefix", () => {
    assert.strictEqual(validateComponentId("skill.frontend"), true);
    assert.strictEqual(validateComponentId("tool.github"), true);
    assert.strictEqual(validateComponentId("subagent.security"), true);
  });
  it("accepts ids with digits", () => {
    assert.strictEqual(validateComponentId("skill.v2.react.accessibility"), true);
  });
  it("rejects empty string", () => {
    assert.strictEqual(validateComponentId(""), false);
  });
  it("rejects invalid type", () => {
    assert.strictEqual(validateComponentId("component.frontend"), false);
    assert.strictEqual(validateComponentId("plugin.frontend"), false);
    assert.strictEqual(validateComponentId("something.frontend"), false);
  });
  it("rejects uppercase", () => {
    assert.strictEqual(validateComponentId("Skill.frontend"), false);
  });
  it("rejects empty segments", () => {
    assert.strictEqual(validateComponentId("skill..frontend"), false);
    assert.strictEqual(validateComponentId("skill."), false);
  });
  it("rejects spaces", () => {
    assert.strictEqual(validateComponentId("skill.frontend react"), false);
  });
});

describe("generateComponentId", () => {
  it("generates valid skill id", () => {
    const id = generateComponentId("skill", "frontend.react.accessibility");
    assert.strictEqual(id, "skill.frontend.react.accessibility");
    assert.strictEqual(validateComponentId(id), true);
  });
  it("generates valid tool id", () => {
    const id = generateComponentId("tool", "github.pull_request.create");
    assert.strictEqual(id, "tool.github.pull_request.create");
    assert.strictEqual(validateComponentId(id), true);
  });
  it("generates valid subagent id", () => {
    const id = generateComponentId("subagent", "security.application.review");
    assert.strictEqual(id, "subagent.security.application.review");
    assert.strictEqual(validateComponentId(id), true);
  });
  it("throws on invalid type", () => {
    assert.throws(() => generateComponentId("component", "foo"), TypeError);
    assert.throws(() => generateComponentId("plugin", "foo"), TypeError);
  });
  it("throws on empty segments", () => {
    assert.throws(() => generateComponentId("skill", "foo..bar"), Error);
    assert.throws(() => generateComponentId("skill", ""), Error);
  });
});

describe("COMPONENT_ID_PATTERN", () => {
  it("matches valid segments", () => {
    assert.strictEqual(COMPONENT_ID_PATTERN.test("skill"), true);
    assert.strictEqual(COMPONENT_ID_PATTERN.test("frontend"), true);
    assert.strictEqual(COMPONENT_ID_PATTERN.test("react"), true);
    assert.strictEqual(COMPONENT_ID_PATTERN.test("v2"), true);
    assert.strictEqual(COMPONENT_ID_PATTERN.test("pull_request"), true);
  });
  it("rejects invalid segments", () => {
    assert.strictEqual(COMPONENT_ID_PATTERN.test(""), false);
    assert.strictEqual(COMPONENT_ID_PATTERN.test("Skill"), false);
    assert.strictEqual(COMPONENT_ID_PATTERN.test("frontend react"), false);
  });
});
