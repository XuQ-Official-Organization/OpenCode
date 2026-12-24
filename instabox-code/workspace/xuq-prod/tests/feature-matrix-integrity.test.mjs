import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const matrixUrl = new URL("../docs/FEATURE_IMPLEMENTATION_MATRIX.md", import.meta.url);
const checklistUrl = new URL("../docs/IMPLEMENTATION_CHECKLIST.md", import.meta.url);

test("the canonical capability matrix has contiguous IDs and a complete status count", async () => {
  const matrix = await readFile(matrixUrl, "utf8");
  const rows = matrix.split("\n").filter((line) => /^\|\s*\d+\s*\|/.test(line));
  const ids = rows.map((line) => Number(line.match(/^\|\s*(\d+)\s*\|/)?.[1]));
  assert.equal(rows.length, 224, "the initial canonical catalog contains 224 capability rows");
  assert.deepEqual(ids, Array.from({ length: 224 }, (_, index) => index + 1), "capability IDs must remain unique, contiguous, and stable");

  const counts = { Partial: 0, Unverified: 0, Blocked: 0, Verified: 0, "Not applicable": 0 };
  for (const row of rows) {
    assert.equal(row.split("|").length - 2, 11, "every capability row must match the 11-column matrix schema");
    const statuses = [...row.matchAll(/\|\s*\*\*(Unverified|Partial|Blocked|Verified|Not applicable)\*\*\s*\|/g)];
    assert.equal(statuses.length, 1, "every capability row must have exactly one recognized status cell");
    counts[statuses[0][1]] += 1;
  }
  assert.equal(Object.values(counts).reduce((sum, count) => sum + count, 0), rows.length);
  assert.deepEqual(counts, {
    Partial: 224,
    Unverified: 0,
    Blocked: 0,
    Verified: 0,
    "Not applicable": 0
  }, "update this expected evidence count and the checklist together when capability verification changes");

  const checklist = await readFile(checklistUrl, "utf8");
  assert.ok(
    checklist.includes("224 Partial, 0 Unverified, and 0 Verified rows (224 total)"),
    "the implementation checklist must report the same counts as the canonical matrix"
  );
});
