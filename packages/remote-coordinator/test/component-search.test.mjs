// Component Search tests — OC-CIEP (E2)
import { describe, it } from "node:test";
import assert from "node:assert";
import { ComponentRegistry } from "../src/component-registry.mjs";
import { ingestBatch } from "../src/component-ingest.mjs";
import { generateComponentId } from "../src/component-identity.mjs";
import {
  searchComponents,
  scoreComponent,
  normalizeQuery,
  tokenizeQuery,
  searchByCapability,
  searchByDependency,
} from "../src/component-search.mjs";

async function makeRegistry() {
  const reg = new ComponentRegistry(":memory:");
  await ingestBatch(reg, [
    { id: "skill.frontend.react.accessibility", name: "Frontend accessibility audit", version: "1.0.0", source: "repo", license: "MIT", tags: ["accessibility", "frontend"], dependencies: [] },
    { id: "skill.frontend.react.performance", name: "React performance profiling", version: "1.0.0", source: "repo", license: "MIT", tags: ["performance", "frontend"], dependencies: [] },
    { id: "tool.github.pull_request.create", name: "Create GitHub PR", version: "1.0.0", source: "repo", license: "MIT", tags: ["github", "pull-request"], dependencies: [] },
    { id: "subagent.security.application.review", name: "Security review agent", version: "1.0.0", source: "repo", license: "MIT", tags: ["security", "review"], dependencies: [] },
  ]);
  return reg;
}

describe("normalizeQuery", () => {
  it("lowercases and trims", () => {
    assert.strictEqual(normalizeQuery("  Hello World  "), "hello world");
  });
  it("collapses whitespace", () => {
    assert.strictEqual(normalizeQuery("hello   \t world"), "hello world");
  });
  it("null yields empty", () => {
    assert.strictEqual(normalizeQuery(null), "");
  });
});

describe("tokenizeQuery", () => {
  it("splits into terms", () => {
    const t = tokenizeQuery("hello world");
    assert.deepStrictEqual(t, ["hello", "world"]);
  });
  it("empty query yields no terms", () => {
    assert.deepStrictEqual(tokenizeQuery(""), []);
  });
});

describe("scoreComponent", () => {
  it("scores higher for exact id match", () => {
    const row = { component_id: "skill.frontend.test", name: "Test", description: "A test", tags: JSON.stringify(["test"]) };
    const exact = scoreComponent(row, ["skill.frontend.test"]);
    const partial = scoreComponent(row, ["test"]);
    assert.ok(exact > partial);
  });
  it("returns 1 for no terms", () => {
    const row = { component_id: "skill.test", name: "Test", description: "", tags: "[]" };
    assert.strictEqual(scoreComponent(row, []), 1);
  });
});

describe("searchComponents", () => {
  it("searches by text query", async () => {
    const reg = await makeRegistry();
    const rows = reg.listComponents({});
    const r = searchComponents(rows, { query: "accessibility" });
    assert.strictEqual(r.total, 1);
    assert.strictEqual(r.results[0].component_id, "skill.frontend.react.accessibility");
    reg.close();
  });

  it("searches by type filter", async () => {
    const reg = await makeRegistry();
    const rows = reg.listComponents({});
    const r = searchComponents(rows, { type: "tool" });
    assert.strictEqual(r.total, 1);
    assert.strictEqual(r.results[0].type, "tool");
    reg.close();
  });

  it("searches by tags", async () => {
    const reg = await makeRegistry();
    const rows = reg.listComponents({});
    const r = searchComponents(rows, { tags: ["frontend"] });
    assert.strictEqual(r.total, 2);
    reg.close();
  });

  it("paginates", async () => {
    const reg = await makeRegistry();
    const rows = reg.listComponents({});
    const r = searchComponents(rows, { limit: 2, offset: 0 });
    assert.strictEqual(r.results.length, 2);
    assert.strictEqual(r.total, 4);
    const r2 = searchComponents(rows, { limit: 2, offset: 2 });
    assert.strictEqual(r2.results.length, 2);
    reg.close();
  });

  it("returns empty for no match", async () => {
    const reg = await makeRegistry();
    const rows = reg.listComponents({});
    const r = searchComponents(rows, { query: "nonexistent-xyz" });
    assert.strictEqual(r.total, 0);
    reg.close();
  });

  it("handles malformed rows without throwing", () => {
    const badRows = [{ component_id: "skill.bad", name: "Bad", description: null, tags: "not-json" }];
    const r = searchComponents(badRows, { query: "bad" });
    assert.strictEqual(r.total, 1);
  });
});

describe("searchByCapability", () => {
  it("finds components by capability term", async () => {
    const reg = await makeRegistry();
    const rows = reg.listComponents({});
    const r = searchByCapability(rows, "security");
    assert.ok(r.length >= 1);
    assert.ok(r.some((x) => x.component_id.includes("security")));
    reg.close();
  });
});

describe("searchByDependency", () => {
  it("finds components by dependency name", () => {
    const rows = [
      { component_id: "skill.test.dep", dependencies: JSON.stringify(["react"]) },
      { component_id: "skill.test.nodep", dependencies: JSON.stringify([]) },
    ];
    const r = searchByDependency(rows, "react");
    assert.strictEqual(r.length, 1);
    assert.strictEqual(r[0].component_id, "skill.test.dep");
  });
});
