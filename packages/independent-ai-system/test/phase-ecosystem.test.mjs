import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/db.mjs";
import { discoverEcosystem, ingestDiscoveries } from "../scripts/ecosystem-discover.mjs";
import { getTechnology, listTechnologies, transitionTechnology } from "../src/ecosystem.mjs";

test("ecosystem discovery: read-only GitHub search, no execution, no secrets", async () => {
  let called = false;
  const fakeFetch = async (url, opts) => {
    called = true;
    assert.match(url, /api\.github\.com\/search\/repositories/);
    return {
      ok: true,
      json: async () => ({
        total_count: 2,
        items: [
          { full_name: "test/repo1", html_url: "https://github.com/test/repo1", description: "A test repo", stargazers_count: 1000, license: { spdx_id: "MIT" }, pushed_at: "2025-06-01", default_branch: "main", archived: false, language: "JavaScript" },
          { full_name: "test/repo2", html_url: "https://github.com/test/repo2", description: "Another test", stargazers_count: 500, license: { spdx_id: "Apache-2.0" }, pushed_at: "2025-05-01", default_branch: "main", archived: true, language: "TypeScript" },
        ],
      }),
    };
  };
  const report = await discoverEcosystem("test query", fakeFetch);
  assert.equal(called, true);
  assert.equal(report.total, 2);
  assert.equal(report.candidates.length, 2);
  assert.equal(report.candidates[0].name, "test/repo1");
  assert.equal(report.candidates[0].license, "MIT");
  assert.equal(report.candidates[1].maintenance, "2025-05-01");
  assert.equal(report.candidates[1].security, "archived");
});

test("ecosystem ingestion: candidates registered with DISCOVERED status, no auto-execution", () => {
  const d = mkdtempSync(join(tmpdir(), "ioais-eco-"));
  const store = openStore({ primaryPath: join(d, "p.db") });
  const discoveries = {
    query: "test",
    candidates: [
      { name: "test/repo1", sourceUrl: "https://github.com/test/repo1", license: "MIT", security: "unreviewed", version: "main", rollback: "switch away" },
    ],
  };
  const result = ingestDiscoveries(store.db, discoveries);
  assert.equal(result.ingested, 1);
  const tech = getTechnology(store.db, result.candidates[0].id);
  assert.equal(tech.status, "DISCOVERED");
  assert.equal(tech.name, "test/repo1");
  assert.equal(tech.license, "MIT");
  // DISCOVERED -> UNDER_REVIEW -> APPROVED (MIT doesn't need license review)
  transitionTechnology(store.db, tech.id, "UNDER_REVIEW");
  const approved = transitionTechnology(store.db, tech.id, "APPROVED");
  assert.equal(approved.status, "APPROVED");
  store.close();
  rmSync(d, { recursive: true, force: true });
});

test("ecosystem ingestion: copyleft license requires license review before approval", () => {
  const d = mkdtempSync(join(tmpdir(), "ioais-eco2-"));
  const store = openStore({ primaryPath: join(d, "p.db") });
  const discoveries = {
    query: "test",
    candidates: [
      { name: "test/gpl-repo", sourceUrl: "https://github.com/test/gpl", license: "GPL-3.0", security: "unreviewed", version: "main", rollback: "fork" },
    ],
  };
  const result = ingestDiscoveries(store.db, discoveries);
  assert.equal(result.ingested, 1);
  const tech = getTechnology(store.db, result.candidates[0].id);
  assert.equal(tech.license, "GPL-3.0");
  transitionTechnology(store.db, tech.id, "UNDER_REVIEW");
  assert.throws(() => transitionTechnology(store.db, tech.id, "APPROVED"), /copyleft license requires license review/);
  // With license review, approval is allowed
  const approved = transitionTechnology(store.db, tech.id, "APPROVED", { licenseReviewed: true });
  assert.equal(approved.status, "APPROVED");
  store.close();
  rmSync(d, { recursive: true, force: true });
});
