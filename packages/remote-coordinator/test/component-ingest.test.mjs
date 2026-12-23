// Component Ingest tests — OC-CIEP (E2)
import { describe, it } from "node:test";
import assert from "node:assert";
import { ComponentRegistry } from "../src/component-registry.mjs";
import { generateComponentId } from "../src/component-identity.mjs";
import { ingestBatch, validateComponent, defaultLicensePolicy, componentContentHash } from "../src/component-ingest.mjs";

function makeRegistry() {
  return new ComponentRegistry(":memory:");
}

function makeSkill(id) {
  return {
    id,
    name: id,
    version: "1.0.0",
    source: "repo",
    license: "MIT",
    tags: [],
    dependencies: [],
    compatibility: {},
    securityClass: "LOW",
    lifecycleState: "DRAFT",
    provenance: "test",
  };
}

describe("validateComponent", () => {
  it("accepts valid component", () => {
    const r = validateComponent({
      id: "skill.frontend.test",
      name: "Test",
      version: "1",
      source: "repo",
      license: "MIT",
      tags: [],
      dependencies: [],
    });
    assert.strictEqual(r.valid, true);
  });
  it("rejects missing id", () => {
    const r = validateComponent({ name: "Test", version: "1", source: "repo", license: "MIT", tags: [], dependencies: [] });
    assert.strictEqual(r.valid, false);
    assert.ok(r.reason.includes("missing id"));
  });
  it("rejects invalid id format", () => {
    const r = validateComponent({ id: "bad id", name: "Test", version: "1", source: "repo", license: "MIT", tags: [], dependencies: [] });
    assert.strictEqual(r.valid, false);
    assert.ok(r.reason.includes("invalid id"));
  });
  it("rejects invalid type prefix", () => {
    const r = validateComponent({ id: "component.frontend.test", name: "Test", version: "1", source: "repo", license: "MIT", tags: [], dependencies: [] });
    assert.strictEqual(r.valid, false);
    assert.ok(r.reason.includes("invalid component type"));
  });
  it("rejects missing name", () => {
    const r = validateComponent({ id: "skill.test", version: "1", source: "repo", license: "MIT", tags: [], dependencies: [] });
    assert.strictEqual(r.valid, false);
    assert.ok(r.reason.includes("missing name"));
  });
  it("rejects unapproved license", () => {
    const r = validateComponent({ id: "skill.test", name: "Test", version: "1", source: "repo", license: "Proprietary", tags: [], dependencies: [] });
    assert.strictEqual(r.valid, false);
    assert.ok(r.reason.includes("license not approved"));
  });
  it("rejects non-array tags/dependencies", () => {
    const r = validateComponent({ id: "skill.test", name: "Test", version: "1", source: "repo", license: "MIT", tags: "not-array", dependencies: [] });
    assert.strictEqual(r.valid, false);
    assert.ok(r.reason.includes("tags must be an array"));
  });
});

describe("defaultLicensePolicy", () => {
  it("includes MIT", () => assert.ok(defaultLicensePolicy().has("MIT")));
  it("includes Apache-2.0", () => assert.ok(defaultLicensePolicy().has("Apache-2.0")));
  it("includes BSD-2-Clause", () => assert.ok(defaultLicensePolicy().has("BSD-2-Clause")));
});

describe("componentContentHash", () => {
  it("is deterministic", () => {
    const c = { id: "skill.test", name: "Test", version: "1", source: "repo", tags: ["a"] };
    assert.strictEqual(componentContentHash(c), componentContentHash(c));
  });
  it("differs for different content", () => {
    const a = { id: "skill.test", name: "Test", version: "1", source: "repo", tags: ["a"] };
    const b = { id: "skill.test", name: "Test", version: "2", source: "repo", tags: ["a"] };
    assert.notStrictEqual(componentContentHash(a), componentContentHash(b));
  });
});

describe("ingestBatch", () => {
  it("registers valid components", async () => {
    const reg = makeRegistry();
    const id = generateComponentId("skill", "test.skill");
    const result = await ingestBatch(reg, [makeSkill(id)]);
    assert.strictEqual(result.total, 1);
    assert.strictEqual(result.registered, 1);
    assert.strictEqual(result.failed, 0);
    assert.strictEqual(result.skipped, 0);
    assert.strictEqual(reg.listComponents({}).length, 1);
    reg.close();
  });

  it("skips already-registered components", async () => {
    const reg = makeRegistry();
    const id = generateComponentId("skill", "test.skill");
    await ingestBatch(reg, [makeSkill(id)]);
    const result = await ingestBatch(reg, [makeSkill(id)]);
    assert.strictEqual(result.registered, 0);
    assert.strictEqual(result.skipped, 1);
    assert.strictEqual(reg.listComponents({}).length, 1);
    reg.close();
  });

  it("fails invalid components without stopping", async () => {
    const reg = makeRegistry();
    const validId = generateComponentId("skill", "valid.skill");
    const invalid = { id: "bad id", name: "Bad", version: "1", source: "repo", license: "Proprietary", tags: [], dependencies: [] };
    const result = await ingestBatch(reg, [makeSkill(validId), invalid]);
    assert.strictEqual(result.total, 2);
    assert.strictEqual(result.registered, 1);
    assert.strictEqual(result.failed, 1);
    reg.close();
  });

  it("rejects unapproved license even if otherwise valid", async () => {
    const reg = makeRegistry();
    const comp = makeSkill(generateComponentId("skill", "unapproved.skill"));
    comp.license = "Proprietary";
    const result = await ingestBatch(reg, [comp]);
    assert.strictEqual(result.registered, 0);
    assert.strictEqual(result.failed, 1);
    assert.ok(result.results[0].reason.includes("license not approved"));
    reg.close();
  });

  it("respects custom license policy", async () => {
    const reg = makeRegistry();
    const comp = makeSkill(generateComponentId("skill", "custom.skill"));
    comp.license = "Unlicense";
    const result = await ingestBatch(reg, [comp], { licensePolicy: new Set(["Unlicense"]) });
    assert.strictEqual(result.registered, 1);
    reg.close();
  });
});
